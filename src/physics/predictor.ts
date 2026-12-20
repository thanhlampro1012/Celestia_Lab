/**
 * Mô phỏng ảo 80 bước phía trước để vẽ đường dự đoán quỹ đạo (Predicted Orbit Preview & Maneuver Burn Preview).
 * Nâng cấp v5.0:
 * - Ưu tiên vật nặng hơn khi chọn dominant (tránh gán nhầm localBound khi phóng Hố đen gần hành tinh nhỏ).
 * - Khi N > 48: dùng BarnesHutOctree thực tế cho trường hấp dẫn nền của đĩa thiên hà (không còn điểm khối ảo phóng đại lực hút).
 * - Đồng bộ GR 1PN đối xứng r_cut = 0.25*R_s với nbody.ts, hỗ trợ chọn Yoshida4 và cảnh báo vi phạm Giới hạn Roche.
 * - Thêm predictManeuverTrajectory() xem trước quỹ đạo sau đốt động cơ Hohmann / Delta-V Burn.
 */

import { BarnesHutOctree } from './barnesHut';
import {
  RELATIVITY_SPEED_OF_LIGHT,
  ROCHE_SCALE_FACTOR,
  type SymplecticScheme,
  type Vec3
} from './nbody';

export interface PredictorBodySnapshot {
  id: string;
  name: string;
  mass: number;
  radius: number;
  isBlackHole?: boolean;
  position: Vec3;
  velocity: Vec3;
}

export interface PredictorCandidate {
  mass: number;
  radius: number;
  isBlackHole?: boolean;
  position: Vec3;
  velocity: Vec3;
}

export type OrbitClassification = 'bound' | 'escape' | 'collision';

export interface PredictedOrbit {
  points: Vec3[];
  classification: OrbitClassification;
  willCollide: boolean;
  collisionPoint?: Vec3;
  collisionBodyId?: string;
  collisionBodyName?: string;
  rocheWarning?: boolean;
  rocheBodyName?: string;
  launchSpeed: number;
  relativeLaunchSpeed: number;
  escapeSpeed: number;
}

export interface PredictOptions {
  G: number;
  softening: number;
  steps?: number;
  stepDt?: number;
  substeps?: number;
  enableCollisions?: boolean;
  enableRelativity?: boolean;
  enableTidalDisruption?: boolean;
  symplecticScheme?: SymplecticScheme;
  theta?: number;
}

interface SimNode {
  id: string;
  name: string;
  mass: number;
  radius: number;
  isBlackHole: boolean;
  isPhantomCluster: boolean;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  ax: number;
  ay: number;
  az: number;
  isCandidate: boolean;
}

const MAX_FULL_PREDICT_BODIES = 48;
const MAX_ACTIVE_BODIES_FOR_SWARM = 24;
const RELATIVITY_C_SQ = RELATIVITY_SPEED_OF_LIGHT * RELATIVITY_SPEED_OF_LIGHT;
const CBRT2 = Math.cbrt(2);
const Y_W1 = 1 / (2 - CBRT2);
const Y_W0 = -CBRT2 / (2 - CBRT2);
const Y_C = [Y_W1 * 0.5, (Y_W0 + Y_W1) * 0.5, (Y_W0 + Y_W1) * 0.5, Y_W1 * 0.5] as const;
const Y_D = [Y_W1, Y_W0, Y_W1] as const;

interface SwarmBackgroundField {
  octree: BarnesHutOctree;
  px: Float64Array;
  py: Float64Array;
  pz: Float64Array;
  pm: Float64Array;
  ax: Float64Array;
  ay: Float64Array;
  az: Float64Array;
  count: number;
}

const sharedPredictorOctree = new BarnesHutOctree(4096);

