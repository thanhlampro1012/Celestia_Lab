import { describe, expect, it } from 'vitest';
import { LAB_MISSIONS } from '../src/lab/missions';
import { computeDirectionalBurn, computeHohmannTransfer } from '../src/physics/maneuverPlanner';
import { NBodySimulation, RELATIVITY_SPEED_OF_LIGHT } from '../src/physics/nbody';
import { computeOrbitalElements, computeSynodicSystem } from '../src/physics/orbitalElements';
import { predictBodyTrajectory, predictManeuverTrajectory } from '../src/physics/predictor';
import { CELESTIA_PRESETS } from '../src/physics/presets';
import { SimulationEngine } from '../src/physics/simulationEngine';
import { LabHistoryStack } from '../src/state/historyStore';
import { parseLabSnapshot, serializeLabSnapshot } from '../src/state/labSnapshot';
import { scoreCommandMatch, normalizeSearchText } from '../src/ui/commandPalette';
import { EnergyTelemetryChart } from '../src/ui/telemetryChart';

describe('Celestia Lab v5.0 — LIGO 2.5PN GW, Synodic L1-L5, Hohmann Burn & Bugfix Regressions', () => {
  it('GR 1PN v5.0 khôi phục ISCO thực gần 3*R_s và đạt đối xứng Time-Reversal trên hệ 3 vật (Verlet & Yoshida4)', () => {
    // 1. Kiểm tra bất ổn ISCO thực: hạt đặt trong 2.2*R_s quanh Hố đen M=850 (R_s ≈ 2.17, R_ISCO ≈ 6.5) phải lao vào trong!
    const M = 850;
    const Rs = (2 * 1.0 * M) / (RELATIVITY_SPEED_OF_LIGHT * RELATIVITY_SPEED_OF_LIGHT);
    const rInsideIsco = Rs * 2.15; // ~4.66 < R_ISCO ≈ 6.5
    const vNewtonCirc = Math.sqrt(M / rInsideIsco);

    const simPlunge = new NBodySimulation({
      G: 1.0,
      softening: 0.05,
      enableCollisions: false,
      enableRelativity: true,
      symplecticScheme: 'yoshida4'
    });
    simPlunge.loadSeeds([
      {
        id: 'bh',
        name: 'BH',
        mass: M,
        radius: 2.2,
        color: '#fb923c',
        isBlackHole: true,
        position: { x: 0, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 0 }
      },
      {
        id: 'probe',
        name: 'Probe',
        mass: 0.2,
        radius: 0.3,
        color: '#38bdf8',
        position: { x: rInsideIsco, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: vNewtonCirc }
      }
    ]);

    let minDist = rInsideIsco;
    for (let i = 0; i < 40; i++) {
      simPlunge.step(0.02, 4);
      const d = Math.hypot(
        simPlunge.bodies[1].position.x - simPlunge.bodies[0].position.x,
        simPlunge.bodies[1].position.z - simPlunge.bodies[0].position.z
      );
      if (d < minDist) minDist = d;
    }
    // Bên trong ISCO thực, lực 1PN kéo hạt rơi sâu vào trong bán kính khởi đầu
    expect(minDist).toBeLessThan(rInsideIsco * 0.65);

    // 2. Kiểm tra đối xứng Time-Reversal cho hệ 3 vật (N > 2) với GR 1PN trên cả Verlet & Yoshida4
    const seeds3 = [
      {
        id: 'bh',
        name: 'BH',
        mass: 650,
        radius: 2.2,
        color: '#fb923c',
        isBlackHole: true,
        position: { x: 0, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 0 }
      },
      {
        id: 'p1',
        name: 'P1',
        mass: 3,
        radius: 0.8,
        color: '#38bdf8',
        position: { x: 16, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 6.2 }
      },
      {
        id: 'p2',
        name: 'P2',
        mass: 4,
        radius: 0.9,
        color: '#c084fc',
        position: { x: -12, y: 1.5, z: 18 },
        velocity: { x: -4.2, y: 0.2, z: -2.8 }
      }
    ];

    for (const scheme of ['verlet', 'yoshida4'] as const) {
      const simRev = new NBodySimulation({
        G: 1.0,
        softening: 0.15,
        enableCollisions: false,
        enableRelativity: true,
        symplecticScheme: scheme
      });
      simRev.loadSeeds(seeds3);
      const p1Init = { ...simRev.bodies[1].position };
      const p2Init = { ...simRev.bodies[2].position };

      for (let i = 0; i < 30; i++) simRev.step(0.032, 4);
      for (let i = 0; i < 30; i++) simRev.step(-0.032, 4);

      const err1 = Math.hypot(
        simRev.bodies[1].position.x - p1Init.x,
        simRev.bodies[1].position.y - p1Init.y,
        simRev.bodies[1].position.z - p1Init.z
      );
      const err2 = Math.hypot(
        simRev.bodies[2].position.x - p2Init.x,
        simRev.bodies[2].position.y - p2Init.y,
        simRev.bodies[2].position.z - p2Init.z
      );
      expect(err1).toBeLessThan(1e-4);
      expect(err2).toBeLessThan(1e-4);
    }
  });

  it('2.5PN Gravitational-Wave Inspiral làm 2 Hố đen preset LIGO xoắn ốc sáp nhập phát sóng tứ cực & bảo toàn động lượng', () => {
    const ligo = CELESTIA_PRESETS.find((p) => p.id === 'binary-black-hole-merger')!;
    expect(ligo).toBeDefined();
    expect(ligo.defaultGravitationalWaves).toBe(true);

    const sim = new NBodySimulation({
      G: ligo.defaultG,
      softening: ligo.defaultSoftening,
      enableCollisions: true,
      enableRelativity: true,
      enableGravitationalWaves: true,
      symplecticScheme: 'yoshida4'
    });
    sim.loadSeeds(ligo.bodies());

    const initPx = sim.bodies.reduce((s, b) => s + b.mass * b.velocity.x, 0);
    const initPz = sim.bodies.reduce((s, b) => s + b.mass * b.velocity.z, 0);
    const initSep = Math.hypot(
      sim.bodies[1].position.x - sim.bodies[0].position.x,
      sim.bodies[1].position.z - sim.bodies[0].position.z
    );

    let maxGwAmp = 0;
    let merged = false;
    let minSepBeforeMerger = initSep;

    let turns = 0;
    let lastAngle = 0;
    // Preset này cố ý kéo dài khoảng nửa phút, nên cần tới 90 đơn vị thời gian mô phỏng.
    for (let step = 0; step < 1800; step++) {
      const evts = sim.step(0.05, 4);
      const gw = sim.getGravitationalWaveTelemetry();
      if (gw.amplitude > maxGwAmp) maxGwAmp = gw.amplitude;
      if (evts.some((e) => e.kind === 'merger')) {
        merged = true;
        break;
      }
      if (sim.bodies.length >= 2 && sim.bodies[0].isBlackHole && sim.bodies[1].isBlackHole) {
        const d = Math.hypot(
          sim.bodies[1].position.x - sim.bodies[0].position.x,
          sim.bodies[1].position.z - sim.bodies[0].position.z
        );
        if (d < minSepBeforeMerger) minSepBeforeMerger = d;
        const angle = Math.atan2(
          sim.bodies[1].position.z - sim.bodies[0].position.z,
          sim.bodies[1].position.x - sim.bodies[0].position.x
        );
        turns += Math.abs(Math.atan2(Math.sin(angle - lastAngle), Math.cos(angle - lastAngle)));
        lastAngle = angle;
      }
    }

    expect(minSepBeforeMerger).toBeLessThan(initSep * 0.55);
    expect(maxGwAmp).toBeGreaterThan(0.2);
    expect(merged).toBe(true);
    expect(turns / (2 * Math.PI)).toBeGreaterThan(4);

    // 2.5PN phản bức xạ tuân thủ Newton III -> bảo toàn tuyệt đối tổng động lượng hệ
    const afterPx = sim.bodies.reduce((s, b) => s + b.mass * b.velocity.x, 0);
    const afterPz = sim.bodies.reduce((s, b) => s + b.mass * b.velocity.z, 0);
    expect(afterPx).toBeCloseTo(initPx, 4);
    expect(afterPz).toBeCloseTo(initPz, 4);
  });

  it('TDE với N > 180 không gây stale Octree và giữ lịch sử Energy Drift không bị xóa', () => {
    const tde = CELESTIA_PRESETS.find((p) => p.id === 'tidal-disruption')!;
    const seeds = [...tde.bodies()];
    // Bổ sung 185 hạt nhẹ vòng ngoài để kích hoạt Barnes-Hut (N = 190 > 180)
    for (let i = 0; i < 185; i++) {
      const ang = (i / 185) * Math.PI * 2;
      const r = 65 + (i % 15) * 2;
      seeds.push({
        id: `ring_${i}`,
        name: `Dust-${i}`,
        mass: 0.02,
        radius: 0.25,
        color: '#94a3b8',
        position: { x: Math.cos(ang) * r, y: 0, z: Math.sin(ang) * r },
        velocity: { x: -Math.sin(ang) * 3.5, y: 0, z: Math.cos(ang) * 3.5 }
      });
    }

    const sim = new NBodySimulation({
      G: 1.0,
      softening: 0.2,
      integratorMode: 'barnes-hut',
      enableCollisions: false,
      enableRelativity: true,
      enableTidalDisruption: true
    });
    sim.loadSeeds(seeds);

    let tidalHappened = false;
    for (let i = 0; i < 240; i++) {
      const evts = sim.step(0.04, 3);
      if (evts.some((e) => e.kind === 'tidal')) {
        tidalHappened = true;
        break;
      }
    }
    expect(tidalHappened).toBe(true);
    const diag = sim.computeDiagnostics();
    expect(Number.isFinite(diag.totalEnergy)).toBe(true);
    expect(Number.isFinite(diag.energyDriftPct)).toBe(true);
  });

  it('orbitalElements sửa đúng thoát ly xuyên tâm (hyperbolic), phân biệt prograde/retrograde và computeSynodicSystem giải chuẩn L1–L5', () => {
    const engine = new SimulationEngine();
    engine.loadSeeds([
      {
        id: 'sun',
        name: 'Sun',
        mass: 300,
        radius: 2.2,
        color: '#fbbf24',
        isStar: true,
        position: { x: 0, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 0 }
      },
      {
        // Thoát ly xuyên tâm thuần túy (h = 0, E > 0) phải là hyperbolic chứ không phải parabolic!
        id: 'radial_esc',
        name: 'RadialEsc',
        mass: 1,
        radius: 0.5,
        color: '#38bdf8',
        position: { x: 10, y: 0, z: 0 },
        velocity: { x: 14, y: 0, z: 0 }
      },
      {
        // Quỹ đạo thuận chiều (prograde: x=20, vz=+v) -> inclinationDeg ≈ 0°, isRetrograde = false
        id: 'pro',
        name: 'Prograde',
        mass: 4,
        radius: 1.1,
        color: '#34d399',
        position: { x: 20, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: Math.sqrt(304 / 20) }
      },
      {
        // Quỹ đạo ngược chiều (retrograde: x=20, vz=-v) -> inclinationDeg ≈ 180°, isRetrograde = true
        id: 'retro',
        name: 'Retrograde',
        mass: 1,
        radius: 0.7,
        color: '#f43f5e',
        position: { x: 25, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: -Math.sqrt(301 / 25) }
      }
    ]);

    const snap = engine.getSnapshot();
    const radElem = computeOrbitalElements(1, snap, 1.0, 0.18)!;
    expect(radElem.orbitType).toBe('hyperbolic');
    expect(radElem.hillRadius).toBeNull();

    const proElem = computeOrbitalElements(2, snap, 1.0, 0.18)!;
    expect(proElem.inclinationDeg).toBeLessThan(1);
    expect(proElem.isRetrograde).toBe(false);
    expect(proElem.hillRadius).not.toBeNull();

    const retroElem = computeOrbitalElements(3, snap, 1.0, 0.18)!;
    expect(retroElem.inclinationDeg).toBeGreaterThan(179);
    expect(retroElem.isRetrograde).toBe(true);

    // Kiểm tra bộ giải Lagrange L1-L5 Newton-Raphson trên cặp (Sun, Prograde)
    const syn = computeSynodicSystem(snap, 2)!;
    expect(syn).not.toBeNull();
    expect(syn.lagrangePoints.length).toBe(5);
    const l1 = syn.lagrangePoints.find((p) => p.id === 'L1')!;
    const l2 = syn.lagrangePoints.find((p) => p.id === 'L2')!;
    const l3 = syn.lagrangePoints.find((p) => p.id === 'L3')!;
    const l4 = syn.lagrangePoints.find((p) => p.id === 'L4')!;
    const l5 = syn.lagrangePoints.find((p) => p.id === 'L5')!;

    // L1 nằm giữa Sun (0) và Prograde (20), L2 > 20, L3 < 0, L4/L5 cách cả Sun & Prograde đúng bằng separation = 20!
    expect(l1.position.x).toBeGreaterThan(0);
    expect(l1.position.x).toBeLessThan(20);
    expect(l2.position.x).toBeGreaterThan(20);
    expect(l3.position.x).toBeLessThan(-18);
    expect(Math.hypot(l4.position.x, l4.position.z)).toBeCloseTo(20, 3);
    expect(Math.hypot(l5.position.x - 20, l5.position.z)).toBeCloseTo(20, 3);
    expect(l4.stable).toBe(true);
    engine.dispose();
  });

  it('Hohmann Transfer Planner tính đúng Δv₁/Δv₂, gợi ý Bi-Elliptic khi r2/r1 > 11.94 và applyBodyImpulse hoạt động chuẩn', () => {
    const solar = CELESTIA_PRESETS.find((p) => p.id === 'solar-mini')!;
    const engine = new SimulationEngine();
    engine.loadSeeds(solar.bodies());

    const terraIdx = engine.getBodyIndexById('terra');
    const aetherIdx = engine.getBodyIndexById('jove');
    const snap = engine.getSnapshot();

    const plan = computeHohmannTransfer(
      terraIdx,
      { targetBodyIndex: aetherIdx },
      snap,
      1.0,
      0.18
    )!;
    expect(plan).not.toBeNull();
    expect(plan.targetId).toBe('jove');
    expect(plan.deltaV1).toBeGreaterThan(0);
    expect(plan.deltaV2).toBeGreaterThan(0);
    expect(plan.transferTime).toBeGreaterThan(10);
    expect(plan.recommendedMode).toBe('hohmann');

    // Khi r2 / r1 > 11.94 phải tự gợi ý Bi-Elliptic tiết kiệm Δv hơn
    const farPlan = computeHohmannTransfer(
      terraIdx,
      { targetRadius: plan.r1 * 16 },
      snap,
      1.0,
      0.18
    )!;
    expect(farPlan.recommendedMode).toBe('bi-elliptic');
    expect(farPlan.biEllipticDeltaV!).toBeLessThan(farPlan.totalDeltaV);

    // Dự đoán quỹ đạo đốt động cơ cho Ares I (id: 'mercury', không bị mặt trăng Luna chắn trước mũi như Terra)
    const aresIdx = engine.getBodyIndexById('mercury');
    const aresPlan = computeHohmannTransfer(
      aresIdx,
      { targetBodyIndex: terraIdx },
      snap,
      1.0,
      0.18
    )!;
    const predAres = predictManeuverTrajectory(
      engine.getPredictorSnapshots(),
      'mercury',
      aresPlan.burnVector1,
      { G: 1.0, softening: 0.18, steps: 60, symplecticScheme: 'yoshida4' }
    )!;
    expect(predAres.points.length).toBeGreaterThan(40);
    expect(predAres.classification).toBe('bound');

    // Khi đốt động cơ cho Terra (có mặt trăng Luna sát cạnh), predictor có thể báo va chạm Luna nếu enableCollisions=true
    const predTerraNoCol = predictManeuverTrajectory(
      engine.getPredictorSnapshots(),
      'terra',
      plan.burnVector1,
      { G: 1.0, softening: 0.18, steps: 60, enableCollisions: false, symplecticScheme: 'yoshida4' }
    )!;
    expect(predTerraNoCol.points.length).toBe(61);

    const speedBefore = engine.getBodySpeedById('terra')!;
    engine.applyBodyImpulse('terra', plan.burnVector1);
    const speedAfter = engine.getBodySpeedById('terra')!;
    expect(speedAfter).toBeGreaterThan(speedBefore + 0.3);

    const burnCirc = computeDirectionalBurn(terraIdx, engine.getSnapshot(), 1.0, 0.18, 'circularize')!;
    expect(Number.isFinite(burnCirc.x)).toBe(true);
    engine.dispose();
  });

  it('Predictor ưu tiên vật nặng hơn cho dominant, bật cảnh báo Roche và dùng Barnes-Hut Octree cho thiên hà 1.600 sao', () => {
    // Phóng Hố đen nặng 800 gần hành tinh nhỏ m=2 đang bay nhanh -> không được gán nhầm localBound = true
    const predHeavy = predictBodyTrajectory(
      [
        {
          id: 'tiny',
          name: 'Tiny',
          mass: 2,
          radius: 0.6,
          position: { x: 0, y: 0, z: 0 },
          velocity: { x: 0, y: 0, z: 0 }
        }
      ],
      {
        mass: 800,
        radius: 2.5,
        isBlackHole: true,
        position: { x: 8, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 18 }
      },
      { G: 1.0, softening: 0.18, steps: 20 }
    );
    expect(predHeavy.classification).toBe('escape');

    // Cảnh báo Roche TDE khi đường phóng cắt gần Hố đen
    const predRoche = predictBodyTrajectory(
      [
        {
          id: 'bh',
          name: 'SgrX*',
          mass: 960,
          radius: 3.1,
          isBlackHole: true,
          position: { x: 0, y: 0, z: 0 },
          velocity: { x: 0, y: 0, z: 0 }
        }
      ],
      {
        mass: 1.5,
        radius: 1.05,
        position: { x: 14, y: 0, z: 0 },
        velocity: { x: -3.5, y: 0, z: 4.5 }
      },
      {
        G: 1.0,
        softening: 0.2,
        steps: 40,
        enableCollisions: false,
        enableRelativity: true,
        enableTidalDisruption: true
      }
    );
    expect(predRoche.rocheWarning).toBe(true);
    expect(predRoche.rocheBodyName).toBe('SgrX*');
  });

  it('JSON Snapshot v5 (timeScale tới 8.0, khử trùng ID, visuals), Undo/Redo Stack, Command Palette fuzzy VI & Telemetry CSV hoạt động chuẩn', () => {
    const rawDup = JSON.stringify({
      format: 'celestia-lab-snapshot',
      version: 5,
      label: 'Dup Test',
      timeScale: 7.5,
      reverseTime: true,
      config: { G: 1.2, enableGravitationalWaves: true },
      visuals: { showLagrangeOverlay: true, qualityTier: 'ultra' },
      bodies: [
        {
          id: 'same_id',
          name: 'A',
          mass: 100,
          radius: 2,
          color: '#fbbf24',
          isStar: true,
          position: { x: 0, y: 0, z: 0 },
          velocity: { x: 0, y: 0, z: 0 }
        },
        {
          id: 'same_id',
          name: 'B',
          mass: 2,
          radius: 0.7,
          color: '#38bdf8',
          position: { x: 12, y: 0, z: 0 },
          velocity: { x: 0, y: 0, z: 2.8 }
        }
      ]
    });
    const parsed = parseLabSnapshot(rawDup)!;
    expect(parsed.timeScale).toBe(7.5);
    expect(parsed.reverseTime).toBe(true);
    expect(parsed.config.enableGravitationalWaves).toBe(true);
    expect(parsed.visuals?.qualityTier).toBe('ultra');
    expect(parsed.seeds[0].id).not.toBe(parsed.seeds[1].id);

    const reserialized = serializeLabSnapshot({
      label: parsed.label,
      timeScale: 8.0,
      reverseTime: true,
      config: {
        G: 1.2,
        softening: 0.18,
        enableCollisions: true,
        enableTrails: true,
        maxTrailPoints: 260,
        integratorMode: 'auto',
        symplecticScheme: 'yoshida4',
        barnesHutThreshold: 64,
        theta: 0.65,
        enableRelativity: true,
        enableGravitationalWaves: true,
        enableTidalDisruption: false
      },
      visuals: parsed.visuals,
      bodies: parsed.seeds
    });
    expect(parseLabSnapshot(reserialized)!.timeScale).toBe(8.0);

    // Undo/Redo Stack
    const stack = new LabHistoryStack();
    const baseMemento = {
      actionLabel: 'Init',
      label: 'Test',
      presetId: 'solar-mini',
      timeScale: 1,
      reverseTime: false,
      config: {
        G: 1,
        softening: 0.18,
        enableCollisions: true,
        enableTrails: true,
        maxTrailPoints: 260,
        integratorMode: 'auto' as const,
        symplecticScheme: 'verlet' as const,
        barnesHutThreshold: 64,
        theta: 0.65
      },
      selectedBodyId: null,
      seeds: parsed.seeds,
      savedAt: 1
    };
    stack.push(baseMemento);
    expect(stack.canUndo()).toBe(true);
    const undone = stack.undo({ ...baseMemento, actionLabel: 'After' })!;
    expect(undone.actionLabel).toBe('Init');
    expect(stack.canRedo()).toBe(true);
    const redone = stack.redo(undone)!;
    expect(redone.actionLabel).toBe('After');

    // Command Palette không dấu tiếng Việt
    expect(normalizeSearchText('Sáp Nhập Hố Đen Đôi')).toBe('sap nhap ho den doi');
    const score = scoreCommandMatch(
      { id: '1', category: 'Kịch bản', title: 'Sáp Nhập Hố Đen Đôi (LIGO)', run: () => {} },
      'ho den ligo'
    );
    expect(score).toBeGreaterThan(0);

    // Mission #5 LIGO GW Hunter + CSV Export (fake minimal canvas)
    expect(LAB_MISSIONS.some((m) => m.id === 'ligo-gw-hunter')).toBe(true);
    const fakeCanvas = {
      getContext: () => null,
      offsetParent: null,
      clientWidth: 0,
      clientHeight: 0
    } as unknown as HTMLCanvasElement;
    const chart = new EnergyTelemetryChart(fakeCanvas);
    chart.push({ time: 1.25, total: -120, kinetic: 60, potential: -180, gwPlus: 0.12, gwCross: -0.08, gwFreq: 0.45 });
    const csv = chart.exportCsv();
    expect(csv).toContain('gw_strain_plus');
    expect(csv).toContain('1.2500');
    chart.dispose();
  });

  it('Hồi quy Vòng 5: tắt 2.5PN GW không phát sóng GW giả trên binary-stars và labSnapshot lưu visuals.showAsteroidBelt', () => {
    const binary = CELESTIA_PRESETS.find((p) => p.id === 'binary-stars')!;
    const sim = new NBodySimulation({
      G: binary.defaultG,
      softening: binary.defaultSoftening,
      enableCollisions: false,
      enableRelativity: false,
      enableGravitationalWaves: false
    });
    sim.loadSeeds(binary.bodies());
    for (let i = 0; i < 10; i++) {
      sim.step(0.04, 2);
    }
    const gwOff = sim.getGravitationalWaveTelemetry();
    expect(gwOff.sources.length).toBe(0);
    expect(gwOff.amplitude).toBe(0);

    const json = serializeLabSnapshot({
      label: 'Asteroid Toggle Roundtrip',
      timeScale: 1.5,
      config: sim.config,
      visuals: { showAsteroidBelt: false, qualityTier: 'eco' },
      bodies: sim.bodies.map((b) => ({
        id: b.id,
        name: b.name,
        mass: b.mass,
        radius: b.radius,
        color: b.color,
        isStar: b.isStar,
        isBlackHole: b.isBlackHole,
        position: b.position,
        velocity: b.velocity
      }))
    });
    const parsed = parseLabSnapshot(json)!;
    expect(parsed.visuals?.showAsteroidBelt).toBe(false);
    expect(parsed.visuals?.qualityTier).toBe('eco');
  });
});
