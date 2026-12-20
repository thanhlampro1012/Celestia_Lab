/**
 * Xuất / Nhập file JSON Snapshot (.celestia.json) cho Celestia Lab v5.0 (tương thích ngược v4 & v5).
 * Lưu đủ tới 3.000 thiên thể (trọn vẹn thiên hà), toàn bộ tham số solver, GR 1PN / 2.5PN GW / TDE,
 * reverseTime, visual toggles, timeScale (tới 8.0x), góc camera và khử trùng tuyệt đối body IDs.
 */

import type { BodySeed, SimulationConfig, Vec3 } from '../physics/nbody';
import { sanitizeBodyName, sanitizeHexColor } from './urlCodec';

export interface LabVisualSettings {
  showGravityWell?: boolean;
  showOctree?: boolean;
  showHabitableZone?: boolean;
  showVectors?: boolean;
  showLagrangeOverlay?: boolean;
  coRotatingFrame?: boolean;
  showAsteroidBelt?: boolean;
  customShaders?: boolean;
  qualityTier?: 'eco' | 'balanced' | 'ultra';
}

export interface LabSnapshotFileV5 {
  format: 'celestia-lab-snapshot';
  version: 4 | 5;
  exportedAt: string;
  label: string;
  timeScale: number;
  reverseTime?: boolean;
  config: Partial<SimulationConfig>;
  visuals?: LabVisualSettings;
  camera?: {
    position: Vec3;
    target: Vec3;
  };
  bodies: BodySeed[];
}

export type LabSnapshotFileV4 = LabSnapshotFileV5;

export interface ParsedLabSnapshot {
  label: string;
  timeScale: number;
  reverseTime: boolean;
  config: Partial<SimulationConfig>;
  visuals?: LabVisualSettings;
  camera?: {
    position: Vec3;
    target: Vec3;
  };
  seeds: BodySeed[];
}

const MAX_SNAPSHOT_BODIES = 3000;
const MAX_JSON_BYTES = 4 * 1024 * 1024; // 4 MB

