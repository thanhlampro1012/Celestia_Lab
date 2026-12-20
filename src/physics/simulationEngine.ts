/**
 * Lớp điều phối SimulationEngine bọc Web Worker vật lý (có fallback đồng bộ khi không có Worker).
 * Nâng cấp v4.0:
 * - Khử hoàn toàn race condition loadSeeds bằng cờ isLoading (chặn requestStep trước khi frame 0 nạp xong).
 * - Đồng bộ config khởi tạo ngay khi spawn Worker + xử lý worker.onmessageerror.
 * - Chỉ mục idToIndex Map O(1) cho getBodyById / getBodyIndexById / getBodySpeedById.
 * - Hỗ trợ truyền accelerations cho 3D Vector Overlay & xuất đủ toàn bộ thiên thể (JSON Snapshot).
 */

import {
  NBodySimulation,
  sanitizeSimulationConfigPatch,
  type BodySeed,
  type CelestialBody,
  type CollisionEvent,
  type GravitationalWaveTelemetry,
  type SimulationConfig,
  type SimulationDiagnostics,
  type Vec3
} from './nbody';
import type { PredictorBodySnapshot } from './predictor';
import {
  BODY_FLAG_BLACKHOLE,
  BODY_FLAG_STAR,
  BODY_FLAG_TIDAL_FRAGMENT,
  type BodyMetaItem,
  type BodyPatch,
  type FrameReason,
  type PackedFrameData,
  type PackedTrails,
  type WorkerRequest,
  type WorkerResponse
} from './workerProtocol';

export interface BodyListEntry {
  id: string;
  name: string;
  color: string;
  mass: number;
  radius: number;
  isStar: boolean;
  isBlackHole: boolean;
  speed: number;
  position: Vec3;
  velocity: Vec3;
}

export interface EngineSnapshot {
  count: number;
  elapsedTime: number;
  algorithm: 'direct' | 'barnes-hut';
  usingWorker: boolean;
  stepMs: number;
  meanSpeed: number;
  maxSpeed: number;
  positions: Float32Array;
  velocities: Float32Array;
  accelerations?: Float32Array;
  radii: Float32Array;
  masses: Float32Array;
  flags: Uint8Array;
  colorsRgb: Float32Array;
  meta: BodyMetaItem[];
  trails?: PackedTrails;
  diagnostics?: SimulationDiagnostics;
  gwTelemetry?: GravitationalWaveTelemetry;
  octreeBounds?: Float32Array;
}

export interface EngineCallbacks {
  onCollisions?: (events: CollisionEvent[]) => void;
  onStructureChanged?: (
    reason: 'load' | 'add' | 'remove' | 'update' | 'collision',
    createdName?: string
  ) => void;
  onDiagnostics?: (diag: SimulationDiagnostics, reason: FrameReason) => void;
  onError?: (message: string) => void;
}

const fallbackColorCache = new Map<string, [number, number, number]>();

function hexToRgbTupleCached(hex: string): [number, number, number] {
  const cached = fallbackColorCache.get(hex);
  if (cached) return cached;
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  let result: [number, number, number];
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) / 255;
    const g = parseInt(clean[1] + clean[1], 16) / 255;
    const b = parseInt(clean[2] + clean[2], 16) / 255;
    result = [
      Number.isFinite(r) ? r : 0.22,
      Number.isFinite(g) ? g : 0.74,
      Number.isFinite(b) ? b : 0.97
    ];
  } else {
    const num = parseInt(clean.slice(0, 6), 16);
    result = Number.isFinite(num)
      ? [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255]
      : [0.22, 0.74, 0.97];
  }
  if (fallbackColorCache.size > 512) fallbackColorCache.clear();
  fallbackColorCache.set(hex, result);
  return result;
}

export class SimulationEngine {
  public config: SimulationConfig;
  private worker: Worker | null = null;
  private fallbackSim: NBodySimulation | null = null;
  private epoch = 0;
  private inFlightStep = false;
  private isLoading = false;
  private lastStepMs = 0;
  private meta: BodyMetaItem[] = [];
  private idToIndex = new Map<string, number>();
  private latestSnapshot: EngineSnapshot;
  private readonly callbacks: EngineCallbacks;

