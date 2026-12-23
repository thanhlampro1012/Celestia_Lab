import { describe, expect, it } from 'vitest';
import { computeOrbitalAudioParams } from '../src/audio/spaceAudio';
import { LAB_MISSIONS } from '../src/lab/missions';
import { BarnesHutOctree } from '../src/physics/barnesHut';
import { NBodySimulation } from '../src/physics/nbody';
import { computeHabitableZone, computeOrbitalElements } from '../src/physics/orbitalElements';
import { predictBodyTrajectory } from '../src/physics/predictor';
import { CELESTIA_PRESETS } from '../src/physics/presets';
import { SimulationEngine } from '../src/physics/simulationEngine';
import { parseLabSnapshot, serializeLabSnapshot } from '../src/state/labSnapshot';
import {
  decodeSystemFromHash,
  encodeSystemToHashDetailed,
  sanitizeHexColor
} from '../src/state/urlCodec';

describe('Celestia Lab v4.0 — Astrophysics, Bug Fixes & Interactive Lab', () => {
  it('Barnes-Hut BFS exportBounds phủ đều cả 2 thiên hà Galaxy A (x < 0) và Galaxy B (x > 0)', () => {
    const galaxy = CELESTIA_PRESETS.find((p) => p.id === 'galaxy-collision')!;
    const sim = new NBodySimulation({
      G: galaxy.defaultG,
      softening: galaxy.defaultSoftening,
      integratorMode: 'barnes-hut'
    });
    sim.loadSeeds(galaxy.bodies());

    const bounds = sim.exportOctreeBounds(650, 5);
    const nodeCount = bounds.length / 5;
    expect(nodeCount).toBeGreaterThan(50);

    let leftNodes = 0;
    let rightNodes = 0;
    for (let i = 0; i < nodeCount; i++) {
      const cx = bounds[i * 5];
      if (cx < -10) leftNodes++;
      if (cx > 10) rightNodes++;
    }
    expect(leftNodes).toBeGreaterThan(15);
    expect(rightNodes).toBeGreaterThan(15);
  });

  it('Barnes-Hut exact bounds không sinh NaN hay self-interaction khi hạt nằm đúng biên chia phân số IEEE-754', () => {
    const tree = new BarnesHutOctree(256);
    // Tọa độ dễ lệch 1-ULP: 0.3, -0.3 và hai hạt trùng vị trí ở độ sâu tối đa
    const px = new Float64Array([0.3, 0.3, -0.3, 0.0, 10.3]);
    const py = new Float64Array([0.1, 0.1, 0.1, 0.0, 0.1]);
    const pz = new Float64Array([0.0, 0.0, 0.0, 0.0, 0.0]);
    const m = new Float64Array([10, 10, 10, 5, 20]);
    const ax = new Float64Array(5);
    const ay = new Float64Array(5);
    const az = new Float64Array(5);

    tree.build(px, py, pz, m, 5);
    tree.computeAccelerations(px, py, pz, m, 5, 1.0, 0.1, 0.65, ax, ay, az);

    for (let i = 0; i < 5; i++) {
      expect(Number.isFinite(ax[i])).toBe(true);
      expect(Number.isFinite(ay[i])).toBe(true);
      expect(Number.isFinite(az[i])).toBe(true);
    }
    // Hai hạt trùng vị trí phải chịu cùng gia tốc (không tự hút chính nó)
    expect(ax[0]).toBeCloseTo(ax[1], 10);
  });

  it('triggerSupernova bảo toàn tuyệt đối khối lượng & động lượng kể cả với vật siêu nhỏ (Luna) và fragmentCount lẻ', () => {
    const solar = CELESTIA_PRESETS.find((p) => p.id === 'solar-mini')!;
    const sim = new NBodySimulation();
    sim.loadSeeds(solar.bodies());

    const luna = sim.bodies.find((b) => b.id === 'luna')!;
    const initMass = sim.bodies.reduce((s, b) => s + b.mass, 0);
    const initPx = sim.bodies.reduce((s, b) => s + b.mass * b.velocity.x, 0);
    const initPz = sim.bodies.reduce((s, b) => s + b.mass * b.velocity.z, 0);

    const evt = sim.triggerSupernova(luna.id, 9); // số lẻ 9 -> pairs = 4 (8 mảnh) hoặc giảm về 4 mảnh
    expect(evt).not.toBeNull();
    expect(evt!.kind).toBe('supernova');

    const afterMass = sim.bodies.reduce((s, b) => s + b.mass, 0);
    const afterPx = sim.bodies.reduce((s, b) => s + b.mass * b.velocity.x, 0);
    const afterPz = sim.bodies.reduce((s, b) => s + b.mass * b.velocity.z, 0);

    expect(afterMass).toBeCloseTo(initMass, 8);
    expect(afterPx).toBeCloseTo(initPx, 8);
    expect(afterPz).toBeCloseTo(initPz, 8);
  });

  it('setCircularOrbitAroundDominant cho vệ tinh Luna chọn đúng hành tinh mẹ Terra thay vì Helios', () => {
    const solar = CELESTIA_PRESETS.find((p) => p.id === 'solar-mini')!;
    const sim = new NBodySimulation();
    sim.loadSeeds(solar.bodies());

    const terra = sim.bodies.find((b) => b.id === 'terra')!;
    const luna = sim.bodies.find((b) => b.id === 'luna')!;
    // Xáo trộn vận tốc Luna rồi bấm Quỹ đạo tròn
    luna.velocity.x = 0;
    luna.velocity.y = 0;
    luna.velocity.z = 0;

    expect(sim.setCircularOrbitAroundDominant('luna')).toBe(true);

    // Nếu chọn đúng Terra (m=7, r=1.42), v_rel quanh Terra ≈ sqrt(7.06 / 1.42) ≈ 2.2; quanh Helios thì phải là ~3.8
    const relSpeed = Math.hypot(
      luna.velocity.x - terra.velocity.x,
      luna.velocity.y - terra.velocity.y,
      luna.velocity.z - terra.velocity.z
    );
    expect(relSpeed).toBeGreaterThan(1.8);
    expect(relSpeed).toBeLessThan(2.6);
  });

  it('Thuyết Tương Đối Rộng 1PN tạo tiến động cận điểm rõ rệt khác Newton & bảo toàn động lượng', () => {
    const seeds = [
      {
        id: 'bh',
        name: 'Gargantua',
        mass: 850,
        radius: 3.0,
        color: '#fb923c',
        isBlackHole: true,
        position: { x: 0, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 0 }
      },
      {
        id: 's2',
        name: 'S2',
        mass: 1.0,
        radius: 0.6,
        color: '#38bdf8',
        position: { x: 18, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 5.1 }
      }
    ];

    const simNewt = new NBodySimulation({
      G: 1.0,
      softening: 0.05,
      symplecticScheme: 'yoshida4',
      enableCollisions: false,
      enableRelativity: false
    });
    const simGR = new NBodySimulation({
      G: 1.0,
      softening: 0.05,
      symplecticScheme: 'yoshida4',
      enableCollisions: false,
      enableRelativity: true
    });
    simNewt.loadSeeds(seeds);
    simGR.loadSeeds(seeds);

    for (let i = 0; i < 120; i++) {
      simNewt.step(0.05, 4);
      simGR.step(0.05, 4);
    }

    const pNewt = simNewt.bodies[1].position;
    const pGR = simGR.bodies[1].position;
    const divergence = Math.hypot(pGR.x - pNewt.x, pGR.y - pNewt.y, pGR.z - pNewt.z);
    // Quỹ đạo GR 1PN phải lệch vị trí tiến động rõ rệt so với Newton
    expect(divergence).toBeGreaterThan(0.4);

    // Phản lực Newton III trong 1PN vẫn bảo toàn tổng động lượng hệ (khởi đầu = (0,0,5.1))
    const totalPz = simGR.bodies.reduce((s, b) => s + b.mass * b.velocity.z, 0);
    expect(totalPz).toBeCloseTo(5.1, 6);
  });

  it('Giới hạn Roche & Xé Toạc Thủy Triều (TDE) tách hành tinh lao sát Hố đen thành 14 mảnh bảo toàn khối lượng & động lượng', () => {
    const tdePreset = CELESTIA_PRESETS.find((p) => p.id === 'tidal-disruption')!;
    expect(tdePreset).toBeDefined();

    const sim = new NBodySimulation({
      G: tdePreset.defaultG,
      softening: tdePreset.defaultSoftening,
      enableCollisions: false,
      enableRelativity: true,
      enableTidalDisruption: true
    });
    sim.loadSeeds(tdePreset.bodies());

    const initMass = sim.bodies.reduce((s, b) => s + b.mass, 0);
    const initPx = sim.bodies.reduce((s, b) => s + b.mass * b.velocity.x, 0);
    const initPz = sim.bodies.reduce((s, b) => s + b.mass * b.velocity.z, 0);

    let tidalTriggered = false;
    for (let i = 0; i < 240; i++) {
      const evts = sim.step(0.04, 4);
      if (evts.some((e) => e.kind === 'tidal')) {
        tidalTriggered = true;
        break;
      }
    }

    expect(tidalTriggered).toBe(true);
    expect(sim.bodies.length).toBeGreaterThanOrEqual(14);

    // Kiểm tra thêm với enableCollisions = true: các mảnh TDE mới sinh không tự gộp ngay lập tức
    const simTdeCol = new NBodySimulation({
      G: tdePreset.defaultG,
      softening: tdePreset.defaultSoftening,
      enableCollisions: true,
      enableRelativity: true,
      enableTidalDisruption: true
    });
    simTdeCol.loadSeeds(tdePreset.bodies());
    let survivedTdeFragments = 0;
    for (let i = 0; i < 240; i++) {
      const evts = simTdeCol.step(0.04, 4);
      if (evts.some((e) => e.kind === 'tidal')) {
        // Chạy thêm 5 bước tiếp theo sau nổ TDE để đảm bảo dải spaghettification không tự hủy!
        for (let k = 0; k < 5; k++) simTdeCol.step(0.04, 4);
        survivedTdeFragments = simTdeCol.bodies.filter((b) => b.isTidalFragment).length;
        break;
      }
    }
    expect(survivedTdeFragments).toBeGreaterThanOrEqual(12);

    const afterMass = sim.bodies.reduce((s, b) => s + b.mass, 0);
    const afterPx = sim.bodies.reduce((s, b) => s + b.mass * b.velocity.x, 0);
    const afterPz = sim.bodies.reduce((s, b) => s + b.mass * b.velocity.z, 0);
    expect(afterMass).toBeCloseTo(initMass, 6);
    expect(afterPx).toBeCloseTo(initPx, 5);
    expect(afterPz).toBeCloseTo(initPz, 5);
  });

  it('computeOrbitalElements & computeHabitableZone khớp định luật Kepler III và Terra nằm trong Vùng Sự Sống Helios', () => {
    const solar = CELESTIA_PRESETS.find((p) => p.id === 'solar-mini')!;
    const engine = new SimulationEngine();
    engine.loadSeeds(solar.bodies());
    const snap = engine.getSnapshot();

    const terraIdx = engine.getBodyIndexById('terra');
    expect(terraIdx).toBeGreaterThanOrEqual(0);
    const elem = computeOrbitalElements(terraIdx, snap, 1.0, 0.18)!;

    expect(elem).not.toBeNull();
    expect(elem.primaryId).toBe('sun');
    expect(elem.eccentricity).toBeLessThan(0.04);
    expect(elem.orbitType).toBe('circular');
    expect(elem.semiMajorAxis).toBeCloseTo(18, 0);
    // Định luật Kepler III: T = 2π * sqrt(a³ / (G(M+m))) ≈ 2π * sqrt(18³ / 262.4) ≈ 29.6
    expect(elem.orbitalPeriod).not.toBeNull();
    expect(elem.orbitalPeriod!).toBeGreaterThan(28.5);
    expect(elem.orbitalPeriod!).toBeLessThan(31.0);
    expect(elem.orbitCurve.length).toBeGreaterThan(32);

    const hz = computeHabitableZone('sun', 'Helios', 260, { x: 0, y: 0, z: 0 });
    expect(elem.distance).toBeGreaterThan(hz.hzInner);
    expect(elem.distance).toBeLessThan(hz.hzOuter);

    // Kiểm tra đồng nhất thức Kepler r_p = a(1-e) cho vệ tinh Luna (không bị lệch bởi softening)
    const lunaIdx = engine.getBodyIndexById('luna');
    const lunaElem = computeOrbitalElements(lunaIdx, snap, 1.0, 0.18)!;
    expect(lunaElem.primaryId).toBe('terra');
    expect(lunaElem.periapsisDist).toBeCloseTo(
      lunaElem.semiMajorAxis * (1 - lunaElem.eccentricity),
      5
    );

    // Kiểm tra vật rơi tự do đứng yên (v = 0, E < 0) được phân loại 'elliptic' bị hút chứ không phải 'parabolic'
    engine.loadSeeds([
      {
        id: 'center',
        name: 'Star',
        mass: 200,
        radius: 2,
        color: '#fbbf24',
        isStar: true,
        position: { x: 0, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 0 }
      },
      {
        id: 'drop',
        name: 'Drop',
        mass: 1,
        radius: 0.5,
        color: '#38bdf8',
        position: { x: 15, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 0 }
      }
    ]);
    const dropElem = computeOrbitalElements(1, engine.getSnapshot(), 1.0, 0.18)!;
    expect(dropElem.orbitType).toBe('elliptic');
    engine.dispose();
  });

  it('Hố đen nhẹ hơn Sao vẫn thắng làm survivor trong va chạm và Energy Drift được bù trừ không báo lỗi giả', () => {
    const sim = new NBodySimulation({
      G: 1.0,
      softening: 0.1,
      enableCollisions: true,
      enableRelativity: true
    });
    sim.loadSeeds([
      {
        id: 'bh_light',
        name: 'Micro-BH',
        mass: 200,
        radius: 1.8,
        color: '#fb923c',
        isBlackHole: true,
        position: { x: 0, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 0 }
      },
      {
        id: 'star_heavy',
        name: 'Giant Star',
        mass: 350,
        radius: 2.5,
        color: '#fbbf24',
        isStar: true,
        position: { x: 2.5, y: 0, z: 0 },
        velocity: { x: -4, y: 0, z: 2.5 }
      }
    ]);

    const evts = sim.step(0.05, 4);
    expect(evts.length).toBe(1);
    expect(sim.bodies.length).toBe(1);
    expect(sim.bodies[0].id).toBe('bh_light');
    expect(sim.bodies[0].isBlackHole).toBe(true);
    expect(sim.bodies[0].mass).toBeCloseTo(550, 5);
    // Kể cả khi bật GR 1PN, bù trừ E_after - E_before phải giữ Energy Drift gần 0% (không vọt +100%!)
    expect(Math.abs(sim.computeDiagnostics().energyDriftPct)).toBeLessThan(0.5);
  });

  it('Preset mới Lagrange L4/L5 Trojan hợp lệ (tổng 9 presets gồm LIGO) và JSON Snapshot lưu đủ 1.600 thiên thể', () => {
    expect(CELESTIA_PRESETS.length).toBe(9);
    const lagrange = CELESTIA_PRESETS.find((p) => p.id === 'lagrange-trojans')!;
    expect(lagrange).toBeDefined();
    expect(lagrange.recommendedScheme).toBe('yoshida4');
    const seeds = lagrange.bodies();
    expect(seeds.length).toBe(13); // Solis + Jove + JWST + 5 L4 + 5 L5

    // Kiểm tra ổn định preset Lagrange L4/L5 (chạy 60 bước không tự va chạm giữa các tiểu hành tinh & JWST-X tồn tại)
    const simLag = new NBodySimulation({
      G: lagrange.defaultG,
      softening: lagrange.defaultSoftening,
      symplecticScheme: 'yoshida4',
      enableCollisions: true
    });
    simLag.loadSeeds(seeds);
    for (let i = 0; i < 60; i++) {
      simLag.step(0.05, 4);
    }
    expect(simLag.bodies.length).toBe(13);
    expect(simLag.bodies.some((b) => b.id === 'jwst-l2')).toBe(true);

    // Kiểm tra parseLabSnapshot từ chối version lạ và không biến null thành 0
    const nullTest = parseLabSnapshot(
      JSON.stringify({
        format: 'celestia-lab-snapshot',
        version: 4,
        label: 'Null Guard Test',
        timeScale: null,
        config: { G: null, theta: '' },
        camera: { position: true, target: true },
        bodies: [
          {
            id: 'body_user_1771598400123_1',
            name: 'Probe',
            mass: null,
            radius: 0.7,
            color: '#38bdf8',
            position: { x: 1, y: 0, z: 0 },
            velocity: { x: 0, y: 0, z: 1 }
          }
        ]
      })
    )!;
    expect(nullTest).not.toBeNull();
    expect(nullTest.config.G).toBe(1.0);
    expect(nullTest.timeScale).toBe(1.0);
    expect(nullTest.camera).toBeUndefined();
    expect(nullTest.seeds[0].id).toBe('body_user_1771598400123_1');
    expect(
      parseLabSnapshot(
        JSON.stringify({ format: 'celestia-lab-snapshot', version: 99, bodies: [] })
      )
    ).toBeNull();

    // Kiểm tra JSON Snapshot round-trip toàn bộ 1.600 thiên thể
    const galaxy = CELESTIA_PRESETS.find((p) => p.id === 'galaxy-collision')!;
    const engine = new SimulationEngine();
    engine.loadSeeds(galaxy.bodies(), {
      G: galaxy.defaultG,
      softening: galaxy.defaultSoftening,
      enableCollisions: false,
      enableTrails: false
    });
    const rawJson = serializeLabSnapshot({
      label: 'Test <script>alert(1)</script> Galaxy',
      timeScale: 1.2,
      config: engine.config,
      camera: { position: { x: 0, y: 88, z: 142 }, target: { x: 0, y: 0, z: 0 } },
      bodies: engine.getAllBodiesForExport()
    });
    const parsed = parseLabSnapshot(rawJson)!;
    expect(parsed).not.toBeNull();
    expect(parsed.seeds.length).toBe(1600);
    expect(parsed.label).not.toContain('<');
    expect(parsed.camera?.position.z).toBe(142);

    // URL codec báo truncated = true khi hệ > 40 vật & chuẩn hóa hex 3 ký tự
    const shareInfo = encodeSystemToHashDetailed(
      { G: 1.0, enableRelativity: true, enableTidalDisruption: true },
      engine.getBodiesForShare(40),
      1600
    );
    expect(shareInfo.truncated).toBe(true);
    expect(shareInfo.encodedCount).toBe(40);
    expect(shareInfo.totalCount).toBe(1600);
    const decoded = decodeSystemFromHash(shareInfo.hash)!;
    expect(decoded.enableRelativity).toBe(true);
    expect(decoded.enableTidalDisruption).toBe(true);
    expect(sanitizeHexColor('#f8a')).toBe('#ff88aa');
    engine.dispose();
  });

  it('Predictor đồng nhất relativeLaunchSpeed với escapeSpeed, Doppler Audio dịch đúng chiều & Lab Missions đánh giá hợp lệ', () => {
    const galaxy = CELESTIA_PRESETS.find((p) => p.id === 'galaxy-collision')!;
    const engine = new SimulationEngine();
    engine.loadSeeds(galaxy.bodies(), { G: 1.0, softening: 0.95, enableCollisions: false });

    const pred = predictBodyTrajectory(
      engine.getPredictorSnapshots(),
      {
        mass: 1,
        radius: 0.8,
        position: { x: -24, y: 4, z: -14 },
        velocity: { x: 1.25, y: 0, z: 6.5 }
      },
      { G: 1.0, softening: 0.95, steps: 40 }
    );
    expect(Number.isFinite(pred.relativeLaunchSpeed)).toBe(true);
    expect(pred.escapeSpeed).toBeGreaterThan(0);

    // Doppler audio: lao tới gần (radialVel < 0) có tần số cao hơn bay ra xa (radialVel > 0)
    const approaching = computeOrbitalAudioParams(6, true, -8, false);
    const receding = computeOrbitalAudioParams(6, true, +8, false);
    const reversed = computeOrbitalAudioParams(6, true, 0, true);
    const forward = computeOrbitalAudioParams(6, true, 0, false);
    expect(approaching.baseFreqHz).toBeGreaterThan(receding.baseFreqHz);
    expect(reversed.filterCutoffHz).toBeLessThan(forward.filterCutoffHz);

    // 5 Lab Missions đều đánh giá không throw lỗi
    expect(LAB_MISSIONS.length).toBe(5);
    for (const mission of LAB_MISSIONS) {
      const res = mission.evaluate({
        snapshot: engine.getSnapshot(),
        config: engine.config,
        habitableZone: null,
        reverseTime: false,
        isPlaying: true,
        userSpawnedIds: new Set(),
        recentEventKinds: new Set(),
        reverseYoshidaStableSec: 0
      });
      expect(res.progress).toBeGreaterThanOrEqual(0);
      expect(res.progress).toBeLessThanOrEqual(1);
    }
    engine.dispose();
  });
});
