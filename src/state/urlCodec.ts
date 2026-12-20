import type { BodySeed, CelestialBody, IntegratorMode, SymplecticScheme } from '../physics/nbody';

export interface ShareSimulationSettings {
  G: number;
  softening?: number;
  theta?: number;
  integratorMode?: IntegratorMode;
  symplecticScheme?: SymplecticScheme;
  enableCollisions?: boolean;
  enableTrails?: boolean;
  enableRelativity?: boolean;
  enableGravitationalWaves?: boolean;
  enableTidalDisruption?: boolean;
}

export interface SharePayloadV1 {
  v: 1;
  g: number;
  bodies: Array<{
    n: string;
    m: number;
    r: number;
    c: string;
    s?: 1;
    b?: 1;
    p: [number, number, number];
    v: [number, number, number];
  }>;
}

export interface SharePayloadV2 {
  v: 2;
  g: number;
  sf?: number;
  th?: number;
  im?: IntegratorMode;
  sc?: SymplecticScheme;
  col?: 0 | 1;
  tr?: 0 | 1;
  rel?: 0 | 1;
  gw?: 0 | 1;
  td?: 0 | 1;
  bodies: SharePayloadV1['bodies'];
}

export type SharePayload = SharePayloadV1 | SharePayloadV2;

export interface DecodedSystem {
  G: number;
  softening?: number;
  theta?: number;
  integratorMode?: IntegratorMode;
  symplecticScheme?: SymplecticScheme;
  enableCollisions?: boolean;
  enableTrails?: boolean;
  enableRelativity?: boolean;
  enableGravitationalWaves?: boolean;
  enableTidalDisruption?: boolean;
  seeds: BodySeed[];
}

export interface EncodedHashResult {
  hash: string;
  totalCount: number;
  encodedCount: number;
  truncated: boolean;
}

const HEX_COLOR_6_RE = /^#[0-9a-fA-F]{6}$/;
const HEX_COLOR_3_RE = /^#[0-9a-fA-F]{3}$/;
const MAX_ENCODE_BODIES = 40;
const MAX_DECODE_BODIES = 80;

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function round5(n: number): number {
  return Math.round(n * 100000) / 100000;
}

function clampFinite(val: unknown, min: number, max: number, fallback: number): number {
  if (val === null || val === undefined || typeof val === 'boolean') return fallback;
  if (typeof val === 'string' && val.trim() === '') return fallback;
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

/**
 * Làm sạch chuỗi tên thiên thể từ nguồn ngoài (chống XSS/ký tự điều khiển).
 */
export function sanitizeBodyName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f<>`"'\\]/g, '')
    .trim()
    .slice(0, 24);
  return cleaned.length > 0 ? cleaned : fallback;
}

/**
 * Xác thực nghiêm ngặt mã màu hex (#rrggbb hoặc chuẩn hóa #rgb -> #rrggbb), chặn CSS injection.
 */
export function sanitizeHexColor(raw: unknown, fallback = '#38bdf8'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (HEX_COLOR_6_RE.test(trimmed)) return trimmed.toLowerCase();
  if (HEX_COLOR_3_RE.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

export function encodeSystemToHashDetailed(
  GOrSettings: number | ShareSimulationSettings,
  bodies: CelestialBody[],
  totalSystemCount?: number
): EncodedHashResult {
  const settings: ShareSimulationSettings =
    typeof GOrSettings === 'number' ? { G: GOrSettings } : GOrSettings;

  const actualTotal = totalSystemCount ?? bodies.length;
  const sliced = bodies.slice(0, MAX_ENCODE_BODIES);
  const packedBodies = sliced.map((b, idx) => ({
    n: sanitizeBodyName(b.name, `Body ${idx + 1}`),
    m: round3(clampFinite(b.mass, 0.005, 5000, 1)),
    r: round3(clampFinite(b.radius, 0.2, 8, 0.7)),
    c: sanitizeHexColor(b.color),
    ...(b.isStar ? { s: 1 as const } : {}),
    ...(b.isBlackHole ? { b: 1 as const } : {}),
    // Dùng 5 chữ số thập phân cho vị trí & vận tốc để giữ ổn định quỹ đạo hỗn loạn như Số 8
    p: [
      round5(clampFinite(b.position.x, -5000, 5000, 0)),
      round5(clampFinite(b.position.y, -5000, 5000, 0)),
      round5(clampFinite(b.position.z, -5000, 5000, 0))
    ] as [number, number, number],
    v: [
      round5(clampFinite(b.velocity.x, -500, 500, 0)),
      round5(clampFinite(b.velocity.y, -500, 500, 0)),
      round5(clampFinite(b.velocity.z, -500, 500, 0))
    ] as [number, number, number]
  }));

  const payload: SharePayloadV2 = {
    v: 2,
    g: round3(clampFinite(settings.G, 0.2, 3.0, 1.0)),
    ...(settings.softening !== undefined
      ? { sf: round3(clampFinite(settings.softening, 0.001, 5, 0.18)) }
      : {}),
    ...(settings.theta !== undefined
      ? { th: round3(clampFinite(settings.theta, 0.2, 1.2, 0.65)) }
      : {}),
    ...(settings.integratorMode ? { im: settings.integratorMode } : {}),
    ...(settings.symplecticScheme ? { sc: settings.symplecticScheme } : {}),
    ...(settings.enableCollisions !== undefined ? { col: settings.enableCollisions ? 1 : 0 } : {}),
    ...(settings.enableTrails !== undefined ? { tr: settings.enableTrails ? 1 : 0 } : {}),
    ...(settings.enableRelativity !== undefined ? { rel: settings.enableRelativity ? 1 : 0 } : {}),
    ...(settings.enableGravitationalWaves !== undefined
      ? { gw: settings.enableGravitationalWaves ? 1 : 0 }
      : {}),
    ...(settings.enableTidalDisruption !== undefined
      ? { td: settings.enableTidalDisruption ? 1 : 0 }
      : {}),
    bodies: packedBodies
  };

  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  const base64 = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return {
    hash: `#sys=${base64}`,
    totalCount: actualTotal,
    encodedCount: packedBodies.length,
    truncated: actualTotal > packedBodies.length
  };
}

