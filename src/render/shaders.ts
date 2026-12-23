import * as THREE from 'three';

export const MAX_SHADER_STARS = 4;
export const MAX_GRAVITY_WELL_BODIES = 12;
export const MAX_ECLIPSE_OCCLUDERS = 8;

/**
 * 3D Simplex Noise (Ashima Arts / Gustavson) + FBM 2/3/4 octaves dùng chung cho
 * plasma mặt trời, bề mặt hành tinh, vân xoáy đĩa bồi tụ và tia tương đối tính hố đen.
 */
const GLSL_SIMPLEX_NOISE_3D = /* glsl */ `
vec4 permute(vec4 x) {
  return mod(((x * 34.0) + 1.0) * x, 289.0);
}
vec4 taylorInvSqrt(vec4 r) {
  return 1.79284291400159 - 0.85373472095314 * r;
}

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);

  vec3 i  = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);

  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);

  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;

  i = mod(i, 289.0);
  vec4 p = permute(
    permute(
      permute(i.z + vec4(0.0, i1.z, i2.z, 1.0))
      + i.y + vec4(0.0, i1.y, i2.y, 1.0)
    )
    + i.x + vec4(0.0, i1.x, i2.x, 1.0)
  );

  float n_ = 1.0 / 7.0;
  vec3 ns = n_ * D.wyz - D.xzx;

  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);

  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);

  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);

  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));

  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;

  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);

  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;

  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

float fbm2(vec3 p) {
  return 0.62 * snoise(p) + 0.34 * snoise(p * 2.08 + vec3(1.7));
}

float fbm3(vec3 p) {
  float sum = 0.0;
  float amp = 0.52;
  float freq = 1.0;
  for (int i = 0; i < 4; i++) {
    sum += amp * snoise(p * freq);
    freq *= 2.05;
    amp *= 0.48;
  }
  return sum;
}
`;

/**
 * Hàm GLSL tính bóng Nhật thực / Nguyệt thực mềm (Umbra + Penumbra) không cần Shadow Map FBO.
 * Trả về vec2(lightFactor, eclipseRedness): lightFactor ∈ [0.06, 1.0], eclipseRedness cao trong vùng bóng tối.
 */
const GLSL_SOFT_ECLIPSE = /* glsl */ `
vec2 computeEclipseShadow(
  vec3 worldPos,
  vec3 starPos,
  float starRadius,
  int occCount,
  vec4 occluders[${MAX_ECLIPSE_OCCLUDERS}]
) {
  vec3 toStar = starPos - worldPos;
  float starDist = length(toStar);
  if (starDist < 0.01 || occCount <= 0) return vec2(1.0, 0.0);
  vec3 L = toStar / starDist;
  // Xấp xỉ góc bán kính không dùng asin/atan (giảm ~60% ALU fragment trên hành tinh)
  float starSin = clamp(starRadius / starDist, 0.001, 0.99);

  float transmission = 1.0;
  float redness = 0.0;

  for (int k = 0; k < ${MAX_ECLIPSE_OCCLUDERS}; k++) {
    if (k >= occCount) break;
    vec3 occPos = occluders[k].xyz;
    float occR = occluders[k].w;
    if (occR <= 0.01) continue;

    vec3 toOcc = occPos - worldPos;
    float occDist = length(toOcc);
    // Bỏ qua chính thiên thể hiện tại (gồm vỏ khí quyển 1.15R + biên float32 -> 1.25R) hoặc vật nằm xa hơn ngôi sao
    if (occDist <= occR * 1.25 || occDist >= starDist - starRadius * 0.5) continue;

    float proj = dot(toOcc, L);
    if (proj <= 0.0) continue;

    float perpDist = length(toOcc - L * proj);
    float sepSin = perpDist / max(occDist, 0.001);
    float occSin = clamp(occR / occDist, 0.001, 0.99);

    if (sepSin < occSin + starSin) {
      float umbraEdge = max(occSin - starSin, 0.0);
      float penumbraEdge = occSin + starSin;
      float t = 1.0 - smoothstep(umbraEdge, penumbraEdge, sepSin);
      float areaRatio = clamp((occSin * occSin) / max(starSin * starSin, 0.0001), 0.0, 1.0);
      float block = t * areaRatio;
      transmission = min(transmission, mix(1.0, 0.07, block));
      redness = max(redness, block * smoothstep(0.35, 0.95, t));
    }
  }
  return vec2(transmission, redness);
}
`;

export function createDefaultStarLightArrays(): {
  positions: THREE.Vector3[];
  colors: THREE.Color[];
  radii: number[];
} {
  const positions: THREE.Vector3[] = [];
  const colors: THREE.Color[] = [];
  const radii: number[] = [];
  for (let i = 0; i < MAX_SHADER_STARS; i++) {
    positions.push(new THREE.Vector3(0, 0, 0));
    colors.push(new THREE.Color('#ffffff'));
    radii.push(2.2);
  }
  return { positions, colors, radii };
}

export function createDefaultOccluderArray(): THREE.Vector4[] {
  const arr: THREE.Vector4[] = [];
  for (let i = 0; i < MAX_ECLIPSE_OCCLUDERS; i++) {
    arr.push(new THREE.Vector4(0, 0, 0, 0));
  }
  return arr;
}

/**
 * 1. Custom GLSL Shader cho Ngôi sao / Mặt trời sôi plasma (tối ưu 9 snoise/frag + HDR chuẩn Bloom)
 */