function buildPredictorScene(
  existingBodies: ReadonlyArray<PredictorBodySnapshot>,
  candidate: PredictorCandidate
): { nodes: SimNode[]; bgField: SwarmBackgroundField | null } {
  const nodes: SimNode[] = [];
  let bgField: SwarmBackgroundField | null = null;

  if (existingBodies.length <= MAX_FULL_PREDICT_BODIES) {
    for (const b of existingBodies) {
      nodes.push({
        id: b.id,
        name: b.name,
        mass: b.mass,
        radius: b.radius,
        isBlackHole: Boolean(b.isBlackHole),
        isPhantomCluster: false,
        px: b.position.x,
        py: b.position.y,
        pz: b.position.z,
        vx: b.velocity.x,
        vy: b.velocity.y,
        vz: b.velocity.z,
        ax: 0,
        ay: 0,
        az: 0,
        isCandidate: false
      });
    }
  } else {
    // Chọn top 24 vật chi phối nhất để tích phân động + dựng Barnes-Hut Octree thực cho toàn bộ đĩa nền còn lại
    const scored = existingBodies.map((b, idx) => {
      const dist = Math.hypot(
        b.position.x - candidate.position.x,
        b.position.y - candidate.position.y,
        b.position.z - candidate.position.z
      );
      return { b, idx, score: b.mass / (dist + 1.0) + (b.isBlackHole ? b.mass * 2 : 0) };
    });
    scored.sort((a, b) => b.score - a.score);
    const keepCount = Math.min(MAX_ACTIVE_BODIES_FOR_SWARM, scored.length);
    const keptSet = new Set<number>();

    for (let i = 0; i < keepCount; i++) {
      const b = scored[i].b;
      keptSet.add(scored[i].idx);
      nodes.push({
        id: b.id,
        name: b.name,
        mass: b.mass,
        radius: b.radius,
        isBlackHole: Boolean(b.isBlackHole),
        isPhantomCluster: false,
        px: b.position.x,
        py: b.position.y,
        pz: b.position.z,
        vx: b.velocity.x,
        vy: b.velocity.y,
        vz: b.velocity.z,
        ax: 0,
        ay: 0,
        az: 0,
        isCandidate: false
      });
    }

    const bgCount = existingBodies.length - keptSet.size;
    if (bgCount > 0) {
      const bgX = new Float64Array(bgCount);
      const bgY = new Float64Array(bgCount);
      const bgZ = new Float64Array(bgCount);
      const bgM = new Float64Array(bgCount);
      let k = 0;
      for (let i = 0; i < existingBodies.length; i++) {
        if (keptSet.has(i)) continue;
        const b = existingBodies[i];
        bgX[k] = b.position.x;
        bgY[k] = b.position.y;
        bgZ[k] = b.position.z;
        bgM[k] = b.mass;
        k++;
      }
      sharedPredictorOctree.build(bgX, bgY, bgZ, bgM, k);
      const evalCap = keepCount + 1;
      bgField = {
        octree: sharedPredictorOctree,
        px: new Float64Array(evalCap),
        py: new Float64Array(evalCap),
        pz: new Float64Array(evalCap),
        pm: new Float64Array(evalCap),
        ax: new Float64Array(evalCap),
        ay: new Float64Array(evalCap),
        az: new Float64Array(evalCap),
        count: k
      };
    }
  }

  nodes.push({
    id: '__candidate__',
    name: 'Thiên thể mới',
    mass: Math.max(0.005, candidate.mass),
    radius: Math.max(0.18, candidate.radius),
    isBlackHole: Boolean(candidate.isBlackHole),
    isPhantomCluster: false,
    px: candidate.position.x,
    py: candidate.position.y,
    pz: candidate.position.z,
    vx: candidate.velocity.x,
    vy: candidate.velocity.y,
    vz: candidate.velocity.z,
    ax: 0,
    ay: 0,
    az: 0,
    isCandidate: true
  });

  return { nodes, bgField };
}

