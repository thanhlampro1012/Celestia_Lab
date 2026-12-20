import {
  NBodySimulation,
  sanitizeSimulationConfigPatch,
  type CollisionEvent,
  type SimulationDiagnostics
} from './nbody';
import {
  BODY_FLAG_BLACKHOLE,
  BODY_FLAG_STAR,
  BODY_FLAG_TIDAL_FRAGMENT,
  type BodyMetaItem,
  type PackedFrameData,
  type PackedTrails,
  type WorkerRequest,
  type WorkerResponse
} from './workerProtocol';

interface WorkerScope {
  onmessage: ((ev: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
}

const workerSelf = globalThis as unknown as WorkerScope;
const sim = new NBodySimulation();
let currentEpoch = 0;
let lastStepMs = 0;

// Cache giải mã màu hex -> [r, g, b] tránh tạo hàng trăm nghìn object/string rác mỗi giây ở 1.600 sao
const colorRgbCache = new Map<string, [number, number, number]>();

function hexToRgbTupleCached(hex: string): [number, number, number] {
  const cached = colorRgbCache.get(hex);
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

  if (colorRgbCache.size > 512) {
    colorRgbCache.clear();
  }
  colorRgbCache.set(hex, result);
  return result;
}

function packFrame(
  epoch: number,
  stepMs: number,
  collisions: CollisionEvent[],
  includeMeta: boolean,
  includeStatic: boolean,
  includeDiagnostics: boolean,
  includeOctree: boolean,
  includeVectors: boolean
): { frame: PackedFrameData; transfer: Transferable[] } {
  const bodies = sim.bodies;
  const n = bodies.length;

  const positions = new Float32Array(n * 3);
  const velocities = new Float32Array(n * 3);
  const accelerations = includeVectors && n <= 100 ? new Float32Array(n * 3) : undefined;
  const radii = includeStatic ? new Float32Array(n) : undefined;
  const masses = includeStatic ? new Float32Array(n) : undefined;
  const flags = includeStatic ? new Uint8Array(n) : undefined;
  const colorsRgb = includeStatic ? new Float32Array(n * 3) : undefined;

  let speedSum = 0;
  let maxSpeed = 0;
  const meta: BodyMetaItem[] | undefined = includeMeta ? new Array<BodyMetaItem>(n) : undefined;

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

    if (radii && masses && flags && colorsRgb) {
      radii[i] = b.radius;
      masses[i] = b.mass;

      let f = 0;
      if (b.isStar) f |= BODY_FLAG_STAR;
      if (b.isBlackHole) f |= BODY_FLAG_BLACKHOLE;
      if (b.isTidalFragment) f |= BODY_FLAG_TIDAL_FRAGMENT;
      flags[i] = f;

      const rgb = hexToRgbTupleCached(b.color);
      colorsRgb[i3] = rgb[0];
      colorsRgb[i3 + 1] = rgb[1];
      colorsRgb[i3 + 2] = rgb[2];
    }

    if (meta) {
      meta[i] = { id: b.id, name: b.name, color: b.color };
    }
  }

  const transfer: Transferable[] = [positions.buffer, velocities.buffer];
  if (accelerations) {
    transfer.push(accelerations.buffer);
  }
  if (radii && masses && flags && colorsRgb) {
    transfer.push(radii.buffer, masses.buffer, flags.buffer, colorsRgb.buffer);
  }

  let trails: PackedTrails | undefined;
  if (sim.config.enableTrails && n <= 100) {
    const counts = new Uint16Array(n);
    let totalPts = 0;
    for (let i = 0; i < n; i++) {
      const len = bodies[i].trail.length;
      counts[i] = len;
      totalPts += len;
    }
    const coords = new Float32Array(totalPts * 3);
    let cursor = 0;
    for (let i = 0; i < n; i++) {
      const tr = bodies[i].trail;
      for (let k = 0; k < tr.length; k++) {
        coords[cursor++] = tr[k].x;
        coords[cursor++] = tr[k].y;
        coords[cursor++] = tr[k].z;
      }
    }
    trails = { counts, coords };
    transfer.push(counts.buffer, coords.buffer);
  }

  let diagnostics: SimulationDiagnostics | undefined;
  if (includeDiagnostics) {
    diagnostics = sim.computeDiagnostics();
  }

  let octreeBounds: Float32Array | undefined;
  if (includeOctree) {
    octreeBounds = sim.exportOctreeBounds(650, 5);
    transfer.push(octreeBounds.buffer);
  }

  const frame: PackedFrameData = {
    epoch,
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
    diagnostics,
    gwTelemetry: sim.getGravitationalWaveTelemetry(),
    meta,
    trails,
    octreeBounds
  };

  return { frame, transfer };
}

workerSelf.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    switch (msg.type) {
      case 'loadSeeds': {
        currentEpoch = msg.epoch;
        if (msg.config) {
          sim.config = {
            ...sim.config,
            ...sanitizeSimulationConfigPatch(msg.config, sim.config)
          };
        }
        const t0 = performance.now();
        sim.loadSeeds(msg.seeds);
        lastStepMs = performance.now() - t0;
        const { frame, transfer } = packFrame(
          currentEpoch,
          lastStepMs,
          [],
          true,
          true,
          true,
          Boolean(msg.includeOctree),
          Boolean(msg.includeVectors)
        );
        workerSelf.postMessage({ type: 'frame', frame, reason: 'load' }, transfer);
        break;
      }

      case 'step': {
        if (msg.epoch !== currentEpoch) return;
        const t0 = performance.now();
        const collisions = sim.step(msg.dt, msg.substeps, Boolean(msg.includeVectors));
        lastStepMs = performance.now() - t0;
        const hasEvents = collisions.length > 0;
        const { frame, transfer } = packFrame(
          currentEpoch,
          lastStepMs,
          collisions,
          hasEvents,
          hasEvents,
          msg.includeDiagnostics,
          msg.includeOctree,
          Boolean(msg.includeVectors)
        );
        workerSelf.postMessage({ type: 'frame', frame, reason: 'step' }, transfer);
        break;
      }

      case 'addBody': {
        if (msg.epoch !== currentEpoch) return;
        const created = sim.addBody(msg.seed);
        const { frame, transfer } = packFrame(
          currentEpoch,
          lastStepMs,
          [],
          true,
          true,
          true,
          Boolean(msg.includeOctree),
          Boolean(msg.includeVectors)
        );
        workerSelf.postMessage(
          {
            type: 'frame',
            frame,
            reason: 'add',
            createdBodyId: created.id,
            createdBodyName: created.name
          },
          transfer
        );
        break;
      }

      case 'removeBody': {
        if (msg.epoch !== currentEpoch) return;
        const removed = sim.removeBody(msg.id);
        if (!removed) return;
        const { frame, transfer } = packFrame(
          currentEpoch,
          lastStepMs,
          [],
          true,
          true,
          true,
          Boolean(msg.includeOctree),
          Boolean(msg.includeVectors)
        );
        workerSelf.postMessage({ type: 'frame', frame, reason: 'remove' }, transfer);
        break;
      }

      case 'updateBody': {
        if (msg.epoch !== currentEpoch) return;
        const updated = sim.updateBody(msg.id, msg.patch);
        if (!updated) return;
        const { frame, transfer } = packFrame(
          currentEpoch,
          lastStepMs,
          [],
          true,
          true,
          msg.includeDiagnostics ?? true,
          Boolean(msg.includeOctree),
          Boolean(msg.includeVectors)
        );
        workerSelf.postMessage({ type: 'frame', frame, reason: 'update' }, transfer);
        break;
      }

      case 'circularOrbit': {
        if (msg.epoch !== currentEpoch) return;
        if (!sim.setCircularOrbitAroundDominant(msg.id)) return;
        const { frame, transfer } = packFrame(
          currentEpoch,
          lastStepMs,
          [],
          false,
          false,
          true,
          Boolean(msg.includeOctree),
          Boolean(msg.includeVectors)
        );
        workerSelf.postMessage({ type: 'frame', frame, reason: 'update' }, transfer);
        break;
      }

      case 'applyImpulse': {
        if (msg.epoch !== currentEpoch) return;
        if (!sim.applyBodyImpulse(msg.id, msg.deltaV)) return;
        const { frame, transfer } = packFrame(
          currentEpoch,
          lastStepMs,
          [],
          false,
          false,
          true,
          Boolean(msg.includeOctree),
          Boolean(msg.includeVectors)
        );
        workerSelf.postMessage({ type: 'frame', frame, reason: 'update' }, transfer);
        break;
      }

      case 'supernova': {
        if (msg.epoch !== currentEpoch) return;
        const evt = sim.triggerSupernova(msg.id, msg.fragments ?? 12);
        if (!evt) return;
        const { frame, transfer } = packFrame(
          currentEpoch,
          lastStepMs,
          [evt],
          true,
          true,
          true,
          Boolean(msg.includeOctree),
          Boolean(msg.includeVectors)
        );
        workerSelf.postMessage({ type: 'frame', frame, reason: 'update' }, transfer);
        break;
      }

      case 'collapseBlackHole': {
        if (msg.epoch !== currentEpoch) return;
        const evt = sim.collapseToBlackHole(msg.id);
        if (!evt) return;
        const { frame, transfer } = packFrame(
          currentEpoch,
          lastStepMs,
          [evt],
          true,
          true,
          true,
          Boolean(msg.includeOctree),
          Boolean(msg.includeVectors)
        );
        workerSelf.postMessage({ type: 'frame', frame, reason: 'update' }, transfer);
        break;
      }

      case 'updateConfig': {
        if (msg.epoch !== currentEpoch) return;
        sim.updateConfig(msg.config);
        const { frame, transfer } = packFrame(
          currentEpoch,
          lastStepMs,
          [],
          false,
          true,
          msg.includeDiagnostics ?? true,
          Boolean(msg.includeOctree),
          Boolean(msg.includeVectors)
        );
        workerSelf.postMessage({ type: 'frame', frame, reason: 'config' }, transfer);
        break;
      }
    }
  } catch (err) {
    workerSelf.postMessage({
      type: 'error',
      epoch: currentEpoch,
      message: err instanceof Error ? err.message : String(err)
    });
  }
};
