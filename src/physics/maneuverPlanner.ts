/**
 * Bộ Hoạch Định Chuyển Quỹ Đạo & Đốt Động Cơ (Hohmann / Bi-Elliptic & Directional Delta-V Planner)
 * cho Celestia Lab v5.0 — biến Body Inspector thành trạm điều khiển cơ học quỹ đạo thực chiến.
 */

import type { Vec3 } from './nbody';
import type { EngineSnapshot } from './simulationEngine';

export type DirectionalBurnMode =
  | 'prograde'
  | 'retrograde'
  | 'normal'
  | 'radial-out'
  | 'circularize';

export interface HohmannTransferPlan {
  bodyId: string;
  bodyName: string;
  primaryId: string;
  primaryName: string;
  targetId?: string;
  targetName: string;
  r1: number;
  r2: number;
  transferSemiMajorAxis: number;
  deltaV1: number; // dương = tăng tốc prograde, âm = hãm retrograde
  deltaV2: number;
  totalDeltaV: number;
  transferTime: number;
  requiredPhaseAngleDeg: number;
  currentPhaseAngleDeg: number | null;
  phaseErrorDeg: number | null;
  recommendedMode: 'hohmann' | 'bi-elliptic';
  biEllipticDeltaV: number | null;
  burnVector1: Vec3; // Vector Δv thực tế sẵn sàng nạp vào mô phỏng
}

function findPrimaryIndex(bodyIndex: number, snapshot: EngineSnapshot, eps2: number): number {
  const n = snapshot.count;
  const bi3 = bodyIndex * 3;
  const bx = snapshot.positions[bi3];
  const by = snapshot.positions[bi3 + 1];
  const bz = snapshot.positions[bi3 + 2];
  const bm = snapshot.masses[bodyIndex];

  let primaryIdx = -1;
  let bestHeavier = -1;
  let fallbackIdx = -1;
  let bestAny = -1;

  for (let i = 0; i < n; i++) {
    if (i === bodyIndex) continue;
    const i3 = i * 3;
    const dx = snapshot.positions[i3] - bx;
    const dy = snapshot.positions[i3 + 1] - by;
    const dz = snapshot.positions[i3 + 2] - bz;
    const accel = snapshot.masses[i] / (dx * dx + dy * dy + dz * dz + eps2);
    if (accel > bestAny) {
      bestAny = accel;
      fallbackIdx = i;
    }
    if (snapshot.masses[i] >= bm * 1.05 && accel > bestHeavier) {
      bestHeavier = accel;
      primaryIdx = i;
    }
  }
  return primaryIdx !== -1 ? primaryIdx : fallbackIdx;
}

/**
 * Tính kế hoạch chuyển quỹ đạo Hohmann (kèm so sánh Bi-Elliptic khi r2/r1 > 11.94)
 * từ thiên thể đang chọn sang bán kính đích hoặc thiên thể đích cùng quay quanh thiên thể mẹ.
 */