function computeAccelerations(
  nodes: SimNode[],
  G: number,
  softening: number,
  eps2: number,
  enableRelativity: boolean,
  bgField: SwarmBackgroundField | null,
  theta: number
): void {
  const n = nodes.length;
  for (let i = 0; i < n; i++) {
    nodes[i].ax = 0;
    nodes[i].ay = 0;
    nodes[i].az = 0;
  }

  // Cộng trường nền Barnes-Hut chính xác cho các hệ lớn (N > 48)
  if (bgField && bgField.count > 0) {
    for (let i = 0; i < n; i++) {
      bgField.px[i] = nodes[i].px;
      bgField.py[i] = nodes[i].py;
      bgField.pz[i] = nodes[i].pz;
      bgField.pm[i] = 0; // không nằm trong cây nền -> không cần trừ self-mass
    }
    bgField.octree.computeAccelerations(
      bgField.px,
      bgField.py,
      bgField.pz,
      bgField.pm,
      n,
      G,
      softening,
      theta,
      bgField.ax,
      bgField.ay,
      bgField.az
    );
    for (let i = 0; i < n; i++) {
      nodes[i].ax += bgField.ax[i];
      nodes[i].ay += bgField.ay[i];
      nodes[i].az += bgField.az[i];
    }
  }

  for (let i = 0; i < n; i++) {
    const ni = nodes[i];
    const iHeavy = ni.isBlackHole || ni.mass >= 250;
    for (let j = i + 1; j < n; j++) {
      const nj = nodes[j];
      const dx = nj.px - ni.px;
      const dy = nj.py - ni.py;
      const dz = nj.pz - ni.pz;
      const distSq = dx * dx + dy * dy + dz * dz + eps2;
      if (distSq <= 1e-18) continue;
      const invDist = 1 / Math.sqrt(distSq);
      const invDist3 = invDist * invDist * invDist;
      const factor = G * invDist3;

      const fx = dx * factor;
      const fy = dy * factor;
      const fz = dz * factor;

      ni.ax += fx * nj.mass;
      ni.ay += fy * nj.mass;
      ni.az += fz * nj.mass;

      nj.ax -= fx * ni.mass;
      nj.ay -= fy * ni.mass;
      nj.az -= fz * ni.mass;

      // Đồng bộ GR 1PN đối xứng r_cut = 0.25*R_s với nbody.ts
      const jHeavy = nj.isBlackHole || nj.mass >= 250;
      if (enableRelativity && (iHeavy || jHeavy)) {
        const rx = ni.px - nj.px;
        const ry = ni.py - nj.py;
        const rz = ni.pz - nj.pz;
        const vx = ni.vx - nj.vx;
        const vy = ni.vy - nj.vy;
        const vz = ni.vz - nj.vz;
        const hx = ry * vz - rz * vy;
        const hy = rz * vx - rx * vz;
        const hz = rx * vy - ry * vx;
        const hSq = hx * hx + hy * hy + hz * hz;
        const totalMass = ni.mass + nj.mass;
        const rCut = (0.5 * G * totalMass) / RELATIVITY_C_SQ;
        const grDistSq = distSq + rCut * rCut;
        const invGrDist = 1 / Math.sqrt(grDistSq);
        const invGrDist5 = invGrDist * invGrDist * invGrDist * invGrDist * invGrDist;
        const coeff = (3 * G * hSq * invGrDist5) / RELATIVITY_C_SQ;

        ni.ax -= rx * coeff * nj.mass;
        ni.ay -= ry * coeff * nj.mass;
        ni.az -= rz * coeff * nj.mass;
        nj.ax += rx * coeff * ni.mass;
        nj.ay += ry * coeff * ni.mass;
        nj.az += rz * coeff * ni.mass;
      }
    }
  }
}

