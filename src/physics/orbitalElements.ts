/**
 * Phân tích tham số quỹ đạo Keplerian tức thời (Osculating Orbital Elements)
 * & Vùng Có Thể Sinh Sống (Habitable / Goldilocks Zone) cho Celestia Lab v4.0.
 */

import type { Vec3 } from './nbody';
import type { EngineSnapshot } from './simulationEngine';

export type KeplerOrbitType = 'circular' | 'elliptic' | 'parabolic' | 'hyperbolic';

export interface OrbitalElements {
  bodyId: string;
  primaryId: string;
  primaryName: string;
  primaryMass: number;
  primaryPosition: Vec3;
  distance: number;
  relativeSpeed: number;
  escapeVelocity: number;
  semiMajorAxis: number; // âm với quỹ đạo hyperbolic
  eccentricity: number;
  inclinationDeg: number; // 0..180° so với pháp tuyến chuẩn prograde (-Y trong Three.js XZ)
  isRetrograde: boolean;
  orbitalPeriod: number | null; // null nếu không đóng
  periapsisDist: number;
  apoapsisDist: number | null; // null nếu không đóng
  hillRadius: number | null;
  specificEnergy: number;
  orbitType: KeplerOrbitType;
  periapsisPos: Vec3;
  apoapsisPos: Vec3 | null;
  orbitCurve: Vec3[]; // đường quỹ đạo osculating 3D quanh thiên thể mẹ
}

export interface LagrangePoint3D {
  id: 'L1' | 'L2' | 'L3' | 'L4' | 'L5';
  position: Vec3;
  stable: boolean;
}

export interface SynodicSystemProfile {
  primaryId: string;
  primaryName: string;
  primaryMass: number;
  primaryRadius: number;
  primaryPos: Vec3;
  secondaryId: string;
  secondaryName: string;
  secondaryMass: number;
  secondaryRadius: number;
  secondaryPos: Vec3;
  barycenter: Vec3;
  separation: number;
  massRatioMu: number;
  angularVelocity: Vec3; // ω = (r × v) / r² dùng cho Co-Rotating Camera
  angularSpeed: number;
  hillRadius: number;
  rocheRadius: number;
  lagrangePoints: LagrangePoint3D[];
}

export interface HabitableZoneProfile {
  starId: string;
  starName: string;
  starMass: number;
  center: Vec3;
  innerHot: number;
  hzInner: number;
  hzOptimal: number;
  hzOuter: number;
  frostLine: number;
}

/**
 * Tính Vùng Có Thể Sinh Sống (Goldilocks Zone) quanh ngôi sao chủ.
 * Hiệu chuẩn để Helios (M = 260) có r_optimal = 18.0 (khớp vị trí Terra) và Frost Line ~ 30.2 (Aether Giant).
 */
export function computeHabitableZone(
  starId: string,
  starName: string,
  starMass: number,
  center: Vec3
): HabitableZoneProfile {
  const safeMass = Math.max(10, starMass);
  const lumRel = Math.pow(safeMass / 260, 1.65);
  const hzOptimal = Math.max(4.5, Math.min(90, 18.0 * Math.sqrt(lumRel)));
  return {
    starId,
    starName,
    starMass: safeMass,
    center: { ...center },
    innerHot: hzOptimal * 0.55,
    hzInner: hzOptimal * 0.78,
    hzOptimal,
    hzOuter: hzOptimal * 1.28,
    frostLine: hzOptimal * 1.68
  };
}

/**
 * Tìm thiên thể mẹ chi phối theo gia tốc hấp dẫn thực tế M / (r² + ε²)
 * và tính bộ tham số Keplerian tức thời (vector Laplace-Runge-Lenz + h = r × v).
 */
