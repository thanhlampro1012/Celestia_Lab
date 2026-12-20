import type {
  BodySeed,
  CelestialBody,
  CollisionEvent,
  GravitationalWaveTelemetry,
  SimulationConfig,
  SimulationDiagnostics,
  Vec3
} from './nbody';

export const BODY_FLAG_STAR = 1 << 0;
export const BODY_FLAG_BLACKHOLE = 1 << 1;
export const BODY_FLAG_TIDAL_FRAGMENT = 1 << 2;

export type FrameReason = 'load' | 'step' | 'add' | 'remove' | 'update' | 'config';

export interface BodyMetaItem {
  id: string;
  name: string;
  color: string;
}

export interface PackedTrails {
  counts: Uint16Array;
  coords: Float32Array;
}

export type BodyPatch = Partial<
  Pick<CelestialBody, 'name' | 'mass' | 'radius' | 'color' | 'isStar' | 'isBlackHole' | 'velocity'>
>;

export interface PackedFrameData {
  epoch: number;
  count: number;
  elapsedTime: number;
  algorithm: 'direct' | 'barnes-hut';
  stepMs: number;
  meanSpeed: number;
  maxSpeed: number;
  positions: Float32Array;
  velocities: Float32Array;
  accelerations?: Float32Array;
  // Delta static transfer: chỉ gửi khi structureChanged/load/update/config để giảm ~45% GC ở 1.600 sao
  radii?: Float32Array;
  masses?: Float32Array;
  flags?: Uint8Array;
  colorsRgb?: Float32Array;
  collisions: CollisionEvent[];
  diagnostics?: SimulationDiagnostics;
  gwTelemetry?: GravitationalWaveTelemetry;
  meta?: BodyMetaItem[];
  trails?: PackedTrails;
  octreeBounds?: Float32Array;
}

export type WorkerRequest =
  | {
      type: 'loadSeeds';
      epoch: number;
      seeds: BodySeed[];
      config?: Partial<SimulationConfig>;
      includeOctree?: boolean;
      includeVectors?: boolean;
    }
  | {
      type: 'step';
      epoch: number;
      dt: number;
      substeps: number;
      includeDiagnostics: boolean;
      includeOctree: boolean;
      includeVectors?: boolean;
    }
  | {
      type: 'addBody';
      epoch: number;
      seed: BodySeed;
      includeOctree?: boolean;
      includeVectors?: boolean;
    }
  | {
      type: 'removeBody';
      epoch: number;
      id: string;
      includeOctree?: boolean;
      includeVectors?: boolean;
    }
  | {
      type: 'updateBody';
      epoch: number;
      id: string;
      patch: BodyPatch;
      includeOctree?: boolean;
      includeDiagnostics?: boolean;
      includeVectors?: boolean;
    }
  | {
      type: 'circularOrbit';
      epoch: number;
      id: string;
      includeOctree?: boolean;
      includeVectors?: boolean;
    }
  | {
      type: 'applyImpulse';
      epoch: number;
      id: string;
      deltaV: Vec3;
      includeOctree?: boolean;
      includeVectors?: boolean;
    }
  | {
      type: 'supernova';
      epoch: number;
      id: string;
      fragments?: number;
      includeOctree?: boolean;
      includeVectors?: boolean;
    }
  | {
      type: 'collapseBlackHole';
      epoch: number;
      id: string;
      includeOctree?: boolean;
      includeVectors?: boolean;
    }
  | {
      type: 'updateConfig';
      epoch: number;
      config: Partial<SimulationConfig>;
      includeOctree?: boolean;
      includeDiagnostics?: boolean;
      includeVectors?: boolean;
    };

export type WorkerResponse =
  | {
      type: 'frame';
      frame: PackedFrameData;
      reason: FrameReason;
      createdBodyId?: string;
      createdBodyName?: string;
    }
  | {
      type: 'error';
      epoch: number;
      message: string;
    };
