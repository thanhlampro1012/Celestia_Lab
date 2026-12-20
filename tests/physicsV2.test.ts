import { describe, expect, it } from 'vitest';
import { BarnesHutOctree } from '../src/physics/barnesHut';
import { NBodySimulation } from '../src/physics/nbody';
import { predictBodyTrajectory } from '../src/physics/predictor';
import { CELESTIA_PRESETS } from '../src/physics/presets';
import { decodeSystemFromHash, encodeSystemToHash, sanitizeBodyName, sanitizeHexColor } from '../src/state/urlCodec';

describe('Vòng 1 & Vòng 2: Độ chính xác vật lý nâng cao & Bảo mật', () => {
  it('Barnes-Hut MAC không tự hút bản thân khi hạt ở góc ô nội bộ với theta = 0.65', () => {
    // 2 hạt nằm đối góc 1 ô lớn sao cho đường chéo vượt s/theta nếu thiếu guard !inside
    const tree = new BarnesHutOctree(64);
    const posX = new Float64Array([0, 100]);
    const posY = new Float64Array([0, 100]);
    const posZ = new Float64Array([0, 100]);
    const masses = new Float64Array([1000, 1]);
    const ax = new Float64Array(2);
    const ay = new Float64Array(2);
    const az = new Float64Array(2);

    tree.build(posX, posY, posZ, masses, 2);
    tree.computeAccelerations(posX, posY, posZ, masses, 2, 1.0, 0.1, 0.65, ax, ay, az);

    // Gia tốc của hạt 0 phải đúng bằng lực từ hạt 1 (mass=1) ở khoảng cách sqrt(3)*100
    const distSq = 100 * 100 * 3 + 0.01;
    const expectedA0 = (1.0 * 1 * 100) / Math.pow(distSq, 1.5);
    expect(ax[0]).toBeCloseTo(expectedA0, 9);
    expect(ay[0]).toBeCloseTo(expectedA0, 9);
    expect(az[0]).toBeCloseTo(expectedA0, 9);
  });

  it('Yoshida bậc 4 bảo toàn năng lượng vượt trội hơn Velocity Verlet bậc 2 trên quỹ đạo elip lệch tâm', () => {
    const seedPair = () => [
      {
        name: 'Star',
        mass: 200,
        radius: 1,
        color: '#fbbf24',
        isStar: true,
        position: { x: 0, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 0 }
      },
      {
        name: 'Comet',
        mass: 0.2,
        radius: 0.3,
        color: '#38bdf8',
        position: { x: 20, y: 0, z: 0 },
        // Vận tốc nhỏ hơn tròn -> quỹ đạo elip lệch tâm cao (e ≈ 0.6)
        velocity: { x: 0, y: 0, z: Math.sqrt(200 / 20) * 0.62 }
      }
    ];

    const verlet = new NBodySimulation({
      G: 1,
      softening: 0.01,
      enableCollisions: false,
      symplecticScheme: 'verlet'
    });
    const yoshida = new NBodySimulation({
      G: 1,
      softening: 0.01,
      enableCollisions: false,
      symplecticScheme: 'yoshida4'
    });

    verlet.loadSeeds(seedPair());
    yoshida.loadSeeds(seedPair());

    for (let i = 0; i < 300; i++) {
      verlet.step(0.18, 2);
      yoshida.step(0.18, 2);
    }

    const driftVerlet = Math.abs(verlet.computeDiagnostics().energyDriftPct);
    const driftYoshida = Math.abs(yoshida.computeDiagnostics().energyDriftPct);

    expect(driftYoshida).toBeLessThan(driftVerlet * 0.25);
    expect(driftYoshida).toBeLessThan(0.01);
  });

  it('Tua ngược thời gian (Time-Reversal dt < 0) khôi phục chính xác trạng thái ban đầu', () => {
    const sim = new NBodySimulation({
      G: 1.0,
      softening: 0.05,
      enableCollisions: false,
      symplecticScheme: 'yoshida4'
    });
    const seeds = CELESTIA_PRESETS.find((p) => p.id === 'figure-eight')!.bodies();
    sim.loadSeeds(seeds);

    const startPositions = sim.bodies.map((b) => ({ ...b.position }));
    const startVelocities = sim.bodies.map((b) => ({ ...b.velocity }));

    // Tiến 60 bước rồi tua ngược đúng 60 bước
    for (let i = 0; i < 60; i++) sim.step(0.06, 4);
    for (let i = 0; i < 60; i++) sim.step(-0.06, 4);

    expect(sim.elapsedTime).toBeCloseTo(0, 6);
    for (let i = 0; i < sim.bodies.length; i++) {
      expect(sim.bodies[i].position.x).toBeCloseTo(startPositions[i].x, 3);
      expect(sim.bodies[i].position.z).toBeCloseTo(startPositions[i].z, 3);
      expect(sim.bodies[i].velocity.x).toBeCloseTo(startVelocities[i].x, 3);
      expect(sim.bodies[i].velocity.z).toBeCloseTo(startVelocities[i].z, 3);
    }
  });

  it('tất cả các preset đều có tổng động lượng triệt tiêu (Zero-COM) & bảo toàn mô-men động lượng L', () => {
    for (const preset of CELESTIA_PRESETS) {
      const seeds = preset.bodies();
      let totalMass = 0;
      let px = 0;
      let py = 0;
      let pz = 0;
      for (const s of seeds) {
        totalMass += s.mass;
        px += s.mass * s.velocity.x;
        py += s.mass * s.velocity.y;
        pz += s.mass * s.velocity.z;
      }
      const driftSpeed = Math.hypot(px, py, pz) / totalMass;
      expect(driftSpeed).toBeLessThan(1e-6);
    }

    const sim = new NBodySimulation({ G: 1.0, softening: 0.05, enableCollisions: false });
    sim.loadSeeds(CELESTIA_PRESETS[0].bodies());
    const L0 = sim.computeDiagnostics().angularMomentumMag;
    for (let i = 0; i < 120; i++) sim.step(0.05, 4);
    const L1 = sim.computeDiagnostics().angularMomentumMag;
    expect(Math.abs(L1 - L0) / L0).toBeLessThan(1e-4);
  });

  it('exportOctreeBounds trả về dữ liệu 5-float hợp lệ cho mỗi nút Octree', () => {
    const sim = new NBodySimulation({ integratorMode: 'barnes-hut' });
    sim.loadSeeds(CELESTIA_PRESETS.find((p) => p.id === 'accretion-disk')!.bodies());
    const bounds = sim.exportOctreeBounds(400, 5);
    expect(bounds.length).toBeGreaterThan(0);
    expect(bounds.length % 5).toBe(0);
    for (let i = 0; i < bounds.length; i += 5) {
      expect(bounds[i + 3]).toBeGreaterThan(0); // halfSize > 0
    }
  });

  it('urlCodec v2 chống XSS, validate hex color & lưu đủ tham số solver', () => {
    expect(sanitizeBodyName('<img src=x onerror=alert(1)>', 'Safe')).toBe('img src=x onerror=alert(');
    expect(sanitizeHexColor('red; background:url(javascript:alert(1))')).toBe('#38bdf8');
    expect(sanitizeHexColor('#AbC123')).toBe('#abc123');

    const sim = new NBodySimulation({
      G: 1.4,
      softening: 0.02,
      theta: 0.45,
      integratorMode: 'barnes-hut',
      symplecticScheme: 'yoshida4'
    });
    sim.loadSeeds([
      {
        name: 'Helios',
        mass: 200,
        radius: 2,
        color: '#fbbf24',
        isStar: true,
        position: { x: 0, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 0 }
      }
    ]);

    const hash = encodeSystemToHash(
      {
        G: 1.4,
        softening: 0.02,
        theta: 0.45,
        integratorMode: 'barnes-hut',
        symplecticScheme: 'yoshida4',
        enableCollisions: false,
        enableTrails: true
      },
      sim.bodies
    );
    const decoded = decodeSystemFromHash(hash);
    expect(decoded).not.toBeNull();
    expect(decoded!.G).toBeCloseTo(1.4, 3);
    expect(decoded!.softening).toBeCloseTo(0.02, 3);
    expect(decoded!.theta).toBeCloseTo(0.45, 3);
    expect(decoded!.integratorMode).toBe('barnes-hut');
    expect(decoded!.symplecticScheme).toBe('yoshida4');
    expect(decoded!.enableCollisions).toBe(false);
    expect(decoded!.enableTrails).toBe(true);
  });

  it('Cosmic Triggers: Supernova bảo toàn tổng động lượng, Collapse thành Hố đen & Auto Circular Orbit ổn định', () => {
    const sim = new NBodySimulation({ G: 1.0, softening: 0.1, enableCollisions: false });
    sim.loadSeeds([
      {
        id: 'sun',
        name: 'Helios',
        mass: 300,
        radius: 2.4,
        color: '#fbbf24',
        isStar: true,
        position: { x: 0, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 0 }
      },
      {
        id: 'rock',
        name: 'Target',
        mass: 12,
        radius: 1.1,
        color: '#38bdf8',
        position: { x: 18, y: 0, z: 0 },
        velocity: { x: 1.5, y: 0.4, z: 0.2 }
      }
    ]);

    // 1. Auto Circular Orbit
    expect(sim.setCircularOrbitAroundDominant('rock')).toBe(true);
    const r0 = Math.hypot(sim.bodies[1].position.x, sim.bodies[1].position.z);
    for (let i = 0; i < 40; i++) sim.step(0.05, 4);
    const r1 = Math.hypot(
      sim.bodies[1].position.x - sim.bodies[0].position.x,
      sim.bodies[1].position.z - sim.bodies[0].position.z
    );
    expect(Math.abs(r1 - r0)).toBeLessThan(0.5);

    // 2. Supernova bảo toàn động lượng chính xác
    const pBeforeX = sim.bodies.reduce((s, b) => s + b.mass * b.velocity.x, 0);
    const pBeforeY = sim.bodies.reduce((s, b) => s + b.mass * b.velocity.y, 0);
    const pBeforeZ = sim.bodies.reduce((s, b) => s + b.mass * b.velocity.z, 0);
    const snEvt = sim.triggerSupernova('rock', 12);
    expect(snEvt).not.toBeNull();
    expect(sim.bodies.length).toBe(1 + 12);
    const pAfterX = sim.bodies.reduce((s, b) => s + b.mass * b.velocity.x, 0);
    const pAfterY = sim.bodies.reduce((s, b) => s + b.mass * b.velocity.y, 0);
    const pAfterZ = sim.bodies.reduce((s, b) => s + b.mass * b.velocity.z, 0);
    expect(pAfterX).toBeCloseTo(pBeforeX, 5);
    expect(pAfterY).toBeCloseTo(pBeforeY, 5);
    expect(pAfterZ).toBeCloseTo(pBeforeZ, 5);

    // 3. Collapse to Black Hole
    const bhEvt = sim.collapseToBlackHole('sun');
    expect(bhEvt).not.toBeNull();
    const sunAfter = sim.bodies.find((b) => b.id === 'sun')!;
    expect(sunAfter.isBlackHole).toBe(true);
    expect(sunAfter.isStar).toBe(false);
    expect(sunAfter.mass).toBeGreaterThanOrEqual(480);

    // 4. updateConfig re-baseline energyDriftPct về 0
    sim.updateConfig({ G: 1.8 });
    expect(sim.computeDiagnostics().energyDriftPct).toBeCloseTo(0, 6);
  });

  it('predictor phân loại đúng quỹ đạo circumbinary (bound) quanh Hệ Sao Đôi', () => {
    const binary = CELESTIA_PRESETS.find((p) => p.id === 'binary-stars')!.bodies();
    const starsOnly = binary.filter((b) => b.isStar);
    const kepler = binary.find((b) => b.id === 'tatooine')!;

    const predicted = predictBodyTrajectory(
      starsOnly.map((b, i) => ({
        id: b.id ?? `s_${i}`,
        name: b.name,
        mass: b.mass,
        radius: b.radius,
        position: b.position,
        velocity: b.velocity
      })),
      {
        mass: kepler.mass,
        radius: kepler.radius,
        position: kepler.position,
        velocity: kepler.velocity
      },
      { G: 1.0, softening: 0.18, steps: 80, stepDt: 0.12, substeps: 2 }
    );

    expect(predicted.classification).toBe('bound');
    expect(predicted.willCollide).toBe(false);
  });
});
