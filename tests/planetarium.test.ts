import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EngineSnapshot } from '../src/physics/simulationEngine';
import { CELESTIA_PRESETS } from '../src/physics/presets';
import { FirstSteps, shouldAutoStartTour } from '../src/ui/firstSteps';
import { EVENT_HOLD_SEC, LINE_HOLD_SEC, Narrator, type NarratorState } from '../src/ui/narrator';
import { SCENE_SCRIPTS } from '../src/ui/sceneScript';
import { MAX_RATE, RATE_STEPS, nextRateStep, positionFromRate, rateFromPosition } from '../src/ui/timeWheel';
import { SurvivalTracker, loadLapRecords } from '../src/lab/survival';
import { STRINGS } from '../src/i18n/strings';

function fakeStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    length: 0
  };
}

beforeEach(() => vi.stubGlobal('localStorage', fakeStorage()));
afterEach(() => vi.unstubAllGlobals());

describe('Bánh xe thời gian', () => {
  it('giữa vành là đứng yên, hai đầu là nhanh nhất theo hai chiều', () => {
    expect(rateFromPosition(0)).toBe(0);
    expect(rateFromPosition(0.05)).toBe(0);
    expect(rateFromPosition(1)).toBe(MAX_RATE);
    expect(rateFromPosition(-1)).toBe(-MAX_RATE);
    expect(rateFromPosition(5)).toBe(MAX_RATE);
  });

  it('đi từ nhịp sang vị trí rồi quay lại vẫn đúng nhịp đó', () => {
    for (const r of RATE_STEPS) expect(rateFromPosition(positionFromRate(r))).toBeCloseTo(r, 1);
  });

  it('phím mũi tên đi từng nấc, qua được số không và dừng ở hai đầu', () => {
    expect(nextRateStep(1, 1)).toBe(2);
    expect(nextRateStep(0.5, -1)).toBe(0);
    expect(nextRateStep(0, -1)).toBe(-0.5);
    expect(nextRateStep(1.3, 1)).toBe(2);
    expect(nextRateStep(8, 1)).toBe(8);
    expect(nextRateStep(-8, -1)).toBe(-8);
  });
});

/** Hai vật: một nặng đứng giữa, một nhẹ ở góc cho trước. */
function frame(angle: number, r = 10): EngineSnapshot {
  return {
    count: 2,
    masses: new Float64Array([100, 1]),
    positions: new Float64Array([0, 0, 0, Math.cos(angle) * r, 0, Math.sin(angle) * r]),
    meta: [{ id: 'sun' }, { id: 'plum' }]
  } as unknown as EngineSnapshot;
}

function fly(t: SurvivalTracker, laps: number, from = 0): string[] {
  const out: string[] = [];
  const steps = Math.round(Math.abs(laps) * 40);
  for (let k = 0; k <= steps; k++) {
    for (const e of t.update(frame((from + (Math.sign(laps) * k) / 40) * Math.PI * 2 + 0.001 * Math.sign(laps)))) {
      out.push(e.kind === 'lap' ? `${e.laps}${e.record ? '*' : ''}` : 'left');
    }
  }
  return out;
}

describe('Đếm vòng cho vật vừa thả', () => {
  it('đếm đúng số vòng và chỉ kể ở mốc 1, 3, 5, 10', () => {
    const t = new SurvivalTracker();
    t.reset('a');
    t.add('plum', 'Mận');
    expect(fly(t, 10.2)).toEqual(['1', '3', '5', '10']);
    expect(t.finish('plum')).toEqual({ name: 'Mận', laps: 10 });
    expect(t.finish('plum')).toBeNull();
  });

  it('giữ kỷ lục riêng cho từng cảnh và báo một lần khi vượt', () => {
    const t = new SurvivalTracker();
    t.reset('a');
    t.add('plum', 'Mận');
    fly(t, 2.2);
    expect(loadLapRecords()).toEqual({ a: 2 });
    t.reset('a');
    t.add('plum', 'Khế');
    expect(fly(t, 4.2)).toEqual(['1', '3*']);
    t.reset('b');
    expect(t.record()).toBe(0);
  });

  it('quay ngược thời gian không cộng thêm vòng', () => {
    const t = new SurvivalTracker();
    t.reset('a');
    t.add('plum', 'Mận');
    fly(t, 0.8);
    fly(t, -0.8, 0.8);
    expect(t.finish('plum')?.laps).toBe(0);
  });

  it('bay quá xa thì coi là đã rời cảnh', () => {
    const t = new SurvivalTracker();
    t.reset('a');
    t.add('plum', 'Mận');
    t.update(frame(0));
    expect(t.update(frame(0.1, 500))).toEqual([{ kind: 'left', name: 'Mận', laps: 0 }]);
    expect(t.has('plum')).toBe(false);
  });

  it('kỷ lục hỏng trong bộ nhớ không làm sập', () => {
    localStorage.setItem('celestia_lab_laps_v1', '{"a":"x","b":4.7,"c":-2}');
    expect(loadLapRecords()).toEqual({ b: 4 });
    localStorage.setItem('celestia_lab_laps_v1', 'hỏng');
    expect(loadLapRecords()).toEqual({});
  });
});