export function computeOrbitalElements(
  bodyIndex: number,
  snapshot: EngineSnapshot,
  G: number,
  softening: number
): OrbitalElements | null {
  const n = snapshot.count;
  if (bodyIndex < 0 || bodyIndex >= n || n < 2) return null;

  const bi3 = bodyIndex * 3;
  const bx = snapshot.positions[bi3];
  const by = snapshot.positions[bi3 + 1];
  const bz = snapshot.positions[bi3 + 2];
  const bvx = snapshot.velocities[bi3];
  const bvy = snapshot.velocities[bi3 + 1];
  const bvz = snapshot.velocities[bi3 + 2];
  const bm = snapshot.masses[bodyIndex];
  const eps2 = softening * softening;

  // Tìm thiên thể hút chi phối nhất (ưu tiên thiên thể nặng hơn, fallback theo lực hút mạnh nhất)
  let primaryIdx = -1;
  let bestAccelHeavier = -1;
  let bestAccelAny = -1;
  let fallbackIdx = -1;

  for (let i = 0; i < n; i++) {
    if (i === bodyIndex) continue;
    const i3 = i * 3;
    const dx = snapshot.positions[i3] - bx;
    const dy = snapshot.positions[i3 + 1] - by;
    const dz = snapshot.positions[i3 + 2] - bz;
    const distSq = dx * dx + dy * dy + dz * dz + eps2;
    const mOther = snapshot.masses[i];
    const accel = mOther / distSq;

    if (accel > bestAccelAny) {
      bestAccelAny = accel;
      fallbackIdx = i;
    }
    if (mOther >= bm * 1.05 && accel > bestAccelHeavier) {
      bestAccelHeavier = accel;
      primaryIdx = i;
    }
  }

  if (primaryIdx === -1) primaryIdx = fallbackIdx;
  if (primaryIdx === -1) return null;

  const pi3 = primaryIdx * 3;
  const px = snapshot.positions[pi3];
  const py = snapshot.positions[pi3 + 1];
  const pz = snapshot.positions[pi3 + 2];
  const pvx = snapshot.velocities[pi3];
  const pvy = snapshot.velocities[pi3 + 1];
  const pvz = snapshot.velocities[pi3 + 2];
  const pm = snapshot.masses[primaryIdx];

  const rx = bx - px;
  const ry = by - py;
  const rz = bz - pz;
  const r = Math.hypot(rx, ry, rz);
  if (r < 1e-5) return null;

  const vx = bvx - pvx;
  const vy = bvy - pvy;
  const vz = bvz - pvz;
  const vSq = vx * vx + vy * vy + vz * vz;
  const v = Math.sqrt(vSq);

  const mu = G * (pm + bm);
  if (mu <= 1e-9) return null;

  // Mô-men động lượng riêng h = r × v
  const hx = ry * vz - rz * vy;
  const hy = rz * vx - rx * vz;
  const hz = rx * vy - ry * vx;
  const hSq = hx * hx + hy * hy + hz * hz;
  const h = Math.sqrt(hSq);

  // Dùng r chính xác (không softening) để giữ trọn đồng nhất thức Kepler e² = 1 + 2Eh²/μ² và r_p = a(1-e)
  const specificEnergy = 0.5 * vSq - mu / r;
  const escapeVelocity = Math.sqrt(Math.max(0, (2 * mu) / r));

  // Vector độ lệch tâm Laplace-Runge-Lenz: e = (v × h)/μ - r̂
  const vxhX = vy * hz - vz * hy;
  const vxhY = vz * hx - vx * hz;
  const vxhZ = vx * hy - vy * hx;
  const ex = vxhX / mu - rx / r;
  const ey = vxhY / mu - ry / r;
  const ez = vxhZ / mu - rz / r;
  const e = Math.hypot(ex, ey, ez);

  let inclinationDeg = 0;
  if (h > 1e-7) {
    // Trong hệ tọa độ Three.js tay phải, quỹ đạo thuận chiều trên XZ (x=r, vz>0) có hy < 0 -> chuẩn prograde là -Y
    const cosInc = Math.max(-1, Math.min(1, -hy / h));
    inclinationDeg = (Math.acos(cosInc) * 180) / Math.PI;
  }
  const isRetrograde = inclinationDeg > 90;

  // Phân loại chính xác theo năng lượng E (tránh gán nhầm thoát ly xuyên tâm h=0, E>0 thành parabolic)
  const parabolicTol = Math.max(1e-5, (mu / r) * 1e-4);
  let orbitType: KeplerOrbitType;
  if (specificEnergy < -parabolicTol) {
    orbitType = e < 0.05 && h > 1e-4 ? 'circular' : 'elliptic';
  } else if (Math.abs(specificEnergy) <= parabolicTol) {
    orbitType = 'parabolic';
  } else {
    orbitType = 'hyperbolic';
  }

  const semiMajorAxis =
    Math.abs(specificEnergy) > 1e-8 ? -mu / (2 * specificEnergy) : Infinity;
  const pSemiLatus = hSq / mu;
  const periapsisDist = e > 1e-6 ? pSemiLatus / (1 + e) : r;
  const isClosed =
    specificEnergy < -parabolicTol &&
    e < 0.9995 &&
    h > 1e-5 &&
    semiMajorAxis > 0 &&
    Number.isFinite(semiMajorAxis);
  const apoapsisDist = isClosed ? semiMajorAxis * (1 + e) : null;
  const orbitalPeriod = isClosed ? 2 * Math.PI * Math.sqrt((semiMajorAxis ** 3) / mu) : null;
  const hillRadius =
    isClosed && pm > bm * 1.5 && periapsisDist > 0
      ? periapsisDist * Math.cbrt(bm / (3 * (pm + bm)))
      : null;

  // Hệ cơ sở trực chuẩn (P̂ hướng cận điểm, Ŵ pháp tuyến quỹ đạo, Q̂ = Ŵ × P̂)
  let pxHat: number;
  let pyHat: number;
  let pzHat: number;
  if (e > 1e-4) {
    pxHat = ex / e;
    pyHat = ey / e;
    pzHat = ez / e;
  } else {
    pxHat = rx / r;
    pyHat = ry / r;
    pzHat = rz / r;
  }

  let wxHat = 0;
  let wyHat = 1;
  let wzHat = 0;
  if (h > 1e-6) {
    wxHat = hx / h;
    wyHat = hy / h;
    wzHat = hz / h;
  }

  // Q̂ = Ŵ × P̂
  const qxHat = wyHat * pzHat - wzHat * pyHat;
  const qyHat = wzHat * pxHat - wxHat * pzHat;
  const qzHat = wxHat * pyHat - wyHat * pxHat;

  const periapsisPos: Vec3 = {
    x: px + pxHat * periapsisDist,
    y: py + pyHat * periapsisDist,
    z: pz + pzHat * periapsisDist
  };

  const apoapsisPos: Vec3 | null =
    apoapsisDist !== null
      ? {
          x: px - pxHat * apoapsisDist,
          y: py - pyHat * apoapsisDist,
          z: pz - pzHat * apoapsisDist
        }
      : null;

  // Dựng 64 điểm đường ellipse osculating 3D (chỉ dựng với quỹ đạo đóng hợp lý)
  const orbitCurve: Vec3[] = [];
  if (isClosed && semiMajorAxis < 400 && h > 1e-5) {
    const segs = 64;
    const bSemiMinor = semiMajorAxis * Math.sqrt(Math.max(0.0001, 1 - e * e));
    const cxOff = -semiMajorAxis * e;
    for (let k = 0; k <= segs; k++) {
      const E = (k / segs) * Math.PI * 2;
      const localP = semiMajorAxis * Math.cos(E) + cxOff;
      const localQ = bSemiMinor * Math.sin(E);
      orbitCurve.push({
        x: px + pxHat * localP + qxHat * localQ,
        y: py + pyHat * localP + qyHat * localQ,
        z: pz + pzHat * localP + qzHat * localQ
      });
    }
  }

  const bodyMeta = snapshot.meta[bodyIndex];
  const primaryMeta = snapshot.meta[primaryIdx];

  return {
    bodyId: bodyMeta?.id ?? `b_${bodyIndex}`,
    primaryId: primaryMeta?.id ?? `b_${primaryIdx}`,
    primaryName: primaryMeta?.name ?? `Body ${primaryIdx + 1}`,
    primaryMass: pm,
    primaryPosition: { x: px, y: py, z: pz },
    distance: r,
    relativeSpeed: v,
    escapeVelocity,
    semiMajorAxis,
    eccentricity: e,
    inclinationDeg,
    isRetrograde,
    orbitalPeriod,
    periapsisDist,
    apoapsisDist,
    hillRadius,
    specificEnergy,
    orbitType,
    periapsisPos,
    apoapsisPos,
    orbitCurve
  };
}

