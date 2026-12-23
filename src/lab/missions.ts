/**
 * Năm thử thách và huy chương.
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
    title: 'Một thế giới có nước',
    badge: 'Vùng ở được',
    goal: 'Thả một hành tinh sao cho nó ở lại trong vành có nước lỏng, bay gần như tròn.',
    hint: 'Mở cảnh là vành hiện ra. Bắn ngang so với ngôi sao, đừng bắn thẳng vào nó. Nếu đường bay còn méo, bấm vào hành tinh rồi chọn “Bay thành vòng tròn”.',
    recommendedPresetId: 'solar-mini',
    evaluate: (ctx) => {
      const en = ctx.locale === 'en';
      const hz = ctx.habitableZone;
      if (!hz) {
        return {
          progress: 0,
          statusText: en
            ? 'This scene has no host star. Open a scene that has one.'
            : 'Cảnh này không có ngôi sao chủ. Hãy mở một cảnh có mặt trời.',
          completed: false
        };
      }
      if (ctx.userSpawnedIds.size === 0) {
        return {
          progress: 0.15,
          statusText: en
            ? `The ring runs from ${hz.hzInner.toFixed(1)} to ${hz.hzOuter.toFixed(1)} from the star. Add a planet there.`
            : `Vành nằm cách ngôi sao từ ${hz.hzInner.toFixed(1)} tới ${hz.hzOuter.toFixed(1)}. Thả một hành tinh vào đó.`,
          completed: false
        };
      }

      let bestProgress = 0.25;
      let bestStatus = en
        ? 'Your planet is not in the ring yet.'
        : 'Hành tinh của bạn chưa vào trong vành.';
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
              ? `It can hold water. Distance ${elem.distance.toFixed(1)}, stretch ${elem.eccentricity.toFixed(3)}.`
              : `Ở đây giữ được nước. Cách ngôi sao ${elem.distance.toFixed(1)}, độ dẹt ${elem.eccentricity.toFixed(3)}.`,
            completed: true,
            medal
          };
        }
        if (inHz) {
          const p = Math.min(0.9, 0.55 + Math.max(0, 1 - elem.eccentricity) * 0.35);
          if (p > bestProgress) {
            bestProgress = p;
            bestStatus = en
              ? `In the ring, but the path is too stretched: ${elem.eccentricity.toFixed(2)}, it must be under 0.22.`
              : `Đã ở trong vành nhưng đường bay còn dẹt ${elem.eccentricity.toFixed(2)}, cần dưới 0.22.`;
          }
        } else {
          const distErr = Math.abs(elem.distance - hz.hzOptimal) / Math.max(hz.hzOptimal, 1);
          const p = Math.max(0.25, Math.min(0.5, 0.5 - distErr * 0.35));
          if (p > bestProgress) {
            bestProgress = p;
            bestStatus = en
              ? `It is ${elem.distance.toFixed(1)} from the star. The ring runs from ${hz.hzInner.toFixed(1)} to ${hz.hzOuter.toFixed(1)}.`
              : `Đang cách ngôi sao ${elem.distance.toFixed(1)}. Vành nằm từ ${hz.hzInner.toFixed(1)} tới ${hz.hzOuter.toFixed(1)}.`;
          }
        }
      }
      return { progress: bestProgress, statusText: bestStatus, completed: false };
    }
  },
  {
    id: 'gravity-slingshot',
    title: 'Đi không trở lại',
    badge: 'Tốc độ thoát',
    goal: 'Làm cho một vật bay đủ nhanh để rời hệ này mãi mãi.',
    hint: 'Bấm vào một hành tinh rồi chọn “Đẩy thêm” vài lần. Hoặc thả một hòn đá và kéo ra sau thật xa.',
    recommendedPresetId: 'solar-mini',
    evaluate: (ctx) => {
      const en = ctx.locale === 'en';
      const snap = ctx.snapshot;
      if (snap.count < 2 || snap.count > 100) {
        return {
          progress: 0,
          statusText: en
            ? 'This scene is too crowded to judge. Try one with fewer bodies.'
            : 'Cảnh này đông quá, khó xét. Hãy thử cảnh ít vật hơn.',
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
            ? 'Add a body, or push one that is already here.'
            : 'Thả một vật vào, hoặc đẩy một vật đang có.',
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
              ? `${bodyLabel} is leaving and will not come back.`
              : `${bodyLabel} đang đi và sẽ không quay lại.`,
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
              ? `${bestName} is the closest to leaving, at ${Math.min(99, Math.round((bestE / 1.05) * 100))}%.`
              : `${bestName} gần thoát ra nhất, được ${Math.min(99, Math.round((bestE / 1.05) * 100))}%.`
            : en
              ? 'Add or push a planet.'
              : 'Thả hoặc đẩy một hành tinh.',
        completed: false
      };
    }
  },
  {
    id: 'symplectic-rewind',
    title: 'Quay ngược thời gian',
    badge: 'Đi rồi về',
    goal: 'Cho vũ điệu số tám chạy ngược một giây rưỡi mà gần như không sai lệch.',
    hint: 'Mở cảnh, chọn “Yoshida bậc 4” trong Bàn máy, rồi kéo bánh xe thời gian sang trái.',
    recommendedPresetId: 'figure-eight',
    evaluate: (ctx) => {
      const en = ctx.locale === 'en';
      const isY4 = ctx.config.symplecticScheme === 'yoshida4';
      const diag = ctx.snapshot.diagnostics;
      if (!isY4) {
        return {
          progress: 0.1,
          statusText: en
            ? 'First choose “Yoshida 4th order” in Controls.'
            : 'Trước hết chọn “Yoshida bậc 4” trong Bàn máy.',
          completed: false
        };
      }
      if (!diag) {
        return {
          progress: 0.25,
          statusText: en
            ? 'Waiting for the first readings.'
            : 'Đang chờ số đo đầu tiên.',
          completed: false
        };
      }
      const drift = Math.abs(diag.energyDriftPct);
      if (!ctx.reverseTime) {
        return {
          progress: 0.35,
          statusText: en
            ? `Good, the error is ${drift.toFixed(3)}%. Now turn time backward.`
            : `Tốt, đang lệch ${drift.toFixed(3)}%. Giờ cho thời gian quay ngược.`,
          completed: false
        };
      }
      if (!ctx.isPlaying) {
        return {
          progress: Math.min(0.95, 0.4 + (ctx.reverseYoshidaStableSec / 1.5) * 0.55),
          statusText: en
            ? `${ctx.reverseYoshidaStableSec.toFixed(1)} of 1.5 seconds. Time is held still, let it run.`
            : `Được ${ctx.reverseYoshidaStableSec.toFixed(1)} trên 1.5 giây. Thời gian đang đứng, cho nó chạy tiếp nhé.`,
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
            ? `It went back along the same path. The error is only ${drift.toFixed(4)}%.`
            : `Nó về đúng đường cũ, chỉ lệch ${drift.toFixed(4)}%.`,
          completed: true,
          medal
        };
      }
      return {
        progress: p,
        statusText: en
          ? `Going back: ${ctx.reverseYoshidaStableSec.toFixed(1)} of 1.5 seconds, error ${drift.toFixed(3)}%.`
          : `Đang quay ngược: ${ctx.reverseYoshidaStableSec.toFixed(1)} trên 1.5 giây, lệch ${drift.toFixed(3)}%.`,
        completed: false
      };
    }
  },
  {
    id: 'extreme-astrophysics',
    title: 'Quá gần rồi',
    badge: 'Xé và nổ',
    goal: 'Thấy một thế giới bị hố đen xé ra, cho một ngôi sao nổ, hoặc ép một vật thành hố đen.',
    hint: 'Mở cảnh rồi chờ. Hoặc bấm vào một vật bất kỳ và chọn “Cho nổ”.',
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
            ? 'You saw it happen.'
            : 'Bạn vừa tận mắt thấy nó.',
          completed: true,
          medal
        };
      }
      if (hasExtremePhysics) {
        return {
          progress: 0.55,
          statusText: en
            ? 'The rules are on. Wait, or make something explode.'
            : 'Luật đã bật. Chờ thêm, hoặc cho một vật nổ.',
          completed: false
        };
      }
      if (hasCosmicEvent) {
        return {
          progress: 0.55,
          statusText: en
            ? 'Something happened. Now turn on Einstein’s rules or tearing in Controls.'
            : 'Có chuyện xảy ra rồi. Giờ bật luật Einstein hoặc luật xé trong Bàn máy.',
          completed: false
        };
      }
      return {
        progress: 0.1,
        statusText: en
          ? 'Open the scene, or turn on Einstein’s rules in Controls.'
          : 'Mở cảnh để thử, hoặc bật luật Einstein trong Bàn máy.',
        completed: false
      };
    }
  },
  {
    id: 'ligo-gw-hunter',
    title: 'Nghe hai hố đen nhập một',
    badge: 'Sóng hấp dẫn',
    goal: 'Xem hai hố đen xoáy lại rồi nhập làm một.',
    hint: 'Mở cảnh, bật tiếng và chờ những vòng cuối.',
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
            ? 'You caught the moment they became one.'
            : 'Bạn bắt được đúng lúc chúng nhập làm một.',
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
                ? `The waves are growing, now at ${gwAmp.toFixed(2)}. Not long left.`
                : `Sóng đang mạnh dần, tới ${gwAmp.toFixed(2)} rồi. Sắp tới lúc.`
              : en
                ? 'Waves are on. Open the scene, or put two black holes close together.'
                : 'Đã có sóng. Mở cảnh để thử, hoặc đặt hai hố đen gần nhau.',
          completed: false
        };
      }
      return {
        progress: 0.1,
        statusText: en
          ? 'Open the scene, or turn on gravitational waves in Controls.'
          : 'Mở cảnh để thử, hoặc bật sóng hấp dẫn trong Bàn máy.',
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