export function createStarPlasmaMaterial(baseColor: THREE.Color, seed = 0): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uBaseColor: { value: baseColor.clone() },
      uSeed: { value: seed }
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalDir;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vLocalDir = normalize(position);
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uBaseColor;
      uniform float uSeed;

      varying vec3 vLocalDir;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      ${GLSL_SIMPLEX_NOISE_3D}

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 p = normalize(vLocalDir) + vec3(uSeed * 3.17);

        // Domain-warped 3D simplex noise tối ưu (~9 snoise thay vì 17, giữ trọn độ chi tiết hạt đối lưu)
        float t = uTime * 0.42;
        float w1 = fbm2(p * 2.4 + vec3(t * 0.45, -t * 0.3, t * 0.25));
        float w2 = fbm2(p * 2.4 + vec3(-t * 0.32, t * 0.4, -t * 0.2) + vec3(5.2));
        vec3 warp = vec3(w1, w2, (w1 - w2) * 0.72);

        float gran = fbm3(p * 3.8 + warp * 1.12 + vec3(0.0, t * 0.35, 0.0));
        float fine = snoise(p * 9.2 - warp * 0.75 + vec3(t * 0.65));

        float plasma = clamp(gran * 0.6 + fine * 0.09 + 0.5, 0.0, 1.0);
        float sunspot = smoothstep(0.02, 0.4, plasma);
        float flare = smoothstep(0.7, 1.1, plasma);

        vec3 darkSpot = uBaseColor * vec3(0.72, 0.42, 0.26);
        vec3 midPlasma = uBaseColor * 1.18;
        vec3 hotCore = mix(uBaseColor * 1.48, vec3(1.65, 1.58, 1.38), 0.42);

        vec3 col = mix(darkSpot, midPlasma, sunspot);
        col = mix(col, hotCore, flare);

        // Định luật tối rìa Eddington Limb Darkening I(μ) = 1 - u*(1 - μ) giúp khối cầu sao có chiều sâu NASA SDO
        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        float limbDark = mix(0.66, 1.08, pow(max(ndotv, 1e-4), 0.55));
        vec3 limbTint = mix(uBaseColor * vec3(1.08, 0.72, 0.45), vec3(1.0), smoothstep(0.08, 0.75, ndotv));
        col *= limbDark * limbTint;

        // Vành nhật hoa Fresnel kích hoạt HDR Bloom có kiểm soát (guard max(..., 1e-4) chống pow(0.0, y) NaN)
        float rim = pow(max(1.0 - ndotv, 1e-4), 2.4);
        col += mix(uBaseColor, vec3(1.35, 1.2, 0.95), 0.38) * rim * 0.95;

        gl_FragColor = vec4(col, 1.0);
      }
    `
  });
}

/**
 * 2a. Custom GLSL Shader cho Bề mặt hành tinh (3D Simplex Noise + đa sao + Soft Eclipse Shadows)
 */
export function createPlanetSurfaceMaterial(
  baseColor: THREE.Color,
  seed: number,
  isGasGiant: boolean
): THREE.ShaderMaterial {
  const { positions, colors, radii } = createDefaultStarLightArrays();
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uBaseColor: { value: baseColor.clone() },
      uSeed: { value: seed },
      uBandFactor: { value: isGasGiant ? 1.0 : 0.15 },
      uStarCount: { value: 1 },
      uStarPositions: { value: positions },
      uStarColors: { value: colors },
      uStarRadii: { value: radii },
      uOccluderCount: { value: 0 },
      uOccluders: { value: createDefaultOccluderArray() }
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalDir;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vLocalDir = normalize(position);
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uBaseColor;
      uniform float uSeed;
      uniform float uBandFactor;
      uniform int uStarCount;
      uniform vec3 uStarPositions[${MAX_SHADER_STARS}];
      uniform vec3 uStarColors[${MAX_SHADER_STARS}];
      uniform float uStarRadii[${MAX_SHADER_STARS}];
      uniform int uOccluderCount;
      uniform vec4 uOccluders[${MAX_ECLIPSE_OCCLUDERS}];

      varying vec3 vLocalDir;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      ${GLSL_SIMPLEX_NOISE_3D}
      ${GLSL_SOFT_ECLIPSE}

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 d = normalize(vLocalDir);

        float rot = uTime * 0.14;
        float cr = cos(rot);
        float sr = sin(rot);
        vec3 p = vec3(d.x * cr - d.z * sr, d.y, d.x * sr + d.z * cr);

        float n = fbm3(p * mix(3.2, 2.0, uBandFactor) + vec3(uSeed * 2.7));
        float bands = sin(p.y * 13.0 + n * 3.2) * 0.5 + 0.5;
        float surfacePattern = mix(n * 0.5 + 0.5, bands, uBandFactor * 0.72);

        vec3 deepColor = uBaseColor * 0.36;
        vec3 highColor = mix(uBaseColor * 1.12, vec3(0.92, 0.95, 1.0), 0.22);
        vec3 albedo = mix(deepColor, highColor, smoothstep(0.18, 0.85, surfacePattern));

        float clouds = smoothstep(0.56, 0.82, fbm2(p * 4.4 + vec3(uTime * 0.04, 0.0, uSeed * 4.1)) * 0.5 + 0.5);
        albedo = mix(albedo, vec3(0.90, 0.94, 1.0), clouds * 0.24);

        vec3 totalLight = vec3(0.035, 0.045, 0.075);
        vec3 totalSpec = vec3(0.0);

        for (int i = 0; i < ${MAX_SHADER_STARS}; i++) {
          if (i >= uStarCount) break;
          vec3 toStar = uStarPositions[i] - vWorldPos;
          float dist = max(length(toStar), 0.001);
          vec3 L = toStar / dist;
          float ndotl = max(dot(N, L), 0.0);
          float atten = 1.0 / (1.0 + 0.00022 * dist * dist);

          // Tính bóng Nhật thực / Nguyệt thực mềm từ các hành tinh & vệ tinh khác
          vec2 eclipse = ndotl > 0.0
            ? computeEclipseShadow(vWorldPos, uStarPositions[i], uStarRadii[i], uOccluderCount, uOccluders)
            : vec2(1.0, 0.0);
          vec3 eclipseTint = mix(vec3(1.0), vec3(1.25, 0.38, 0.16), eclipse.y * 0.82);

          totalLight += uStarColors[i] * eclipseTint * ndotl * (1.12 * atten * eclipse.x);

          if (ndotl > 0.0 && eclipse.x > 0.18) {
            vec3 hv = L + V;
            float hLen = length(hv);
            if (hLen > 0.0001) {
              vec3 H = hv / hLen;
              float spec = pow(max(dot(N, H), 0.0), 28.0) * (1.0 - clouds) * (1.0 - surfacePattern * 0.5);
              totalSpec += uStarColors[i] * spec * 0.26 * atten * eclipse.x;
            }
          }
        }

        if (uStarCount == 0) {
          vec3 fallbackL = normalize(vec3(0.6, 0.8, 0.5));
          totalLight += vec3(0.75) * max(dot(N, fallbackL), 0.0);
        }

        vec3 col = albedo * totalLight + totalSpec;

        float fresnel = pow(max(1.0 - clamp(dot(N, V), 0.0, 1.0), 1e-4), 3.0);
        col += uBaseColor * fresnel * 0.18;

        gl_FragColor = vec4(col, 1.0);
      }
    `
  });
}

/**
 * 2b. Custom GLSL Shader cho Khí quyển hành tinh (Fresnel Rayleigh + hoàng hôn + nhận bóng Nhật thực)
 */