/**
 * Giải phương trình bậc 5 Euler cho các điểm Lagrange thẳng hàng L1, L2, L3 bằng Newton-Raphson.
 * Hệ tọa độ không thứ nguyên: M1 đặt tại -mu, M2 đặt tại 1 - mu (với mu = M2 / (M1 + M2)).
 */
function solveCollinearLagrange(mu: number, initialGuess: number, minBound: number, maxBound: number): number {
  const oneMinusMu = 1 - mu;
  let x = initialGuess;
  for (let iter = 0; iter < 16; iter++) {
    const d1 = x + mu;
    const d2 = x - oneMinusMu;
    const s1 = d1 >= 0 ? 1 : -1;
    const s2 = d2 >= 0 ? 1 : -1;
    const absD1 = Math.max(1e-7, Math.abs(d1));
    const absD2 = Math.max(1e-7, Math.abs(d2));

    const f = x - (s1 * oneMinusMu) / (absD1 * absD1) - (s2 * mu) / (absD2 * absD2);
    const df = 1 + (2 * oneMinusMu) / (absD1 * absD1 * absD1) + (2 * mu) / (absD2 * absD2 * absD2);
    if (Math.abs(df) < 1e-12) break;
    const step = f / df;
    x = Math.max(minBound, Math.min(maxBound, x - step));
    if (Math.abs(step) < 1e-10) break;
  }
  return x;
}

