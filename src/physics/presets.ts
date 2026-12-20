import type { BodySeed, SymplecticScheme, Vec3 } from './nbody';

export interface CelestialPreset {
  id: string;
  name: string;
  tag: string;
  description: string;
  defaultG: number;
  defaultSoftening?: number;
  defaultCollisions?: boolean;
  defaultTrails?: boolean;
  defaultRelativity?: boolean;
  defaultGravitationalWaves?: boolean;
  defaultTidalDisruption?: boolean;
  recommendedScheme?: SymplecticScheme;
  recommendedSpeed?: number;
  recommendedCamera?: {
    position: Vec3;
    target?: Vec3;
  };
  bodies: () => BodySeed[];
}

/**
 * Tính vận tốc quỹ đạo tròn chính xác có xét khối lượng đôi (M + m) và lực Plummer làm mềm ε.
 */
function circularSpeed(
  G: number,
  centralMass: number,
  radius: number,
  bodyMass = 0,
  softening = 0.18
): number {
  const softSq = radius * radius + softening * softening;
  return Math.sqrt((G * (centralMass + bodyMass) * radius * radius) / Math.pow(softSq, 1.5));
}

/**
 * Triệt tiêu tổng động lượng của hệ (đưa vận tốc tâm khối về 0) để hệ không bị trôi lệch khung hình.
 */
function zeroCenterOfMomentum(seeds: BodySeed[]): BodySeed[] {
  let totalMass = 0;
  let px = 0;
  let py = 0;
  let pz = 0;
  for (const s of seeds) {
    totalMass += s.mass;
    px += s.mass * s.velocity.x;
    py += s.mass * s.velocity.y;
    pz += s.mass * s.velocity.z;
  }
  if (totalMass <= 0) return seeds;
  const vxDrift = px / totalMass;
  const vyDrift = py / totalMass;
  const vzDrift = pz / totalMass;
  for (const s of seeds) {
    s.velocity.x -= vxDrift;
    s.velocity.y -= vyDrift;
    s.velocity.z -= vzDrift;
  }
  return seeds;
}

/**
 * Bộ sinh số ngẫu nhiên xác định (Mulberry32) giúp các preset lớn (Thiên hà 1.600 sao)
 * tái lập hoàn toàn giống nhau mỗi lần chạy hoặc unit test.
 */
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rotatePoint(x: number, y: number, z: number, tiltX: number, tiltZ: number): Vec3 {
  const cosX = Math.cos(tiltX);
  const sinX = Math.sin(tiltX);
  const y1 = y * cosX - z * sinX;
  const z1 = y * sinX + z * cosX;

  const cosZ = Math.cos(tiltZ);
  const sinZ = Math.sin(tiltZ);
  const x2 = x * cosZ - y1 * sinZ;
  const y2 = x * sinZ + y1 * cosZ;
  return { x: x2, y: y2, z: z1 };
}

interface SpiralGalaxyParams {
  prefix: string;
  coreName: string;
  starCount: number;
  coreMass: number;
  coreRadius: number;
  diskRadius: number;
  center: Vec3;
  bulkVelocity: Vec3;
  tiltX: number;
  tiltZ: number;
  spinDirection: 1 | -1;
  bulgePalette: string[];
  armPalette: string[];
  rand: () => number;
  G: number;
  softening: number;
}