export function createPlanetAtmosphereMaterial(atmoColor: THREE.Color): THREE.ShaderMaterial {
  const { positions, colors, radii } = createDefaultStarLightArrays();
  return new THREE.ShaderMaterial({
    uniforms: {
      uAtmoColor: { value: atmoColor.clone() },
      uStarCount: { value: 1 },
      uStarPositions: { value: positions },
      uStarColors: { value: colors },
      uStarRadii: { value: radii },
      uOccluderCount: { value: 0 },
      uOccluders: { value: createDefaultOccluderArray() }
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uAtmoColor;
      uniform int uStarCount;
      uniform vec3 uStarPositions[${MAX_SHADER_STARS}];
      uniform vec3 uStarColors[${MAX_SHADER_STARS}];
      uniform float uStarRadii[${MAX_SHADER_STARS}];
      uniform int uOccluderCount;
      uniform vec4 uOccluders[${MAX_ECLIPSE_OCCLUDERS}];

      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      ${GLSL_SOFT_ECLIPSE}

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);

        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, 2.95);

        float dayGlow = 0.0;
        float terminatorGlow = 0.0;
        vec3 starTint = vec3(0.0);

        for (int i = 0; i < ${MAX_SHADER_STARS}; i++) {
          if (i >= uStarCount) break;
          vec3 toStar = uStarPositions[i] - vWorldPos;
          float dist = max(length(toStar), 0.001);
          vec3 L = toStar / dist;
          float atten = 1.0 / (1.0 + 0.00022 * dist * dist);
          float ndotl = dot(N, L);
          vec2 eclipse = ndotl > -0.35
            ? computeEclipseShadow(vWorldPos, uStarPositions[i], uStarRadii[i], uOccluderCount, uOccluders)
            : vec2(1.0, 0.0);

          float d = smoothstep(-0.35, 0.6, ndotl) * atten * eclipse.x;
          float termArg = (ndotl - 0.02) * 4.2;
          float term = exp(-(termArg * termArg)) * atten * max(eclipse.x, 0.25);
          dayGlow = max(dayGlow, d);
          terminatorGlow = max(terminatorGlow, term);
          starTint = max(starTint, uStarColors[i] * d);
        }

        if (uStarCount == 0) {
          dayGlow = 0.5;
          starTint = vec3(0.75);
        }

        vec3 rayleighColor = mix(uAtmoColor, vec3(0.32, 0.68, 1.0), 0.35);
        vec3 sunsetColor = vec3(1.0, 0.42, 0.16);
        vec3 scatter = mix(rayleighColor, sunsetColor, terminatorGlow * 0.42);
        scatter *= mix(vec3(1.0), starTint + vec3(0.28), 0.45);

        float intensity = fresnel * (0.10 + 0.92 * dayGlow);
        gl_FragColor = vec4(scatter * intensity * 0.86, 1.0);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.FrontSide
  });
}

/**
 * 3a. Custom GLSL Shader cho Chân trời sự kiện Hố đen (Event Horizon + Photon Ring ổn định khi di chuyển)
 */
