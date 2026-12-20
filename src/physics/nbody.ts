/**
 * Lõi vật lý N-body 3D v5.0 hỗ trợ:
 * - Tích phân Velocity Verlet (bậc 2) và Yoshida (bậc 4) + Implicit Midpoint Kick đối xứng thời gian cho GR 1PN.
 * - Tự động chuyển giữa Direct O(N²) chính xác và Barnes-Hut Octree O(N log N) + Adaptive Close-Encounter Substepping.
 * - Hiệu ứng Tương đối rộng 1PN có ISCO thực (r_cut = 0.25 R_s, đối xứng cặp khối lượng M1+M2)
 *   + 2.5PN Peters-Mathews Gravitational-Wave Inspiral & Quadrupole Strain h+(t)/h×(t).
 * - Giới hạn Roche & Xé Toạc Thủy Triều (TDE — bù delta năng lượng chuẩn, giữ lịch sử Energy Drift).
 * - Va chạm Spatial Hash Grid O(N), phát sự kiện Merger sóng hấp dẫn và hỗ trợ Đốt Động Cơ (Delta-V Impulse).
 */

import { BarnesHutOctree } from './barnesHut';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type BodyKind = 'planet' | 'star' | 'blackhole';
export type IntegratorMode = 'auto' | 'direct' | 'barnes-hut';
export type SymplecticScheme = 'verlet' | 'yoshida4';
export type SimulationEventKind = 'collision' | 'supernova' | 'collapse' | 'tidal' | 'merger';

export interface GravitationalWaveSource {
  position: Vec3;
  amplitude: number; // 0..1.5 chuẩn hóa cho Gravity Well 3D & Audio
  frequency: number; // tần số góc sóng hấp dẫn (rad/s mô phỏng)
  phase: number;
  isBurst?: boolean;
}

export interface GravitationalWaveTelemetry {
  strainPlus: number;
  strainCross: number;
  frequency: number; // Hz mô phỏng (~2 * f_orb)
  amplitude: number;
  radiatedPower: number;
  sources: GravitationalWaveSource[];
}

export interface CelestialBody {
  id: string;
  name: string;
  mass: number;
  radius: number;
  color: string;
  isStar: boolean;
  isBlackHole: boolean;
  position: Vec3;
  velocity: Vec3;
  acceleration: Vec3;
  trail: Vec3[];
  tidalStress?: number;
  isTidalFragment?: boolean;
  collisionCooldown?: number;
}

export interface BodySeed {
  id?: string;
  name: string;
  mass: number;
  radius: number;
  color: string;
  isStar?: boolean;
  isBlackHole?: boolean;
  position: Vec3;
  velocity: Vec3;
  isTidalFragment?: boolean;
}

export interface CollisionEvent {
  kind?: SimulationEventKind;
  survivorId: string;
  absorbedId: string;
  position: Vec3;
  color: string;
  impactEnergy: number;
  createdStar?: boolean;
  fragmentCount?: number;
}

export interface SimulationDiagnostics {
  kineticEnergy: number;
  potentialEnergy: number;
  totalEnergy: number;
  centerOfMass: Vec3;
  meanSpeed: number;
  maxSpeed: number;
  angularMomentumMag: number;
  virialRatio: number;
  energyDriftPct: number;
}

export interface SimulationConfig {
  G: number;
  softening: number;
  enableCollisions: boolean;
  enableTrails: boolean;
  maxTrailPoints: number;
  integratorMode: IntegratorMode;
  symplecticScheme: SymplecticScheme;
  barnesHutThreshold: number;
  theta: number;
  enableRelativity?: boolean;
  enableGravitationalWaves?: boolean;
  enableTidalDisruption?: boolean;
}

function finiteOr(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}

function clampFinite(v: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

export function sanitizeSimulationConfigPatch(
  patch: Partial<SimulationConfig>,
  current: SimulationConfig
): Partial<SimulationConfig> {
  const out: Partial<SimulationConfig> = { ...patch };
  if (patch.G !== undefined) {
    out.G = clampFinite(patch.G, 0.05, 10, current.G);
  }
  if (patch.softening !== undefined) {
    out.softening = clampFinite(patch.softening, 0.001, 5, current.softening);
  }
  if (patch.theta !== undefined) {
    out.theta = clampFinite(patch.theta, 0, 1.5, current.theta);
  }
  if (patch.barnesHutThreshold !== undefined) {
    out.barnesHutThreshold = Math.round(
      clampFinite(patch.barnesHutThreshold, 16, 512, current.barnesHutThreshold)
    );
  }
  return out;
}

function hashGridCell(cx: number, cy: number, cz: number): number {
  let h = Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663) ^ Math.imul(cz, 83492791);
  return h | 0;
}

// Tốc độ ánh sáng hiệu chuẩn cho đơn vị mô phỏng (với G=1, M_BH=850 -> R_s ≈ 2.17, R_ISCO ≈ 6.5)
export const RELATIVITY_SPEED_OF_LIGHT = 28;
const RELATIVITY_C_SQ = RELATIVITY_SPEED_OF_LIGHT * RELATIVITY_SPEED_OF_LIGHT;
const RELATIVITY_C_5 =
  RELATIVITY_C_SQ * RELATIVITY_C_SQ * RELATIVITY_SPEED_OF_LIGHT;
// Hệ số khuếch đại tương đối tính 2.5PN để hệ Hố đen đôi inspiral -> chirp -> merger trong ~12–18 giây mô phỏng
export const GW_RADIATION_CALIBRATION = 8.0;

// Hệ số Roche hiệu dụng (hiệu chuẩn theo bán kính hiển thị 3D để hành tinh bình thường an toàn và TDE diễn ra sát cận điểm)
export const ROCHE_SCALE_FACTOR = 1.15;

// Hệ số Yoshida bậc 4 (symplectic, đối xứng thời gian)
const CBRT2 = Math.cbrt(2);
const YOSHIDA_W1 = 1 / (2 - CBRT2);
const YOSHIDA_W0 = -CBRT2 / (2 - CBRT2);
const YOSHIDA_C = [
  YOSHIDA_W1 * 0.5,
  (YOSHIDA_W0 + YOSHIDA_W1) * 0.5,
  (YOSHIDA_W0 + YOSHIDA_W1) * 0.5,
  YOSHIDA_W1 * 0.5
] as const;
const YOSHIDA_D = [YOSHIDA_W1, YOSHIDA_W0, YOSHIDA_W1] as const;

export class NBodySimulation {
  public bodies: CelestialBody[] = [];
  public elapsedTime = 0;
  public config: SimulationConfig;
  public lastAlgorithmUsed: 'direct' | 'barnes-hut' = 'direct';

  private idCounter = 1;
  private trailTickCounter = 0;
  private initialTotalEnergy: number | null = null;
  private octreeValidForCurrentPos = false;
  private newtonAccelValid = false;
  private readonly octree = new BarnesHutOctree(8192);
  private gwBursts: Array<{
    position: Vec3;
    amplitude: number;
    frequency: number;
    createdAt: number;
  }> = [];
  private lastGwTelemetry: GravitationalWaveTelemetry = {
    strainPlus: 0,
    strainCross: 0,
    frequency: 0,
    amplitude: 0,
    radiatedPower: 0,
    sources: []
  };
  // Mảng scratch tái sử dụng tránh cấp phát rác GC mỗi bước mô phỏng
  private readonly gwHeavyIndices: number[] = [];
  private readonly gwCompactIndices: number[] = [];

  // Bộ đệm phẳng tái sử dụng cho Barnes-Hut & Implicit Midpoint GR
  private scratchCap = 0;
  private scratchX = new Float64Array(0);
  private scratchY = new Float64Array(0);
  private scratchZ = new Float64Array(0);
  private scratchM = new Float64Array(0);
  private scratchAx = new Float64Array(0);
  private scratchAy = new Float64Array(0);
  private scratchAz = new Float64Array(0);
  private newtonAx = new Float64Array(0);
  private newtonAy = new Float64Array(0);
  private newtonAz = new Float64Array(0);
  private vStartX = new Float64Array(0);
  private vStartY = new Float64Array(0);
  private vStartZ = new Float64Array(0);
  private vMidX = new Float64Array(0);
  private vMidY = new Float64Array(0);
  private vMidZ = new Float64Array(0);

  constructor(config?: Partial<SimulationConfig>) {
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
  }

  private ensureScratch(n: number): void {
    if (n <= this.scratchCap) return;
    let next = Math.max(64, this.scratchCap || 64);
    while (next < n) next *= 2;
    this.scratchCap = next;
    this.scratchX = new Float64Array(next);
    this.scratchY = new Float64Array(next);
    this.scratchZ = new Float64Array(next);
    this.scratchM = new Float64Array(next);
    this.scratchAx = new Float64Array(next);
    this.scratchAy = new Float64Array(next);
    this.scratchAz = new Float64Array(next);
    this.newtonAx = new Float64Array(next);
    this.newtonAy = new Float64Array(next);
    this.newtonAz = new Float64Array(next);
    this.vStartX = new Float64Array(next);
    this.vStartY = new Float64Array(next);
    this.vStartZ = new Float64Array(next);
    this.vMidX = new Float64Array(next);
    this.vMidY = new Float64Array(next);
    this.vMidZ = new Float64Array(next);
  }

  private allocateUniqueId(preferred?: string): string {
    if (preferred && !this.bodies.some((b) => b.id === preferred)) {
      const match = /^body_(\d+)$/.exec(preferred);
      if (match) {
        const num = Number(match[1]);
        if (num >= this.idCounter) this.idCounter = num + 1;
      }
      return preferred;
    }
    let candidate = `body_${this.idCounter++}`;
    while (this.bodies.some((b) => b.id === candidate)) {
      candidate = `body_${this.idCounter++}`;
    }
    return candidate;
  }