export function predictBodyTrajectory(
  existingBodies: ReadonlyArray<PredictorBodySnapshot>,
  candidate: PredictorCandidate,
  options: PredictOptions
): PredictedOrbit {
  const G = options.G;
  const softening = options.softening;
  const eps2 = softening * softening;
  const steps = Math.max(10, Math.min(240, Math.floor(options.steps ?? 80)));
  const stepDt = options.stepDt ?? 0.12;
  const substeps = Math.max(1, Math.min(8, Math.floor(options.substeps ?? 2)));
  const enableCollisions = options.enableCollisions ?? true;
  const enableRelativity = options.enableRelativity ?? false;
  const enableTidalDisruption = options.enableTidalDisruption ?? false;
  const useYoshida = options.symplecticScheme === 'yoshida4';
  const theta = options.theta ?? 0.65;

  const launchSpeed = Math.hypot(
    candidate.velocity.x,
    candidate.velocity.y,
    candidate.velocity.z
  );

  // Phân tích năng lượng trên cả 2 hệ quy chiếu:
  // (1) Hệ toàn cục (COM toàn hệ — xét đầy đủ khối lượng ứng viên 1 + m_c/M_others)
  // (2) Hệ 2-vật cục bộ với thiên thể nặng hơn chi phối nhất (tránh Hố đen phóng gần hành tinh nhỏ bị gán sai localBound)
  let dominant: PredictorBodySnapshot | null = null;
  let bestPullHeavier = -1;
  let fallbackDom: PredictorBodySnapshot | null = null;
  let bestPullAny = -1;
  let totalPotential = 0;
  let totalOtherMass = 0;
  let comVx = 0;
  let comVy = 0;
  let comVz = 0;

  for (let i = 0; i < existingBodies.length; i++) {
    const b = existingBodies[i];
    totalOtherMass += b.mass;
    comVx += b.velocity.x * b.mass;
    comVy += b.velocity.y * b.mass;
    comVz += b.velocity.z * b.mass;

    const dx = b.position.x - candidate.position.x;
    const dy = b.position.y - candidate.position.y;
    const dz = b.position.z - candidate.position.z;
    const distSq = dx * dx + dy * dy + dz * dz + eps2;
    const dist = Math.sqrt(distSq);
    totalPotential -= (G * b.mass) / dist;
    const pull = b.mass / distSq;
    if (pull > bestPullAny) {
      bestPullAny = pull;
      fallbackDom = b;
    }
    if (b.mass >= candidate.mass * 1.05 && pull > bestPullHeavier) {
      bestPullHeavier = pull;
      dominant = b;
    }
  }
  if (!dominant) dominant = fallbackDom;

  if (totalOtherMass > 0) {
    comVx /= totalOtherMass;
    comVy /= totalOtherMass;
    comVz /= totalOtherMass;
  }

  const reducedFactor =
    totalOtherMass > 0 ? 1 + candidate.mass / totalOtherMass : 1;
  const relComVx = candidate.velocity.x - comVx;
  const relComVy = candidate.velocity.y - comVy;
  const relComVz = candidate.velocity.z - comVz;
  const relComSpeedSq = relComVx * relComVx + relComVy * relComVy + relComVz * relComVz;
  const globalDepth = -totalPotential * reducedFactor;
  const globalSpecificEnergy = 0.5 * relComSpeedSq - globalDepth;

  let localBound = false;
  let localEscapeSpeed = 0;
  let localRelSpeed = Math.sqrt(relComSpeedSq);
  if (dominant) {
    const dx = dominant.position.x - candidate.position.x;
    const dy = dominant.position.y - candidate.position.y;
    const dz = dominant.position.z - candidate.position.z;
    const distDom = Math.sqrt(dx * dx + dy * dy + dz * dz + eps2);
    const localDepth = (G * (dominant.mass + candidate.mass)) / distDom;
    const rvx = candidate.velocity.x - dominant.velocity.x;
    const rvy = candidate.velocity.y - dominant.velocity.y;
    const rvz = candidate.velocity.z - dominant.velocity.z;
    const localRelSq = rvx * rvx + rvy * rvy + rvz * rvz;
    localRelSpeed = Math.sqrt(localRelSq);
    localBound = 0.5 * localRelSq - localDepth < 0;
    localEscapeSpeed = Math.sqrt(Math.max(0, 2 * localDepth));
  }

  const globalEscapeSpeed = Math.sqrt(Math.max(0, 2 * globalDepth));
  let isBound = totalOtherMass > 0 && (globalSpecificEnergy < 0 || localBound);
  // Chỉ dùng hệ quy chiếu cục bộ khi bị bắt giữ cục bộ HOẶC khi đã thoát toàn cục -> không bao giờ nghịch lý v_rel vs v_esc!
  const useLocalRef =
    dominant !== null && (localBound || (!isBound && localEscapeSpeed >= globalEscapeSpeed));
  const escapeSpeed = useLocalRef ? localEscapeSpeed : globalEscapeSpeed;
  const relativeLaunchSpeed = useLocalRef ? localRelSpeed : Math.sqrt(relComSpeedSq);

  const { nodes, bgField } = buildPredictorScene(existingBodies, candidate);
  const candNode = nodes[nodes.length - 1];
  const points: Vec3[] = [{ x: candNode.px, y: candNode.py, z: candNode.pz }];

  if (!useYoshida) {
    computeAccelerations(nodes, G, softening, eps2, enableRelativity, bgField, theta);
  }

  const h = stepDt / substeps;
  let willCollide = false;
  let collisionPoint: Vec3 | undefined;
  let collisionBodyId: string | undefined;
  let collisionBodyName: string | undefined;
  let rocheWarning = false;
  let rocheBodyName: string | undefined;

  for (let step = 0; step < steps; step++) {
    for (let s = 0; s < substeps; s++) {
      if (useYoshida) {
        for (let st = 0; st < 3; st++) {
          const c = Y_C[st] * h;
          for (let i = 0; i < nodes.length; i++) {
            const nd = nodes[i];
            nd.px += nd.vx * c;
            nd.py += nd.vy * c;
            nd.pz += nd.vz * c;
          }
          computeAccelerations(nodes, G, softening, eps2, enableRelativity, bgField, theta);
          const d = Y_D[st] * h;
          for (let i = 0; i < nodes.length; i++) {
            const nd = nodes[i];
            nd.vx += nd.ax * d;
            nd.vy += nd.ay * d;
            nd.vz += nd.az * d;
          }
        }
        const cLast = Y_C[3] * h;
        for (let i = 0; i < nodes.length; i++) {
          const nd = nodes[i];
          nd.px += nd.vx * cLast;
          nd.py += nd.vy * cLast;
          nd.pz += nd.vz * cLast;
        }
      } else {
        for (let i = 0; i < nodes.length; i++) {
          const nd = nodes[i];
          nd.vx += 0.5 * nd.ax * h;
          nd.vy += 0.5 * nd.ay * h;
          nd.vz += 0.5 * nd.az * h;

          nd.px += nd.vx * h;
          nd.py += nd.vy * h;
          nd.pz += nd.vz * h;
        }

        computeAccelerations(nodes, G, softening, eps2, enableRelativity, bgField, theta);

        for (let i = 0; i < nodes.length; i++) {
          const nd = nodes[i];
          nd.vx += 0.5 * nd.ax * h;
          nd.vy += 0.5 * nd.ay * h;
          nd.vz += 0.5 * nd.az * h;
        }
      }

      for (let i = 0; i < nodes.length - 1; i++) {
        const other = nodes[i];
        const dx = other.px - candNode.px;
        const dy = other.py - candNode.py;
        const dz = other.pz - candNode.pz;
        const distSq = dx * dx + dy * dy + dz * dz;

        if (enableCollisions) {
          const minDist = (candNode.radius + other.radius) * 0.85;
          if (distSq <= minDist * minDist) {
            willCollide = true;
            collisionPoint = { x: candNode.px, y: candNode.py, z: candNode.pz };
            collisionBodyId = other.id;
            collisionBodyName = other.name;
            break;
          }
        }

        if (
          enableTidalDisruption &&
          !rocheWarning &&
          !candNode.isBlackHole &&
          (other.isBlackHole || other.mass >= 250) &&
          other.mass >= candNode.mass * 18
        ) {
          const dRoche = Math.min(
            18,
            ROCHE_SCALE_FACTOR * candNode.radius * Math.cbrt(other.mass / Math.max(candNode.mass, 0.05))
          );
          if (distSq < dRoche * dRoche) {
            rocheWarning = true;
            rocheBodyName = other.name;
          }
        }
      }

      if (willCollide) break;
    }

    points.push({ x: candNode.px, y: candNode.py, z: candNode.pz });
    if (willCollide) break;
  }

  // Kiểm tra lại năng lượng sau 80 bước rollout để bắt hiệu ứng Gravity Slingshot (văng thoát ly)
  if (!willCollide && nodes.length > 1 && !bgField) {
    let endMass = 0;
    let endComX = 0;
    let endComY = 0;
    let endComZ = 0;
    let endComVx = 0;
    let endComVy = 0;
    let endComVz = 0;
    let endDepth = 0;
    let endDom: SimNode | null = null;
    let endBestPullHeavier = -1;
    let endFallbackDom: SimNode | null = null;
    let endBestPullAny = -1;

    for (let i = 0; i < nodes.length - 1; i++) {
      const nd = nodes[i];
      endMass += nd.mass;
      endComX += nd.px * nd.mass;
      endComY += nd.py * nd.mass;
      endComZ += nd.pz * nd.mass;
      endComVx += nd.vx * nd.mass;
      endComVy += nd.vy * nd.mass;
      endComVz += nd.vz * nd.mass;
      const dx = nd.px - candNode.px;
      const dy = nd.py - candNode.py;
      const dz = nd.pz - candNode.pz;
      const dSq = dx * dx + dy * dy + dz * dz + eps2;
      endDepth += (G * nd.mass) / Math.sqrt(dSq);
      const pull = nd.mass / dSq;
      if (pull > endBestPullAny) {
        endBestPullAny = pull;
        endFallbackDom = nd;
      }
      if (nd.mass >= candNode.mass * 1.05 && pull > endBestPullHeavier) {
        endBestPullHeavier = pull;
        endDom = nd;
      }
    }
    if (!endDom) endDom = endFallbackDom;

    let endLocalBound = false;
    if (endDom) {
      const dx = endDom.px - candNode.px;
      const dy = endDom.py - candNode.py;
      const dz = endDom.pz - candNode.pz;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz + eps2);
      const rvx = candNode.vx - endDom.vx;
      const rvy = candNode.vy - endDom.vy;
      const rvz = candNode.vz - endDom.vz;
      endLocalBound =
        0.5 * (rvx * rvx + rvy * rvy + rvz * rvz) - (G * (endDom.mass + candNode.mass)) / d < 0;
    }

    if (endMass > 0 && !endLocalBound) {
      endComX /= endMass;
      endComY /= endMass;
      endComZ /= endMass;
      endComVx /= endMass;
      endComVy /= endMass;
      endComVz /= endMass;
      const rx = candNode.px - endComX;
      const ry = candNode.py - endComY;
      const rz = candNode.pz - endComZ;
      const rvx = candNode.vx - endComVx;
      const rvy = candNode.vy - endComVy;
      const rvz = candNode.vz - endComVz;
      const radialOutward = rx * rvx + ry * rvy + rz * rvz > 0;
      const endEnergy =
        0.5 * (rvx * rvx + rvy * rvy + rvz * rvz) - endDepth * (1 + candNode.mass / endMass);
      if (isBound && endEnergy > 0.08 && radialOutward) {
        isBound = false;
      }
    }
  }

  let classification: OrbitClassification;
  if (willCollide) {
    classification = 'collision';
  } else if (isBound) {
    classification = 'bound';
  } else {
    classification = 'escape';
  }

  return {
    points,
    classification,
    willCollide,
    collisionPoint,
    collisionBodyId,
    collisionBodyName,
    rocheWarning,
    rocheBodyName,
    launchSpeed,
    relativeLaunchSpeed,
    escapeSpeed
  };
}

/**
 * Dự đoán quỹ đạo 3D của một thiên thể có sẵn ngay sau khi áp dụng xung đốt động cơ Δv.
 */
export function predictManeuverTrajectory(
  allBodies: ReadonlyArray<PredictorBodySnapshot>,
  bodyId: string,
  deltaV: Vec3,
  options: PredictOptions
): PredictedOrbit | null {
  const target = allBodies.find((b) => b.id === bodyId);
  if (!target) return null;
  const others = allBodies.filter((b) => b.id !== bodyId);
  return predictBodyTrajectory(
    others,
    {
      mass: target.mass,
      radius: target.radius,
      isBlackHole: target.isBlackHole,
      position: { ...target.position },
      velocity: {
        x: target.velocity.x + deltaV.x,
        y: target.velocity.y + deltaV.y,
        z: target.velocity.z + deltaV.z
      }
    },
    options
  );
}
