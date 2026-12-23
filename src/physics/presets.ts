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
    /** Cảnh rộng ngang: trên màn hình dọc máy quay lùi ra bấy nhiêu lần. */
    portraitDistance?: number;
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
 * Vận tốc giữ được quỹ đạo gần tròn quanh hố đen khi bật thuyết tương đối.
 * Phóng bằng vận tốc Newton thì vật rơi thẳng vào hố đen. Hệ số 4.2 đo bằng cách thử r từ 10 đến 34 với M = 850.
 */
function relativisticCircularSpeed(
  G: number,
  centralMass: number,
  radius: number,
  bodyMass = 0,
  softening = 0.2
): number {
  const boost = Math.sqrt(1 + (4.2 * (centralMass / 850)) / radius);
  return circularSpeed(G, centralMass, radius, bodyMass, softening) * boost;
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

  // Sao đủ nhẹ để nhánh xoắn giữ dáng, không tự vón thành cục trước khi hai thiên hà gặp nhau.
  const starMass = 0.05;
  const innerRadius = 3.2;
  const radii: number[] = [];
  const isBulgeArr: boolean[] = [];

  for (let i = 0; i < starCount; i++) {
    const isBulge = i < Math.floor(starCount * 0.22);
    isBulgeArr.push(isBulge);
    if (isBulge) {
      const u = rand();
      radii.push(innerRadius + Math.pow(u, 1.8) * (diskRadius * 0.3));
    } else {
      const u = rand();
      radii.push(innerRadius * 1.5 + Math.pow(u, 0.95) * (diskRadius - innerRadius * 1.5));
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
      localY = (rand() + rand() - 1) * Math.max(1.6, 4.2 - r * 0.25);
      color = bulgePalette[Math.floor(rand() * bulgePalette.length)];
    } else {
      const armIndex = i % arms;
      const baseArmAngle = (armIndex / arms) * Math.PI * 2;
      const spiralTwist = Math.log(1 + r * 0.32) * 2.15 * spinDirection;
      // Hai phần ba bám nhánh xoắn (đặc ở giữa nhánh, loang ra mép), phần còn lại rải đều khắp đĩa
      const inArm = i % 3 !== 0;
      const scatter = inArm
        ? (rand() + rand() + rand() - 1.5) * 0.92
        : (rand() - 0.5) * Math.PI * 2;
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
      // Ít ngôi to, rất nhiều ngôi nhỏ
      radius: 0.16 + (isBulge ? 0.1 : 0.02) + Math.pow(rand(), 5) * 0.34,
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
    name: 'Hệ mặt trời thu nhỏ',
    tag: '6 vật',
    description:
      'Một ngôi sao, ba hành tinh, một mặt trăng bám theo Terra và ngôi sao chổi cứ đi rồi lại về.',
    defaultG: 1.0,
    bodies: () => {
      const G = 1.0;
      const M = 260;
      // Terra phải đủ nặng, nếu không ngôi sao giật mất mặt trăng và nó rơi xuống hành tinh
      const mTerra = 7;
      const vEarth = circularSpeed(G, M, 18, mTerra);
      const moonDistance = 1.42;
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
          mass: mTerra,
          radius: 0.85,
          color: '#38bdf8',
          position: { x: 18, y: 0, z: 0 },
          velocity: { x: 0, y: 0, z: vEarth }
        },
        {
          id: 'luna',
          name: 'Luna',
          mass: 0.06,
          radius: 0.24,
          color: '#cbd5e1',
          position: { x: 18 + moonDistance, y: 0.08, z: 0 },
          velocity: { x: 0, y: 0.05, z: vEarth + circularSpeed(G, mTerra, moonDistance, 0.06) }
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
    name: 'Hai mặt trời',
    tag: '4 vật',
    description: 'Hai ngôi sao nặng ngang nhau dìu nhau quanh một điểm trống. Trên các hành tinh ở đây, mỗi ngày có hai lần bình minh.',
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
    name: 'Vũ điệu số tám',
    tag: '3 vật',
    description:
      'Ba ngôi sao đuổi nhau trên cùng một đường hình số 8. Người ta chỉ tìm ra lời giải này vào năm 1993.',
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
    name: 'Chỗ đứng yên giữa trời',
    tag: '13 vật',
    description:
      'Có những điểm mà lực kéo của sao và hành tinh cân nhau. Đám tiểu hành tinh đậu ở đó, kính JWST cũng vậy.',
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
      // L2 không bền. Đặt nhỉnh ra ngoài một chút để kính trôi dần ra xa, thay vì rơi vào hành tinh
      const rL2 = R * (1 + gammaL2) * 1.004;
      const xBary = (mJove * R) / (M + mJove);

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
          name: 'Jove',
          mass: mJove,
          radius: 1.55,
          color: '#c084fc',
          position: { x: R, y: 0, z: 0 },
          velocity: { x: 0, y: 0, z: vJove }
        },
        {
          id: 'jwst-l2',
          name: 'Kính JWST',
          mass: 0.01,
          radius: 0.3,
          color: '#facc15',
          position: { x: rL2, y: 0.12, z: 0 },
          velocity: { x: 0, y: 0, z: omega * rL2 }
        }
      ];

      // Mỗi bên 5 tiểu hành tinh, giãn 0.12 rad: đủ xa để chúng đung đưa mà không chạm nhau trong vài phút
      for (const camp of [
        { label: 'L4-Greek', baseAngle: Math.PI / 3, color: '#34d399' },
        { label: 'L5-Trojan', baseAngle: -Math.PI / 3, color: '#f472b6' }
      ]) {
        for (let i = 0; i < 5; i++) {
          const ang = camp.baseAngle + (i - 2) * 0.12;
          const ri = R + (i % 2 === 0 ? 0.1 : -0.1);
          const x = Math.cos(ang) * ri;
          const z = Math.sin(ang) * ri;
          list.push({
            id: `${camp.label.toLowerCase()}_${i + 1}`,
            name: `${camp.label}-${i + 1}`,
            mass: 0.001,
            radius: 0.2,
            color: camp.color,
            position: { x, y: 0, z },
            // Quay quanh tâm khối chung chứ không phải quanh ngôi sao
            velocity: { x: -omega * z, y: 0, z: omega * (x - xBary) + omega * xBary }
          });
        }
      }

      return zeroCenterOfMomentum(list);
    }
  },
  {
    id: 'accretion-disk',
    name: 'Đá gom thành hành tinh',
    tag: '24 vật',
    description: 'Một đám đá quay quanh ngôi sao. Chúng va nhau, dính vào nhau và lớn dần lên.',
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
      const palette = ['#b8a48c', '#8f8a84', '#a8795a', '#c9bda8', '#7d8791', '#d6cfc2'];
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
    name: 'Gargantua',
    tag: '19 vật',
    description:
      'Hố đen nặng gấp 850 lần một ngôi sao nhỏ. Bay quá gần thì không còn đường quay lại.',
    defaultG: 1.0,
    defaultSoftening: 0.2,
    defaultCollisions: true,
    defaultTrails: true,
    defaultRelativity: true,
    recommendedSpeed: 1.0,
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
          position: { x: 13, y: 0.2, z: 0 },
          velocity: { x: 0, y: 0.1, z: relativisticCircularSpeed(G, M, 13, 1.2) }
        },
        {
          id: 'mann-ice',
          name: 'Mann Ice',
          mass: 2.1,
          radius: 1.05,
          color: '#bae6fd',
          position: { x: -23.5, y: -1.6, z: 4 },
          velocity: { x: 0.35, y: 0.25, z: -relativisticCircularSpeed(G, M, 23.8, 2.1) }
        },
        {
          id: 'pantagruel',
          name: 'Pantagruel',
          // Nặng hơn nữa thì ngôi sao này xô Miller vào hố đen
          mass: 6,
          radius: 1.75,
          color: '#93c5fd',
          isStar: true,
          position: { x: 0, y: 2.8, z: -34 },
          velocity: { x: relativisticCircularSpeed(G, M, 34, 6) * 0.98, y: -0.18, z: 0 }
        },
        {
          id: 'edmunds',
          name: 'Edmunds',
          mass: 2.6,
          radius: 1.1,
          color: '#fbbf24',
          position: { x: 45, y: -3.2, z: 8 },
          velocity: { x: -0.5, y: 0.35, z: relativisticCircularSpeed(G, M, 45.7, 2.6) }
        }
      ];

      const debrisColors = ['#fde047', '#fb923c', '#f97316', '#f43f5e', '#38bdf8'];
      // Mảnh vụn đi thành hai vòng cách đều, để chúng còn quay lâu chứ không rơi hết trong mười giây đầu
      for (let i = 0; i < 14; i++) {
        const outer = i % 2;
        const angle = (Math.floor(i / 2) / 7) * Math.PI * 2 + outer * 0.45;
        const r = outer ? 18.6 : 16;
        const mDebris = 0.01 + rand() * 0.01;
        const speed = relativisticCircularSpeed(G, M, r, mDebris);
        list.push({
          id: `accretion_${i + 1}`,
          name: `Plasma-${i + 1}`,
          mass: mDebris,
          radius: 0.18 + rand() * 0.12,
          color: debrisColors[i % debrisColors.length],
          position: {
            x: Math.cos(angle) * r,
            y: (rand() - 0.5) * 0.3,
            z: Math.sin(angle) * r
          },
          velocity: {
            x: -Math.sin(angle) * speed,
            y: (rand() - 0.5) * 0.08,
            z: Math.cos(angle) * speed
          }
        });
      }

      return zeroCenterOfMomentum(list);
    }
  },
  {
    id: 'tidal-disruption',
    name: 'Bị kéo thành sợi',
    tag: '5 vật',
    description:
      'Hai hành tinh lao sát hố đen. Phía gần bị kéo mạnh hơn phía xa, và chúng rách ra.',
    defaultG: 1.0,
    defaultSoftening: 0.2,
    defaultCollisions: true,
    defaultTrails: true,
    defaultRelativity: true,
    defaultTidalDisruption: true,
    recommendedSpeed: 1.0,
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
          name: 'Cryo',
          mass: 1.5,
          radius: 1.05,
          color: '#38bdf8',
          position: { x: 20, y: 0.6, z: -6 },
          velocity: { x: -2.2, y: -0.15, z: 7.05 }
        },
        {
          // Hành tinh dung nham thứ 2 lao vào cận điểm r_p ~ 8.4 (< d_Roche ~ 10.0) tạo đợt xé thủy triều thứ 2
          id: 'pyro-victim',
          name: 'Pyro',
          mass: 2.2,
          radius: 1.15,
          color: '#f43f5e',
          position: { x: -27, y: -1.1, z: 12 },
          velocity: { x: 1.5, y: 0.2, z: -5.55 }
        },
        {
          // Hành tinh vòng ngoài an toàn quan sát tiến động hoa thị GR 1PN
          id: 's2-star',
          name: 'S2',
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
    name: 'Hai hố đen nhập làm một',
    tag: '4 vật',
    description:
      'Hai hố đen xoáy lại gần nhau, mỗi vòng một nhanh, rồi nhập làm một. Trạm LIGO nghe được tiếng này lần đầu vào năm 2015.',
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
      // Đủ xa để xoắn 4 đến 5 vòng trong khoảng nửa phút, vòng sau nhanh hơn vòng trước.
      const sep = 20.5;
      const vRel = circularSpeed(G, m1, sep, m2, 0.22) * 1.1;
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
          mass: 1.2,
          radius: 1.25,
          color: '#fde047',
          isStar: true,
          position: { x: 0, y: 2.4, z: 58 },
          velocity: { x: -circularSpeed(G, mTot, 58, 1.2, 0.22) * 1.03, y: -0.06, z: 0 }
        },
        {
          id: 'ligo-beacon',
          name: 'LIGO-Probe',
          mass: 0.4,
          radius: 0.9,
          color: '#a855f7',
          position: { x: -72, y: -1.8, z: -12 },
          velocity: { x: 0.5, y: 0.08, z: -circularSpeed(G, mTot, 73, 0.4, 0.22) * 1.03 }
        }
      ]);
    }
  },
  {
    id: 'galaxy-collision',
    name: 'Hai thiên hà gặp nhau',
    tag: '1.600 ngôi sao',
    description:
      'Một nghìn sáu trăm ngôi sao lướt qua nhau. Gần như không ngôi nào chạm ngôi nào, nhưng cả hai thiên hà đều bị kéo biến dạng.',
    defaultG: 1.0,
    defaultSoftening: 0.95,
    defaultCollisions: false,
    defaultTrails: false,
    recommendedSpeed: 1.0,
    recommendedCamera: {
      position: { x: 0, y: 96, z: 112 },
      target: { x: 0, y: 0, z: 0 },
      portraitDistance: 1.75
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
        coreRadius: 0.95,
        diskRadius: 34,
        center: { x: -38, y: 4, z: -14 },
        bulkVelocity: { x: 1.25, y: -0.08, z: 0.52 },
        tiltX: 0.22,
        tiltZ: 0.16,
        spinDirection: 1,
        bulgePalette: ['#fef08a', '#fde68a', '#fed7aa', '#fffbeb'],
        armPalette: ['#9cc4ff', '#b7d3ff', '#cfe0ff', '#e6efff', '#ffd9c2'],
        rand,
        G,
        softening
      });

      const galaxyB = generateSpiralGalaxy({
        prefix: 'andro',
        coreName: 'Andromeda M31*',
        starCount: 699,
        coreMass: 420,
        coreRadius: 0.85,
        diskRadius: 28,
        center: { x: 40, y: -5, z: 16 },
        bulkVelocity: { x: -1.45, y: 0.1, z: -0.62 },
        tiltX: -0.56,
        tiltZ: 0.34,
        spinDirection: -1,
        bulgePalette: ['#ffcf9a', '#ffbf85', '#ffe0b8', '#fff0d9'],
        armPalette: ['#ffb98f', '#ffc9a6', '#f2a98f', '#ffe1cf', '#c9d6f5'],
        rand,
        G,
        softening
      });

      return zeroCenterOfMomentum([...galaxyA, ...galaxyB]);
    }
  }
];
