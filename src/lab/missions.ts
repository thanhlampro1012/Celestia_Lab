/**
 * Học Viện Phòng Thí Nghiệm Thiên Văn (Interactive Guided Lab Academy — 5 Nhiệm Vụ + Huy Chương) v5.0.
 * Đánh giá live dựa trên số liệu vật lý thực (Keplerian Elements, Habitable Zone, Energy Drift, 2.5PN GW Merger),
 * chống hoàn thành thụ động khi người dùng chưa thao tác và hỗ trợ đặt lại tiến độ.
 */

import type { SimulationConfig, SimulationEventKind } from '../physics/nbody';
import {
  computeOrbitalElements,
  type HabitableZoneProfile
} from '../physics/orbitalElements';
import type { EngineSnapshot } from '../physics/simulationEngine';
import { BODY_FLAG_BLACKHOLE, BODY_FLAG_STAR } from '../physics/workerProtocol';

export type MissionMedal = 'gold' | 'silver' | 'bronze';

export interface LabMissionEvalContext {
  snapshot: EngineSnapshot;
  config: SimulationConfig;
  habitableZone: HabitableZoneProfile | null;
  reverseTime: boolean;
  isPlaying: boolean;
  userSpawnedIds: ReadonlySet<string>;
  recentEventKinds: ReadonlySet<SimulationEventKind>;
  reverseYoshidaStableSec: number;
  userActionCount?: number;
  isActiveMission?: boolean;
  locale?: 'vi' | 'en';
}

export interface LabMissionProgress {
  progress: number; // 0..1
  statusText: string;
  completed: boolean;
  medal?: MissionMedal;
}

export interface LabMissionDefinition {
  id: string;
  title: string;
  badge: string;
  goal: string;
  hint: string;
  recommendedPresetId: string;
  evaluate: (ctx: LabMissionEvalContext) => LabMissionProgress;
}

const STORAGE_KEY = 'celestia_lab_missions_v4';
const MEDAL_STORAGE_KEY = 'celestia_lab_mission_medals_v5';