  constructor(config?: Partial<SimulationConfig>, callbacks: EngineCallbacks = {}) {
    this.callbacks = callbacks;
    this.config = {
      G: 1.0,
      softening: 0.18,
      enableCollisions: true,
      enableTrails: true,
      maxTrailPoints: 260,
      integratorMode: 'auto',
      symplecticScheme: 'verlet',
      barnesHutThreshold: 64,
      theta: 0.65,
      enableRelativity: false,
      enableGravitationalWaves: false,
      enableTidalDisruption: false,
      ...config
    };

    this.latestSnapshot = {
      count: 0,
      elapsedTime: 0,
      algorithm: 'direct',
      usingWorker: false,
      stepMs: 0,
      meanSpeed: 0,
      maxSpeed: 0,
      positions: new Float32Array(0),
      velocities: new Float32Array(0),
      radii: new Float32Array(0),
      masses: new Float32Array(0),
      flags: new Uint8Array(0),
      colorsRgb: new Float32Array(0),
      meta: []
    };

    this.initBackend();
  }

  private initBackend(): void {
    if (typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./simWorker.ts', import.meta.url), {
          type: 'module'
        });
        this.worker.onmessage = (ev: MessageEvent<WorkerResponse>) =>
          this.handleWorkerMessage(ev.data);
        this.worker.onerror = (err) => {
          this.inFlightStep = false;
          this.isLoading = false;
          this.callbacks.onError?.(err.message || 'Lỗi Web Worker vật lý');
        };
        this.worker.onmessageerror = () => {
          this.inFlightStep = false;
          this.isLoading = false;
          this.callbacks.onError?.('Lỗi giải mã thông điệp từ Web Worker');
        };
        this.latestSnapshot.usingWorker = true;
        // Đồng bộ config khởi tạo ngay sang Worker
        this.postToWorker({
          type: 'updateConfig',
          epoch: this.epoch,
          config: this.config,
          includeOctree: false,
          includeDiagnostics: false
        });
        return;
      } catch {
        this.worker = null;
      }
    }

    this.fallbackSim = new NBodySimulation(this.config);
    this.latestSnapshot.usingWorker = false;
  }

  private rebuildIdIndex(meta: BodyMetaItem[]): void {
    this.idToIndex.clear();
    for (let i = 0; i < meta.length; i++) {
      this.idToIndex.set(meta[i].id, i);
    }
  }

  private handleWorkerMessage(msg: WorkerResponse): void {
    if (msg.type === 'error') {
      if (msg.epoch === this.epoch) {
        this.inFlightStep = false;
        this.isLoading = false;
        this.callbacks.onError?.(msg.message);
      }
      return;
    }

    const frame = msg.frame;
    if (frame.epoch !== this.epoch) {
      return;
    }

    if (msg.reason === 'load') {
      this.isLoading = false;
    }
    if (msg.reason === 'step') {
      this.inFlightStep = false;
    }

    this.applyPackedFrame(frame, msg.reason, msg.createdBodyName);
  }

  private applyPackedFrame(
    frame: PackedFrameData,
    reason: FrameReason,
    createdName?: string
  ): void {
    if (frame.meta) {
      this.meta = frame.meta;
      this.rebuildIdIndex(this.meta);
    }

    const structureChanged =
      reason === 'load' ||
      reason === 'add' ||
      reason === 'remove' ||
      reason === 'update' ||
      frame.collisions.length > 0;

    const prev = this.latestSnapshot;
    const canReuseStatic =
      !structureChanged &&
      prev.radii.length === frame.count &&
      prev.masses.length === frame.count &&
      prev.flags.length === frame.count &&
      prev.colorsRgb.length === frame.count * 3;

    const radii = frame.radii ?? (canReuseStatic ? prev.radii : new Float32Array(frame.count));
    const masses = frame.masses ?? (canReuseStatic ? prev.masses : new Float32Array(frame.count));
    const flags = frame.flags ?? (canReuseStatic ? prev.flags : new Uint8Array(frame.count));
    const colorsRgb =
      frame.colorsRgb ?? (canReuseStatic ? prev.colorsRgb : new Float32Array(frame.count * 3));

    // Không giữ cache accelerations bị đóng băng/lệch độ dài: mọi request đã truyền includeVectors chính xác
    const accelerations =
      frame.accelerations && frame.accelerations.length === frame.count * 3
        ? frame.accelerations
        : undefined;

    this.latestSnapshot = {
      count: frame.count,
      elapsedTime: frame.elapsedTime,
      algorithm: frame.algorithm,
      usingWorker: this.worker !== null,
      stepMs: frame.stepMs,
      meanSpeed: frame.meanSpeed,
      maxSpeed: frame.maxSpeed,
      positions: frame.positions,
      velocities: frame.velocities,
      accelerations,
      radii,
      masses,
      flags,
      colorsRgb,
      meta: this.meta,
      trails: frame.trails,
      diagnostics: frame.diagnostics ?? prev.diagnostics,
      gwTelemetry: frame.gwTelemetry ?? prev.gwTelemetry,
      octreeBounds:
        reason === 'step' && !structureChanged
          ? frame.octreeBounds ?? prev.octreeBounds
          : frame.octreeBounds
    };

    if (frame.collisions.length > 0) {
      this.callbacks.onCollisions?.(frame.collisions);
      this.callbacks.onStructureChanged?.('collision');
    } else if (
      reason === 'load' ||
      reason === 'add' ||
      reason === 'remove' ||
      reason === 'update'
    ) {
      this.callbacks.onStructureChanged?.(reason, createdName);
    }

    if (frame.diagnostics) {
      this.callbacks.onDiagnostics?.(frame.diagnostics, reason);
    }
  }

  private postToWorker(req: WorkerRequest): void {
    this.worker?.postMessage(req);
  }

  private buildFallbackFrame(
    stepMs: number,
    collisions: CollisionEvent[],
    includeMeta: boolean,
    includeDiagnostics: boolean,
    includeOctree: boolean,
    includeVectors: boolean
  ): PackedFrameData {
    const sim = this.fallbackSim!;
    const bodies = sim.bodies;
    const n = bodies.length;
    const positions = new Float32Array(n * 3);
    const velocities = new Float32Array(n * 3);
    const accelerations = includeVectors && n <= 100 ? new Float32Array(n * 3) : undefined;
    const radii = new Float32Array(n);
    const masses = new Float32Array(n);
    const flags = new Uint8Array(n);
    const colorsRgb = new Float32Array(n * 3);
    const meta: BodyMetaItem[] | undefined = includeMeta ? new Array(n) : undefined;

    let speedSum = 0;
    let maxSpeed = 0;

    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      const i3 = i * 3;
      positions[i3] = b.position.x;
      positions[i3 + 1] = b.position.y;
      positions[i3 + 2] = b.position.z;
      velocities[i3] = b.velocity.x;
      velocities[i3 + 1] = b.velocity.y;
      velocities[i3 + 2] = b.velocity.z;
      if (accelerations) {
        accelerations[i3] = b.acceleration.x;
        accelerations[i3 + 1] = b.acceleration.y;
        accelerations[i3 + 2] = b.acceleration.z;
      }
      const spd = Math.hypot(b.velocity.x, b.velocity.y, b.velocity.z);
      speedSum += spd;
      if (spd > maxSpeed) maxSpeed = spd;
      radii[i] = b.radius;
      masses[i] = b.mass;
      flags[i] =
        (b.isStar ? BODY_FLAG_STAR : 0) |
        (b.isBlackHole ? BODY_FLAG_BLACKHOLE : 0) |
        (b.isTidalFragment ? BODY_FLAG_TIDAL_FRAGMENT : 0);
      const rgb = hexToRgbTupleCached(b.color);
      colorsRgb[i3] = rgb[0];
      colorsRgb[i3 + 1] = rgb[1];
      colorsRgb[i3 + 2] = rgb[2];
      if (meta) meta[i] = { id: b.id, name: b.name, color: b.color };
    }

    let trails: PackedTrails | undefined;
    if (sim.config.enableTrails && n <= 100) {
      const counts = new Uint16Array(n);
      let totalPts = 0;
      for (let i = 0; i < n; i++) {
        counts[i] = bodies[i].trail.length;
        totalPts += counts[i];
      }
      const coords = new Float32Array(totalPts * 3);
      let cursor = 0;
      for (let i = 0; i < n; i++) {
        for (const pt of bodies[i].trail) {
          coords[cursor++] = pt.x;
          coords[cursor++] = pt.y;
          coords[cursor++] = pt.z;
        }
      }
      trails = { counts, coords };
    }

    return {
      epoch: this.epoch,
      count: n,
      elapsedTime: sim.elapsedTime,
      algorithm: sim.lastAlgorithmUsed,
      stepMs,
      meanSpeed: n > 0 ? speedSum / n : 0,
      maxSpeed,
      positions,
      velocities,
      accelerations,
      radii,
      masses,
      flags,
      colorsRgb,
      collisions,
      diagnostics: includeDiagnostics ? sim.computeDiagnostics() : undefined,
      gwTelemetry: sim.getGravitationalWaveTelemetry(),
      meta,
      trails,
      octreeBounds: includeOctree ? sim.exportOctreeBounds(650, 5) : undefined
    };
  }

  public isEngineLoading(): boolean {
    return this.isLoading;
  }

  public isStepInFlight(): boolean {
    return this.inFlightStep;
  }

  public loadSeeds(
    seeds: BodySeed[],
    configPatch?: Partial<SimulationConfig>,
    includeOctree = false,
    includeVectors = false
  ): void {
    this.epoch++;
    this.inFlightStep = false;
    if (configPatch) {
      this.config = {
        ...this.config,
        ...sanitizeSimulationConfigPatch(configPatch, this.config)
      };
    }

    if (this.worker) {
      this.isLoading = true;
      this.postToWorker({
        type: 'loadSeeds',
        epoch: this.epoch,
        seeds,
        config: this.config,
        includeOctree,
        includeVectors
      });
    } else if (this.fallbackSim) {
      this.isLoading = false;
      this.fallbackSim.config = { ...this.config };
      const t0 = performance.now();
      this.fallbackSim.loadSeeds(seeds);
      this.lastStepMs = performance.now() - t0;
      const frame = this.buildFallbackFrame(
        this.lastStepMs,
        [],
        true,
        true,
        includeOctree,
        includeVectors
      );
      this.applyPackedFrame(frame, 'load');
    }
  }

  public requestStep(
    dt: number,
    substeps: number,
    includeDiagnostics: boolean,
    includeOctree = false,
    includeVectors = false
  ): boolean {
    if (this.isLoading) return false;
    if (this.worker) {
      if (this.inFlightStep) return false;
      this.inFlightStep = true;
      this.postToWorker({
        type: 'step',
        epoch: this.epoch,
        dt,
        substeps,
        includeDiagnostics,
        includeOctree,
        includeVectors
      });
      return true;
    } else if (this.fallbackSim) {
      const t0 = performance.now();
      const collisions = this.fallbackSim.step(dt, substeps, includeVectors);
      this.lastStepMs = performance.now() - t0;
      const frame = this.buildFallbackFrame(
        this.lastStepMs,
        collisions,
        collisions.length > 0,
        includeDiagnostics,
        includeOctree,
        includeVectors
      );
      this.applyPackedFrame(frame, 'step');
      return true;
    }
    return false;
  }

  public addBody(seed: BodySeed, includeOctree = false, includeVectors = false): void {
    if (this.worker) {
      this.postToWorker({
        type: 'addBody',
        epoch: this.epoch,
        seed,
        includeOctree,
        includeVectors
      });
    } else if (this.fallbackSim) {
      const created = this.fallbackSim.addBody(seed);
      const frame = this.buildFallbackFrame(
        this.lastStepMs,
        [],
        true,
        true,
        includeOctree,
        includeVectors
      );
      this.applyPackedFrame(frame, 'add', created.name);
    }
  }

  public removeBody(id: string, includeOctree = false, includeVectors = false): void {
    if (this.worker) {
      this.postToWorker({
        type: 'removeBody',
        epoch: this.epoch,
        id,
        includeOctree,
        includeVectors
      });
    } else if (this.fallbackSim) {
      if (!this.fallbackSim.removeBody(id)) return;
      const frame = this.buildFallbackFrame(
        this.lastStepMs,
        [],
        true,
        true,
        includeOctree,
        includeVectors
      );
      this.applyPackedFrame(frame, 'remove');
    }
  }

  public updateBody(
    id: string,
    patch: BodyPatch,
    includeOctree = false,
    includeDiagnostics = true,
    includeVectors = false
  ): void {
    if (this.worker) {
      this.postToWorker({
        type: 'updateBody',
        epoch: this.epoch,
        id,
        patch,
        includeOctree,
        includeDiagnostics,
        includeVectors
      });
    } else if (this.fallbackSim) {
      if (!this.fallbackSim.updateBody(id, patch)) return;
      const frame = this.buildFallbackFrame(
        this.lastStepMs,
        [],
        true,
        includeDiagnostics,
        includeOctree,
        includeVectors
      );
      this.applyPackedFrame(frame, 'update');
    }
  }

  public setCircularOrbit(id: string, includeOctree = false, includeVectors = false): void {
    if (this.worker) {
      this.postToWorker({
        type: 'circularOrbit',
        epoch: this.epoch,
        id,
        includeOctree,
        includeVectors
      });
    } else if (this.fallbackSim) {
      if (!this.fallbackSim.setCircularOrbitAroundDominant(id)) return;
      const frame = this.buildFallbackFrame(
        this.lastStepMs,
        [],
        false,
        true,
        includeOctree,
        includeVectors
      );
      this.applyPackedFrame(frame, 'update');
    }
  }

  public applyBodyImpulse(
    id: string,
    deltaV: Vec3,
    includeOctree = false,
    includeVectors = false
  ): void {
    if (this.worker) {
      this.postToWorker({
        type: 'applyImpulse',
        epoch: this.epoch,
        id,
        deltaV,
        includeOctree,
        includeVectors
      });
    } else if (this.fallbackSim) {
      if (!this.fallbackSim.applyBodyImpulse(id, deltaV)) return;
      const frame = this.buildFallbackFrame(
        this.lastStepMs,
        [],
        false,
        true,
        includeOctree,
        includeVectors
      );
      this.applyPackedFrame(frame, 'update');
    }
  }

  public triggerSupernova(
    id: string,
    fragments = 12,
    includeOctree = false,
    includeVectors = false
  ): void {
    if (this.worker) {
      this.postToWorker({
        type: 'supernova',
        epoch: this.epoch,
        id,
        fragments,
        includeOctree,
        includeVectors
      });
    } else if (this.fallbackSim) {
      const evt = this.fallbackSim.triggerSupernova(id, fragments);
      if (!evt) return;
      const frame = this.buildFallbackFrame(
        this.lastStepMs,
        [evt],
        true,
        true,
        includeOctree,
        includeVectors
      );
      this.applyPackedFrame(frame, 'update');
    }
  }

  public collapseToBlackHole(id: string, includeOctree = false, includeVectors = false): void {
    if (this.worker) {
      this.postToWorker({
        type: 'collapseBlackHole',
        epoch: this.epoch,
        id,
        includeOctree,
        includeVectors
      });
    } else if (this.fallbackSim) {
      const evt = this.fallbackSim.collapseToBlackHole(id);
      if (!evt) return;
      const frame = this.buildFallbackFrame(
        this.lastStepMs,
        [evt],
        true,
        true,
        includeOctree,
        includeVectors
      );
      this.applyPackedFrame(frame, 'update');
    }
  }

  public updateConfig(
    patch: Partial<SimulationConfig>,
    includeOctree = false,
    includeDiagnostics = true,
    includeVectors = false
  ): void {
    const safePatch = sanitizeSimulationConfigPatch(patch, this.config);
    this.config = { ...this.config, ...safePatch };
    if (this.worker) {
      this.postToWorker({
        type: 'updateConfig',
        epoch: this.epoch,
        config: safePatch,
        includeOctree,
        includeDiagnostics,
        includeVectors
      });
    } else if (this.fallbackSim) {
      this.fallbackSim.updateConfig(safePatch);
      const frame = this.buildFallbackFrame(
        this.lastStepMs,
        [],
        false,
        includeDiagnostics,
        includeOctree,
        includeVectors
      );
      this.applyPackedFrame(frame, 'config');
    }
  }

  public getSnapshot(): EngineSnapshot {
    return this.latestSnapshot;
  }

  public getBodyIndexById(id: string): number {
    const idx = this.idToIndex.get(id);
    if (idx !== undefined && idx < this.latestSnapshot.count) {
      return idx;
    }
    return -1;
  }

  public getPredictorSnapshots(): PredictorBodySnapshot[] {
    const snap = this.latestSnapshot;
    const out: PredictorBodySnapshot[] = new Array(snap.count);
    for (let i = 0; i < snap.count; i++) {
      const i3 = i * 3;
      const m = snap.meta[i];
      out[i] = {
        id: m?.id ?? `b_${i}`,
        name: m?.name ?? `Body ${i + 1}`,
        mass: snap.masses[i],
        radius: snap.radii[i],
        isBlackHole: (snap.flags[i] & BODY_FLAG_BLACKHOLE) !== 0,
        position: {
          x: snap.positions[i3],
          y: snap.positions[i3 + 1],
          z: snap.positions[i3 + 2]
        },
        velocity: {
          x: snap.velocities[i3],
          y: snap.velocities[i3 + 1],
          z: snap.velocities[i3 + 2]
        }
      };
    }
    return out;
  }

  public getBodyById(id: string): BodyListEntry | null {
    const i = this.getBodyIndexById(id);
    if (i === -1) return null;
    const snap = this.latestSnapshot;
    const i3 = i * 3;
    const m = snap.meta[i];
    const f = snap.flags[i];
    return {
      id: m.id,
      name: m.name,
      color: m.color,
      mass: snap.masses[i],
      radius: snap.radii[i],
      isStar: (f & BODY_FLAG_STAR) !== 0,
      isBlackHole: (f & BODY_FLAG_BLACKHOLE) !== 0,
      speed: Math.hypot(snap.velocities[i3], snap.velocities[i3 + 1], snap.velocities[i3 + 2]),
      position: {
        x: snap.positions[i3],
        y: snap.positions[i3 + 1],
        z: snap.positions[i3 + 2]
      },
      velocity: {
        x: snap.velocities[i3],
        y: snap.velocities[i3 + 1],
        z: snap.velocities[i3 + 2]
      }
    };
  }

  public getBodySpeedById(id: string): number | null {
    const i = this.getBodyIndexById(id);
    if (i === -1) return null;
    const snap = this.latestSnapshot;
    const i3 = i * 3;
    return Math.hypot(snap.velocities[i3], snap.velocities[i3 + 1], snap.velocities[i3 + 2]);
  }

  public getTopBodiesForList(limit = 40): BodyListEntry[] {
    const snap = this.latestSnapshot;
    const entries: BodyListEntry[] = new Array(snap.count);
    for (let i = 0; i < snap.count; i++) {
      const i3 = i * 3;
      const m = snap.meta[i];
      const f = snap.flags[i];
      entries[i] = {
        id: m?.id ?? `b_${i}`,
        name: m?.name ?? `Body ${i + 1}`,
        color: m?.color ?? '#38bdf8',
        mass: snap.masses[i],
        radius: snap.radii[i],
        isStar: (f & BODY_FLAG_STAR) !== 0,
        isBlackHole: (f & BODY_FLAG_BLACKHOLE) !== 0,
        speed: Math.hypot(snap.velocities[i3], snap.velocities[i3 + 1], snap.velocities[i3 + 2]),
        position: {
          x: snap.positions[i3],
          y: snap.positions[i3 + 1],
          z: snap.positions[i3 + 2]
        },
        velocity: {
          x: snap.velocities[i3],
          y: snap.velocities[i3 + 1],
          z: snap.velocities[i3 + 2]
        }
      };
    }

    if (entries.length <= limit) return entries;
    entries.sort((a, b) => {
      if (a.isBlackHole !== b.isBlackHole) return a.isBlackHole ? -1 : 1;
      return b.mass - a.mass;
    });
    return entries.slice(0, limit);
  }

  public getBodiesForShare(limit = 40): CelestialBody[] {
    const top = this.getTopBodiesForList(limit);
    return top.map((item) => ({
      id: item.id,
      name: item.name,
      mass: item.mass,
      radius: item.radius,
      color: item.color,
      isStar: item.isStar,
      isBlackHole: item.isBlackHole,
      position: { ...item.position },
      velocity: { ...item.velocity },
      acceleration: { x: 0, y: 0, z: 0 },
      trail: []
    }));
  }

  /**
   * Xuất toàn bộ thiên thể (không cắt 40 vật như URL Share) phục vụ JSON Snapshot Export.
   */
  public getAllBodiesForExport(): BodySeed[] {
    const snap = this.latestSnapshot;
    const out: BodySeed[] = new Array(snap.count);
    for (let i = 0; i < snap.count; i++) {
      const i3 = i * 3;
      const m = snap.meta[i];
      const f = snap.flags[i];
      out[i] = {
        id: m?.id ?? `b_${i}`,
        name: m?.name ?? `Body ${i + 1}`,
        mass: snap.masses[i],
        radius: snap.radii[i],
        color: m?.color ?? '#38bdf8',
        isStar: (f & BODY_FLAG_STAR) !== 0,
        isBlackHole: (f & BODY_FLAG_BLACKHOLE) !== 0,
        isTidalFragment: (f & BODY_FLAG_TIDAL_FRAGMENT) !== 0,
        position: {
          x: snap.positions[i3],
          y: snap.positions[i3 + 1],
          z: snap.positions[i3 + 2]
        },
        velocity: {
          x: snap.velocities[i3],
          y: snap.velocities[i3 + 1],
          z: snap.velocities[i3 + 2]
        }
      };
    }
    return out;
  }

  public dispose(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.fallbackSim = null;
  }
}