export function computeHohmannTransfer(
  bodyIndex: number,
  targetSpec: { targetBodyIndex?: number; targetRadius?: number; targetName?: string },
  snapshot: EngineSnapshot,
  G: number,
  softening: number
): HohmannTransferPlan | null {
  const n = snapshot.count;
  if (bodyIndex < 0 || bodyIndex >= n || n < 2) return null;

  const eps2 = softening * softening;
  const primaryIdx = findPrimaryIndex(bodyIndex, snapshot, eps2);
  if (primaryIdx === -1) return null;

  const p3 = primaryIdx * 3;
  const b3 = bodyIndex * 3;
  const px = snapshot.positions[p3];
  const py = snapshot.positions[p3 + 1];
  const pz = snapshot.positions[p3 + 2];
  const pvx = snapshot.velocities[p3];
  const pvy = snapshot.velocities[p3 + 1];
  const pvz = snapshot.velocities[p3 + 2];
  const pm = snapshot.masses[primaryIdx];
  const bm = snapshot.masses[bodyIndex];

  const rx = snapshot.positions[b3] - px;
  const ry = snapshot.positions[b3 + 1] - py;
  const rz = snapshot.positions[b3 + 2] - pz;
  const r1 = Math.hypot(rx, ry, rz);
  if (r1 < 0.2) return null;

  let r2 = targetSpec.targetRadius ?? r1 * 1.5;
  let targetId: string | undefined;
  let targetName = targetSpec.targetName ?? `Quỹ đạo r=${r2.toFixed(1)}`;
  let targetPosRel: Vec3 | null = null;

  if (
    targetSpec.targetBodyIndex !== undefined &&
    targetSpec.targetBodyIndex >= 0 &&
    targetSpec.targetBodyIndex < n &&
    targetSpec.targetBodyIndex !== bodyIndex &&
    targetSpec.targetBodyIndex !== primaryIdx
  ) {
    const tIdx = targetSpec.targetBodyIndex;
    const t3 = tIdx * 3;
    const trx = snapshot.positions[t3] - px;
    const tryY = snapshot.positions[t3 + 1] - py;
    const trz = snapshot.positions[t3 + 2] - pz;
    const tr = Math.hypot(trx, tryY, trz);
    if (tr > 0.2) {
      r2 = tr;
      targetId = snapshot.meta[tIdx]?.id;
      targetName = snapshot.meta[tIdx]?.name ?? `Body ${tIdx + 1}`;
      targetPosRel = { x: trx, y: tryY, z: trz };
    }
  }

  r2 = Math.max(0.5, r2);
  const mu = G * (pm + bm);
  if (mu <= 1e-8) return null;

  const aTransfer = 0.5 * (r1 + r2);
  const vCirc1 = Math.sqrt(mu / r1);
  const vCirc2 = Math.sqrt(mu / r2);
  const vTrans1 = Math.sqrt(Math.max(0, mu * (2 / r1 - 1 / aTransfer)));
  const vTrans2 = Math.sqrt(Math.max(0, mu * (2 / r2 - 1 / aTransfer)));

  const deltaV1 = vTrans1 - vCirc1;
  const deltaV2 = vCirc2 - vTrans2;
  const totalDeltaV = Math.abs(deltaV1) + Math.abs(deltaV2);
  const transferTime = Math.PI * Math.sqrt((aTransfer ** 3) / mu);

  // Góc pha phóng lý tưởng (độ, chuẩn hóa [-180, 180])
  const nTarget = Math.sqrt(mu / (r2 ** 3));
  let requiredPhaseAngleDeg = ((Math.PI - nTarget * transferTime) * 180) / Math.PI;
  requiredPhaseAngleDeg = ((((requiredPhaseAngleDeg + 180) % 360) + 360) % 360) - 180;

  // Hệ trục tiếp tuyến quỹ đạo hiện tại của thiên thể quanh primary
  const vxRel = snapshot.velocities[b3] - pvx;
  const vyRel = snapshot.velocities[b3 + 1] - pvy;
  const vzRel = snapshot.velocities[b3 + 2] - pvz;

  const rHatX = rx / r1;
  const rHatY = ry / r1;
  const rHatZ = rz / r1;

  // Thành phần tiếp tuyến của vận tốc hiện tại vuông góc rHat
  const vDotR = vxRel * rHatX + vyRel * rHatY + vzRel * rHatZ;
  let tx = vxRel - vDotR * rHatX;
  let ty = vyRel - vDotR * rHatY;
  let tz = vzRel - vDotR * rHatZ;
  const tLen = Math.hypot(tx, ty, tz);
  if (tLen > 1e-5) {
    tx /= tLen;
    ty /= tLen;
    tz /= tLen;
  } else {
    const hLen = Math.hypot(-rz, rx);
    if (hLen > 1e-5) {
      tx = -rz / hLen;
      ty = 0;
      tz = rx / hLen;
    } else {
      tx = 1;
      ty = 0;
      tz = 0;
    }
  }

  // Vector vận tốc mục tiêu ngay sau burn 1: tiếp tuyến rHat với độ lớn vTrans1 -> Δv = vDesired - vCurrent
  const burnVector1: Vec3 = {
    x: tx * vTrans1 - vxRel,
    y: ty * vTrans1 - vyRel,
    z: tz * vTrans1 - vzRel
  };

  // Góc pha hiện tại giữa thiên thể và mục tiêu trong mặt phẳng quỹ đạo
  let currentPhaseAngleDeg: number | null = null;
  let phaseErrorDeg: number | null = null;
  if (targetPosRel) {
    const trLen = Math.hypot(targetPosRel.x, targetPosRel.y, targetPosRel.z) || 1;
    const tHatX = targetPosRel.x / trLen;
    const tHatY = targetPosRel.y / trLen;
    const tHatZ = targetPosRel.z / trLen;
    const cosPhi = Math.max(-1, Math.min(1, rHatX * tHatX + rHatY * tHatY + rHatZ * tHatZ));
    // Dấu theo hướng tiếp tuyến tx, ty, tz
    const sinSign = tHatX * tx + tHatY * ty + tHatZ * tz >= 0 ? 1 : -1;
    currentPhaseAngleDeg = sinSign * ((Math.acos(cosPhi) * 180) / Math.PI);
    let err = currentPhaseAngleDeg - requiredPhaseAngleDeg;
    err = ((((err + 180) % 360) + 360) % 360) - 180;
    phaseErrorDeg = err;
  }

  // So sánh Bi-Elliptic (hiệu quả hơn Hohmann khi tỷ lệ bán kính > 11.94)
  const radiusRatio = Math.max(r1, r2) / Math.max(1e-4, Math.min(r1, r2));
  let biEllipticDeltaV: number | null = null;
  let recommendedMode: 'hohmann' | 'bi-elliptic' = 'hohmann';
  if (radiusRatio > 8.0) {
    const rb = Math.max(r1, r2) * 2.2;
    const a1 = 0.5 * (r1 + rb);
    const a2 = 0.5 * (r2 + rb);
    const dv1 = Math.abs(Math.sqrt(mu * (2 / r1 - 1 / a1)) - vCirc1);
    const dv2 = Math.abs(Math.sqrt(mu * (2 / rb - 1 / a2)) - Math.sqrt(mu * (2 / rb - 1 / a1)));
    const dv3 = Math.abs(vCirc2 - Math.sqrt(mu * (2 / r2 - 1 / a2)));
    biEllipticDeltaV = dv1 + dv2 + dv3;
    if (radiusRatio > 11.94 && biEllipticDeltaV < totalDeltaV) {
      recommendedMode = 'bi-elliptic';
    }
  }

  return {
    bodyId: snapshot.meta[bodyIndex]?.id ?? `b_${bodyIndex}`,
    bodyName: snapshot.meta[bodyIndex]?.name ?? `Body ${bodyIndex + 1}`,
    primaryId: snapshot.meta[primaryIdx]?.id ?? `b_${primaryIdx}`,
    primaryName: snapshot.meta[primaryIdx]?.name ?? `Body ${primaryIdx + 1}`,
    targetId,
    targetName,
    r1,
    r2,
    transferSemiMajorAxis: aTransfer,
    deltaV1,
    deltaV2,
    totalDeltaV,
    transferTime,
    requiredPhaseAngleDeg,
    currentPhaseAngleDeg,
    phaseErrorDeg,
    recommendedMode,
    biEllipticDeltaV,
    burnVector1
  };
}