function generateSpiralGalaxy(params: SpiralGalaxyParams): BodySeed[] {
  const {
    prefix,
    coreName,
    starCount,
    coreMass,
    coreRadius,
    diskRadius,
    center,
    bulkVelocity,
    tiltX,
    tiltZ,
    spinDirection,
    bulgePalette,
    armPalette,
    rand,
    G,
    softening
  } = params;

  const seeds: BodySeed[] = [
    {
      id: `${prefix}_bh`,
      name: coreName,
      mass: coreMass,
      radius: coreRadius,
      color: bulgePalette[0],
      isBlackHole: true,
      position: { ...center },
      velocity: { ...bulkVelocity }
    }
  ];

  const starMass = 0.24;
  const radii: number[] = [];
  const isBulgeArr: boolean[] = [];

  for (let i = 0; i < starCount; i++) {
    const isBulge = i < Math.floor(starCount * 0.22);
    isBulgeArr.push(isBulge);
    if (isBulge) {
      const u = rand();
      radii.push(coreRadius * 1.9 + Math.pow(u, 1.45) * (diskRadius * 0.28));
    } else {
      const u = rand();
      radii.push(coreRadius * 2.4 + Math.pow(u, 0.85) * (diskRadius - coreRadius * 2.4));
    }
  }

  const order = radii.map((r, idx) => ({ r, idx })).sort((a, b) => a.r - b.r);
  const enclosedMass = new Float64Array(starCount);
  for (let k = 0; k < order.length; k++) {
    enclosedMass[order[k].idx] = coreMass + k * starMass;
  }

  const arms = 2;
  for (let i = 0; i < starCount; i++) {
    const r = radii[i];
    const isBulge = isBulgeArr[i];

    let angle: number;
    let localY: number;
    let color: string;

    if (isBulge) {
      angle = rand() * Math.PI * 2;
      localY = (rand() - 0.5) * (r * 0.42);
      color = bulgePalette[Math.floor(rand() * bulgePalette.length)];
    } else {
      const armIndex = i % arms;
      const baseArmAngle = (armIndex / arms) * Math.PI * 2;
      const spiralTwist = Math.log(1 + r * 0.32) * 2.15 * spinDirection;
      const scatter = (rand() - 0.5) * (0.48 + (r / diskRadius) * 0.55);
      angle = baseArmAngle + spiralTwist + scatter;
      const thickness = 0.65 + (1 - r / diskRadius) * 1.1;
      localY = (rand() - 0.5) * thickness;
      color = armPalette[Math.floor(rand() * armPalette.length)];
    }

    const localX = Math.cos(angle) * r;
    const localZ = Math.sin(angle) * r;

    // Công thức vận tốc quỹ đạo Plummer chính xác: sqrt(G M_enc r² / (r² + ε²)^(3/2))
    const softSq = r * r + softening * softening;
    const orbitalSpeed =
      Math.sqrt((G * enclosedMass[i] * r * r) / Math.pow(softSq, 1.5)) * (0.96 + rand() * 0.08);
    const localVx = -Math.sin(angle) * orbitalSpeed * spinDirection;
    const localVz = Math.cos(angle) * orbitalSpeed * spinDirection;
    // Bulge có phân tán vận tốc dọc lớn hơn giúp chống sụp phẳng tức thì
    const localVy = (rand() - 0.5) * (isBulge ? orbitalSpeed * 0.24 : 0.14);

    const rotPos = rotatePoint(localX, localY, localZ, tiltX, tiltZ);
    const rotVel = rotatePoint(localVx, localVy, localVz, tiltX, tiltZ);

    seeds.push({
      id: `${prefix}_s_${i + 1}`,
      name: `${prefix.toUpperCase()}-${i + 1}`,
      mass: starMass,
      radius: isBulge ? 0.34 + rand() * 0.14 : 0.28 + rand() * 0.16,
      color,
      isStar: true,
      position: {
        x: center.x + rotPos.x,
        y: center.y + rotPos.y,
        z: center.z + rotPos.z
      },
      velocity: {
        x: bulkVelocity.x + rotVel.x,
        y: bulkVelocity.y + rotVel.y,
        z: bulkVelocity.z + rotVel.z
      }
    });
  }

  return seeds;
}