describe('Người dẫn chuyện', () => {
  let shown: NarratorState[];
  let n: Narrator;
  const last = (): string => shown[shown.length - 1].text;
  beforeEach(() => {
    shown = [];
    n = new Narrator((s) => shown.push(s));
    n.setScene('mở', ['một', 'hai']);
  });

  it('đọc lần lượt rồi quay vòng', () => {
    expect(last()).toBe('mở');
    for (const want of ['một', 'hai', 'mở']) {
      n.tick(LINE_HOLD_SEC + 0.1);
      expect(last()).toBe(want);
    }
  });

  it('chuyện vừa xảy ra được nói ngay, chuyện dồn dập thì giữ hai câu mới nhất', () => {
    n.say('rơi');
    expect(shown[shown.length - 1]).toEqual({ text: 'rơi', isEvent: true });
    expect(n.isBusy()).toBe(true);
    n.say('a');
    n.say('b');
    n.say('c');
    n.tick(EVENT_HOLD_SEC + 0.1);
    expect(last()).toBe('b');
    n.tick(EVENT_HOLD_SEC + 0.1);
    expect(last()).toBe('c');
    n.tick(EVENT_HOLD_SEC + 0.1);
    expect(last()).toBe('một');
    expect(n.isBusy()).toBe(false);
  });

  it('lời chỉ dẫn đứng yên tới khi làm xong, có chuyện xen vào thì quay lại', () => {
    n.pin('kéo đi');
    n.tick(500);
    expect(last()).toBe('kéo đi');
    n.say('rơi');
    n.tick(EVENT_HOLD_SEC + 0.1);
    expect(last()).toBe('kéo đi');
    n.pin(null);
    expect(last()).toBe('một');
  });
});

describe('Ba lời chỉ cho người mới', () => {
  it('đi theo việc người chơi thật sự làm và nhớ là đã xong', () => {
    const seen: Array<string | null> = [];
    const f = new FirstSteps((k) => seen.push(k), false);
    expect(shouldAutoStartTour('', '')).toBe(true);
    f.start();
    f.did('look');
    f.did('look');
    f.did('wheel');
    f.did('drop');
    expect(seen).toEqual(['hint.look', 'hint.wheel', 'hint.drop', null]);
    expect(shouldAutoStartTour('', '')).toBe(false);
  });

  it('không chen vào khi mở từ đường dẫn được gửi', () => {
    expect(shouldAutoStartTour('#sys=abc', '')).toBe(false);
    expect(shouldAutoStartTour('', '?notour=1')).toBe(false);
  });
});

describe('Lời văn', () => {
  it('cảnh nào cũng có lời dẫn hai thứ tiếng và màu riêng', () => {
    for (const p of CELESTIA_PRESETS) {
      const s = SCENE_SCRIPTS[p.id];
      expect(s, p.id).toBeDefined();
      expect(s.star).toMatch(/^#[0-9a-f]{6}$/);
      expect(s.lines.length).toBeGreaterThanOrEqual(2);
      for (const [vi, en] of s.lines) {
        expect(vi.length).toBeGreaterThan(10);
        expect(en.length).toBeGreaterThan(10);
      }
    }
  });

  it('chuỗi giao diện đủ hai thứ tiếng và cùng chỗ điền', () => {
    const holes = (s: string): string => (s.match(/\{\w+\}/g) ?? []).sort().join();
    for (const [key, [vi, en]] of Object.entries(STRINGS)) {
      expect(vi.length, key).toBeGreaterThan(0);
      expect(en.length, key).toBeGreaterThan(0);
      expect(holes(en), key).toBe(holes(vi));
    }
  });
});