/**
 * Tính hệ quy chiếu Đồng Quay (Co-Rotating Synodic Frame), 5 điểm Lagrange L1–L5 chính xác,
 * Hill Sphere quanh thiên thể thứ cấp và Roche Limit Sphere quanh thiên thể chính.
 */
export function computeSynodicSystem(
  snapshot: EngineSnapshot,
  selectedBodyIndex = -1,
  rocheScaleFactor = 1.15
): SynodicSystemProfile | null {
  const n = snapshot.count;
  if (n < 2) return null;

  // Tìm thiên thể nặng nhất (hoặc cặp phù hợp với thiên thể đang chọn)
  let heaviestIdx = 0;
  let secondHeaviestIdx = -1;
  for (let i = 1; i < n; i++) {
    if (snapshot.masses[i] > snapshot.masses[heaviestIdx]) {
      secondHeaviestIdx = heaviestIdx;
      heaviestIdx = i;
    } else if (secondHeaviestIdx === -1 || snapshot.masses[i] > snapshot.masses[secondHeaviestIdx]) {
      secondHeaviestIdx = i;
    }
  }
  if (secondHeaviestIdx === -1) return null;

  let primaryIdx = heaviestIdx;
  let secondaryIdx = secondHeaviestIdx;

  // Nếu người dùng đang chọn một hành tinh/vệ tinh/vật phụ đáng kể, dựng hệ L1-L5 & Hill Sphere theo cặp (primary của nó, nó)
  if (selectedBodyIndex >= 0 && selectedBodyIndex < n && selectedBodyIndex !== heaviestIdx) {
    const selMass = snapshot.masses[selectedBodyIndex];
    const sel3 = selectedBodyIndex * 3;
    let bestParent = -1;
    let bestAccel = -1;
    for (let i = 0; i < n; i++) {
      if (i === selectedBodyIndex) continue;
      if (snapshot.masses[i] < selMass * 1.05) continue;
      const i3 = i * 3;
      const dx = snapshot.positions[i3] - snapshot.positions[sel3];
      const dy = snapshot.positions[i3 + 1] - snapshot.positions[sel3 + 1];
      const dz = snapshot.positions[i3 + 2] - snapshot.positions[sel3 + 2];
      const accel = snapshot.masses[i] / (dx * dx + dy * dy + dz * dz + 0.04);
      if (accel > bestAccel) {
        bestAccel = accel;
        bestParent = i;
      }
    }
    if (bestParent !== -1 && selMass >= 0.05) {
      primaryIdx = bestParent;
      secondaryIdx = selectedBodyIndex;
    }
  }

  // Đảm bảo M1 >= M2
  if (snapshot.masses[secondaryIdx] > snapshot.masses[primaryIdx]) {
    const tmp = primaryIdx;
    primaryIdx = secondaryIdx;
    secondaryIdx = tmp;
  }

  const p3 = primaryIdx * 3;
  const s3 = secondaryIdx * 3;
  const m1 = snapshot.masses[primaryIdx];
  const m2 = snapshot.masses[secondaryIdx];
  const totalM = m1 + m2;
  if (totalM <= 1e-8 || m2 <= 1e-8) return null;

  const p1: Vec3 = {
    x: snapshot.positions[p3],
    y: snapshot.positions[p3 + 1],
    z: snapshot.positions[p3 + 2]
  };
  const p2: Vec3 = {
    x: snapshot.positions[s3],
    y: snapshot.positions[s3 + 1],
    z: snapshot.positions[s3 + 2]
  };

  const rx = p2.x - p1.x;
  const ry = p2.y - p1.y;
  const rz = p2.z - p1.z;
  const separation = Math.hypot(rx, ry, rz);
  if (separation < 1e-4) return null;

  const vx = snapshot.velocities[s3] - snapshot.velocities[p3];
  const vy = snapshot.velocities[s3 + 1] - snapshot.velocities[p3 + 1];
  const vz = snapshot.velocities[s3 + 2] - snapshot.velocities[p3 + 2];

  // Barycenter của cặp (M1, M2)
  const mu = Math.min(0.5, Math.max(1e-6, m2 / totalM));
  const barycenter: Vec3 = {
    x: p1.x + rx * mu,
    y: p1.y + ry * mu,
    z: p1.z + rz * mu
  };

  // Trục đơn vị e1 dọc M1 -> M2
  const e1x = rx / separation;
  const e1y = ry / separation;
  const e1z = rz / separation;

  // Vận tốc góc tức thời ω = (r × v) / r²
  const hx = ry * vz - rz * vy;
  const hy = rz * vx - rx * vz;
  const hz = rx * vy - ry * vx;
  const hLen = Math.hypot(hx, hy, hz);
  const invR2 = 1 / (separation * separation);
  const angularVelocity: Vec3 = {
    x: hx * invR2,
    y: hy * invR2,
    z: hz * invR2
  };
  const angularSpeed = hLen * invR2;

  // Pháp tuyến mặt phẳng quỹ đạo e3 (fallback -Y nếu v song song r)
  let e3x = 0;
  let e3y = -1;
  let e3z = 0;
  if (hLen > 1e-6) {
    e3x = hx / hLen;
    e3y = hy / hLen;
    e3z = hz / hLen;
  }

  // e2 = e3 × e1 (hướng chuyển động dẫn trước của M2 -> L4 nằm tại +e2, L5 tại -e2)
  const e2x = e3y * e1z - e3z * e1y;
  const e2y = e3z * e1x - e3x * e1z;
  const e2z = e3x * e1y - e3y * e1x;

  const hillFrac = Math.cbrt(mu / 3);
  const oneMinusMu = 1 - mu;

  const xiL1 = solveCollinearLagrange(
    mu,
    Math.max(-mu + 0.02, oneMinusMu - hillFrac),
    -mu + 1e-4,
    oneMinusMu - 1e-4
  );
  const xiL2 = solveCollinearLagrange(mu, oneMinusMu + hillFrac, oneMinusMu + 1e-4, 2.5);
  const xiL3 = solveCollinearLagrange(mu, -1 - (5 / 12) * mu, -2.5, -mu - 1e-4);

  const toWorld = (xi: number, eta: number): Vec3 => ({
    x: barycenter.x + (e1x * xi + e2x * eta) * separation,
    y: barycenter.y + (e1y * xi + e2y * eta) * separation,
    z: barycenter.z + (e1z * xi + e2z * eta) * separation
  });

  const triStable = mu < 0.0385208965; // Giới hạn ổn định Gascheau-Routh
  const sqrt3Half = Math.sqrt(3) * 0.5;
  const lagrangePoints: LagrangePoint3D[] = [
    { id: 'L1', position: toWorld(xiL1, 0), stable: false },
    { id: 'L2', position: toWorld(xiL2, 0), stable: false },
    { id: 'L3', position: toWorld(xiL3, 0), stable: false },
    { id: 'L4', position: toWorld(0.5 - mu, sqrt3Half), stable: triStable },
    { id: 'L5', position: toWorld(0.5 - mu, -sqrt3Half), stable: triStable }
  ];

  const hillRadius = separation * hillFrac;
  const secRadius = Math.max(0.25, snapshot.radii[secondaryIdx] ?? 1.0);
  const rocheRadius = Math.min(
    18,
    Math.max(
      snapshot.radii[primaryIdx] * 1.4,
      rocheScaleFactor * secRadius * Math.cbrt(m1 / Math.max(m2, 0.1))
    )
  );

  return {
    primaryId: snapshot.meta[primaryIdx]?.id ?? `b_${primaryIdx}`,
    primaryName: snapshot.meta[primaryIdx]?.name ?? `Body ${primaryIdx + 1}`,
    primaryMass: m1,
    primaryRadius: snapshot.radii[primaryIdx] ?? 1.5,
    primaryPos: p1,
    secondaryId: snapshot.meta[secondaryIdx]?.id ?? `b_${secondaryIdx}`,
    secondaryName: snapshot.meta[secondaryIdx]?.name ?? `Body ${secondaryIdx + 1}`,
    secondaryMass: m2,
    secondaryRadius: secRadius,
    secondaryPos: p2,
    barycenter,
    separation,
    massRatioMu: mu,
    angularVelocity,
    angularSpeed,
    hillRadius,
    rocheRadius,
    lagrangePoints
  };
}