export const CELESTIA_PRESETS: CelestialPreset[] = [
  {
    id: 'solar-mini',
    name: 'Hệ Mặt Trời Thu Nhỏ',
    tag: 'Ổn định',
    description:
      'Ngôi sao Helios cùng 3 hành tinh nghiêng nhẹ, 1 vệ tinh Luna (trong Hill Sphere) và 1 sao chổi Halley-X.',
    defaultG: 1.0,
    bodies: () => {
      const G = 1.0;
      const M = 260;
      const vEarth = circularSpeed(G, M, 18, 2.4);
      return zeroCenterOfMomentum([
        {
          id: 'sun',
          name: 'Helios',
          mass: M,
          radius: 2.6,
          color: '#fbbf24',
          isStar: true,
          position: { x: 0, y: 0, z: 0 },
          velocity: { x: 0, y: 0, z: 0 }
        },
        {
          id: 'mercury',
          name: 'Ares I',
          mass: 0.45,
          radius: 0.55,
          color: '#fb923c',
          position: { x: 9, y: 0.3, z: 0 },
          velocity: { x: 0, y: 0.2, z: circularSpeed(G, M, 9, 0.45) }
        },
        {
          id: 'terra',
          name: 'Terra',
          mass: 2.4,
          radius: 0.95,
          color: '#38bdf8',
          position: { x: 18, y: 0, z: 0 },
          velocity: { x: 0, y: 0, z: vEarth }
        },
        {
          id: 'luna',
          name: 'Luna',
          mass: 0.08,
          radius: 0.32,
          color: '#cbd5e1',
          position: { x: 19.45, y: 0.12, z: 0 },
          velocity: { x: 0, y: 0.08, z: vEarth + circularSpeed(G, 2.4, 1.45, 0.08) }
        },
        {
          id: 'jove',
          name: 'Aether Giant',
          mass: 11,
          radius: 1.65,
          color: '#c084fc',
          position: { x: -30, y: -1.4, z: 0 },
          velocity: { x: 0, y: 0.25, z: -circularSpeed(G, M, 30, 11) }
        },
        {
          id: 'comet',
          name: 'Halley-X',
          mass: 0.18,
          radius: 0.4,
          color: '#67e8f9',
          position: { x: 0, y: 5.5, z: -38 },
          velocity: { x: 2.05, y: -0.35, z: 0.4 }
        }
      ]);
    }
  },
  {
    id: 'binary-stars',
    name: 'Hệ Sao Đôi (Binary)',
    tag: 'Quỹ đạo phức',
    description: 'Hai ngôi sao quay quanh tâm khối chung cùng các hành tinh circumbinary.',
    defaultG: 1.0,
    bodies: () => {
      const M = 180;
      const d = 7;
      const vStar = Math.sqrt((1.0 * M) / (4 * d));
      const vOuter = circularSpeed(1.0, 2 * M, 32, 2.2);
      return zeroCenterOfMomentum([
        {
          id: 'star-a',
          name: 'Alpha',
          mass: M,
          radius: 2.1,
          color: '#f59e0b',
          isStar: true,
          position: { x: -d, y: 0, z: 0 },
          velocity: { x: 0, y: 0, z: vStar }
        },
        {
          id: 'star-b',
          name: 'Beta',
          mass: M,
          radius: 1.95,
          color: '#60a5fa',
          isStar: true,
          position: { x: d, y: 0, z: 0 },
          velocity: { x: 0, y: 0, z: -vStar }
        },
        {
          id: 'tatooine',
          name: 'Kepler-16b',
          mass: 2.2,
          radius: 0.95,
          color: '#34d399',
          position: { x: 32, y: 1.8, z: 0 },
          velocity: { x: 0, y: -0.2, z: vOuter }
        },
        {
          id: 'outer-ice',
          name: 'Cryo-9',
          mass: 1.4,
          radius: 0.8,
          color: '#a5b4fc',
          position: { x: 0, y: -2.5, z: -44 },
          velocity: { x: circularSpeed(1.0, 2 * M, 44, 1.4), y: 0.15, z: 0 }
        }
      ]);
    }
  },
  {
    id: 'figure-eight',
    name: 'Bài toán 3 Vật (Số 8)',
    tag: 'Yoshida 4',
    description:
      'Nghiệm tuần hoàn kinh điển Chenciner & Montgomery (2000): 3 sao rượt nhau hình số 8 (khuyên dùng Yoshida Bậc 4).',
    defaultG: 1.0,
    defaultSoftening: 0.004,
    recommendedScheme: 'yoshida4',
    bodies: () => {
      const scalePos = 12;
      const scaleVel = Math.sqrt(45 / scalePos);
      const vx = 0.466203685 * scaleVel;
      const vz = 0.43236573 * scaleVel;
      return [
        {
          id: 'tri-1',
          name: 'Trisolaris I',
          mass: 45,
          radius: 1.25,
          color: '#fb7185',
          isStar: true,
          position: { x: -0.97000436 * scalePos, y: 0, z: 0.24308753 * scalePos },
          velocity: { x: vx, y: 0, z: vz }
        },
        {
          id: 'tri-2',
          name: 'Trisolaris II',
          mass: 45,
          radius: 1.25,
          color: '#38bdf8',
          isStar: true,
          position: { x: 0.97000436 * scalePos, y: 0, z: -0.24308753 * scalePos },
          velocity: { x: vx, y: 0, z: vz }
        },
        {
          id: 'tri-3',
          name: 'Trisolaris III',
          mass: 45,
          radius: 1.25,
          color: '#facc15',
          isStar: true,
          position: { x: 0, y: 0, z: 0 },
          velocity: { x: -2 * vx, y: 0, z: -2 * vz }
        }
      ];
    }
  },
  {
    id: 'lagrange-trojans',
    name: 'Điểm Lagrange L4/L5',
    tag: 'Cơ học quỹ đạo',
    description:
      'Ngôi sao Solis, hành tinh khí Jove cùng 2 cụm tiểu hành tinh Trojan ổn định tại ±60° (L4/L5) và tàu JWST-X ở L2.',
    defaultG: 1.0,
    defaultSoftening: 0.08,
    defaultCollisions: true,
    defaultTrails: true,
    recommendedScheme: 'yoshida4',
    recommendedCamera: {
      position: { x: 0, y: 58, z: 36 },
      target: { x: 0, y: 0, z: 0 }
    },
    bodies: () => {
      const G = 1.0;
      const M = 360;
      const mJove = 5.2; // μ = 5.2 / 365.2 ≈ 0.0142 << 0.0385 (vùng ổn định tadpole Gascheau-Routh rất rộng!)
      const R = 26;
      const mu = mJove / (M + mJove);
      const omega = Math.sqrt((G * (M + mJove)) / (R * R * R));
      const vJove = omega * R;

      // Nghiệm chính xác bậc 3 điểm L2: γ_L2 = α + α²/3 - α³/9 với α = (μ/3)^(1/3)
      const alpha = Math.cbrt(mu / 3);
      const gammaL2 = alpha + (alpha * alpha) / 3 - (alpha * alpha * alpha) / 9;
      const rL2 = R * (1 + gammaL2);

      const list: BodySeed[] = [
        {
          id: 'solis',
          name: 'Solis',
          mass: M,
          radius: 2.7,
          color: '#fbbf24',
          isStar: true,
          position: { x: 0, y: 0, z: 0 },
          velocity: { x: 0, y: 0, z: 0 }
        },
        {
          id: 'jove-l',
          name: 'Jove (Khí)',
          mass: mJove,
          radius: 1.55,
          color: '#c084fc',
          position: { x: R, y: 0, z: 0 },
          velocity: { x: 0, y: 0, z: vJove }
        },
        {
          id: 'jwst-l2',
          name: 'JWST-X (L2)',
          mass: 0.01,
          radius: 0.3,
          color: '#facc15',
          position: { x: rL2, y: 0.12, z: 0 },
          velocity: { x: 0, y: 0, z: omega * rL2 }
        }
      ];

      // Rải đều 6 tiểu hành tinh mỗi cụm L4 (+60°) và L5 (-60°) với khoảng cách >= 2.2 (0 tự va chạm, bền vững nhiều vòng!)
      for (const camp of [
        { label: 'L4-Greek', baseAngle: Math.PI / 3, color: '#34d399' },
        { label: 'L5-Trojan', baseAngle: -Math.PI / 3, color: '#f472b6' }
      ]) {
        for (let i = 0; i < 6; i++) {
          const dAngle = (i - 2.5) * 0.095;
          const dR = ((i % 2 === 0 ? 1 : -1) * 0.45);
          const ang = camp.baseAngle + dAngle;
          const ri = R + dR;
          const vi = omega * ri;
          list.push({
            id: `${camp.label.toLowerCase()}_${i + 1}`,
            name: `${camp.label}-${i + 1}`,
            mass: 0.01,
            radius: 0.28,
            color: camp.color,
            position: {
              x: Math.cos(ang) * ri,
              y: ((i % 3) - 1) * 0.25,
              z: Math.sin(ang) * ri
            },
            velocity: {
              x: -Math.sin(ang) * vi,
              y: 0,
              z: Math.cos(ang) * vi
            }
          });
        }
      }

      return zeroCenterOfMomentum(list);
    }
  },
  {
    id: 'accretion-disk',
    name: 'Đĩa Bồi Tụ (Va chạm)',
    tag: '24 thiên thể',
    description: 'Đám mây tiểu hành tinh xoay quanh ngôi sao nặng, va chạm và gộp khối tạo hành tinh lớn.',
    defaultG: 1.0,
    bodies: () => {
      const G = 1.0;
      const M = 320;
      const list: BodySeed[] = [
        {
          id: 'core-star',
          name: 'Hyperion',
          mass: M,
          radius: 2.8,
          color: '#fde047',
          isStar: true,
          position: { x: 0, y: 0, z: 0 },
          velocity: { x: 0, y: 0, z: 0 }
        }
      ];
      const palette = ['#38bdf8', '#818cf8', '#f472b6', '#fb923c', '#34d399', '#e2e8f0'];
      for (let i = 0; i < 23; i++) {
        const angle = (i / 23) * Math.PI * 2 + (i % 3) * 0.14;
        const r = 10 + (i % 7) * 3.8 + i * 0.35;
        const mBody = 0.4 + (i % 4) * 0.45;
        const speed = circularSpeed(G, M, r, mBody) * (0.94 + (i % 5) * 0.03);
        const y = ((i % 5) - 2) * 0.55;
        list.push({
          id: `rock_${i + 1}`,
          name: `Proto-${i + 1}`,
          mass: mBody,
          radius: 0.42 + (i % 4) * 0.12,
          color: palette[i % palette.length],
          position: { x: Math.cos(angle) * r, y, z: Math.sin(angle) * r },
          velocity: { x: -Math.sin(angle) * speed, y: 0, z: Math.cos(angle) * speed }
        });
      }
      return zeroCenterOfMomentum(list);
    }
  },
  {
    id: 'black-hole-system',
    name: 'Hố Đen Gargantua',
    tag: 'GR 1PN • Jets',
    description:
      'Hố đen siêu nặng kèm tia tương đối tính 2 cực, thấu kính hấp dẫn, hiệu ứng tiến động GR 1PN và sao đồng hành.',
    defaultG: 1.0,
    defaultSoftening: 0.2,
    defaultCollisions: true,
    defaultTrails: true,
    defaultRelativity: true,
    recommendedSpeed: 0.9,
    recommendedCamera: {
      position: { x: 0, y: 20, z: 54 },
      target: { x: 0, y: 0, z: 0 }
    },
    bodies: () => {
      const G = 1.0;
      const M = 850;
      const rand = createSeededRandom(4242);
      const list: BodySeed[] = [
        {
          id: 'gargantua',
          name: 'Gargantua',
          mass: M,
          radius: 3.3,
          color: '#fb923c',
          isBlackHole: true,
          position: { x: 0, y: 0, z: 0 },
          velocity: { x: 0, y: 0, z: 0 }
        },
        {
          id: 'miller-world',
          name: 'Miller',
          mass: 1.2,
          radius: 0.82,
          color: '#38bdf8',
          position: { x: 14.5, y: 0.4, z: 0 },
          velocity: { x: 0, y: 0.2, z: circularSpeed(G, M, 14.5, 1.2, 0.2) * 0.94 }
        },
        {
          id: 'mann-ice',
          name: 'Mann Ice',
          mass: 2.1,
          radius: 1.05,
          color: '#bae6fd',
          position: { x: -23.5, y: -1.6, z: 4 },
          velocity: { x: 0.35, y: 0.25, z: -circularSpeed(G, M, 23.8, 2.1, 0.2) }
        },
        {
          id: 'pantagruel',
          name: 'Pantagruel (Sao)',
          mass: 48,
          radius: 1.75,
          color: '#93c5fd',
          isStar: true,
          position: { x: 0, y: 2.8, z: -34 },
          velocity: { x: circularSpeed(G, M, 34, 48, 0.2) * 0.96, y: -0.18, z: 0 }
        },
        {
          id: 'edmunds',
          name: 'Edmunds',
          mass: 2.6,
          radius: 1.1,
          color: '#fbbf24',
          position: { x: 45, y: -3.2, z: 8 },
          velocity: { x: -0.5, y: 0.35, z: circularSpeed(G, M, 45.7, 2.6, 0.2) * 0.98 }
        }
      ];

      const debrisColors = ['#fde047', '#fb923c', '#f97316', '#f43f5e', '#38bdf8'];
      for (let i = 0; i < 14; i++) {
        const angle = (i / 14) * Math.PI * 2 + rand() * 0.35;
        const r = 10.8 + rand() * 9.5;
        const mDebris = 0.15 + rand() * 0.25;
        const speed = circularSpeed(G, M, r, mDebris, 0.2) * (0.95 + rand() * 0.08);
        list.push({
          id: `accretion_${i + 1}`,
          name: `Plasma-${i + 1}`,
          mass: mDebris,
          radius: 0.3 + rand() * 0.16,
          color: debrisColors[i % debrisColors.length],
          position: {
            x: Math.cos(angle) * r,
            y: (rand() - 0.5) * 1.4,
            z: Math.sin(angle) * r
          },
          velocity: {
            x: -Math.sin(angle) * speed,
            y: (rand() - 0.5) * 0.15,
            z: Math.cos(angle) * speed
          }
        });
      }

      return zeroCenterOfMomentum(list);
    }
  },
  {
    id: 'tidal-disruption',
    name: 'Xé Toạc Thủy Triều (TDE)',
    tag: 'Roche • GR 1PN',
    description:
      'Hành tinh băng và ngôi sao trẻ lao sát Giới hạn Roche của Hố đen Sagittarius X, bị xé thành dải mảnh spaghettification.',
    defaultG: 1.0,
    defaultSoftening: 0.2,
    defaultCollisions: true,
    defaultTrails: true,
    defaultRelativity: true,
    defaultTidalDisruption: true,
    recommendedSpeed: 0.85,
    recommendedCamera: {
      position: { x: 6, y: 24, z: 42 },
      target: { x: 0, y: 0, z: 0 }
    },
    bodies: () => {
      const G = 1.0;
      const M = 960;
      return zeroCenterOfMomentum([
        {
          id: 'sgr-x',
          name: 'Sagittarius X*',
          mass: M,
          radius: 3.1,
          color: '#fb923c',
          isBlackHole: true,
          position: { x: 0, y: 0, z: 0 },
          velocity: { x: 0, y: 0, z: 0 }
        },
        {
          // Hành tinh băng bay lướt sát cận điểm r_p ~ 8.0 (ngay ngoài ISCO ~7.35, trong d_Roche ~10.4) -> kéo dải spaghettification ngoạn mục!
          id: 'cryo-victim',
          name: 'Cryo-7 (Sắp TDE)',
          mass: 1.5,
          radius: 1.05,
          color: '#38bdf8',
          position: { x: 20, y: 0.6, z: -6 },
          velocity: { x: -2.2, y: -0.15, z: 7.05 }
        },
        {
          // Hành tinh dung nham thứ 2 lao vào cận điểm r_p ~ 8.4 (< d_Roche ~ 10.0) tạo đợt xé thủy triều thứ 2
          id: 'pyro-victim',
          name: 'Pyro-4 (TDE)',
          mass: 2.2,
          radius: 1.15,
          color: '#f43f5e',
          position: { x: -27, y: -1.1, z: 12 },
          velocity: { x: 1.5, y: 0.2, z: -5.55 }
        },
        {
          // Hành tinh vòng ngoài an toàn quan sát tiến động hoa thị GR 1PN
          id: 's2-star',
          name: 'Sao S2 (GR)',
          mass: 16,
          radius: 1.35,
          color: '#93c5fd',
          isStar: true,
          position: { x: 0, y: 1.2, z: 22 },
          velocity: { x: -circularSpeed(G, M, 22, 16, 0.2) * 0.78, y: -0.12, z: 0 }
        },
        {
          id: 'outer-guardian',
          name: 'Sentinel-9',
          mass: 3.5,
          radius: 1.1,
          color: '#c084fc',
          position: { x: -36, y: 2.0, z: -18 },
          velocity: { x: 2.1, y: -0.15, z: -4.2 }
        }
      ]);
    }
  },
  {
    id: 'binary-black-hole-merger',
    name: 'Sáp Nhập Hố Đen Đôi (LIGO)',
    tag: '2.5PN • Sóng GW',
    description:
      'Hai Hố đen xoắn ốc lao vào nhau do phát bức xạ sóng hấp dẫn 2.5PN, tạo tín hiệu chirp LIGO và gợn sóng không-thời gian 3D.',
    defaultG: 1.0,
    defaultSoftening: 0.22,
    defaultCollisions: true,
    defaultTrails: true,
    defaultRelativity: true,
    defaultGravitationalWaves: true,
    recommendedScheme: 'yoshida4',
    recommendedSpeed: 1.0,
    recommendedCamera: {
      position: { x: 0, y: 34, z: 54 },
      target: { x: 0, y: 0, z: 0 }
    },
    bodies: () => {
      const G = 1.0;
      const m1 = 420;
      const m2 = 340;
      const mTot = m1 + m2;
      const sep = 16.5;
      const vRel = circularSpeed(G, m1, sep, m2, 0.22) * 1.04;
      const f1 = m2 / mTot;
      const f2 = m1 / mTot;

      return zeroCenterOfMomentum([
        {
          id: 'gw-alpha',
          name: 'GW-Alpha*',
          mass: m1,
          radius: 2.25,
          color: '#fb923c',
          isBlackHole: true,
          position: { x: -sep * f1, y: 0, z: 0 },
          velocity: { x: 0, y: 0, z: -vRel * f1 }
        },
        {
          id: 'gw-beta',
          name: 'GW-Beta*',
          mass: m2,
          radius: 2.0,
          color: '#38bdf8',
          isBlackHole: true,
          position: { x: sep * f2, y: 0, z: 0 },
          velocity: { x: 0, y: 0, z: vRel * f2 }
        },
        {
          id: 'ligo-vela',
          name: 'Vela (Quan sát)',
          mass: 12,
          radius: 1.25,
          color: '#fde047',
          isStar: true,
          position: { x: 0, y: 2.4, z: 38 },
          velocity: { x: -circularSpeed(G, mTot, 38, 12, 0.22), y: -0.06, z: 0 }
        },
        {
          id: 'ligo-beacon',
          name: 'LIGO-Probe',
          mass: 1.8,
          radius: 0.9,
          color: '#a855f7',
          position: { x: -50, y: -1.8, z: -12 },
          velocity: { x: 0.9, y: 0.08, z: -circularSpeed(G, mTot, 51.4, 1.8, 0.22) * 0.98 }
        }
      ]);
    }
  },
  {
    id: 'galaxy-collision',
    name: 'Va Chạm 2 Thiên Hà',
    tag: '1.600 sao • BH',
    description:
      'Hai thiên hà xoắn ốc (1.600 sao + 2 hố đen tâm) tương tác thủy triều bằng Barnes-Hut Octree trong Web Worker.',
    defaultG: 1.0,
    defaultSoftening: 0.95,
    defaultCollisions: false,
    defaultTrails: false,
    recommendedSpeed: 1.2,
    recommendedCamera: {
      position: { x: 0, y: 88, z: 142 },
      target: { x: 0, y: 0, z: 0 }
    },
    bodies: () => {
      const G = 1.0;
      const softening = 0.95;
      const rand = createSeededRandom(20260401);

      const galaxyA = generateSpiralGalaxy({
        prefix: 'milky',
        coreName: 'Sagittarius A*',
        starCount: 899,
        coreMass: 520,
        coreRadius: 2.5,
        diskRadius: 34,
        center: { x: -38, y: 4, z: -14 },
        bulkVelocity: { x: 1.25, y: -0.08, z: 0.52 },
        tiltX: 0.22,
        tiltZ: 0.16,
        spinDirection: 1,
        bulgePalette: ['#fef08a', '#fde68a', '#fed7aa', '#fffbeb'],
        armPalette: ['#38bdf8', '#60a5fa', '#818cf8', '#bae6fd', '#7dd3fc'],
        rand,
        G,
        softening
      });

      const galaxyB = generateSpiralGalaxy({
        prefix: 'andro',
        coreName: 'Andromeda M31*',
        starCount: 699,
        coreMass: 420,
        coreRadius: 2.25,
        diskRadius: 28,
        center: { x: 40, y: -5, z: 16 },
        bulkVelocity: { x: -1.45, y: 0.1, z: -0.62 },
        tiltX: -0.56,
        tiltZ: 0.34,
        spinDirection: -1,
        bulgePalette: ['#fed7aa', '#fde047', '#fbcfe8', '#fef3c7'],
        armPalette: ['#f472b6', '#c084fc', '#fb7185', '#a78bfa', '#67e8f9'],
        rand,
        G,
        softening
      });

      return zeroCenterOfMomentum([...galaxyA, ...galaxyB]);
    }
  }
];