  public shouldUseBarnesHut(): boolean {
    if (this.config.integratorMode === 'barnes-hut') return true;
    if (this.config.integratorMode === 'direct') return false;
    return this.bodies.length > this.config.barnesHutThreshold;
  }

  public loadSeeds(seeds: BodySeed[]): void {
    this.bodies = [];
    this.elapsedTime = 0;
    this.idCounter = 1;
    this.trailTickCounter = 0;
    this.initialTotalEnergy = null;
    this.octreeValidForCurrentPos = false;
    this.newtonAccelValid = false;
    this.gwBursts = [];

    const recordInitialTrail = this.config.enableTrails && seeds.length <= 100;
    for (const seed of seeds) {
      this.bodies.push(this.createBodyFromSeed(seed, recordInitialTrail));
    }
    this.recomputeAccelerations();
    const initDiag = this.computeDiagnostics();
    this.initialTotalEnergy = initDiag.totalEnergy;
    this.updateGravitationalWaveTelemetry();
  }

  private createBodyFromSeed(seed: BodySeed, recordTrail: boolean): CelestialBody {
    const isBlackHole = Boolean(seed.isBlackHole);
    const isStar = isBlackHole ? false : Boolean(seed.isStar);
    const px = finiteOr(seed.position.x, 0);
    const py = finiteOr(seed.position.y, 0);
    const pz = finiteOr(seed.position.z, 0);
    return {
      id: this.allocateUniqueId(seed.id),
      name: seed.name || 'Celestial Body',
      mass: Math.max(0.001, finiteOr(seed.mass, 1)),
      radius: Math.max(0.18, Math.min(16, finiteOr(seed.radius, 0.7))),
      color: seed.color || '#38bdf8',
      isStar,
      isBlackHole,
      position: { x: px, y: py, z: pz },
      velocity: {
        x: finiteOr(seed.velocity.x, 0),
        y: finiteOr(seed.velocity.y, 0),
        z: finiteOr(seed.velocity.z, 0)
      },
      acceleration: { x: 0, y: 0, z: 0 },
      trail: recordTrail ? [{ x: px, y: py, z: pz }] : [],
      tidalStress: 0,
      isTidalFragment: Boolean(seed.isTidalFragment),
      collisionCooldown: 0
    };
  }

  public addBody(seed: BodySeed): CelestialBody {
    const recordTrail = this.config.enableTrails && this.bodies.length < 100;
    const body = this.createBodyFromSeed(seed, recordTrail);
    this.bodies.push(body);
    this.recomputeAccelerations();
    this.initialTotalEnergy = this.computeDiagnostics().totalEnergy;
    return body;
  }

  public updateConfig(patch: Partial<SimulationConfig>): void {
    const sanitizedPatch = sanitizeSimulationConfigPatch(patch, this.config);

    const physicsChanged =
      (sanitizedPatch.G !== undefined && sanitizedPatch.G !== this.config.G) ||
      (sanitizedPatch.softening !== undefined && sanitizedPatch.softening !== this.config.softening) ||
      (sanitizedPatch.theta !== undefined && sanitizedPatch.theta !== this.config.theta) ||
      (sanitizedPatch.integratorMode !== undefined &&
        sanitizedPatch.integratorMode !== this.config.integratorMode) ||
      (sanitizedPatch.enableRelativity !== undefined &&
        sanitizedPatch.enableRelativity !== this.config.enableRelativity) ||
      (sanitizedPatch.enableGravitationalWaves !== undefined &&
        sanitizedPatch.enableGravitationalWaves !== this.config.enableGravitationalWaves);

    this.config = { ...this.config, ...sanitizedPatch };
    if (sanitizedPatch.enableTrails === false) {
      for (const b of this.bodies) b.trail = [];
    }
    this.recomputeAccelerations();
    if (physicsChanged && this.bodies.length > 0) {
      this.initialTotalEnergy = this.computeDiagnostics().totalEnergy;
    }
    this.updateGravitationalWaveTelemetry();
  }

  public removeBody(id: string): boolean {
    const idx = this.bodies.findIndex((b) => b.id === id);
    if (idx === -1) return false;
    this.bodies.splice(idx, 1);
    this.recomputeAccelerations();
    this.initialTotalEnergy = this.bodies.length > 0 ? this.computeDiagnostics().totalEnergy : null;
    return true;
  }

  public updateBody(
    id: string,
    patch: Partial<
      Pick<CelestialBody, 'name' | 'mass' | 'radius' | 'color' | 'isStar' | 'isBlackHole' | 'velocity'>
    >
  ): CelestialBody | null {
    const body = this.bodies.find((b) => b.id === id);
    if (!body) return null;
    if (typeof patch.name === 'string' && patch.name.trim().length > 0) {
      body.name = patch.name.trim().slice(0, 24);
    }
    if (typeof patch.mass === 'number' && Number.isFinite(patch.mass)) {
      body.mass = Math.max(0.005, Math.min(5000, patch.mass));
    }
    if (typeof patch.radius === 'number' && Number.isFinite(patch.radius)) {
      body.radius = Math.max(0.18, Math.min(16, patch.radius));
    }
    if (typeof patch.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(patch.color)) {
      body.color = patch.color;
    }
    if (typeof patch.isBlackHole === 'boolean') {
      body.isBlackHole = patch.isBlackHole;
      if (body.isBlackHole) body.isStar = false;
    }
    if (typeof patch.isStar === 'boolean' && !body.isBlackHole) {
      body.isStar = patch.isStar;
    }
    if (patch.velocity) {
      body.velocity.x = finiteOr(patch.velocity.x, body.velocity.x);
      body.velocity.y = finiteOr(patch.velocity.y, body.velocity.y);
      body.velocity.z = finiteOr(patch.velocity.z, body.velocity.z);
    }
    this.recomputeAccelerations();
    this.initialTotalEnergy = this.computeDiagnostics().totalEnergy;
    return body;
  }

  /**
   * Đưa thiên thể vào quỹ đạo tròn tức thì quanh thiên thể hút chi phối nhất theo gia tốc thực M / (r² + ε²).
   */
  public setCircularOrbitAroundDominant(id: string): boolean {
    const body = this.bodies.find((b) => b.id === id);
    if (!body || this.bodies.length < 2) return false;

    const eps2 = this.config.softening * this.config.softening;
    let dominant: CelestialBody | null = null;
    let bestAccelHeavier = -1;
    let fallback: CelestialBody | null = null;
    let bestAccelAny = -1;
    for (const other of this.bodies) {
      if (other.id === body.id) continue;
      const dx = other.position.x - body.position.x;
      const dy = other.position.y - body.position.y;
      const dz = other.position.z - body.position.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq < 1e-8) continue;
      const accel = other.mass / (distSq + eps2);
      if (accel > bestAccelAny) {
        bestAccelAny = accel;
        fallback = other;
      }
      if (other.mass >= body.mass * 1.05 && accel > bestAccelHeavier) {
        bestAccelHeavier = accel;
        dominant = other;
      }
    }
    if (!dominant) dominant = fallback;
    if (!dominant) return false;

    const rx = body.position.x - dominant.position.x;
    const ry = body.position.y - dominant.position.y;
    const rz = body.position.z - dominant.position.z;
    const r = Math.hypot(rx, ry, rz);
    if (r < 1e-4) return false;

    // Vector tiếp tuyến nằm gần mặt phẳng quỹ đạo XZ (vuông góc r và trục Y)
    let tx = -rz;
    let ty = 0;
    let tz = rx;
    const tLen = Math.hypot(tx, ty, tz);
    if (tLen < 1e-4) {
      tx = 1;
      ty = 0;
      tz = 0;
    } else {
      tx /= tLen;
      tz /= tLen;
    }

    const softDistSq = r * r + eps2;
    const vCirc = Math.sqrt(
      (this.config.G * (dominant.mass + body.mass) * r * r) / Math.pow(softDistSq, 1.5)
    );
    body.velocity.x = dominant.velocity.x + tx * vCirc;
    body.velocity.y = dominant.velocity.y + ty * vCirc;
    body.velocity.z = dominant.velocity.z + tz * vCirc;