export const LAB_MISSIONS: ReadonlyArray<LabMissionDefinition> = [
  {
    id: 'habitable-engineer',
    title: 'Kỹ sư Vùng Sự Sống',
    badge: 'Kepler • HZ',
    goal: 'Phóng 1 hành tinh mới vào Vùng Sự Sống (vành xanh ngọc) quanh ngôi sao chủ với độ lệch tâm e < 0.22.',
    hint: 'Bật "Vùng sự sống", bấm phím S rồi kéo ná đặt hành tinh giữa vành xanh ngọc (hoặc bấm "Quỹ đạo tròn" trong Inspector).',
    recommendedPresetId: 'solar-mini',
    evaluate: (ctx) => {
      const en = ctx.locale === 'en';
      const hz = ctx.habitableZone;
      if (!hz) {
        return {
          progress: 0,
          statusText: en
            ? 'Requires a host star system (e.g. Mini Solar System).'
            : 'Cần hệ có ngôi sao chủ (vd Hệ Mặt Trời Thu Nhỏ).',
          completed: false
        };
      }
      if (ctx.userSpawnedIds.size === 0) {
        return {
          progress: 0.15,
          statusText: en
            ? `HZ band: r ∈ [${hz.hzInner.toFixed(1)}, ${hz.hzOuter.toFixed(1)}] — Launch a new planet (S).`
            : `Vùng HZ: r ∈ [${hz.hzInner.toFixed(1)}, ${hz.hzOuter.toFixed(1)}] — Hãy phóng 1 hành tinh mới (S).`,
          completed: false
        };
      }

      let bestProgress = 0.25;
      let bestStatus = en
        ? 'New planet is not inside the liquid-water HZ band yet.'
        : 'Hành tinh mới chưa nằm trong dải nước lỏng HZ.';
      const snap = ctx.snapshot;
      for (let i = 0; i < snap.count; i++) {
        const id = snap.meta[i]?.id;
        if (!id || !ctx.userSpawnedIds.has(id)) continue;
        const f = snap.flags[i];
        if ((f & BODY_FLAG_STAR) !== 0 || (f & BODY_FLAG_BLACKHOLE) !== 0) continue;

        const elem = computeOrbitalElements(i, snap, ctx.config.G, ctx.config.softening);
        if (!elem || elem.primaryId !== hz.starId) continue;

        const inHz = elem.distance >= hz.hzInner && elem.distance <= hz.hzOuter;
        if (inHz && elem.eccentricity < 0.22 && elem.specificEnergy < 0) {
          const medal: MissionMedal =
            elem.eccentricity < 0.05 ? 'gold' : elem.eccentricity < 0.12 ? 'silver' : 'bronze';
          return {
            progress: 1,
            statusText: en
              ? `Success! r = ${elem.distance.toFixed(1)}, e = ${elem.eccentricity.toFixed(3)}`
              : `Đạt chuẩn! r = ${elem.distance.toFixed(1)}, e = ${elem.eccentricity.toFixed(3)}`,
            completed: true,
            medal
          };
        }
        if (inHz) {
          const p = Math.min(0.9, 0.55 + Math.max(0, 1 - elem.eccentricity) * 0.35);
          if (p > bestProgress) {
            bestProgress = p;
            bestStatus = en
              ? `Inside HZ (r=${elem.distance.toFixed(1)}), circularize orbit (e=${elem.eccentricity.toFixed(2)} < 0.22).`
              : `Đã vào HZ (r=${elem.distance.toFixed(1)}), cần làm tròn quỹ đạo (e=${elem.eccentricity.toFixed(2)} < 0.22).`;
          }
        } else {
          const distErr = Math.abs(elem.distance - hz.hzOptimal) / Math.max(hz.hzOptimal, 1);
          const p = Math.max(0.25, Math.min(0.5, 0.5 - distErr * 0.35));
          if (p > bestProgress) {
            bestProgress = p;
            bestStatus = en
              ? `Distance r = ${elem.distance.toFixed(1)} (target ${hz.hzInner.toFixed(1)}–${hz.hzOuter.toFixed(1)}).`
              : `Khoảng cách r = ${elem.distance.toFixed(1)} (mục tiêu ${hz.hzInner.toFixed(1)}–${hz.hzOuter.toFixed(1)}).`;
          }
        }
      }
      return { progress: bestProgress, statusText: bestStatus, completed: false };
    }
  },
  {
    id: 'gravity-slingshot',
    title: 'Đạt Vận Tốc Thoát Ly',
    badge: 'Hyperbolic',
    goal: 'Phóng, đốt động cơ Δv hoặc tăng tốc 1 thiên thể đạt quỹ đạo Hyperbolic (e > 1.05 và v > v_esc).',
    hint: 'Click 1 hành tinh rồi bấm đốt Prograde / "×1.25 Tăng", hoặc bấm S kéo ná mạnh tới khi quỹ đạo chuyển sang vàng (Escape).',
    recommendedPresetId: 'solar-mini',
    evaluate: (ctx) => {
      const en = ctx.locale === 'en';
      const snap = ctx.snapshot;
      if (snap.count < 2 || snap.count > 100) {
        return {
          progress: 0,
          statusText: en
            ? 'Switch to a system with ≤ 100 bodies to measure escape orbits.'
            : 'Chuyển sang hệ ≤ 100 thiên thể để đo quỹ đạo thoát ly.',
          completed: false
        };
      }
      // Chống tự hoàn thành thụ động khi mảnh vụn TDE văng ra mà người dùng chưa hề tương tác
      const hasUserAction =
        (ctx.userActionCount ?? 0) > 0 || ctx.userSpawnedIds.size > 0 || Boolean(ctx.isActiveMission);
      if (!hasUserAction) {
        return {
          progress: 0.08,
          statusText: en
            ? 'Launch a body (S), boost velocity, or burn Δv in Inspector.'
            : 'Hãy phóng thiên thể (S) hoặc tăng tốc / đốt động cơ Δv trong Inspector.',
          completed: false
        };
      }

      let bestE = 0;
      let bestName = '';
      for (let i = 0; i < snap.count; i++) {
        const f = snap.flags[i];
        if ((f & BODY_FLAG_STAR) !== 0 || (f & BODY_FLAG_BLACKHOLE) !== 0) continue;
        const elem = computeOrbitalElements(i, snap, ctx.config.G, ctx.config.softening);
        if (!elem) continue;
        if (elem.eccentricity > bestE) {
          bestE = elem.eccentricity;
          bestName = snap.meta[i]?.name ?? (en ? 'Body' : 'Thiên thể');
        }
        if (elem.eccentricity > 1.05 && elem.relativeSpeed > elem.escapeVelocity) {
          const medal: MissionMedal =
            elem.eccentricity >= 1.8 ? 'gold' : elem.eccentricity >= 1.3 ? 'silver' : 'bronze';
          const bodyLabel = snap.meta[i]?.name ?? (en ? 'Body' : 'Thiên thể');
          return {
            progress: 1,
            statusText: en
              ? `${bodyLabel} exceeded escape velocity (e = ${elem.eccentricity.toFixed(2)})!`
              : `${bodyLabel} đã vượt vận tốc thoát ly (e = ${elem.eccentricity.toFixed(2)})!`,
            completed: true,
            medal
          };
        }
      }
      return {
        progress: Math.min(0.92, bestE / 1.05),
        statusText:
          bestE > 0
            ? en
              ? `Highest: ${bestName} (e = ${bestE.toFixed(2)} / target > 1.05)`
              : `Cao nhất: ${bestName} (e = ${bestE.toFixed(2)} / mục tiêu > 1.05)`
            : en
              ? 'Launch or boost a planet.'
              : 'Hãy phóng hoặc tăng tốc 1 hành tinh.',
        completed: false
      };
    }
  },
  {
    id: 'symplectic-rewind',
    title: 'Thuận Nghịch Symplectic',
    badge: 'Yoshida 4',
    goal: 'Chuyển sang Yoshida Bậc 4, bật Tua ngược (T) liên tục ≥ 1.5s với trôi năng lượng |ΔE| < 0.15%.',
    hint: 'Chọn kịch bản "Bài toán 3 Vật (Số 8)", bật "Yoshida Bậc 4" rồi bấm phím T để quan sát quỹ đạo lùi mượt mà.',
    recommendedPresetId: 'figure-eight',
    evaluate: (ctx) => {
      const en = ctx.locale === 'en';
      const isY4 = ctx.config.symplecticScheme === 'yoshida4';
      const diag = ctx.snapshot.diagnostics;
      if (!isY4) {
        return {
          progress: 0.1,
          statusText: en
            ? 'Step 1: Switch the integrator to "Yoshida 4th".'
            : 'Bước 1: Chuyển bộ tích phân sang "Yoshida Bậc 4".',
          completed: false
        };
      }
      if (!diag) {
        return {
          progress: 0.25,
          statusText: en
            ? 'Waiting for energy drift ΔE diagnostics from the physics engine...'
            : 'Đang chờ số liệu chuẩn đoán năng lượng ΔE từ động cơ vật lý...',
          completed: false
        };
      }
      const drift = Math.abs(diag.energyDriftPct);
      if (!ctx.reverseTime) {
        return {
          progress: 0.35,
          statusText: en
            ? `Yoshida 4 active (|ΔE|=${drift.toFixed(3)}%). Step 2: Press Rewind (T).`
            : `Đã bật Yoshida 4 (|ΔE|=${drift.toFixed(3)}%). Bước 2: Bấm Tua ngược (T).`,
          completed: false
        };
      }
      if (!ctx.isPlaying) {
        return {
          progress: Math.min(0.95, 0.4 + (ctx.reverseYoshidaStableSec / 1.5) * 0.55),
          statusText: en
            ? `Paused (${ctx.reverseYoshidaStableSec.toFixed(1)}s / 1.5s) — Press Space to continue rewinding.`
            : `Đang tạm dừng (${ctx.reverseYoshidaStableSec.toFixed(1)}s / 1.5s) — Bấm Space để tiếp tục tua ngược.`,
          completed: false
        };
      }
      const p = Math.min(1, 0.4 + (ctx.reverseYoshidaStableSec / 1.5) * 0.6);
      if (ctx.reverseYoshidaStableSec >= 1.5 && drift < 0.15) {
        const medal: MissionMedal =
          drift < 0.02 ? 'gold' : drift < 0.08 ? 'silver' : 'bronze';
        return {
          progress: 1,
          statusText: en
            ? `Verified! Yoshida 4 rewind stable with |ΔE| = ${drift.toFixed(4)}%.`
            : `Hoàn hảo! Tua ngược Yoshida 4 ổn định với |ΔE| = ${drift.toFixed(4)}%.`,
          completed: true,
          medal
        };
      }
      return {
        progress: p,
        statusText: en
          ? `Checking rewind stability: ${ctx.reverseYoshidaStableSec.toFixed(1)}s / 1.5s (|ΔE|=${drift.toFixed(3)}%).`
          : `Đang kiểm chứng tua ngược: ${ctx.reverseYoshidaStableSec.toFixed(1)}s / 1.5s (|ΔE|=${drift.toFixed(3)}%).`,
        completed: false
      };
    }
  },
  {
    id: 'extreme-astrophysics',
    title: 'Thiên Văn Cực Hạn',
    badge: 'TDE • GR',
    goal: 'Bật Tương đối rộng (GR 1PN) hoặc Roche TDE và kích hoạt/chứng kiến 1 sự kiện TDE, Siêu tân tinh hoặc Sụp Hố đen.',
    hint: 'Chọn kịch bản "Xé Toạc Thủy Triều (TDE)" hoặc mở Body Inspector bấm "Siêu tân tinh" / "Sụp Hố đen".',
    recommendedPresetId: 'tidal-disruption',
    evaluate: (ctx) => {
      const en = ctx.locale === 'en';
      const hasExtremePhysics = Boolean(
        ctx.config.enableRelativity || ctx.config.enableTidalDisruption
      );
      const hasCosmicEvent =
        ctx.recentEventKinds.has('tidal') ||
        ctx.recentEventKinds.has('supernova') ||
        ctx.recentEventKinds.has('collapse');

      const engaged = (ctx.userActionCount ?? 0) > 0 || Boolean(ctx.isActiveMission);

      if (hasExtremePhysics && hasCosmicEvent && engaged) {
        const medal: MissionMedal =
          ctx.config.enableRelativity && ctx.config.enableTidalDisruption
            ? 'gold'
            : ctx.recentEventKinds.has('tidal')
              ? 'silver'
              : 'bronze';
        return {
          progress: 1,
          statusText: en
            ? 'Recorded an extreme-gravity astrophysical event!'
            : 'Đã ghi nhận sự kiện thiên văn cực hạn dưới trường hấp dẫn mạnh!',
          completed: true,
          medal
        };
      }
      if (hasExtremePhysics) {
        return {
          progress: 0.55,
          statusText: en
            ? 'GR/TDE active — Wait for a tidal disruption or trigger Supernova/Black Hole collapse.'
            : 'Đã bật GR/TDE — Hãy chờ Xé toạc Thủy triều hoặc kích hoạt Supernova/Sụp Hố đen.',
          completed: false
        };
      }
      if (hasCosmicEvent) {
        return {
          progress: 0.55,
          statusText: en
            ? 'Event observed — Enable "GR 1PN Precession" or "Roche Tidal TDE".'
            : 'Đã có sự kiện nổ/sụp — Hãy bật công tắc "Tương đối rộng (GR)" hoặc "Xé thủy triều (Roche)".',
          completed: false
        };
      }
      return {
        progress: 0.1,
        statusText: en
          ? 'Enable GR/Roche or load the "Tidal Disruption (TDE)" preset.'
          : 'Bật công tắc GR/Roche hoặc mở kịch bản "Xé Toạc Thủy Triều (TDE)".',
        completed: false
      };
    }
  },
  {
    id: 'ligo-gw-hunter',
    title: 'Thợ Săn Sóng Hấp Dẫn',
    badge: 'LIGO • 2.5PN',
    goal: 'Bật Sóng hấp dẫn 2.5PN và ghi nhận vụ sáp nhập Hố đen đôi (Merger Chirp) làm gợn sóng lưới không-thời gian.',
    hint: 'Mở kịch bản "Sáp Nhập Hố Đen Đôi (LIGO)", bật Lưới không-thời gian & Âm thanh 3D để nghe tiếng chirp và xem sóng tứ cực lan tỏa.',
    recommendedPresetId: 'binary-black-hole-merger',
    evaluate: (ctx) => {
      const en = ctx.locale === 'en';
      const hasGw = Boolean(ctx.config.enableGravitationalWaves);
      const gwAmp = ctx.snapshot.gwTelemetry?.amplitude ?? 0;
      const hasMerger = ctx.recentEventKinds.has('merger');

      if (hasGw && hasMerger) {
        const medal: MissionMedal = ctx.config.enableRelativity ? 'gold' : 'silver';
        return {
          progress: 1,
          statusText: en
            ? 'Captured LIGO chirp & ringdown from binary black hole merger!'
            : 'Bắt trọn tín hiệu LIGO Chirp & Ringdown từ vụ sáp nhập Hố đen đôi!',
          completed: true,
          medal
        };
      }
      if (hasGw) {
        const p = Math.min(0.9, 0.35 + Math.min(0.55, gwAmp * 0.45));
        return {
          progress: p,
          statusText:
            gwAmp > 0.08
              ? en
                ? `Receiving GW strain (h = ${gwAmp.toFixed(2)}) — waiting for merger chirp!`
                : `Đang thu tín hiệu sóng hấp dẫn (biên độ h = ${gwAmp.toFixed(2)}) — chờ 2 Hố đen xoắn ốc sáp nhập!`
              : en
                ? '2.5PN GW enabled — Load "Binary Black Hole Merger (LIGO)" or place two black holes close together.'
                : 'Đã bật 2.5PN GW — Hãy mở kịch bản "Sáp Nhập Hố Đen Đôi (LIGO)" hoặc đặt 2 Hố đen gần nhau.',
          completed: false
        };
      }
      return {
        progress: 0.1,
        statusText: en
          ? 'Enable "2.5PN Grav. Waves" or load "Binary Black Hole Merger (LIGO)".'
          : 'Bật công tắc "Sóng hấp dẫn (2.5PN)" hoặc mở kịch bản "Sáp Nhập Hố Đen Đôi (LIGO)".',
        completed: false
      };
    }
  }
];

