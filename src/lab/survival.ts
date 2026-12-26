/**
 * Đếm số vòng mà mỗi vật do người chơi thả vào bay được, và giữ kỷ lục cho từng cảnh.
 * Góc bay được cộng dồn quanh vật nặng nhất. Khi quay ngược thời gian, góc tự trừ lại.
 */
import type { EngineSnapshot } from '../physics/simulationEngine';

const RECORD_KEY = 'celestia_lab_laps_v1';
const LEFT_DISTANCE = 320;

export type SurvivalEvent =
  | { kind: 'lap'; name: string; laps: number; record: boolean }
  | { kind: 'left'; name: string; laps: number };

interface Tracked {
  name: string;
  lastX: number;
  lastY: number;
  lastZ: number;
  has: boolean;
  hasRefNormal: boolean;
  refNx: number;
  refNy: number;
  refNz: number;
  angle: number;
  best: number;
  told: number;
  recordTold: boolean;
  /** Kỷ lục lúc vừa thả, để nó không tự phá kỷ lục của chính mình. */
  bar: number;
}

export function loadLapRecords(): Record<string, number> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw: unknown = JSON.parse(localStorage.getItem(RECORD_KEY) ?? '{}');
    if (!raw || typeof raw !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 1) out[k] = Math.floor(v);
    }
    return out;
  } catch {
    return {};
  }
}

/** Chỉ kể ở những mốc này, đếm từng vòng một thì ồn. */
export function isLapMilestone(n: number): boolean {
  return n === 1 || n === 3 || n === 5 || (n >= 10 && n % 10 === 0);
}

export class SurvivalTracker {
  private readonly tracked = new Map<string, Tracked>();
  private records = loadLapRecords();
  private sceneKey = '';

  public reset(sceneKey: string): void {
    this.tracked.clear();
    this.sceneKey = sceneKey;
  }

  public add(id: string, name: string): void {
    this.tracked.set(id, {
      name,
      lastX: 0,
      lastY: 0,
      lastZ: 0,
      has: false,
      hasRefNormal: false,
      refNx: 0,
      refNy: 1,
      refNz: 0,
      angle: 0,
      best: 0,
      told: 0,
      recordTold: false,
      bar: this.record()
    });
  }

  public has(id: string): boolean {
    return this.tracked.has(id);
  }

  public record(): number {
    return this.records[this.sceneKey] ?? 0;
  }

  /** Vật đã mất (rơi, bị xé). Trả về tên và số vòng tính tới lúc đó. */
  public finish(id: string): { name: string; laps: number } | null {
    const t = this.tracked.get(id);
    if (!t) return null;
    this.tracked.delete(id);
    return { name: t.name, laps: Math.floor(t.best) };
  }

  public update(snap: EngineSnapshot): SurvivalEvent[] {
    if (this.tracked.size === 0 || snap.count < 2) return [];
    let heavy = 0;
    for (let i = 1; i < snap.count; i++) if (snap.masses[i] > snap.masses[heavy]) heavy = i;
    const h = heavy * 3;
    const out: SurvivalEvent[] = [];
    for (let i = 0; i < snap.count; i++) {
      const id = snap.meta[i]?.id;
      const t = id ? this.tracked.get(id) : undefined;
      if (!id || !t || i === heavy) continue;
      const x = snap.positions[i * 3] - snap.positions[h];
      const y = snap.positions[i * 3 + 1] - snap.positions[h + 1];
      const z = snap.positions[i * 3 + 2] - snap.positions[h + 2];
      const r = Math.hypot(x, y, z);
      if (t.has && r > 1e-3) {
        const lr = Math.hypot(t.lastX, t.lastY, t.lastZ) || 1;
        const cx = t.lastY * z - t.lastZ * y;
        const cy = t.lastZ * x - t.lastX * z;
        const cz = t.lastX * y - t.lastY * x;
        const cLen = Math.hypot(cx, cy, cz);
        const dot = (t.lastX * x + t.lastY * y + t.lastZ * z) / (lr * r);
        const step = Math.atan2(cLen / (lr * r), dot);
        if (cLen > 1e-6) {
          if (!t.hasRefNormal) {
            t.refNx = cx / cLen;
            t.refNy = cy / cLen;
            t.refNz = cz / cLen;
            t.hasRefNormal = true;
          }
          // Chiếu theo pháp tuyến mặt phẳng quỹ đạo ban đầu (đúng cho cả quỹ đạo nghiêng/cực và tua ngược).
          const proj = cx * t.refNx + cy * t.refNy + cz * t.refNz;
          t.angle += (proj >= 0 ? 1 : -1) * step;
        }
      }
      t.has = true;
      t.lastX = x;
      t.lastY = y;
      t.lastZ = z;
      t.best = Math.max(t.best, t.angle / (Math.PI * 2));

      const laps = Math.floor(t.best);
      if (laps > t.told) {
        t.told = laps;
        if (laps > this.record()) this.save(laps);
        const firstBeat = t.bar > 0 && laps > t.bar && !t.recordTold;
        if (firstBeat) t.recordTold = true;
        if (firstBeat || isLapMilestone(laps)) {
          out.push({ kind: 'lap', name: t.name, laps, record: firstBeat });
        }
      }
      if (r > LEFT_DISTANCE) {
        this.tracked.delete(id);
        out.push({ kind: 'left', name: t.name, laps });
      }
    }
    return out;
  }

  private save(laps: number): void {
    this.records = { ...this.records, [this.sceneKey]: laps };
    try {
      localStorage.setItem(RECORD_KEY, JSON.stringify(this.records));
    } catch {
      // Trình duyệt chặn lưu thì kỷ lục chỉ sống trong phiên này.
    }
  }
}