export function createBlackHoleHorizonMaterial(accentColor: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uAccentColor: { value: accentColor.clone() }
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalDir;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vLocalDir = normalize(position);
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uAccentColor;

      varying vec3 vLocalDir;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndotv = clamp(dot(N, V), 0.0, 1.0);

        // Vòng photon sắc nét ôm sát chân trời sự kiện tuyệt đối đen (guard 1e-4 chống pow(0.0, y) NaN)
        float oneMinusNdotV = max(1.0 - ndotv, 1e-4);
        float photonRing = pow(oneMinusNdotV, 7.2) * 1.95;
        float innerHalo = pow(oneMinusNdotV, 16.0) * 1.45;
        float shimmer = 0.93 + 0.07 * sin(uTime * 3.1 + vLocalDir.x * 4.5 + vLocalDir.z * 3.2);

        vec3 ringColor = mix(uAccentColor * 1.25, vec3(1.65, 1.52, 1.28), clamp(innerHalo, 0.0, 1.0));
        vec3 finalCol = ringColor * photonRing * shimmer;

        gl_FragColor = vec4(finalCol, 1.0);
      }
    `
  });
}

/**
 * 3b. Custom GLSL Shader cho Đĩa bồi tụ tương đối tính (Keplerian spiral FBM + Relativistic Doppler Beaming)
 */
export function createAccretionDiskMaterial(
  innerRadius: number,
  outerRadius: number,
  accentColor: THREE.Color
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uInnerRadius: { value: innerRadius },
      uOuterRadius: { value: outerRadius },
      uAccentColor: { value: accentColor.clone() }
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      varying vec3 vAxisX;
      varying vec3 vAxisY;

      void main() {
        vLocalPos = position;
        // Fragment shader không có modelMatrix, nên gửi sẵn hai trục của mặt đĩa sang
        vAxisX = modelMatrix[0].xyz;
        vAxisY = modelMatrix[1].xyz;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uInnerRadius;
      uniform float uOuterRadius;
      uniform vec3 uAccentColor;

      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      varying vec3 vAxisX;
      varying vec3 vAxisY;

      ${GLSL_SIMPLEX_NOISE_3D}

      void main() {
        float r = length(vLocalPos.xy);
        float t = clamp((r - uInnerRadius) / max(uOuterRadius - uInnerRadius, 0.001), 0.0, 1.0);

        float innerFade = smoothstep(0.0, 0.14, t);
        float outerFade = 1.0 - smoothstep(0.55, 1.0, t);
        float radialEnvelope = innerFade * outerFade;
        if (radialEnvelope <= 0.002) discard;

        // Chuẩn hóa r theo uInnerRadius để xoắn ốc ổn định ở mọi kích thước hố đen
        float rNorm = r / max(uInnerRadius, 0.01);
        float angle = atan(vLocalPos.y, vLocalPos.x);
        float flowSpeed = 1.65 / pow(t + 0.38, 0.85);
        float p0 = fract(uTime * 0.22);
        float p1 = fract(uTime * 0.22 + 0.5);
        float blendW = abs(2.0 * p0 - 1.0);

        float twistBase = -log(max(rNorm, 0.1)) * 2.9;
        float a0 = angle - p0 * flowSpeed * 3.1415926 + twistBase;
        float a1 = angle - p1 * flowSpeed * 3.1415926 + twistBase;

        float radScale = 1.9 + t * 2.8;
        vec3 c0 = vec3(cos(a0) * radScale, sin(a0) * radScale, t * 4.8 + p0 * 1.4);
        vec3 c1 = vec3(cos(a1) * radScale, sin(a1) * radScale, t * 4.8 + p1 * 1.4);
        float streak1 = mix(fbm2(c0), fbm2(c1), blendW);
        float streak2 = mix(snoise(c0 * 2.1), snoise(c1 * 2.1), blendW);
        float rings = 0.5 + 0.5 * sin(t * 26.0 - uTime * 2.0 + streak1 * 3.6);
        float density = clamp(0.45 + streak1 * 0.50 + streak2 * 0.18 + rings * 0.20, 0.06, 1.28);

        // Relativistic Doppler Beaming đồng nhất: tiếp tuyến theo chiều quay (+angle) lao về camera sẽ sáng & xanh-trắng
        vec3 worldTangent = normalize(-vLocalPos.y * vAxisX + vLocalPos.x * vAxisY);
        vec3 toCamera = normalize(cameraPosition - vWorldPos);
        float doppler = dot(worldTangent, toCamera);
        float beaming = mix(0.55, 1.55, doppler * 0.5 + 0.5);

        vec3 hotInner = vec3(1.52, 1.42, 1.24);
        vec3 warmMid = mix(uAccentColor * 1.18, vec3(1.12, 0.52, 0.14), 0.45);
        vec3 coolOuter = vec3(0.42, 0.09, 0.04);

        vec3 diskColor = mix(hotInner, warmMid, smoothstep(0.04, 0.45, t));
        diskColor = mix(diskColor, coolOuter, smoothstep(0.45, 0.96, t));
        diskColor *= mix(vec3(1.12, 0.78, 0.68), vec3(0.92, 1.04, 1.20), doppler * 0.5 + 0.5);

        gl_FragColor = vec4(diskColor * density * beaming * radialEnvelope * 0.72, 1.0);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

/**
 * 3c. Custom GLSL Shader cho Quầng Thấu Kính Hấp Dẫn (Analytic Einstein Ring + Doppler đồng nhất 3D)
 */
export function createGravitationalLensingMaterial(accentColor: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uAccentColor: { value: accentColor.clone() },
      // Pháp tuyến thực của mặt phẳng đĩa bồi tụ (đã nghiêng rotation.y = 0.12 quanh X=-PI/2)
      uDiskNormal: { value: new THREE.Vector3(0.1197, 0.9928, 0.0).normalize() }
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      varying vec3 vLocalDir;

      void main() {
        vLocalDir = normalize(position);
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uAccentColor;
      uniform vec3 uDiskNormal;

      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      varying vec3 vLocalDir;

      ${GLSL_SIMPLEX_NOISE_3D}

      void main() {
        // BackSide: đảo pháp tuyến để N hướng vào camera; vòm Einstein ôm sát photon sphere (~1.55R)
        vec3 N = normalize(-vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndotv = clamp(dot(N, V), 0.0, 1.0);

        // Vòng Einstein sắc nét ôm sát chân trời sự kiện (dùng bình phương tránh pow(negative, 2.0) UB trên GLSL ES 3.00!)
        float einsteinArg = (ndotv - 0.67) * 7.2;
        float einsteinBand = exp(-(einsteinArg * einsteinArg));
        float outerWarpHalo = pow(max(1.0 - ndotv, 1e-4), 2.6) * smoothstep(0.04, 0.42, ndotv);

        // Chiếu hướng xuyên tâm theo pháp tuyến đĩa thật để tính Doppler Beaming 100% đồng nhất với Accretion Disk!
        vec3 diskN = normalize(uDiskNormal);
        float polarDot = abs(dot(N, diskN));
        float diskPolarWeight = 0.48 + 0.72 * polarDot;

        vec3 radialInDisk = vWorldNormal - diskN * dot(vWorldNormal, diskN);
        float rLen = length(radialInDisk);
        vec3 tangentDir = rLen > 0.001 ? normalize(cross(diskN, radialInDisk / rLen)) : vec3(0.0, 0.0, 1.0);
        float doppler = dot(tangentDir, V);
        float dopplerArc = mix(0.64, 1.48, doppler * 0.5 + 0.5);

        float swirl = fbm2(vLocalDir * 3.4 + vec3(0.0, uTime * 0.35, uTime * 0.2)) * 0.5 + 0.5;

        vec3 lensCore = mix(uAccentColor * 1.1, vec3(1.48, 1.34, 1.12), einsteinBand * 0.68);
        lensCore *= mix(vec3(1.12, 0.80, 0.70), vec3(0.92, 1.04, 1.20), doppler * 0.5 + 0.5);
        vec3 starlightBend = vec3(0.36, 0.64, 1.12) * outerWarpHalo * (0.45 + 0.55 * swirl);

        float arcIntensity = einsteinBand * diskPolarWeight * (0.64 + 0.42 * swirl) * dopplerArc;
        vec3 finalColor = lensCore * arcIntensity * 0.68 + starlightBend * 0.36;

        gl_FragColor = vec4(finalColor, 1.0);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.BackSide
  });
}

/**
 * 3d. Custom GLSL Shader cho Twin Relativistic Polar Jets (Tia plasma tương đối tính 2 cực Hố đen)
 */
export function createRelativisticJetMaterial(accentColor: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uAccentColor: { value: accentColor.clone() }
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalPos;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      void main() {
        vLocalPos = position;
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uAccentColor;

      varying vec3 vLocalPos;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      ${GLSL_SIMPLEX_NOISE_3D}

      void main() {
        // vUv.y = 0 gần cực hố đen, = 1 ở đầu xa tia
        float h = clamp(vUv.y, 0.0, 1.0);
        float baseFade = smoothstep(0.0, 0.14, h);
        float tipFade = 1.0 - smoothstep(0.35, 1.0, h);

        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        // Lõi tia sáng đậm, viền hình nón mềm mượt không lộ cạnh cứng
        float coreEdge = pow(max(abs(dot(N, V)), 1e-4), 1.65);

        // Xoắn plasma tốc độ cao bắn ra dọc trục cực
        float angle = atan(vLocalPos.z, vLocalPos.x);
        float spiral = fbm2(vec3(cos(angle) * 1.8, h * 4.5 - uTime * 2.6, sin(angle) * 1.8));
        float pulse = 0.65 + 0.35 * sin(h * 14.0 - uTime * 5.2 + spiral * 2.4);

        vec3 baseCol = mix(vec3(1.15, 1.32, 1.65), vec3(0.42, 0.78, 1.35), smoothstep(0.0, 0.45, h));
        vec3 outerCol = mix(vec3(0.55, 0.32, 1.15), uAccentColor * 0.85, 0.25);
        vec3 jetCol = mix(baseCol, outerCol, smoothstep(0.35, 0.95, h));

        float intensity = baseFade * tipFade * coreEdge * (0.52 + 0.58 * clamp(spiral * 0.5 + 0.5, 0.0, 1.0)) * pulse;
        if (intensity < 0.004) discard;
        gl_FragColor = vec4(jetCol * intensity * 0.62, 1.0);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

/**
 * 4. Custom GLSL Shader cho Hệ Hạt Thiên Hà (Linear-sRGB chuẩn + DPR scaling)
 */
export function createGalaxyPointsMaterial(pixelRatio: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uPixelRatio: { value: pixelRatio }
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;

      uniform float uPixelRatio;

      varying vec3 vColor;

      void main() {
        // Chuyển sRGB -> Linear trước khi vào HDR EffectComposer (guard 1e-4 chống pow(0.0, 2.2) NaN)
        vColor = pow(max(aColor, vec3(1e-4)), vec3(2.2));
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float dist = max(-mvPosition.z, 1.0);
        gl_PointSize = clamp(aSize * uPixelRatio * (560.0 / dist), 2.2 * uPixelRatio, 24.0 * uPixelRatio) * 4.0;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;

      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d2 = dot(uv, uv);
        if (d2 > 0.25) discard;

        // Điểm vẽ rộng gấp 4: giữa là ngôi sao, quanh nó là chút khí rất mờ. Chồng 1.600 lớp lên thành thân thiên hà.
        float core = exp(-d2 * 640.0);
        float halo = exp(-d2 * 150.0);
        float haze = exp(-d2 * 16.0) - 0.018;

        vec3 col = vColor * halo * 0.95 + (vColor * 0.5 + vec3(0.5)) * core * 0.9 + vColor * max(haze, 0.0) * 0.026;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
}

/**
 * 5. Custom GLSL Shader cho Lưới Không-Thời Gian Cong 3D + Spacetime Gravitational Wave Ripples (v5.0)
 */
export const MAX_GW_SOURCES = 4;

export function createGravityWellMaterial(): THREE.ShaderMaterial {
  const bodies: THREE.Vector4[] = [];
  for (let i = 0; i < MAX_GRAVITY_WELL_BODIES; i++) {
    bodies.push(new THREE.Vector4(0, 0, 0, 0));
  }
  const gwSources: THREE.Vector4[] = [];
  for (let i = 0; i < MAX_GW_SOURCES; i++) {
    gwSources.push(new THREE.Vector4(0, 0, 0, 1));
  }
  return new THREE.ShaderMaterial({
    uniforms: {
      uWellCount: { value: 0 },
      uWellBodies: { value: bodies },
      uWellStrength: { value: 1.0 },
      uGravityG: { value: 1.0 },
      uGridOpacity: { value: 0.52 },
      uHalfExtent: { value: 96.0 },
      uGridCenter: { value: new THREE.Vector2(0, 0) },
      uTime: { value: 0 },
      uGwCount: { value: 0 },
      // vec4(x, z, amplitude, frequency)
      uGwSources: { value: gwSources },
      uGwPhases: { value: [0, 0, 0, 0] },
      uGwIsBurst: { value: [0, 0, 0, 0] }
    },
    vertexShader: /* glsl */ `
      uniform int uWellCount;
      uniform vec4 uWellBodies[${MAX_GRAVITY_WELL_BODIES}];
      uniform float uWellStrength;
      uniform float uGravityG;
      uniform float uTime;
      uniform int uGwCount;
      uniform vec4 uGwSources[${MAX_GW_SOURCES}];
      uniform float uGwPhases[${MAX_GW_SOURCES}];
      uniform float uGwIsBurst[${MAX_GW_SOURCES}];

      varying vec3 vWorldPos;
      varying float vDepth;
      varying float vGwRipple;
      varying vec2 vPlaneXZ;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vPlaneXZ = worldPos.xz;

        float potential = 0.0;
        for (int i = 0; i < ${MAX_GRAVITY_WELL_BODIES}; i++) {
          if (i >= uWellCount) break;
          vec4 body = uWellBodies[i];
          vec2 d = worldPos.xz - body.xz;
          float dist = sqrt(dot(d, d) + body.y * body.y * 0.35 + 12.5);
          potential += (max(body.w, 0.0) * max(uGravityG, 0.05)) / dist;
        }

        // Sóng hấp dẫn tứ cực h_{+,\times} ~ (A / sqrt(r)) * cos(kr - wt - 2*phi) & vòng burst sáp nhập
        float gwWave = 0.0;
        for (int k = 0; k < ${MAX_GW_SOURCES}; k++) {
          if (k >= uGwCount) break;
          vec4 src = uGwSources[k];
          float amp = src.z;
          if (amp <= 0.01) continue;
          vec2 dv = worldPos.xz - src.xy;
          float r = length(dv);
          float phi = atan(dv.y, dv.x);
          float freq = max(src.w, 0.35);
          if (uGwIsBurst[k] > 0.5) {
            float age = max(uGwPhases[k], 0.0);
            float frontR = age * 14.0 + 3.0;
            float ringArg = (r - frontR) / 7.5;
            float env = exp(-(ringArg * ringArg)) / sqrt(r * 0.14 + 1.0);
            gwWave += amp * env * sin((r - frontR) * 1.15 - 2.0 * phi) * 2.4;
          } else {
            float kWave = 0.24 + freq * 0.08;
            float nearMask = smoothstep(2.0, 9.0, r);
            float falloff = nearMask / sqrt(r * 0.12 + 1.0);
            gwWave += amp * falloff * cos(kWave * r - uTime * (1.8 + freq * 1.2) - 2.0 * phi + uGwPhases[k]) * 1.35;
          }
        }

        float sink = min(log(1.0 + potential * 0.16) * 7.8 * uWellStrength, 28.0);
        worldPos.y = worldPos.y - sink + gwWave * uWellStrength;
        vWorldPos = worldPos.xyz;
        vDepth = clamp(sink / 18.0, 0.0, 1.0);
        vGwRipple = clamp(gwWave * 0.65, -1.0, 1.0);

        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uGridOpacity;
      uniform float uHalfExtent;
      uniform vec2 uGridCenter;

      varying vec3 vWorldPos;
      varying float vDepth;
      varying float vGwRipple;
      varying vec2 vPlaneXZ;

      void main() {
        float radialDist = length(vPlaneXZ - uGridCenter) / max(uHalfExtent, 1.0);
        float radialFade = 1.0 - smoothstep(0.62, 1.0, radialDist);
        if (radialFade <= 0.004) discard;

        vec2 coord = vPlaneXZ / 6.0;
        vec2 grid = abs(fract(coord - 0.5) - 0.5) / max(fwidth(coord), vec2(0.001));
        float line = 1.0 - min(min(grid.x, grid.y), 1.0);

        vec2 majorCoord = vPlaneXZ / 24.0;
        vec2 majorGrid = abs(fract(majorCoord - 0.5) - 0.5) / max(fwidth(majorCoord), vec2(0.001));
        float majorLine = 1.0 - min(min(majorGrid.x, majorGrid.y), 1.0);

        // Chỗ phẳng gần như không thấy lưới, càng trũng càng rõ.
        float gridMask = clamp(line * 0.75 + majorLine * 0.25, 0.0, 1.0) * (0.24 + 0.9 * smoothstep(0.12, 0.7, vDepth));
        float gwEnergy = abs(vGwRipple);
        if (gridMask < 0.02 && vDepth < 0.08 && gwEnergy < 0.06) discard;

        // Màu trong không gian Linear-sRGB sạch sẽ không bị Bloom nhòe
        vec3 flatCol = vec3(0.075, 0.078, 0.09);
        vec3 midCol = vec3(0.13, 0.136, 0.156);
        vec3 deepCol = vec3(0.38, 0.30, 0.22);

        vec3 heat = mix(flatCol, midCol, smoothstep(0.05, 0.48, vDepth));
        heat = mix(heat, deepCol, smoothstep(0.45, 0.92, vDepth));

        // Đỉnh sóng sáng hơn, đáy sóng tối hơn
        vec3 gwCrestCol = vGwRipple >= 0.0 ? vec3(0.72, 0.78, 1.05) : vec3(0.42, 0.40, 0.72);
        float gwGlow = smoothstep(0.05, 0.85, gwEnergy);

        float fillGlow = gwGlow * 0.16;
        vec3 col = heat * gridMask + gwCrestCol * gwGlow * (0.16 + line * 0.7);
        float alpha = clamp((gridMask * uGridOpacity + fillGlow) * radialFade, 0.0, 0.9);

        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

/**
 * 6. Custom GLSL Shader cho Vành Đai Hành Tinh kiểu Sao Thổ (Khe Cassini + Penumbra bóng đổ mềm)
 */
export function createPlanetaryRingMaterial(
  innerRadius: number,
  outerRadius: number,
  planetRadius: number,
  baseColor: THREE.Color
): THREE.ShaderMaterial {
  const { positions, colors, radii } = createDefaultStarLightArrays();
  return new THREE.ShaderMaterial({
    uniforms: {
      uInnerRadius: { value: innerRadius },
      uOuterRadius: { value: outerRadius },
      uPlanetRadius: { value: planetRadius },
      uPlanetCenter: { value: new THREE.Vector3() },
      uBaseColor: { value: baseColor.clone() },
      uStarCount: { value: 1 },
      uStarPositions: { value: positions },
      uStarColors: { value: colors },
      uStarRadii: { value: radii }
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;

      void main() {
        vLocalPos = position;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uInnerRadius;
      uniform float uOuterRadius;
      uniform float uPlanetRadius;
      uniform vec3 uPlanetCenter;
      uniform vec3 uBaseColor;
      uniform int uStarCount;
      uniform vec3 uStarPositions[${MAX_SHADER_STARS}];
      uniform vec3 uStarColors[${MAX_SHADER_STARS}];
      uniform float uStarRadii[${MAX_SHADER_STARS}];

      varying vec3 vLocalPos;
      varying vec3 vWorldPos;

      void main() {
        float r = length(vLocalPos.xy);
        float t = clamp((r - uInnerRadius) / max(uOuterRadius - uInnerRadius, 0.001), 0.0, 1.0);

        float edgeFade = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.88, 1.0, t));
        float cassArg = (t - 0.60) / 0.045;
        float enckeArg = (t - 0.84) / 0.015;
        float cassini = 1.0 - 0.88 * exp(-(cassArg * cassArg));
        float encke = 1.0 - 0.55 * exp(-(enckeArg * enckeArg));
        float bands = 0.62 + 0.24 * sin(t * 58.0) + 0.14 * sin(t * 145.0 + 1.2);
        float density = clamp(bands * cassini * encke * edgeFade, 0.0, 1.0);
        if (density < 0.03) discard;

        vec3 lit = vec3(0.05, 0.06, 0.10);
        for (int i = 0; i < ${MAX_SHADER_STARS}; i++) {
          if (i >= uStarCount) break;
          vec3 toStar = uStarPositions[i] - vWorldPos;
          float dist = max(length(toStar), 0.001);
          vec3 L = toStar / dist;
          float atten = 1.0 / (1.0 + 0.00022 * dist * dist);

          // Bóng đổ penumbra mềm từ thân hành tinh lên vành đai (kiểm tra cả tHit < dist)
          vec3 toCenter = uPlanetCenter - vWorldPos;
          float proj = dot(toCenter, L);
          float shadow = 1.0;
          if (proj > 0.0 && proj < dist) {
            float perp = length(toCenter - L * proj);
            float penumbra = max(0.12, uStarRadii[i] * (proj / dist) * 0.55);
            shadow = mix(0.12, 1.0, smoothstep(uPlanetRadius - penumbra, uPlanetRadius + penumbra, perp));
          }
          lit += uStarColors[i] * (0.85 * atten * shadow);
        }

        if (uStarCount == 0) {
          lit = vec3(0.75);
        }

        vec3 icyCol = mix(uBaseColor * 0.78, vec3(0.82, 0.78, 0.70), 0.52 + 0.22 * sin(t * 24.0));
        gl_FragColor = vec4(icyCol * lit, density * 0.76);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

/**
 * 7. Custom GLSL Shader cho Bầu Trời Tinh Vân Sâu (Linear-sRGB chuẩn + Early-Z xyww)
 */
export function createNebulaBackdropMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;

      void main() {
        vDir = normalize(position);
        vec4 clipPos = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        // Khóa độ sâu về z = w (1.0 NDC) để chạy cuối opaque pass, tận dụng Early-Z
        gl_Position = clipPos.xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;

      varying vec3 vDir;

      ${GLSL_SIMPLEX_NOISE_3D}

      void main() {
        vec3 d = normalize(vDir);
        float galArg = (d.y * 0.88 + d.x * 0.34) * 3.1;
        float galacticPlane = exp(-(galArg * galArg));

        float n1 = fbm2(d * 2.4 + vec3(0.0, uTime * 0.003, 1.3));
        float n2 = fbm2(d * 5.0 - vec3(2.1, 0.7, uTime * 0.002));
        float nebula = clamp(n1 * 0.55 + n2 * 0.3 + 0.36, 0.0, 1.0);

        // Hằng số màu đã hiệu chuẩn Linear-sRGB (OutputPass sẽ làm sáng lên)
        // Nền gần đen, dải Ngân Hà xám ấm với những vệt bụi tối cắt ngang.
        vec3 voidSpace = vec3(0.0009, 0.0009, 0.0013);
        vec3 band = vec3(0.0135, 0.0118, 0.0112);
        float dust = smoothstep(0.38, 0.62, n2 * 0.5 + 0.5);
        vec3 col = voidSpace + band * galacticPlane * (0.35 + 0.65 * nebula) * (0.35 + 0.65 * dust);
        col += vec3(0.0100, 0.0060, 0.0036) * smoothstep(0.5, 0.95, n1 * 0.5 + 0.5) * galacticPlane;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    depthFunc: THREE.LessEqualDepth,
    fog: false
  });
}

/**
 * 8. Custom GLSL Shader cho GPU Ring-Buffer Volumetric Debris (Va chạm / Supernova / TDE / Collapse)
 */
export function createVolumetricDebrisMaterial(pixelRatio: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio }
    },
    vertexShader: /* glsl */ `
      attribute vec3 aOrigin;
      attribute vec3 aVelocity;
      attribute float aBirthTime;
      attribute float aLifeTime;
      attribute vec3 aColor;
      attribute float aSize;

      uniform float uTime;
      uniform float uPixelRatio;

      varying vec3 vColor;
      varying float vAlpha;
      varying float vAgeNorm;

      void main() {
        float age = uTime - aBirthTime;
        if (aLifeTime <= 0.0 || age < 0.0 || age >= aLifeTime) {
          vAlpha = 0.0;
          vAgeNorm = 1.0;
          vColor = vec3(0.0);
          gl_PointSize = 0.0;
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }

        float norm = clamp(age / aLifeTime, 0.0, 1.0);
        // Giảm tốc mượt theo lực cản giãn nở: x(t) = x0 + v * (1 - e^(-k t)) / k
        float drag = 0.72;
        float disp = (1.0 - exp(-drag * age)) / drag;
        vec3 worldPos = aOrigin + aVelocity * disp;

        vAgeNorm = norm;
        // aColor từ THREE.Color đã nằm ở không gian Linear-sRGB -> không pow(..., 2.2) lần 2!
        vec3 linearBase = max(aColor, vec3(0.0));
        vec3 hotFlash = vec3(1.85, 1.72, 1.45);
        vec3 coolEmber = linearBase * vec3(0.95, 0.32, 0.12);
        vec3 col = mix(hotFlash, linearBase * 1.35, smoothstep(0.0, 0.25, norm));
        col = mix(col, coolEmber, smoothstep(0.45, 0.95, norm));
        vColor = col;

        vAlpha = smoothstep(0.0, 0.06, norm) * pow(max(1.0 - norm, 1e-4), 1.45);

        vec4 mvPosition = modelViewMatrix * vec4(worldPos, 1.0);
        float dist = max(-mvPosition.z, 1.0);
        float sizeScale = mix(1.35, 0.35, norm);
        gl_PointSize = clamp(aSize * sizeScale * uPixelRatio * (310.0 / dist), 1.5 * uPixelRatio, 36.0 * uPixelRatio);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;
      varying float vAgeNorm;

      void main() {
        if (vAlpha <= 0.005) discard;
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d2 = dot(uv, uv);
        if (d2 > 0.25) discard;

        float core = exp(-d2 * 34.0);
        float glow = exp(-d2 * 8.5);
        vec3 col = vColor * (glow * 0.85 + core * (1.2 - vAgeNorm * 0.5)) * vAlpha;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
}

/**
 * 9. Custom GLSL Shader cho Sóng Xung Kích Giãn Nở (Supernova Shell / Blast Ring / Gravitational Wave)
 */
export function createShockwaveShellMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uProgress: { value: 0 },
      uColor: { value: new THREE.Color('#fb923c') },
      uTime: { value: 0 }
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalDir;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vLocalDir = normalize(position);
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uProgress;
      uniform vec3 uColor;
      uniform float uTime;

      varying vec3 vLocalDir;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      ${GLSL_SIMPLEX_NOISE_3D}

      void main() {
        float fade = pow(max(1.0 - uProgress, 1e-4), 2.0);
        if (fade <= 0.005) discard;

        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        // Chỉ thấy mép: nhìn như một vòng sáng mỏng nở ra, không phải quả bóng
        float rim = pow(max(1.0 - abs(dot(N, V)), 1e-4), 7.0);

        float turb = fbm2(vLocalDir * 2.6 + vec3(uTime * 0.6)) * 0.5 + 0.5;
        vec3 flashCol = mix(vec3(1.25, 1.18, 1.05), uColor, smoothstep(0.0, 0.5, uProgress));
        vec3 col = flashCol * rim * 0.42 * (0.6 + 0.6 * turb) * fade;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

/**
 * 10. Custom GLSL Shader cho Vành Đai Vùng Có Thể Sinh Sống (Goldilocks / Habitable Zone Overlay)
 */
export function createHabitableZoneMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uInnerHot: { value: 9.9 },
      uHzInner: { value: 14.0 },
      uHzOuter: { value: 23.0 },
      uFrostLine: { value: 30.2 },
      uTime: { value: 0 }
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalPos;

      void main() {
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uInnerHot;
      uniform float uHzInner;
      uniform float uHzOuter;
      uniform float uFrostLine;
      uniform float uTime;

      varying vec3 vLocalPos;

      void main() {
        float r = length(vLocalPos.xy);
        if (r < uInnerHot * 0.9 || r > uFrostLine * 1.15) discard;

        // Vùng nóng bên trong (đỏ cam nhẹ) -> Vùng nước lỏng (xanh ngọc) -> Đường băng Frost Line (xanh lam)
        float hotZone = smoothstep(uInnerHot * 0.9, uInnerHot, r) * (1.0 - smoothstep(uHzInner * 0.92, uHzInner, r));
        float liquidZone = smoothstep(uHzInner * 0.95, uHzInner * 1.04, r) * (1.0 - smoothstep(uHzOuter * 0.96, uHzOuter * 1.05, r));
        float frostArg = (r - uFrostLine) / max(uFrostLine * 0.035, 0.45);
        float frostBand = exp(-(frostArg * frostArg));

        // Vạch chia biên mượt của Vùng Sự Sống có anti-aliasing theo fwidth(r) chống nhấp nháy ở mọi khoảng cách
        float edgeW = max(0.22, fwidth(r) * 1.65);
        float innerArg = (r - uHzInner) / edgeW;
        float outerArg = (r - uHzOuter) / edgeW;
        float innerEdge = exp(-(innerArg * innerArg));
        float outerEdge = exp(-(outerArg * outerArg));
        float angle = atan(vLocalPos.y, vLocalPos.x);
        float dash = 0.65 + 0.35 * sin(angle * 36.0 - uTime * 0.5);

        vec3 hotCol = vec3(0.72, 0.16, 0.08) * hotZone * 0.24;
        vec3 hzCol = vec3(0.06, 0.58, 0.42) * liquidZone * 0.30;
        vec3 edgeCol = vec3(0.18, 0.95, 0.68) * (innerEdge + outerEdge) * dash * 0.65;
        vec3 frostCol = vec3(0.18, 0.52, 0.98) * frostBand * 0.42;

        vec3 col = hotCol + hzCol + edgeCol + frostCol;
        float alpha = clamp(hotZone * 0.22 + liquidZone * 0.28 + (innerEdge + outerEdge) * 0.55 + frostBand * 0.36, 0.0, 0.72);
        if (alpha < 0.008) discard;

        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

/**
 * 11. Custom GLSL Shader cho Vòng Cung Nhật Hoa Từ Trường GPU-Instanced (Coronal Magnetic Loops — v5.0)
 */
export function createCoronalLoopMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }
    },
    vertexShader: /* glsl */ `
      attribute vec3 aLoopColor;
      attribute float aLoopPhase;

      uniform float uTime;

      varying vec2 vUv;
      varying vec3 vColor;
      varying float vPhase;

      void main() {
        vUv = uv;
        vColor = aLoopColor;
        vPhase = aLoopPhase;

        vec3 pos = position;
        // Nhịp đập từ trường nhẹ dọc đỉnh vòng cung plasma (vUv.x ∈ [0, 1] dọc theo thân vòng)
        float arch = sin(uv.x * 3.1415926);
        float flutter = sin(uTime * 1.85 + aLoopPhase + uv.x * 6.2831) * 0.06 * arch;
        pos += normal * flutter;

        vec4 worldPos = modelMatrix * instanceMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;

      varying vec2 vUv;
      varying vec3 vColor;
      varying float vPhase;

      void main() {
        // Mờ mượt tại 2 chân vòng cung & rực plasma chảy theo đường sức từ
        float archFade = sin(clamp(vUv.x, 0.0, 1.0) * 3.1415926);
        float coreCross = sin(clamp(vUv.y, 0.0, 1.0) * 3.1415926);
        float flow = 0.58 + 0.42 * sin(vUv.x * 12.0 - uTime * 3.4 + vPhase);
        float flare = 0.72 + 0.28 * sin(uTime * 1.15 + vPhase * 1.7);

        float alpha = archFade * coreCross * flow * flare;
        if (alpha < 0.02) discard;

        gl_FragColor = vec4(vColor * vec3(1.2, 0.72, 0.5) * alpha * alpha * 0.55, 1.0);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

/**
 * 12. Custom GLSL Shader cho Vỏ Cầu Fresnel 3D (Hill Sphere & Roche Limit Sphere — v5.0)
 */
export function createSynodicShellMaterial(colorHex: string, opacity = 0.55): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uTime: { value: 0 }
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalDir;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vLocalDir = normalize(position);
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;

      varying vec3 vLocalDir;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndotv = abs(dot(N, V));
        float rim = pow(max(1.0 - ndotv, 1e-4), 2.4);

        // Đường xích đạo + 6 kinh tuyến mảnh định hướng không gian 3D
        float eqArg = vLocalDir.y / 0.028;
        float equator = exp(-(eqArg * eqArg));
        float az = atan(vLocalDir.z, vLocalDir.x);
        float meridian = smoothstep(0.96, 1.0, abs(cos(az * 3.0)));
        float pulse = 0.85 + 0.15 * sin(uTime * 2.2 - vLocalDir.y * 8.0);

        float alpha = clamp((rim * 0.78 + equator * 0.52 + meridian * 0.16) * uOpacity * pulse, 0.0, 0.85);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(uColor * (0.95 + equator * 0.45), alpha);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

/**
 * 13. Custom GLSL Shader cho Vành Đai Tiểu Hành Tinh & Băng 3D GPU-Instanced (Keplerian 0-CPU — v5.0)
 */
export function createAsteroidRingMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCenter: { value: new THREE.Vector3(0, 0, 0) },
      uStarPos: { value: new THREE.Vector3(0, 0, 0) },
      uStarColor: { value: new THREE.Color('#fde68a') },
      uOpacity: { value: 1.0 }
    },
    vertexShader: /* glsl */ `
      // aOrbitParams = vec4(semiMajorRadius, initialAngle, angularSpeed, verticalOffset)
      // aRockMeta    = vec4(scale, inclination, spinSpeed, colorMix)
      attribute vec4 aOrbitParams;
      attribute vec4 aRockMeta;

      uniform float uTime;
      uniform vec3 uCenter;

      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      varying float vColorMix;

      void main() {
        float r = aOrbitParams.x;
        float theta = aOrbitParams.y + uTime * aOrbitParams.z;
        float yOff = aOrbitParams.w + sin(theta * 2.0 + aOrbitParams.y) * aRockMeta.y;

        vec3 orbitPos = uCenter + vec3(cos(theta) * r, yOff, sin(theta) * r);

        // Tự xoay 3D quanh trục riêng từng tiểu hành tinh
        float spin = uTime * aRockMeta.z + aOrbitParams.y * 3.7;
        float cs = cos(spin);
        float sn = sin(spin);
        vec3 p = position * aRockMeta.x;
        vec3 rotP = vec3(p.x * cs - p.z * sn, p.y * cs - p.x * sn * 0.35, p.x * sn + p.z * cs);
        vec3 rotN = normalize(vec3(normal.x * cs - normal.z * sn, normal.y, normal.x * sn + normal.z * cs));

        vec3 worldPos = orbitPos + rotP;
        vWorldPos = worldPos;
        vWorldNormal = rotN;
        vColorMix = aRockMeta.w;

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uStarPos;
      uniform vec3 uStarColor;
      uniform float uOpacity;

      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      varying float vColorMix;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 toStar = uStarPos - vWorldPos;
        float dist = max(length(toStar), 0.1);
        vec3 L = toStar / dist;
        float ndotl = max(dot(N, L), 0.0);
        float atten = 1.0 / (1.0 + 0.00018 * dist * dist);

        // Đá xám ấm, có hòn sáng hòn tối
        vec3 rockCol = mix(vec3(0.30, 0.26, 0.23), vec3(0.52, 0.49, 0.46), vColorMix);
        vec3 lit = rockCol * (vec3(0.07) + mix(vec3(1.0), uStarColor, 0.35) * ndotl * 0.95 * atten);
        gl_FragColor = vec4(lit, uOpacity);
      }
    `,
    transparent: false,
    depthWrite: true
  });
}

/** Sao nền: cỡ tính theo điểm ảnh, giữa sáng rìa mờ. */
export function createStarfieldMaterial(pixelRatio = 1): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uPixelRatio: { value: pixelRatio } },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      attribute float aSize;
      uniform float uPixelRatio;
      varying vec3 vColor;

      void main() {
        vColor = color;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * 1.5 * uPixelRatio;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;

      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = exp(-r * r * 4.0) - 0.018;
        if (a <= 0.0) discard;
        gl_FragColor = vec4(vColor * a, 1.0);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false
  });
}