    this.recomputeAccelerations();
    this.initialTotalEnergy = this.computeDiagnostics().totalEnergy;
    return true;
  }

  /**
   * Thực thi đốt động cơ tức thời (Delta-V Impulse Burn) cho Hohmann Transfer / Maneuver Planner.
   */
  public applyBodyImpulse(id: string, dv: Vec3): boolean {
    const body = this.bodies.find((b) => b.id === id);
    if (!body) return false;
    const energyBefore =
      this.initialTotalEnergy !== null ? this.computeDiagnostics().totalEnergy : null;
    body.velocity.x += finiteOr(dv.x, 0);
    body.velocity.y += finiteOr(dv.y, 0);
    body.velocity.z += finiteOr(dv.z, 0);
    this.recomputeAccelerations();
    if (this.initialTotalEnergy !== null && energyBefore !== null) {
      const energyAfter = this.computeDiagnostics().totalEnergy;
      this.initialTotalEnergy += energyAfter - energyBefore;
    }
    this.updateGravitationalWaveTelemetry();
    return true;
  }

  /**
   * Kích hoạt Siêu Tân Tinh (Supernova): nổ tung thiên thể thành các cặp mảnh đối tâm,
   * bảo toàn tuyệt đối tổng khối lượng, tâm khối và tổng động lượng cho mọi kích thước vật thể.
   */
  public triggerSupernova(id: string, fragmentCount = 12): CollisionEvent | null {
    const idx = this.bodies.findIndex((b) => b.id === id);
    if (idx === -1) return null;
    const target = this.bodies[idx];
    const originPos = { ...target.position };
    const originVel = { ...target.velocity };
    const originMass = target.mass;
    const originRadius = target.radius;
    const originColor = target.color;

    this.bodies.splice(idx, 1);

    let pairs = Math.max(2, Math.min(10, Math.floor(fragmentCount / 2)));
    while (pairs > 1 && originMass / (pairs * 2) < 0.002) {
      pairs--;
    }
    const actualCount = pairs * 2;
    const fragMass = originMass / actualCount;
    const fragRadius = Math.max(0.22, Math.cbrt((originRadius ** 3) / actualCount) * 0.9);
    const ejectSpeed = Math.min(12, Math.max(2.6, Math.sqrt(originMass) * 0.42));
    const palette = ['#fef08a', '#fb923c', '#f43f5e', '#38bdf8', '#c084fc'];

    // Phân bố trên bán cầu bắc yDir ∈ (0, 1) rồi phản xạ đối tâm ±1 -> phủ đều toàn cầu không trùng lặp
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const recordTrail = this.config.enableTrails && this.bodies.length + actualCount <= 100;
    const chordMinOffset = (fragRadius * 2.25) / Math.sin(Math.PI / Math.max(3, pairs));
    const offset = Math.max(originRadius * 1.35 + fragRadius * 1.25, chordMinOffset);

    for (let k = 0; k < pairs; k++) {
      const yDir = (k + 0.5) / pairs;
      const rHoriz = Math.sqrt(Math.max(0, 1 - yDir * yDir));
      const theta = goldenAngle * k;
      const dx = Math.cos(theta) * rHoriz;
      const dy = yDir * 0.52;
      const dz = Math.sin(theta) * rHoriz;
      const dLen = Math.hypot(dx, dy, dz) || 1;
      const nx = dx / dLen;
      const ny = dy / dLen;
      const nz = dz / dLen;

      for (const sign of [1, -1] as const) {
        this.bodies.push(
          this.createBodyFromSeed(
            {
              name: `${target.name.slice(0, 10)}-SN${k * 2 + (sign > 0 ? 1 : 2)}`,
              mass: fragMass,
              radius: fragRadius,
              color: palette[(k * 2 + (sign > 0 ? 0 : 1)) % palette.length],
              isStar: fragMass >= 120,
              isTidalFragment: true,
              position: {
                x: originPos.x + nx * offset * sign,
                y: originPos.y + ny * offset * sign,
                z: originPos.z + nz * offset * sign
              },
              velocity: {
                x: originVel.x + nx * ejectSpeed * sign,
                y: originVel.y + ny * ejectSpeed * sign,
                z: originVel.z + nz * ejectSpeed * sign
              }
            },
            recordTrail
          )
        );
      }
    }

    this.recomputeAccelerations();
    this.initialTotalEnergy = this.computeDiagnostics().totalEnergy;
    this.recordGwBurst(originPos, Math.min(1.0, Math.max(0.35, Math.sqrt(originMass) * 0.045)), 1.6);

    return {
      kind: 'supernova',
      survivorId: id,
      absorbedId: id,
      position: originPos,
      color: originColor,
      impactEnergy: 0.5 * originMass * ejectSpeed * ejectSpeed,
      fragmentCount: actualCount
    };
  }

  /**
   * Sụp đổ hấp dẫn thiên thể thành Hố đen tại chỗ.
   */
  public collapseToBlackHole(id: string): CollisionEvent | null {
    const body = this.bodies.find((b) => b.id === id);
    if (!body) return null;
    body.isBlackHole = true;
    body.isStar = false;
    body.mass = Math.max(body.mass * 2.2, 480);
    body.radius = Math.max(1.8, Math.min(4.2, Math.cbrt(body.mass) * 0.34));
    body.color = '#fb923c';
    body.tidalStress = 0;
    if (!body.name.includes('*')) {
      body.name = `${body.name.slice(0, 18)}*`;
    }
    this.recomputeAccelerations();
    this.initialTotalEnergy = this.computeDiagnostics().totalEnergy;
    this.recordGwBurst(body.position, Math.min(1.2, Math.max(0.5, Math.sqrt(body.mass) * 0.04)), 2.2);
    return {
      kind: 'collapse',
      survivorId: body.id,
      absorbedId: body.id,
      position: { ...body.position },
      color: '#fb923c',
      impactEnergy: body.mass * 1.5
    };
  }

  /**
   * Bước mô phỏng chính hỗ trợ Velocity Verlet (bậc 2), Yoshida (bậc 4), Adaptive Close-Encounter Substepping,
   * GR 1PN đối xứng thời gian, 2.5PN Gravitational-Wave Inspiral và tua ngược thời gian (dt < 0).
   */
  public step(dt: number, substeps = 4, needAccelerations = false): CollisionEvent[] {
    if (!Number.isFinite(dt) || dt === 0 || this.bodies.length === 0) return [];
    const baseSubsteps = Math.max(1, Math.min(32, Math.floor(substeps)));
    const safeSubsteps = this.computeAdaptiveSubsteps(dt, baseSubsteps);
    const h = dt / safeSubsteps;
    const events: CollisionEvent[] = [];
    const useYoshida = this.config.symplecticScheme === 'yoshida4';
    const useRelOrGw = Boolean(this.config.enableRelativity || this.config.enableGravitationalWaves);

    if (!useYoshida && useRelOrGw && !this.newtonAccelValid) {
      this.recomputeNewtonianAccelerations();
    }

    for (let s = 0; s < safeSubsteps; s++) {
      if (useYoshida) {
        this.stepYoshida4(h, useRelOrGw);
      } else {
        this.stepVerlet(h, useRelOrGw);
      }

      this.elapsedTime += h;

      // Khi tua ngược thời gian (dt < 0), không gộp va chạm hay xé thủy triều để giữ tính thuận nghịch
      if (h > 0) {
        // Giảm dần thời gian miễn nhiễm va chạm giữa các mảnh TDE mới sinh
        for (let i = 0; i < this.bodies.length; i++) {
          const cd = this.bodies[i].collisionCooldown;
          if (cd && cd > 0) {
            this.bodies[i].collisionCooldown = Math.max(0, cd - h);
          }
        }

        let structureMutated = false;

        if (this.config.enableCollisions) {
          const stepCollisions = this.resolveCollisions();
          if (stepCollisions.length > 0) {
            events.push(...stepCollisions);
            structureMutated = true;
          }
        }

        if (this.config.enableTidalDisruption && this.bodies.length >= 2) {
          const tidalEvents = this.resolveTidalDisruptions(h);
          if (tidalEvents.length > 0) {
            events.push(...tidalEvents);
            structureMutated = true;
          }
        }

        if (structureMutated) {
          this.recomputeAccelerations();
        }
      }
    }

    // Chỉ tính lại gia tốc sau Yoshida4 khi thực sự cần hiển thị Vector 3D hoặc khi Verlet + GR cần đồng bộ a(r, v)
    if (this.bodies.length > 0) {
      if (useYoshida && needAccelerations) {
        this.recomputeAccelerations();
      } else if (!useYoshida && useRelOrGw) {
        this.syncTotalAccelFromNewton(dt > 0);
      }
    }

    this.updateGravitationalWaveTelemetry();

    this.trailTickCounter++;
    if (this.config.enableTrails && this.bodies.length <= 100 && this.trailTickCounter % 2 === 0) {
      const maxPts = this.config.maxTrailPoints;
      if (dt > 0) {
        for (let i = 0; i < this.bodies.length; i++) {
          const b = this.bodies[i];
          b.trail.push({ x: b.position.x, y: b.position.y, z: b.position.z });
          if (b.trail.length > maxPts) {
            b.trail.splice(0, b.trail.length - maxPts);
          }
        }
      } else {
        // Khi tua ngược thời gian, rút gọn vệt quỹ đạo cũ thay vì vẽ đè ngược lên
        for (let i = 0; i < this.bodies.length; i++) {
          const b = this.bodies[i];
          if (b.trail.length > 1) {
            b.trail.pop();
          }
        }
      }
    }

    return events;
  }

  /**
   * Adaptive Close-Encounter Substepping: tự động chia mịn bước thời gian khi 2 thiên thể tiếp cận cực cận
   * hoặc chịu gia tốc thủy triều/tương đối tính rất lớn (chỉ kích hoạt cho hệ N <= 120).
   */
  private computeAdaptiveSubsteps(dt: number, baseSubsteps: number): number {
    const n = this.bodies.length;
    if (n < 2 || n > 120) return baseSubsteps;
    const absH = Math.abs(dt) / baseSubsteps;
    if (absH <= 1e-6) return baseSubsteps;

    let maxDynRate = 0;
    for (let i = 0; i < n; i++) {
      const b = this.bodies[i];
      const aMag = Math.hypot(b.acceleration.x, b.acceleration.y, b.acceleration.z);
      if (aMag < 8) continue;
      const vScale = Math.max(2.0, Math.hypot(b.velocity.x, b.velocity.y, b.velocity.z));
      const rate = aMag / vScale;
      if (rate > maxDynRate) maxDynRate = rate;
    }

    // Nếu thay đổi vận tốc tương đối trong 1 substep vượt ngưỡng 14%, chia mịn bước tối đa 3× (cap 24)
    const stepFrac = maxDynRate * absH;
    if (stepFrac <= 0.14) return baseSubsteps;
    const mult = Math.min(3, Math.ceil(stepFrac / 0.14));
    return Math.min(24, baseSubsteps * mult);
  }

  private stepVerlet(h: number, useRelOrGw: boolean): void {
    const bodies = this.bodies;
    const n = bodies.length;
    const halfH = 0.5 * h;

    if (!useRelOrGw) {
      for (let i = 0; i < n; i++) {
        const b = bodies[i];
        b.velocity.x += halfH * b.acceleration.x;
        b.velocity.y += halfH * b.acceleration.y;
        b.velocity.z += halfH * b.acceleration.z;

        b.position.x += b.velocity.x * h;
        b.position.y += b.velocity.y * h;
        b.position.z += b.velocity.z * h;
      }

      this.recomputeNewtonianAccelerations();

      for (let i = 0; i < n; i++) {
        const b = bodies[i];
        b.velocity.x += halfH * b.acceleration.x;
        b.velocity.y += halfH * b.acceleration.y;
        b.velocity.z += halfH * b.acceleration.z;
      }
      return;
    }

    // Verlet với Implicit Midpoint Kick 2 vòng lặp cho GR 1PN -> đối xứng thời gian tuyệt đối ngay cả khi N > 2
    const includeGw = Boolean(this.config.enableGravitationalWaves && h > 0);
    this.implicitRelativisticKick(halfH, includeGw);

    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      b.position.x += b.velocity.x * h;
      b.position.y += b.velocity.y * h;
      b.position.z += b.velocity.z * h;
    }

    this.recomputeNewtonianAccelerations();
    this.implicitRelativisticKick(halfH, includeGw);
  }

  private stepYoshida4(h: number, useRelOrGw: boolean): void {
    const bodies = this.bodies;
    const n = bodies.length;
    const includeGw = Boolean(this.config.enableGravitationalWaves && h > 0);

    // 4 drift + 3 kick đối xứng bậc 4 (đúng 3 lần tính lực mỗi substep!)
    for (let stage = 0; stage < 3; stage++) {
      const c = YOSHIDA_C[stage] * h;
      for (let i = 0; i < n; i++) {
        const b = bodies[i];
        b.position.x += b.velocity.x * c;
        b.position.y += b.velocity.y * c;
        b.position.z += b.velocity.z * c;
      }

      this.recomputeNewtonianAccelerations();

      const d = YOSHIDA_D[stage] * h;
      if (!useRelOrGw) {
        for (let i = 0; i < n; i++) {
          const b = bodies[i];
          b.velocity.x += b.acceleration.x * d;
          b.velocity.y += b.acceleration.y * d;
          b.velocity.z += b.acceleration.z * d;
        }
      } else {
        this.implicitRelativisticKick(d, includeGw);
      }
    }

    const cLast = YOSHIDA_C[3] * h;
    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      b.position.x += b.velocity.x * cLast;
      b.position.y += b.velocity.y * cLast;
      b.position.z += b.velocity.z * cLast;
    }
    // Vị trí đã thay đổi sau bước drift cuối cLast -> vô hiệu hóa cache Octree & gia tốc Newton
    this.octreeValidForCurrentPos = false;
    this.newtonAccelValid = false;
  }

  /**
   * Giải điểm bất động 2 vòng lặp (Implicit Midpoint):
   *   v_new = v_start + dtKick * (a_Newton(r) + a_GR(r, 0.5*(v_start + v_new)))
   * Bảo toàn tính đối xứng thời gian hoàn hảo (dt -> -dt) cho GR 1PN trên mọi N >= 2 mà không tính lại Newton!
   */
  private implicitRelativisticKick(dtKick: number, includeGw: boolean): void {
    const bodies = this.bodies;
    const n = bodies.length;
    this.ensureScratch(n);

    const vsx = this.vStartX;
    const vsy = this.vStartY;
    const vsz = this.vStartZ;
    const vmx = this.vMidX;
    const vmy = this.vMidY;
    const vmz = this.vMidZ;
    const nax = this.newtonAx;
    const nay = this.newtonAy;
    const naz = this.newtonAz;
    const sax = this.scratchAx;
    const say = this.scratchAy;
    const saz = this.scratchAz;

    for (let i = 0; i < n; i++) {
      const v = bodies[i].velocity;
      vsx[i] = v.x;
      vsy[i] = v.y;
      vsz[i] = v.z;
      // Dự đoán trung điểm ban đầu bằng gia tốc Newton
      vmx[i] = v.x + 0.5 * dtKick * nax[i];
      vmy[i] = v.y + 0.5 * dtKick * nay[i];
      vmz[i] = v.z + 0.5 * dtKick * naz[i];
    }

    for (let iter = 0; iter < 2; iter++) {
      for (let i = 0; i < n; i++) {
        sax[i] = nax[i];
        say[i] = nay[i];
        saz[i] = naz[i];
      }
      if (this.config.enableRelativity && n > 1) {
        this.addRelativity1PN(vmx, vmy, vmz, sax, say, saz);
      }
      if (includeGw && n > 1) {
        this.addGravitationalWave25PN(vmx, vmy, vmz, sax, say, saz, Math.abs(dtKick));
      }
      for (let i = 0; i < n; i++) {
        const vnX = vsx[i] + dtKick * sax[i];
        const vnY = vsy[i] + dtKick * say[i];
        const vnZ = vsz[i] + dtKick * saz[i];
        vmx[i] = 0.5 * (vsx[i] + vnX);
        vmy[i] = 0.5 * (vsy[i] + vnY);
        vmz[i] = 0.5 * (vsz[i] + vnZ);
        if (iter === 1) {
          bodies[i].velocity.x = vnX;
          bodies[i].velocity.y = vnY;
          bodies[i].velocity.z = vnZ;
        }
      }
    }
  }

  private recomputeNewtonianAccelerations(): void {
    const n = this.bodies.length;
    this.octreeValidForCurrentPos = false;
    this.newtonAccelValid = false;
    if (n === 0) return;

    if (this.shouldUseBarnesHut() && n > 1) {
      this.lastAlgorithmUsed = 'barnes-hut';
      this.recomputeAccelerationsBarnesHut();
    } else {
      this.lastAlgorithmUsed = 'direct';
      this.recomputeAccelerationsDirect();
    }

    if (this.config.enableRelativity || this.config.enableGravitationalWaves) {
      this.ensureScratch(n);
      for (let i = 0; i < n; i++) {
        const a = this.bodies[i].acceleration;
        this.newtonAx[i] = a.x;
        this.newtonAy[i] = a.y;
        this.newtonAz[i] = a.z;
      }
      this.newtonAccelValid = true;
    }
  }

  private syncTotalAccelFromNewton(includeGw: boolean): void {
    const bodies = this.bodies;
    const n = bodies.length;
    if (n === 0) return;
    this.ensureScratch(n);
    for (let i = 0; i < n; i++) {
      this.vMidX[i] = bodies[i].velocity.x;
      this.vMidY[i] = bodies[i].velocity.y;
      this.vMidZ[i] = bodies[i].velocity.z;
      this.scratchAx[i] = this.newtonAx[i];
      this.scratchAy[i] = this.newtonAy[i];
      this.scratchAz[i] = this.newtonAz[i];
    }
    if (this.config.enableRelativity && n > 1) {
      this.addRelativity1PN(
        this.vMidX,
        this.vMidY,
        this.vMidZ,
        this.scratchAx,
        this.scratchAy,
        this.scratchAz
      );
    }
    if (includeGw && this.config.enableGravitationalWaves && n > 1) {
      this.addGravitationalWave25PN(
        this.vMidX,
        this.vMidY,
        this.vMidZ,
        this.scratchAx,
        this.scratchAy,
        this.scratchAz,
        0.008
      );
    }
    for (let i = 0; i < n; i++) {
      const a = bodies[i].acceleration;
      a.x = this.scratchAx[i];
      a.y = this.scratchAy[i];
      a.z = this.scratchAz[i];
    }
  }

  public recomputeAccelerations(): void {
    const n = this.bodies.length;
    this.recomputeNewtonianAccelerations();
    if (n > 1 && (this.config.enableRelativity || this.config.enableGravitationalWaves)) {
      this.syncTotalAccelFromNewton(true);
    }
  }

  /**
   * Hiệu ứng Tương đối rộng 1PN đối xứng hoàn toàn cặp (i, j) với tổng khối lượng M_tot = m_i + m_j
   * và bán kính cắt mượt r_cut = 0.25 * R_s = 0.5 * G * M_tot / c² -> tồn tại ISCO thực gần 3*R_s
   * và khớp chính xác 100% với đạo hàm -∇U_GR trong computeDiagnostics() (cả hệ hành tinh lẫn Hố đen đôi!).
   */
  private addRelativity1PN(
    velX: Float64Array,
    velY: Float64Array,
    velZ: Float64Array,
    outAx: Float64Array,
    outAy: Float64Array,
    outAz: Float64Array
  ): void {
    const bodies = this.bodies;
    const n = bodies.length;
    const G = this.config.G;
    const eps2 = this.config.softening * this.config.softening;

    for (let i = 0; i < n; i++) {
      const bi = bodies[i];
      const iHeavy = bi.isBlackHole || bi.mass >= 250;
      for (let j = i + 1; j < n; j++) {
        const bj = bodies[j];
        const jHeavy = bj.isBlackHole || bj.mass >= 250;
        if (!iHeavy && !jHeavy) continue;

        const rx = bi.position.x - bj.position.x;
        const ry = bi.position.y - bj.position.y;
        const rz = bi.position.z - bj.position.z;
        const distSq = rx * rx + ry * ry + rz * rz + eps2;
        if (distSq <= 1e-12) continue;

        const vx = velX[i] - velX[j];
        const vy = velY[i] - velY[j];
        const vz = velZ[i] - velZ[j];

        const hx = ry * vz - rz * vy;
        const hy = rz * vx - rx * vz;
        const hz = rx * vy - ry * vx;
        const hSq = hx * hx + hy * hy + hz * hz;
        if (hSq <= 1e-12) continue;

        const totalMass = bi.mass + bj.mass;
        const rCut = (0.5 * G * totalMass) / RELATIVITY_C_SQ;
        const grDistSq = distSq + rCut * rCut;
        const invGrDist = 1 / Math.sqrt(grDistSq);
        const invGrDist5 = invGrDist * invGrDist * invGrDist * invGrDist * invGrDist;
        const coeff = (3 * G * hSq * invGrDist5) / RELATIVITY_C_SQ;

        // a_i = -coeff * m_j * r, a_j = +coeff * m_i * r -> bảo toàn động lượng & khớp -∇U_GR 100%!
        const fx = rx * coeff;
        const fy = ry * coeff;
        const fz = rz * coeff;

        outAx[i] -= fx * bj.mass;
        outAy[i] -= fy * bj.mass;
        outAz[i] -= fz * bj.mass;

        outAx[j] += fx * bi.mass;
        outAy[j] += fy * bi.mass;
        outAz[j] += fz * bi.mass;
      }
    }
  }

  /**
   * 2.5PN Peters-Mathews Gravitational-Wave Radiation Reaction:
   * tiêu tán năng lượng quỹ đạo cho cặp thiên thể siêu đặc/Hố đen đôi -> tạo xoắn ốc inspiral & chirp sáp nhập.
   */
  private addGravitationalWave25PN(
    velX: Float64Array,
    velY: Float64Array,
    velZ: Float64Array,
    outAx: Float64Array,
    outAy: Float64Array,
    outAz: Float64Array,
    dtScale: number
  ): void {
    const bodies = this.bodies;
    const n = bodies.length;
    const G = this.config.G;
    const G3 = G * G * G;
    const eps2 = this.config.softening * this.config.softening;
    const maxGamma = dtScale > 1e-6 ? 0.12 / dtScale : 6.0;

    for (let i = 0; i < n; i++) {
      const bi = bodies[i];
      const iCompact = bi.isBlackHole || bi.mass >= 120;
      if (!iCompact) continue;

      for (let j = i + 1; j < n; j++) {
        const bj = bodies[j];
        const jCompact = bj.isBlackHole || bj.mass >= 120;
        if (!jCompact) continue;
        // Cần ít nhất 1 Hố đen hoặc cả 2 sao cực nặng để phát bức xạ hấp dẫn rõ rệt
        if (!bi.isBlackHole && !bj.isBlackHole && bi.mass + bj.mass < 360) continue;

        const rx = bi.position.x - bj.position.x;
        const ry = bi.position.y - bj.position.y;
        const rz = bi.position.z - bj.position.z;
        const totalMass = bi.mass + bj.mass;
        const rCut = (0.75 * G * totalMass) / RELATIVITY_C_SQ;
        const dSq = rx * rx + ry * ry + rz * rz + eps2 + rCut * rCut;
        if (dSq <= 1e-10) continue;

        const vx = velX[i] - velX[j];
        const vy = velY[i] - velY[j];
        const vz = velZ[i] - velZ[j];

        const rawGamma =
          (6.4 * GW_RADIATION_CALIBRATION * G3 * totalMass * bi.mass * bj.mass) /
          (RELATIVITY_C_5 * dSq * dSq);
        const gamma = Math.min(maxGamma, rawGamma);
        if (gamma <= 1e-9) continue;

        // Phản lực Newton III đối vận tốc tương đối -> bảo toàn tuyệt đối tổng động lượng hệ
        const invTotal = 1 / Math.max(totalMass, 1e-6);
        const f1 = gamma * bj.mass * invTotal;
        const f2 = gamma * bi.mass * invTotal;

        outAx[i] -= vx * f1;
        outAy[i] -= vy * f1;
        outAz[i] -= vz * f1;

        outAx[j] += vx * f2;
        outAy[j] += vy * f2;
        outAz[j] += vz * f2;
      }
    }
  }

  private recordGwBurst(pos: Vec3, amplitude: number, frequency: number): void {
    this.gwBursts.push({
      position: { ...pos },
      amplitude: Math.max(0.25, Math.min(1.6, amplitude)),
      frequency: Math.max(0.8, Math.min(8, frequency)),
      createdAt: this.elapsedTime
    });
    if (this.gwBursts.length > 4) {
      this.gwBursts.shift();
    }
  }

  /**
   * Tính biên độ sóng hấp dẫn tứ cực h+(t), h×(t), tần số chirp f_GW = 2 * f_orb
   * và tối đa 4 nguồn phát sóng 3D cho Gravity Well Shader & LIGO Audio Synthesizer.
   */
  public updateGravitationalWaveTelemetry(): GravitationalWaveTelemetry {
    const bodies = this.bodies;
    const n = bodies.length;
    const G = this.config.G;

    // Lọc các ringdown burst đã tắt quá 14 đơn vị thời gian mô phỏng
    this.gwBursts = this.gwBursts.filter((b) => {
      const age = this.elapsedTime - b.createdAt;
      return age >= -0.01 && age < 14.0;
    });

    if (n === 0) {
      this.lastGwTelemetry = {
        strainPlus: 0,
        strainCross: 0,
        frequency: 0,
        amplitude: 0,
        radiatedPower: 0,
        sources: []
      };
      return this.lastGwTelemetry;
    }

    const sources: GravitationalWaveSource[] = [];
    let strainPlus = 0;
    let strainCross = 0;
    let maxFreq = 0;
    let totalPower = 0;

    // Chỉ tính bức xạ tứ cực liên tục khi người dùng bật công tắc Sóng hấp dẫn 2.5PN
    if (this.config.enableGravitationalWaves) {
      const heavyIndices = this.gwHeavyIndices;
      heavyIndices.length = 0;
      if (n <= 32) {
        for (let i = 0; i < n; i++) heavyIndices.push(i);
      } else {
        for (let i = 0; i < n; i++) {
          if (bodies[i].isBlackHole || bodies[i].mass >= 40) {
            heavyIndices.push(i);
          }
        }
      }

      // Tính COM của cụm vật nặng
      let mTot = 0;
      let cx = 0;
      let cz = 0;
      let cvx = 0;
      let cvz = 0;
      for (let k = 0; k < heavyIndices.length; k++) {
        const b = bodies[heavyIndices[k]];
        mTot += b.mass;
        cx += b.position.x * b.mass;
        cz += b.position.z * b.mass;
        cvx += b.velocity.x * b.mass;
        cvz += b.velocity.z * b.mass;
      }
      if (mTot > 0) {
        cx /= mTot;
        cz /= mTot;
        cvx /= mTot;
        cvz /= mTot;
      }

      let ixxDD = 0;
      let izzDD = 0;
      let ixzDD = 0;
      for (let k = 0; k < heavyIndices.length; k++) {
        const b = bodies[heavyIndices[k]];
        const rx = b.position.x - cx;
        const rz = b.position.z - cz;
        const vx = b.velocity.x - cvx;
        const vz = b.velocity.z - cvz;
        const ax = b.acceleration.x;
        const az = b.acceleration.z;
        ixxDD += 2 * b.mass * (vx * vx + rx * ax);
        izzDD += 2 * b.mass * (vz * vz + rz * az);
        ixzDD += b.mass * (2 * vx * vz + rx * az + rz * ax);
      }

      const scale = (G * 0.00018) / Math.max(1, RELATIVITY_C_SQ * 0.02);
      strainPlus = (ixxDD - izzDD) * scale;
      strainCross = 2 * ixzDD * scale;

      // Thu thập các cặp sao đôi / Hố đen đôi đang phát sóng liên tục
      const eps2 = this.config.softening * this.config.softening;
      const compactIndices = this.gwCompactIndices;
      compactIndices.length = 0;
      for (let k = 0; k < heavyIndices.length; k++) {
        const idx = heavyIndices[k];
        if (bodies[idx].isBlackHole || bodies[idx].mass >= 60) {
          compactIndices.push(idx);
        }
      }

      for (let a = 0; a < compactIndices.length; a++) {
        const bi = bodies[compactIndices[a]];
        for (let b = a + 1; b < compactIndices.length; b++) {
          const bj = bodies[compactIndices[b]];
          const rx = bi.position.x - bj.position.x;
          const ry = bi.position.y - bj.position.y;
          const rz = bi.position.z - bj.position.z;
          const rSq = rx * rx + ry * ry + rz * rz + eps2;
          const r = Math.sqrt(rSq);
          if (r < 0.25 || r > 90) continue;

          const vx = bi.velocity.x - bj.velocity.x;
          const vy = bi.velocity.y - bj.velocity.y;
          const vz = bi.velocity.z - bj.velocity.z;
          const hMag = Math.hypot(
            ry * vz - rz * vy,
            rz * vx - rx * vz,
            rx * vy - ry * vx
          );
          const omegaOrb = hMag / rSq;
          const omegaGw = 2 * omegaOrb;
          const pairMass = bi.mass + bj.mass;
          const reducedMass = (bi.mass * bj.mass) / Math.max(pairMass, 1e-6);

          // Công suất phát sóng tứ cực P ~ G^4 M^3 μ^2 / (c^5 r^5)
          const power =
            (6.4 * (G ** 4) * (pairMass ** 3) * (reducedMass ** 2)) /
            (RELATIVITY_C_5 * Math.pow(rSq + 4.0, 2.5));
          totalPower += power;

          const amp = Math.min(1.25, Math.sqrt(power * 28.0));
          if (amp > 0.04) {
            const phase = Math.atan2(rz, rx) * 2;
            sources.push({
              position: {
                x: (bi.position.x * bi.mass + bj.position.x * bj.mass) / pairMass,
                y: (bi.position.y * bi.mass + bj.position.y * bj.mass) / pairMass,
                z: (bi.position.z * bi.mass + bj.position.z * bj.mass) / pairMass
              },
              amplitude: amp,
              frequency: Math.max(0.35, Math.min(10.0, omegaGw)),
              phase,
              isBurst: false
            });
            if (omegaGw > maxFreq) maxFreq = omegaGw;
          }
        }
      }
    }

    // Cộng thêm các xung ringdown từ Merger / Collapse / Supernova
    for (const burst of this.gwBursts) {
      const age = Math.max(0, this.elapsedTime - burst.createdAt);
      const decay = Math.exp(-age * 0.42);
      const amp = burst.amplitude * decay;
      if (amp > 0.03) {
        const ringPhase = age * burst.frequency * 3.8;
        strainPlus += amp * Math.cos(ringPhase) * 0.9;
        strainCross += amp * Math.sin(ringPhase) * 0.9;
        if (burst.frequency > maxFreq) maxFreq = burst.frequency;
        sources.push({
          position: burst.position,
          amplitude: amp,
          frequency: burst.frequency,
          phase: age,
          isBurst: true
        });
      }
    }

    sources.sort((a, b) => b.amplitude - a.amplitude);
    const topSources = sources.slice(0, 4);

    // Kẹp biên độ hiển thị mượt mà
    const clampedPlus = Math.max(-2.5, Math.min(2.5, strainPlus));
    const clampedCross = Math.max(-2.5, Math.min(2.5, strainCross));
    const rawAmp = Math.hypot(clampedPlus, clampedCross);
    const peakSourceAmp = topSources.length > 0 ? topSources[0].amplitude : 0;

    this.lastGwTelemetry = {
      strainPlus: clampedPlus,
      strainCross: clampedCross,
      frequency: maxFreq / (2 * Math.PI),
      amplitude: Math.min(1.8, Math.max(rawAmp * 0.65, peakSourceAmp)),
      radiatedPower: totalPower,
      sources: topSources
    };
    return this.lastGwTelemetry;
  }

  public getGravitationalWaveTelemetry(): GravitationalWaveTelemetry {
    return this.lastGwTelemetry;
  }

  /**
   * Kiểm tra Giới hạn Roche & kích hoạt Xé Toạc Thủy Triều (Tidal Disruption Event — spaghettification).
   */
  private resolveTidalDisruptions(h: number): CollisionEvent[] {
    const bodies = this.bodies;
    const heavyIndices: number[] = [];
    for (let i = 0; i < bodies.length; i++) {
      if (bodies[i].isBlackHole || bodies[i].mass >= 250) {
        heavyIndices.push(i);
      }
    }
    if (heavyIndices.length === 0) return [];

    const toDisrupt: Array<{ bodyIdx: number; primary: CelestialBody; dist: number }> = [];

    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (b.isBlackHole || b.isTidalFragment || b.mass < 0.2) continue;

      let worstRatio = 0;
      let worstPrimary: CelestialBody | null = null;
      let worstDist = Infinity;

      for (const hIdx of heavyIndices) {
        if (hIdx === i) continue;
        const primary = bodies[hIdx];
        if (primary.mass < b.mass * 18) continue;

        const dx = b.position.x - primary.position.x;
        const dy = b.position.y - primary.position.y;
        const dz = b.position.z - primary.position.z;
        const dist = Math.hypot(dx, dy, dz);
        const dRoche = Math.min(
          18,
          ROCHE_SCALE_FACTOR * b.radius * Math.cbrt(primary.mass / b.mass)
        );
        if (dist < dRoche && dist > primary.radius * 0.6) {
          const ratio = dRoche / Math.max(dist, 0.8);
          if (ratio > worstRatio) {
            worstRatio = ratio;
            worstPrimary = primary;
            worstDist = dist;
          }
        }
      }

      if (worstPrimary && worstRatio > 1.0) {
        const stressGain = Math.min(8, worstRatio * worstRatio * worstRatio) * h * 0.72;
        b.tidalStress = (b.tidalStress ?? 0) + stressGain;
        if (b.tidalStress >= 1.0) {
          toDisrupt.push({ bodyIdx: i, primary: worstPrimary, dist: worstDist });
        }
      } else if ((b.tidalStress ?? 0) > 0) {
        b.tidalStress = Math.max(0, (b.tidalStress ?? 0) - h * 0.45);
      }
    }

    if (toDisrupt.length === 0) return [];

    const events: CollisionEvent[] = [];
    const energyBeforeTde =
      this.initialTotalEnergy !== null ? this.computeDiagnostics().totalEnergy : null;
    // Bảo vệ tránh xóa nhầm primary nếu có đồng thời vật bị xé là vật nặng khác
    const disruptedIds = new Set(toDisrupt.map((item) => this.bodies[item.bodyIdx]?.id));
    toDisrupt.sort((a, b) => b.bodyIdx - a.bodyIdx);

    for (const item of toDisrupt) {
      if (this.bodies.length >= 220) break;
      const target = this.bodies[item.bodyIdx];
      if (!target || disruptedIds.has(item.primary.id)) continue;
      this.bodies.splice(item.bodyIdx, 1);

      const primary = item.primary;
      const rx = target.position.x - primary.position.x;
      const ry = target.position.y - primary.position.y;
      const rz = target.position.z - primary.position.z;
      const rLen = Math.hypot(rx, ry, rz) || 1;
      const rHatX = rx / rLen;
      const rHatY = ry / rLen;
      const rHatZ = rz / rLen;

      // Trục tiếp tuyến vận tốc tương đối để kéo giãn thành dải thủy triều (spaghettification)
      const rvx = target.velocity.x - primary.velocity.x;
      const rvy = target.velocity.y - primary.velocity.y;
      const rvz = target.velocity.z - primary.velocity.z;
      const dotVR = rvx * rHatX + rvy * rHatY + rvz * rHatZ;
      let tx = rvx - dotVR * rHatX;
      let ty = rvy - dotVR * rHatY;
      let tz = rvz - dotVR * rHatZ;
      const tLen = Math.hypot(tx, ty, tz);
      if (tLen > 1e-4) {
        tx /= tLen;
        ty /= tLen;
        tz /= tLen;
      } else {
        const horizLen = Math.hypot(-rHatZ, rHatX);
        if (horizLen > 1e-4) {
          tx = -rHatZ / horizLen;
          ty = 0;
          tz = rHatX / horizLen;
        } else {
          // Trường hợp rơi thẳng dọc trục Y: lấy trục X làm tiếp tuyến an toàn
          tx = 1;
          ty = 0;
          tz = 0;
        }
      }

      const bx = rHatY * tz - rHatZ * ty;
      const by = rHatZ * tx - rHatX * tz;
      const bz = rHatX * ty - rHatY * tx;

      const pairs = 7; // 14 mảnh đối xứng bảo toàn tuyệt đối khối lượng, COM & tổng động lượng!
      const totalFrags = pairs * 2;
      const fragMass = target.mass / totalFrags;
      const fragRadius = Math.max(0.2, Math.cbrt((target.radius ** 3) / totalFrags) * 0.88);
      const tidalKick = Math.min(
        3.2,
        Math.max(0.85, Math.sqrt((this.config.G * primary.mass) / (rLen * rLen + 1)) * 0.42)
      );
      const streamPalette = [target.color, '#fef08a', '#fb923c', '#38bdf8', '#f43f5e'];
      const recordTrail = this.config.enableTrails && this.bodies.length + totalFrags <= 100;

      // Giữ toàn bộ 14 mảnh sinh ra nằm ngoài chân trời sự kiện của primary, kéo giãn chủ yếu dọc quỹ đạo như tidal stream thật
      const safeClearance = Math.max(0.45, rLen - primary.radius * 1.25 - fragRadius * 1.5);
      const maxRadSpan = Math.min(safeClearance * 0.72, target.radius * 1.6);
      const maxTanSpan = Math.min(rLen * 0.58, Math.max(target.radius * 2.8, fragRadius * pairs * 1.6));

      for (let k = 0; k < pairs; k++) {
        const frac = (k + 0.5) / pairs;
        const radOff = maxRadSpan * frac;
        const tanOff = maxTanSpan * frac;
        const binOff = ((k % 3) - 1) * fragRadius * 0.55;

        const ox = rHatX * radOff + tx * tanOff + bx * binOff;
        const oy = rHatY * radOff + ty * tanOff + by * binOff;
        const oz = rHatZ * radOff + tz * tanOff + bz * binOff;

        // Kéo giãn đúng chiều thủy triều: mảnh ngoài (+sign) dịch ra & tăng tốc, mảnh trong (-sign) giảm tốc xoắn vào đĩa bồi tụ
        const dvx = (rHatX * 0.25 + tx * 0.85) * tidalKick * frac;
        const dvy = (rHatY * 0.25 + ty * 0.85) * tidalKick * frac;
        const dvz = (rHatZ * 0.25 + tz * 0.85) * tidalKick * frac;

        for (const sign of [1, -1] as const) {
          const frag = this.createBodyFromSeed(
            {
              name: `${target.name.slice(0, 8)}-TDE${k * 2 + (sign > 0 ? 1 : 2)}`,
              mass: fragMass,
              radius: fragRadius,
              color: streamPalette[(k + (sign > 0 ? 0 : 2)) % streamPalette.length],
              isStar: false,
              isBlackHole: false,
              isTidalFragment: true,
              position: {
                x: target.position.x + ox * sign,
                y: target.position.y + oy * sign,
                z: target.position.z + oz * sign
              },
              velocity: {
                x: target.velocity.x + dvx * sign,
                y: target.velocity.y + dvy * sign,
                z: target.velocity.z + dvz * sign
              }
            },
            recordTrail
          );
          // Miễn nhiễm gộp lẫn nhau 0.4s để dải mảnh kịp kéo giãn thành đuôi spaghettification (vẫn bị hố đen nuốt bình thường)
          frag.collisionCooldown = 0.4;
          this.bodies.push(frag);
        }
      }

      events.push({
        kind: 'tidal',
        survivorId: primary.id,
        absorbedId: target.id,
        position: { ...target.position },
        color: target.color,
        impactEnergy: Math.max(8, target.mass * tidalKick * tidalKick * 2.5),
        fragmentCount: totalFrags
      });
    }

    if (events.length > 0) {
      // Bắt buộc vô hiệu hóa Octree sau khi splice/push mảnh TDE (đặc biệt khi N in (180, 220])
      this.octreeValidForCurrentPos = false;
      this.newtonAccelValid = false;
      if (this.initialTotalEnergy !== null && energyBeforeTde !== null) {
        // Bù delta năng lượng TDE thay vì ghi đè xóa sạch lịch sử Energy Drift!
        const energyAfterTde = this.computeDiagnostics().totalEnergy;
        this.initialTotalEnergy += energyAfterTde - energyBeforeTde;
      }
    }

    return events;
  }

  private fillScratchBuffers(): void {
    const bodies = this.bodies;
    const n = bodies.length;
    this.ensureScratch(n);
    const sx = this.scratchX;
    const sy = this.scratchY;
    const sz = this.scratchZ;
    const sm = this.scratchM;
    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      sx[i] = b.position.x;
      sy[i] = b.position.y;
      sz[i] = b.position.z;
      sm[i] = b.mass;
    }
  }

  private recomputeAccelerationsBarnesHut(): void {
    const bodies = this.bodies;
    const n = bodies.length;
    this.fillScratchBuffers();

    this.octree.build(this.scratchX, this.scratchY, this.scratchZ, this.scratchM, n);
    this.octreeValidForCurrentPos = true;

    this.octree.computeAccelerations(
      this.scratchX,
      this.scratchY,
      this.scratchZ,
      this.scratchM,
      n,
      this.config.G,
      this.config.softening,
      this.config.theta,
      this.scratchAx,
      this.scratchAy,
      this.scratchAz
    );

    for (let i = 0; i < n; i++) {
      const a = bodies[i].acceleration;
      a.x = this.scratchAx[i];
      a.y = this.scratchAy[i];
      a.z = this.scratchAz[i];
    }
  }

  private recomputeAccelerationsDirect(): void {
    const bodies = this.bodies;
    const n = bodies.length;
    const G = this.config.G;
    const eps2 = this.config.softening * this.config.softening;

    for (let i = 0; i < n; i++) {
      const a = bodies[i].acceleration;
      a.x = 0;
      a.y = 0;
      a.z = 0;
    }

    for (let i = 0; i < n; i++) {
      const bi = bodies[i];
      for (let j = i + 1; j < n; j++) {
        const bj = bodies[j];
        const dx = bj.position.x - bi.position.x;
        const dy = bj.position.y - bi.position.y;
        const dz = bj.position.z - bi.position.z;

        const distSq = dx * dx + dy * dy + dz * dz + eps2;
        if (distSq <= 1e-18) continue;

        const invDist = 1 / Math.sqrt(distSq);
        const factor = G * invDist * invDist * invDist;

        const fx = dx * factor;
        const fy = dy * factor;
        const fz = dz * factor;

        bi.acceleration.x += fx * bj.mass;
        bi.acceleration.y += fy * bj.mass;
        bi.acceleration.z += fz * bj.mass;

        bj.acceleration.x -= fx * bi.mass;
        bj.acceleration.y -= fy * bi.mass;
        bj.acceleration.z -= fz * bi.mass;
      }
    }
  }

  public exportOctreeBounds(maxNodes = 650, maxDepth = 5): Float32Array {
    const n = this.bodies.length;
    if (n === 0) return new Float32Array(0);
    if (!this.octreeValidForCurrentPos) {
      this.fillScratchBuffers();
      this.octree.build(this.scratchX, this.scratchY, this.scratchZ, this.scratchM, n);
      this.octreeValidForCurrentPos = true;
    }
    return this.octree.exportBounds(maxNodes, maxDepth);
  }

  private mergePair(
    i: number,
    j: number,
    removed: Set<number>,
    events: CollisionEvent[],
    onBeforeFirstMerge?: () => void
  ): boolean {
    const bi = this.bodies[i];
    const bj = this.bodies[j];
    // Các mảnh TDE mới sinh không tự gộp lẫn nhau trong thời gian cooldown (nhưng vẫn bị sao/hố đen nuốt)
    if (
      bi.isTidalFragment &&
      bj.isTidalFragment &&
      ((bi.collisionCooldown ?? 0) > 0 || (bj.collisionCooldown ?? 0) > 0)
    ) {
      return false;
    }

    const dx = bj.position.x - bi.position.x;
    const dy = bj.position.y - bi.position.y;
    const dz = bj.position.z - bi.position.z;
    const minDist = (bi.radius + bj.radius) * 0.85;
    const distSq = dx * dx + dy * dy + dz * dz;

    if (distSq > minDist * minDist) return false;

    if (events.length === 0 && onBeforeFirstMerge) {
      onBeforeFirstMerge();
    }

    // Ưu tiên Hố đen làm survivor (nuốt Sao kể cả khi Hố đen nhẹ hơn), sau đó mới so khối lượng
    let survivor: CelestialBody;
    let absorbed: CelestialBody;
    let absorbedIdx: number;
    if (bi.isBlackHole && !bj.isBlackHole) {
      [survivor, absorbed, absorbedIdx] = [bi, bj, j];
    } else if (bj.isBlackHole && !bi.isBlackHole) {
      [survivor, absorbed, absorbedIdx] = [bj, bi, i];
    } else if (bi.mass >= bj.mass) {
      [survivor, absorbed, absorbedIdx] = [bi, bj, j];
    } else {
      [survivor, absorbed, absorbedIdx] = [bj, bi, i];
    }

    const mSurv = survivor.mass;
    const mAbs = absorbed.mass;
    const totalMass = mSurv + mAbs;
    const dvx = absorbed.velocity.x - survivor.velocity.x;
    const dvy = absorbed.velocity.y - survivor.velocity.y;
    const dvz = absorbed.velocity.z - survivor.velocity.z;
    const relSpeedSq = dvx * dvx + dvy * dvy + dvz * dvz;
    const reducedMass = (mSurv * mAbs) / totalMass;
    const impactEnergy = 0.5 * reducedMass * relSpeedSq;

    survivor.position.x = (survivor.position.x * mSurv + absorbed.position.x * mAbs) / totalMass;
    survivor.position.y = (survivor.position.y * mSurv + absorbed.position.y * mAbs) / totalMass;
    survivor.position.z = (survivor.position.z * mSurv + absorbed.position.z * mAbs) / totalMass;

    survivor.velocity.x = (survivor.velocity.x * mSurv + absorbed.velocity.x * mAbs) / totalMass;
    survivor.velocity.y = (survivor.velocity.y * mSurv + absorbed.velocity.y * mAbs) / totalMass;
    survivor.velocity.z = (survivor.velocity.z * mSurv + absorbed.velocity.z * mAbs) / totalMass;

    if (survivor.isBlackHole || absorbed.isBlackHole) {
      survivor.isBlackHole = true;
      survivor.isStar = false;
      survivor.color = '#fb923c';
      survivor.radius = Math.min(
        6.5,
        Math.cbrt(survivor.radius ** 3 + absorbed.radius ** 3 * 0.35)
      );
    } else {
      survivor.radius = Math.min(7.5, Math.cbrt(survivor.radius ** 3 + absorbed.radius ** 3));
    }

    const wasStar = survivor.isStar;
    survivor.mass = totalMass;
    if (!survivor.isBlackHole) {
      survivor.isStar = survivor.isStar || absorbed.isStar || totalMass >= 140;
      if (!wasStar && survivor.isStar) {
        survivor.color = '#fbbf24';
      }
    }

    const isCompactMerger =
      (survivor.isBlackHole || mSurv >= 220) && (absorbed.isBlackHole || mAbs >= 120);

    if (isCompactMerger) {
      this.recordGwBurst(
        survivor.position,
        Math.min(1.5, Math.max(0.7, Math.sqrt(totalMass) * 0.045)),
        2.8
      );
    }

    events.push({
      kind: isCompactMerger ? 'merger' : 'collision',
      survivorId: survivor.id,
      absorbedId: absorbed.id,
      position: { ...survivor.position },
      color: isCompactMerger ? '#38bdf8' : absorbed.color,
      impactEnergy,
      createdStar: !wasStar && survivor.isStar
    });

    removed.add(absorbedIdx);
    return absorbedIdx === i;
  }

  private resolveCollisions(): CollisionEvent[] {
    const n = this.bodies.length;
    if (n <= 1) return [];

    const events: CollisionEvent[] = [];
    const removed = new Set<number>();
    let energyBeforeCollisions: number | null = null;
    const captureBeforeFirstMerge = () => {
      if (this.initialTotalEnergy !== null) {
        energyBeforeCollisions = this.computeDiagnostics().totalEnergy;
      }
    };

    if (n <= 64) {
      for (let i = 0; i < n; i++) {
        if (removed.has(i)) continue;
        for (let j = i + 1; j < n; j++) {
          if (removed.has(j)) continue;
          const iAbsorbed = this.mergePair(i, j, removed, events, captureBeforeFirstMerge);
          if (iAbsorbed) break;
        }
      }
    } else {
      let maxR = 0.5;
      for (let i = 0; i < n; i++) {
        if (this.bodies[i].radius > maxR) maxR = this.bodies[i].radius;
      }
      const cellSize = Math.max(2.0, Math.min(16.0, maxR * 2.0));
      const invCell = 1 / cellSize;
      const grid = new Map<number, number[]>();

      for (let i = 0; i < n; i++) {
        const b = this.bodies[i];
        if (
          !Number.isFinite(b.position.x) ||
          !Number.isFinite(b.position.y) ||
          !Number.isFinite(b.position.z) ||
          !Number.isFinite(b.radius)
        ) {
          continue;
        }
        const minCx = Math.floor((b.position.x - b.radius) * invCell);
        const maxCx = Math.floor((b.position.x + b.radius) * invCell);
        const minCy = Math.floor((b.position.y - b.radius) * invCell);
        const maxCy = Math.floor((b.position.y + b.radius) * invCell);
        const minCz = Math.floor((b.position.z - b.radius) * invCell);
        const maxCz = Math.floor((b.position.z + b.radius) * invCell);

        if (maxCx - minCx > 8 || maxCy - minCy > 8 || maxCz - minCz > 8) continue;

        for (let cx = minCx; cx <= maxCx; cx++) {
          for (let cy = minCy; cy <= maxCy; cy++) {
            for (let cz = minCz; cz <= maxCz; cz++) {
              const key = hashGridCell(cx, cy, cz);
              let bucket = grid.get(key);
              if (!bucket) {
                bucket = [];
                grid.set(key, bucket);
              }
              bucket.push(i);
            }
          }
        }
      }

      const checkedPairs = new Set<number>();
      for (const bucket of grid.values()) {
        const len = bucket.length;
        if (len < 2) continue;
        for (let a = 0; a < len; a++) {
          const i = bucket[a];
          if (removed.has(i)) continue;
          for (let b = a + 1; b < len; b++) {
            const j = bucket[b];
            if (removed.has(j) || i === j) continue;
            const lo = i < j ? i : j;
            const hi = i < j ? j : i;
            const pairKey = lo * n + hi;
            if (checkedPairs.has(pairKey)) continue;
            checkedPairs.add(pairKey);

            const iAbsorbed = this.mergePair(i, j, removed, events, captureBeforeFirstMerge);
            if (iAbsorbed) break;
          }
        }
      }
    }

    if (removed.size > 0) {
      this.bodies = this.bodies.filter((_, idx) => !removed.has(idx));
      this.octreeValidForCurrentPos = false;
      // Bù trừ chính xác toàn bộ delta năng lượng (Newton + U_GR + vật thứ 3) do va chạm không đàn hồi!
      if (this.initialTotalEnergy !== null && energyBeforeCollisions !== null) {
        const energyAfterCollisions = this.computeDiagnostics().totalEnergy;
        this.initialTotalEnergy += energyAfterCollisions - energyBeforeCollisions;
      }
    }

    return events;
  }

  public computeDiagnostics(): SimulationDiagnostics {
    const G = this.config.G;
    const eps2 = this.config.softening * this.config.softening;
    const bodies = this.bodies;
    const n = bodies.length;
    let kineticEnergy = 0;
    let potentialEnergy = 0;
    let totalMass = 0;
    let speedSum = 0;
    let maxSpeed = 0;
    const com: Vec3 = { x: 0, y: 0, z: 0 };
    let vcmX = 0;
    let vcmY = 0;
    let vcmZ = 0;

    for (let i = 0; i < n; i++) {
      const bi = bodies[i];
      const v2 = bi.velocity.x ** 2 + bi.velocity.y ** 2 + bi.velocity.z ** 2;
      const speed = Math.sqrt(v2);
      speedSum += speed;
      if (speed > maxSpeed) maxSpeed = speed;

      kineticEnergy += 0.5 * bi.mass * v2;
      totalMass += bi.mass;
      com.x += bi.position.x * bi.mass;
      com.y += bi.position.y * bi.mass;
      com.z += bi.position.z * bi.mass;
      vcmX += bi.velocity.x * bi.mass;
      vcmY += bi.velocity.y * bi.mass;
      vcmZ += bi.velocity.z * bi.mass;
    }

    if (totalMass > 0) {
      com.x /= totalMass;
      com.y /= totalMass;
      com.z /= totalMass;
      vcmX /= totalMass;
      vcmY /= totalMass;
      vcmZ /= totalMass;
    }

    // Động năng nội tại trong hệ quy chiếu tâm khối (cho Virial Ratio 2K_com/|U|) & mô-men động lượng L
    let kineticCom = 0;
    let lx = 0;
    let ly = 0;
    let lz = 0;
    for (let i = 0; i < n; i++) {
      const bi = bodies[i];
      const dvx = bi.velocity.x - vcmX;
      const dvy = bi.velocity.y - vcmY;
      const dvz = bi.velocity.z - vcmZ;
      kineticCom += 0.5 * bi.mass * (dvx * dvx + dvy * dvy + dvz * dvz);

      const rx = bi.position.x - com.x;
      const ry = bi.position.y - com.y;
      const rz = bi.position.z - com.z;
      const px = bi.mass * dvx;
      const py = bi.mass * dvy;
      const pz = bi.mass * dvz;
      lx += ry * pz - rz * py;
      ly += rz * px - rx * pz;
      lz += rx * py - ry * px;
    }
    const angularMomentumMag = Math.hypot(lx, ly, lz);

    const useOctreePotential = this.config.integratorMode !== 'direct' && n > 180;
    if (!useOctreePotential) {
      for (let i = 0; i < n; i++) {
        const bi = bodies[i];
        for (let j = i + 1; j < n; j++) {
          const bj = bodies[j];
          const dx = bj.position.x - bi.position.x;
          const dy = bj.position.y - bi.position.y;
          const dz = bj.position.z - bi.position.z;
          const softDistSq = dx * dx + dy * dy + dz * dz + eps2;
          if (softDistSq > 1e-18) {
            potentialEnergy -= (G * bi.mass * bj.mass) / Math.sqrt(softDistSq);
          }
        }
      }
    } else {
      if (!this.octreeValidForCurrentPos) {
        this.fillScratchBuffers();
        this.octree.build(this.scratchX, this.scratchY, this.scratchZ, this.scratchM, n);
        this.octreeValidForCurrentPos = true;
      }
      potentialEnergy = this.octree.estimatePotentialEnergy(
        this.scratchX,
        this.scratchY,
        this.scratchZ,
        this.scratchM,
        n,
        G,
        this.config.softening,
        this.config.theta
      );
    }

    // Cộng thế năng tương đối rộng 1PN đối xứng U_GR = -G m_i m_j h² / (c² d_gr³) khớp giải tích 100% với addRelativity1PN
    if (this.config.enableRelativity && n > 1) {
      for (let i = 0; i < n; i++) {
        const bi = bodies[i];
        const iHeavy = bi.isBlackHole || bi.mass >= 250;
        for (let j = i + 1; j < n; j++) {
          const bj = bodies[j];
          const jHeavy = bj.isBlackHole || bj.mass >= 250;
          if (!iHeavy && !jHeavy) continue;
          const rx = bi.position.x - bj.position.x;
          const ry = bi.position.y - bj.position.y;
          const rz = bi.position.z - bj.position.z;
          const distSq = rx * rx + ry * ry + rz * rz + eps2;
          if (distSq <= 1e-12) continue;
          const vx = bi.velocity.x - bj.velocity.x;
          const vy = bi.velocity.y - bj.velocity.y;
          const vz = bi.velocity.z - bj.velocity.z;
          const hx = ry * vz - rz * vy;
          const hy = rz * vx - rx * vz;
          const hz = rx * vy - ry * vx;
          const hSq = hx * hx + hy * hy + hz * hz;
          const totalMass = bi.mass + bj.mass;
          const rCut = (0.5 * G * totalMass) / RELATIVITY_C_SQ;
          const grDistSq = distSq + rCut * rCut;
          const grDist = Math.sqrt(grDistSq);
          potentialEnergy -= (G * bi.mass * bj.mass * hSq) / (RELATIVITY_C_SQ * grDistSq * grDist);
        }
      }
    }

    const totalEnergy = kineticEnergy + potentialEnergy;
    const virialRatio =
      Math.abs(potentialEnergy) > 1e-9 ? (2 * kineticCom) / Math.abs(potentialEnergy) : 0;
    const energyDriftPct =
      this.initialTotalEnergy !== null && Math.abs(this.initialTotalEnergy) > 1e-9
        ? ((totalEnergy - this.initialTotalEnergy) / Math.abs(this.initialTotalEnergy)) * 100
        : 0;

    return {
      kineticEnergy,
      potentialEnergy,
      totalEnergy,
      centerOfMass: com,
      meanSpeed: n > 0 ? speedSum / n : 0,
      maxSpeed,
      angularMomentumMag,
      virialRatio,
      energyDriftPct
    };
  }
}
