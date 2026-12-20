import { describe, expect, it } from 'vitest';
import {
  getMissionLocalized,
  getPresetLocalized,
  MISSION_TRANSLATIONS_EN,
  PRESET_TRANSLATIONS_EN,
  t,
  TRANSLATIONS_EN,
  TRANSLATIONS_VI
} from '../src/i18n/translations';
import { LAB_MISSIONS } from '../src/lab/missions';
import { CELESTIA_PRESETS } from '../src/physics/presets';
import {
  createCoronalLoopRibbonGeometry,
  createTwinPolarJetGeometry,
  createUnitArrowGeometry,
  hashSeed
} from '../src/render/geometryBuilders';
import { shouldAutoStartTour } from '../src/ui/onboardingTour';

describe('Celestia Lab v5.1 — Modular Render, i18n VI/EN & UX helpers', () => {
  it('từ điển VI và EN khớp 100% keys và không chứa chuỗi rỗng', () => {
    const viKeys = Object.keys(TRANSLATIONS_VI).sort();
    const enKeys = Object.keys(TRANSLATIONS_EN).sort();
    expect(enKeys).toEqual(viKeys);
    for (const key of viKeys) {
      expect(t(key as keyof typeof TRANSLATIONS_VI, 'vi').trim().length).toBeGreaterThan(0);
      expect(t(key as keyof typeof TRANSLATIONS_VI, 'en').trim().length).toBeGreaterThan(0);
    }
    expect(t('insp.around', 'en', { name: 'Helios' })).toBe('Around: Helios');
    expect(t('insp.around', 'vi', { name: 'Helios' })).toBe('Quanh: Helios');
  });

  it('đủ 9 presets và 5 missions có bản dịch tiếng Anh hợp lệ', () => {
    expect(CELESTIA_PRESETS.length).toBe(9);
    for (const preset of CELESTIA_PRESETS) {
      expect(PRESET_TRANSLATIONS_EN[preset.id]).toBeDefined();
      const en = getPresetLocalized(preset, 'en');
      expect(en.name.length).toBeGreaterThan(3);
      expect(en.name).not.toBe(preset.name);
      const vi = getPresetLocalized(preset, 'vi');
      expect(vi.name).toBe(preset.name);
    }

    expect(LAB_MISSIONS.length).toBe(5);
    for (const mission of LAB_MISSIONS) {
      expect(MISSION_TRANSLATIONS_EN[mission.id]).toBeDefined();
      const en = getMissionLocalized(mission, 'en');
      expect(en.title.length).toBeGreaterThan(3);
      expect(en.goal.length).toBeGreaterThan(10);
    }
  });

  it('LAB_MISSIONS.evaluate hỗ trợ song ngữ locale="en" và giữ mặc định tiếng Việt', () => {
    const emptySnap = {
      count: 0,
      elapsedTime: 0,
      algorithm: 'direct' as const,
      stepMs: 0,
      meanSpeed: 0,
      maxSpeed: 0,
      usingWorker: false,
      positions: new Float32Array(0),
      velocities: new Float32Array(0),
      masses: new Float32Array(0),
      radii: new Float32Array(0),
      flags: new Uint8Array(0),
      colorsRgb: new Float32Array(0),
      meta: []
    };
    const baseCfg = {
      G: 1,
      softening: 0.18,
      theta: 0.65,
      integratorMode: 'auto' as const,
      symplecticScheme: 'verlet' as const,
      enableCollisions: true,
      enableTrails: true,
      enableRelativity: false,
      enableGravitationalWaves: false,
      enableTidalDisruption: false,
      maxTrailPoints: 180,
      barnesHutThreshold: 48
    };

    const resVi = LAB_MISSIONS[0].evaluate({
      snapshot: emptySnap,
      config: baseCfg,
      habitableZone: null,
      reverseTime: false,
      isPlaying: true,
      userSpawnedIds: new Set(),
      recentEventKinds: new Set(),
      reverseYoshidaStableSec: 0
    });
    const resEn = LAB_MISSIONS[0].evaluate({
      snapshot: emptySnap,
      config: baseCfg,
      habitableZone: null,
      reverseTime: false,
      isPlaying: true,
      userSpawnedIds: new Set(),
      recentEventKinds: new Set(),
      reverseYoshidaStableSec: 0,
      locale: 'en'
    });

    expect(resVi.statusText).toContain('ngôi sao chủ');
    expect(resEn.statusText).toContain('host star');
  });

  it('geometryBuilders sinh BufferGeometry hợp lệ và hashSeed tất định', () => {
    expect(hashSeed('terra')).toBe(hashSeed('terra'));
    expect(hashSeed('terra')).not.toBe(hashSeed('jove'));

    const jet = createTwinPolarJetGeometry(0.28, 1.85, 1.08, 8.6, 16);
    expect(jet.getAttribute('position').count).toBeGreaterThan(20);
    expect(jet.getIndex()!.count).toBeGreaterThan(20);
    jet.dispose();

    const arrow = createUnitArrowGeometry();
    expect(arrow.getAttribute('position').count).toBeGreaterThan(10);
    expect(arrow.getAttribute('normal').count).toBeGreaterThan(10);
    arrow.dispose();

    const loop = createCoronalLoopRibbonGeometry(12);
    expect(loop.getAttribute('position').count).toBe(26);
    expect(loop.getIndex()!.count).toBe(72);
    loop.dispose();
  });

  it('shouldAutoStartTour bỏ qua đúng khi có #sys= hoặc ?notour=1', () => {
    expect(shouldAutoStartTour('#sys=abc', '')).toBe(false);
    expect(shouldAutoStartTour('', '?notour=1')).toBe(false);
    expect(shouldAutoStartTour('', '')).toBe(true);
  });
});