export function encodeSystemToHash(
  GOrSettings: number | ShareSimulationSettings,
  bodies: CelestialBody[]
): string {
  return encodeSystemToHashDetailed(GOrSettings, bodies).hash;
}

export function decodeSystemFromHash(hash: string): DecodedSystem | null {
  if (!hash || !hash.startsWith('#sys=')) return null;
  try {
    const rawPart = hash.slice(5);
    if (rawPart.length === 0 || rawPart.length > 32768) return null;

    let base64 = rawPart.replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4 !== 0) base64 += '=';
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as SharePayload;
    if (
      (parsed.v !== 1 && parsed.v !== 2) ||
      !Array.isArray(parsed.bodies) ||
      parsed.bodies.length === 0
    ) {
      return null;
    }

    const safeItems = parsed.bodies.slice(0, MAX_DECODE_BODIES);
    const seeds: BodySeed[] = safeItems.map((item, idx) => {
      const pArr = Array.isArray(item.p) ? item.p : [0, 0, 0];
      const vArr = Array.isArray(item.v) ? item.v : [0, 0, 0];
      const isBlackHole = item.b === 1;
      const isStar = !isBlackHole && item.s === 1;
      return {
        id: `shared_${idx + 1}`,
        name: sanitizeBodyName(item.n, `Body ${idx + 1}`),
        mass: clampFinite(item.m, 0.005, 5000, 1),
        radius: clampFinite(item.r, 0.2, 8, 0.7),
        color: sanitizeHexColor(item.c, '#38bdf8'),
        isStar,
        isBlackHole,
        position: {
          x: clampFinite(pArr[0], -5000, 5000, 0),
          y: clampFinite(pArr[1], -5000, 5000, 0),
          z: clampFinite(pArr[2], -5000, 5000, 0)
        },
        velocity: {
          x: clampFinite(vArr[0], -500, 500, 0),
          y: clampFinite(vArr[1], -500, 500, 0),
          z: clampFinite(vArr[2], -500, 500, 0)
        }
      };
    });

    // Đồng bộ phạm vi slider UI (G ∈ [0.2, 3.0], theta ∈ [0.2, 1.2])
    const result: DecodedSystem = {
      G: clampFinite(parsed.g, 0.2, 3.0, 1.0),
      seeds
    };

    if (parsed.v === 2) {
      if (parsed.sf !== undefined) result.softening = clampFinite(parsed.sf, 0.001, 5, 0.18);
      if (parsed.th !== undefined) result.theta = clampFinite(parsed.th, 0.2, 1.2, 0.65);
      if (parsed.im === 'auto' || parsed.im === 'direct' || parsed.im === 'barnes-hut') {
        result.integratorMode = parsed.im;
      }
      if (parsed.sc === 'verlet' || parsed.sc === 'yoshida4') {
        result.symplecticScheme = parsed.sc;
      }
      if (parsed.col === 0 || parsed.col === 1) result.enableCollisions = parsed.col === 1;
      if (parsed.tr === 0 || parsed.tr === 1) result.enableTrails = parsed.tr === 1;
      if (parsed.rel === 0 || parsed.rel === 1) result.enableRelativity = parsed.rel === 1;
      if (parsed.gw === 0 || parsed.gw === 1) result.enableGravitationalWaves = parsed.gw === 1;
      if (parsed.td === 0 || parsed.td === 1) result.enableTidalDisruption = parsed.td === 1;
    }

    return result;
  } catch {
    return null;
  }
}