function clampFinite(val: unknown, min: number, max: number, fallback: number): number {
  if (val === null || val === undefined || typeof val === 'boolean') return fallback;
  if (typeof val === 'string' && val.trim() === '') return fallback;
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function sanitizeId(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizeLabel(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f<>`"'\\]/g, '')
    .trim()
    .slice(0, 64);
  return cleaned.length > 0 ? cleaned : fallback;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function parseVec3(raw: unknown, min: number, max: number): Vec3 {
  if (!isPlainObject(raw)) return { x: 0, y: 0, z: 0 };
  return {
    x: clampFinite(raw.x, min, max, 0),
    y: clampFinite(raw.y, min, max, 0),
    z: clampFinite(raw.z, min, max, 0)
  };
}

function deduplicateId(raw: unknown, fallback: string, usedIds: Set<string>): string {
  const base = sanitizeId(raw, fallback);
  if (!usedIds.has(base)) {
    usedIds.add(base);
    return base;
  }
  let suffix = 2;
  let candidate = `${base.slice(0, 42)}_${suffix}`;
  while (usedIds.has(candidate)) {
    suffix++;
    candidate = `${base.slice(0, 42)}_${suffix}`;
  }
  usedIds.add(candidate);
  return candidate;
}

function parseVisuals(raw: unknown): LabVisualSettings | undefined {
  if (!isPlainObject(raw)) return undefined;
  const out: LabVisualSettings = {};
  if (typeof raw.showGravityWell === 'boolean') out.showGravityWell = raw.showGravityWell;
  if (typeof raw.showOctree === 'boolean') out.showOctree = raw.showOctree;
  if (typeof raw.showHabitableZone === 'boolean') out.showHabitableZone = raw.showHabitableZone;
  if (typeof raw.showVectors === 'boolean') out.showVectors = raw.showVectors;
  if (typeof raw.showLagrangeOverlay === 'boolean') out.showLagrangeOverlay = raw.showLagrangeOverlay;
  if (typeof raw.coRotatingFrame === 'boolean') out.coRotatingFrame = raw.coRotatingFrame;
  if (typeof raw.showAsteroidBelt === 'boolean') out.showAsteroidBelt = raw.showAsteroidBelt;
  if (typeof raw.customShaders === 'boolean') out.customShaders = raw.customShaders;
  if (raw.qualityTier === 'eco' || raw.qualityTier === 'balanced' || raw.qualityTier === 'ultra') {
    out.qualityTier = raw.qualityTier;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function serializeLabSnapshot(input: {
  label: string;
  timeScale: number;
  reverseTime?: boolean;
  config: SimulationConfig;
  visuals?: LabVisualSettings;
  camera?: { position: Vec3; target: Vec3 };
  bodies: BodySeed[];
}): string {
  const usedIds = new Set<string>();
  const safeBodies = input.bodies.slice(0, MAX_SNAPSHOT_BODIES).map((b, idx) => ({
    id: deduplicateId(b.id, `body_${idx + 1}`, usedIds),
    name: sanitizeBodyName(b.name, `Body ${idx + 1}`),
    mass: clampFinite(b.mass, 0.005, 5000, 1),
    radius: clampFinite(b.radius, 0.18, 16, 0.7),
    color: sanitizeHexColor(b.color),
    isStar: Boolean(b.isStar && !b.isBlackHole),
    isBlackHole: Boolean(b.isBlackHole),
    ...(b.isTidalFragment ? { isTidalFragment: true } : {}),
    position: {
      x: clampFinite(b.position.x, -5000, 5000, 0),
      y: clampFinite(b.position.y, -5000, 5000, 0),
      z: clampFinite(b.position.z, -5000, 5000, 0)
    },
    velocity: {
      x: clampFinite(b.velocity.x, -500, 500, 0),
      y: clampFinite(b.velocity.y, -500, 500, 0),
      z: clampFinite(b.velocity.z, -500, 500, 0)
    }
  }));

  const payload: LabSnapshotFileV5 = {
    format: 'celestia-lab-snapshot',
    version: 5,
    exportedAt: new Date().toISOString(),
    label: sanitizeLabel(input.label, 'Custom System'),
    timeScale: clampFinite(input.timeScale, 0.1, 8.0, 1.0),
    reverseTime: Boolean(input.reverseTime),
    config: {
      G: clampFinite(input.config.G, 0.2, 3.0, 1.0),
      softening: clampFinite(input.config.softening, 0.001, 5, 0.18),
      theta: clampFinite(input.config.theta, 0.2, 1.2, 0.65),
      enableCollisions: Boolean(input.config.enableCollisions),
      enableTrails: Boolean(input.config.enableTrails),
      integratorMode: input.config.integratorMode,
      symplecticScheme: input.config.symplecticScheme,
      enableRelativity: Boolean(input.config.enableRelativity),
      enableGravitationalWaves: Boolean(input.config.enableGravitationalWaves),
      enableTidalDisruption: Boolean(input.config.enableTidalDisruption)
    },
    ...(input.visuals ? { visuals: input.visuals } : {}),
    camera: input.camera
      ? {
          position: parseVec3(input.camera.position, -2000, 2000),
          target: parseVec3(input.camera.target, -2000, 2000)
        }
      : undefined,
    bodies: safeBodies
  };

  return JSON.stringify(payload, null, 2);
}

export function parseLabSnapshot(rawJson: string): ParsedLabSnapshot | null {
  if (!rawJson || rawJson.length > MAX_JSON_BYTES) return null;
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (
      parsed.format !== 'celestia-lab-snapshot' ||
      (parsed.version !== 4 && parsed.version !== 5)
    ) {
      return null;
    }
    if (!Array.isArray(parsed.bodies) || parsed.bodies.length === 0) return null;

    const safeSlice = parsed.bodies.slice(0, MAX_SNAPSHOT_BODIES);
    const usedIds = new Set<string>();
    const seeds: BodySeed[] = [];
    for (let i = 0; i < safeSlice.length; i++) {
      const raw = safeSlice[i];
      if (!isPlainObject(raw)) continue;
      const b = raw;
      const isBlackHole = Boolean(b.isBlackHole);
      const isStar = !isBlackHole && Boolean(b.isStar);
      seeds.push({
        id: deduplicateId(b.id, `snap_${i + 1}`, usedIds),
        name: sanitizeBodyName(b.name, `Body ${i + 1}`),
        mass: clampFinite(b.mass, 0.005, 5000, 1),
        radius: clampFinite(b.radius, 0.18, 16, 0.7),
        color: sanitizeHexColor(b.color),
        isStar,
        isBlackHole,
        ...(b.isTidalFragment ? { isTidalFragment: true } : {}),
        position: parseVec3(b.position, -5000, 5000),
        velocity: parseVec3(b.velocity, -500, 500)
      });
    }

    if (seeds.length === 0) return null;

    const rawCfg = (parsed.config && typeof parsed.config === 'object'
      ? parsed.config
      : {}) as Record<string, unknown>;

    const config: Partial<SimulationConfig> = {
      G: clampFinite(rawCfg.G, 0.2, 3.0, 1.0),
      softening: clampFinite(rawCfg.softening, 0.001, 5, 0.18),
      theta: clampFinite(rawCfg.theta, 0.2, 1.2, 0.65),
      enableCollisions:
        typeof rawCfg.enableCollisions === 'boolean' ? rawCfg.enableCollisions : true,
      enableTrails: typeof rawCfg.enableTrails === 'boolean' ? rawCfg.enableTrails : true,
      integratorMode:
        rawCfg.integratorMode === 'direct' ||
        rawCfg.integratorMode === 'barnes-hut' ||
        rawCfg.integratorMode === 'auto'
          ? rawCfg.integratorMode
          : 'auto',
      symplecticScheme:
        rawCfg.symplecticScheme === 'yoshida4' || rawCfg.symplecticScheme === 'verlet'
          ? rawCfg.symplecticScheme
          : 'verlet',
      enableRelativity: Boolean(rawCfg.enableRelativity),
      enableGravitationalWaves: Boolean(rawCfg.enableGravitationalWaves),
      enableTidalDisruption: Boolean(rawCfg.enableTidalDisruption)
    };

    let camera: { position: Vec3; target: Vec3 } | undefined;
    if (isPlainObject(parsed.camera)) {
      const camObj = parsed.camera;
      if (isPlainObject(camObj.position) && isPlainObject(camObj.target)) {
        const position = parseVec3(camObj.position, -2000, 2000);
        const target = parseVec3(camObj.target, -2000, 2000);
        const camDist = Math.hypot(
          position.x - target.x,
          position.y - target.y,
          position.z - target.z
        );
        if (camDist > 0.1) {
          camera = { position, target };
        }
      }
    }

    return {
      label: sanitizeLabel(parsed.label, 'Hệ đã nhập'),
      timeScale: clampFinite(parsed.timeScale, 0.1, 8.0, 1.0),
      reverseTime: Boolean(parsed.reverseTime),
      config,
      visuals: parseVisuals(parsed.visuals),
      camera,
      seeds
    };
  } catch {
    return null;
  }
}