/**
 * Tính vector đốt động cơ theo hướng chuẩn quỹ đạo (Prograde, Retrograde, Normal, Radial-out, Circularize).
 */
export function computeDirectionalBurn(
  bodyIndex: number,
  snapshot: EngineSnapshot,
  G: number,
  softening: number,
  mode: DirectionalBurnMode,
  magnitude = 0.6
): Vec3 | null {
  const n = snapshot.count;
  if (bodyIndex < 0 || bodyIndex >= n || n < 2) return null;

  const eps2 = softening * softening;
  const primaryIdx = findPrimaryIndex(bodyIndex, snapshot, eps2);
  if (primaryIdx === -1) return null;

  const p3 = primaryIdx * 3;
  const b3 = bodyIndex * 3;
  const rx = snapshot.positions[b3] - snapshot.positions[p3];
  const ry = snapshot.positions[b3 + 1] - snapshot.positions[p3 + 1];
  const rz = snapshot.positions[b3 + 2] - snapshot.positions[p3 + 2];
  const r = Math.hypot(rx, ry, rz);
  if (r < 1e-4) return null;

  const vx = snapshot.velocities[b3] - snapshot.velocities[p3];
  const vy = snapshot.velocities[b3 + 1] - snapshot.velocities[p3 + 1];
  const vz = snapshot.velocities[b3 + 2] - snapshot.velocities[p3 + 2];
  const v = Math.hypot(vx, vy, vz);

  if (mode === 'circularize') {
    const rHatX = rx / r;
    const rHatY = ry / r;
    const rHatZ = rz / r;
    const vDotR = vx * rHatX + vy * rHatY + vz * rHatZ;
    let tx = vx - vDotR * rHatX;
    let ty = vy - vDotR * rHatY;
    let tz = vz - vDotR * rHatZ;
    const tLen = Math.hypot(tx, ty, tz);
    if (tLen > 1e-5) {
      tx /= tLen;
      ty /= tLen;
      tz /= tLen;
    } else {
      const hLen = Math.hypot(-rz, rx);
      tx = hLen > 1e-5 ? -rz / hLen : 1;
      ty = 0;
      tz = hLen > 1e-5 ? rx / hLen : 0;
    }
    const mu = G * (snapshot.masses[primaryIdx] + snapshot.masses[bodyIndex]);
    const softSq = r * r + eps2;
    const vCirc = Math.sqrt((mu * r * r) / Math.pow(softSq, 1.5));
    return {
      x: tx * vCirc - vx,
      y: ty * vCirc - vy,
      z: tz * vCirc - vz
    };
  }

  const safeMag = Math.max(-25, Math.min(25, Number.isFinite(magnitude) ? magnitude : 0.6));
  if (mode === 'prograde' || mode === 'retrograde') {
    const sign = mode === 'prograde' ? 1 : -1;
    if (v > 1e-5) {
      return {
        x: (vx / v) * safeMag * sign,
        y: (vy / v) * safeMag * sign,
        z: (vz / v) * safeMag * sign
      };
    }
    const hLen = Math.hypot(-rz, rx) || 1;
    return {
      x: (-rz / hLen) * safeMag * sign,
      y: 0,
      z: (rx / hLen) * safeMag * sign
    };
  }

  if (mode === 'radial-out') {
    return {
      x: (rx / r) * safeMag,
      y: (ry / r) * safeMag,
      z: (rz / r) * safeMag
    };
  }

  // Normal = (r × v) / |r × v|
  const nx = ry * vz - rz * vy;
  const ny = rz * vx - rx * vz;
  const nz = rx * vy - ry * vx;
  const nLen = Math.hypot(nx, ny, nz);
  if (nLen > 1e-5) {
    return {
      x: (nx / nLen) * safeMag,
      y: (ny / nLen) * safeMag,
      z: (nz / nLen) * safeMag
    };
  }
  return { x: 0, y: safeMag, z: 0 };
}