export function loadCompletedMissionIds(): Set<string> {
  try {
    if (typeof localStorage === 'undefined') return new Set();
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return new Set();
    return new Set(arr.filter((x): x is string => typeof x === 'string'));
  } catch {
    return new Set();
  }
}

export function saveCompletedMissionIds(ids: ReadonlySet<string>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    // Bỏ qua trong môi trường private/restricted storage
  }
}

export function loadMissionMedals(): Map<string, MissionMedal> {
  const out = new Map<string, MissionMedal>();
  try {
    if (typeof localStorage === 'undefined') return out;
    const raw = localStorage.getItem(MEDAL_STORAGE_KEY);
    if (!raw) return out;
    const obj = JSON.parse(raw) as Record<string, unknown>;
    if (!obj || typeof obj !== 'object') return out;
    for (const [k, v] of Object.entries(obj)) {
      if (v === 'gold' || v === 'silver' || v === 'bronze') {
        out.set(k, v);
      }
    }
  } catch {
    // ignore
  }
  return out;
}

export function saveMissionMedals(medals: ReadonlyMap<string, MissionMedal>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const obj: Record<string, MissionMedal> = {};
    for (const [k, v] of medals.entries()) obj[k] = v;
    localStorage.setItem(MEDAL_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // ignore
  }
}

export function resetAllMissionProgress(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(MEDAL_STORAGE_KEY);
  } catch {
    // ignore
  }
}
