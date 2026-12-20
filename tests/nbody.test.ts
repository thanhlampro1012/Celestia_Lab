import { describe, expect, it } from 'vitest';
import { NBodySimulation } from '../src/physics/nbody';
import { CELESTIA_PRESETS } from '../src/physics/presets';
import { decodeSystemFromHash, encodeSystemToHash } from '../src/state/urlCodec';

describe('NBodySimulation (Velocity Verlet)', () => {
  it('bảo toàn tổng năng lượng cho quỹ đạo tròn ổn định', () => {
    const sim = new NBodySimulation({ G: 1.0, softening: 0.001, enableCollisions: false });
    const M = 100;
    const r = 10;
    const v = Math.sqrt(M / r);
    sim.loadSeeds([
      {
        name: 'Star',
        mass: M,
        radius: 1,
        color: '#fbbf24',
        isStar: true,
        position: { x: 0, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 0 }
      },
      {
        name: 'Planet',
        mass: 0.1,
        radius: 0.3,
        color: '#38bdf8',
        position: { x: r, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: v }
      }
    ]);

    const initialEnergy = sim.computeDiagnostics().totalEnergy;
    for (let i = 0; i < 200; i++) {
      sim.step(0.05, 8);
    }
    const finalEnergy = sim.computeDiagnostics().totalEnergy;
    const driftRatio = Math.abs((finalEnergy - initialEnergy) / initialEnergy);

    expect(driftRatio).toBeLessThan(0.002);
  });

  it('gộp khối lượng, bảo toàn động lượng và kích hoạt sao khi vượt ngưỡng khối lượng', () => {
    const sim = new NBodySimulation({ G: 0.1, softening: 0.01, enableCollisions: true });
    sim.loadSeeds([
      {
        name: 'ProtoA',
        mass: 90,
        radius: 1.5,
        color: '#f59e0b',
        isStar: false,
        position: { x: -0.5, y: 0, z: 0 },
        velocity: { x: 2, y: 0, z: 0 }
      },
      {
        name: 'ProtoB',
        mass: 60,
        radius: 1.5,
        color: '#38bdf8',
        isStar: false,
        position: { x: 0.5, y: 0, z: 0 },
        velocity: { x: -1, y: 0, z: 0 }
      }
    ]);

    const collisions = sim.step(0.02, 2);
    expect(collisions.length).toBe(1);
    expect(sim.bodies.length).toBe(1);
    expect(sim.bodies[0].mass).toBeCloseTo(150, 5);
    expect(sim.bodies[0].isStar).toBe(true);
    // p_x = 90*2 + 60*(-1) = 120 => v_x = 120 / 150 = 0.8
    expect(sim.bodies[0].velocity.x).toBeCloseTo(0.8, 2);
  });

  it('tất cả 6 preset (kể cả Hố Đen và 1.600 sao Thiên Hà) đều ổn định, không phát sinh NaN hoặc Infinity', () => {
    for (const preset of CELESTIA_PRESETS) {
      const seeds = preset.bodies();
      const sim = new NBodySimulation({
        G: preset.defaultG,
        softening: preset.defaultSoftening ?? 0.18,
        enableCollisions: preset.defaultCollisions ?? true,
        enableTrails: preset.defaultTrails ?? true
      });
      sim.loadSeeds(seeds);

      // Hệ 1.600 sao chạy ít bước hơn trong test để nhanh nhưng đủ kiểm chứng Barnes-Hut ổn định
      const stepCount = seeds.length > 200 ? 12 : 120;
      const substeps = seeds.length > 200 ? 2 : 4;
      for (let step = 0; step < stepCount; step++) {
        sim.step(0.05, substeps);
      }

      expect(sim.bodies.length).toBeGreaterThan(0);
      if (preset.id === 'galaxy-collision') {
        expect(seeds.length).toBe(1600);
        expect(sim.lastAlgorithmUsed).toBe('barnes-hut');
      }
      for (const b of sim.bodies) {
        expect(Number.isFinite(b.position.x)).toBe(true);
        expect(Number.isFinite(b.position.y)).toBe(true);
        expect(Number.isFinite(b.position.z)).toBe(true);
        expect(Number.isFinite(b.velocity.x)).toBe(true);
      }
      const diag = sim.computeDiagnostics();
      expect(Number.isFinite(diag.totalEnergy)).toBe(true);
    }
  });

  it('mã hóa và giải mã chính xác tên tiếng Việt, ngôi sao & hố đen qua URL hash và chịu lỗi hash hỏng', () => {
    const sim = new NBodySimulation({ G: 1.35 });
    sim.loadSeeds([
      {
        name: 'Mặt Trời Alpha',
        mass: 120,
        radius: 2,
        color: '#fbbf24',
        isStar: true,
        position: { x: 1.25, y: -0.5, z: 3 },
        velocity: { x: 0.1, y: 0.2, z: -0.3 }
      },
      {
        name: 'Gargantua',
        mass: 850,
        radius: 3.3,
        color: '#fb923c',
        isBlackHole: true,
        position: { x: -10, y: 0, z: 4 },
        velocity: { x: 0, y: 0.1, z: 0 }
      }
    ]);

    const hash = encodeSystemToHash(sim.config.G, sim.bodies);
    const decoded = decodeSystemFromHash(hash);
    expect(decoded).not.toBeNull();
    expect(decoded!.G).toBeCloseTo(1.35, 3);
    expect(decoded!.seeds[0].name).toBe('Mặt Trời Alpha');
    expect(decoded!.seeds[0].isStar).toBe(true);
    expect(decoded!.seeds[0].isBlackHole).toBe(false);
    expect(decoded!.seeds[0].position.x).toBeCloseTo(1.25, 3);
    expect(decoded!.seeds[1].name).toBe('Gargantua');
    expect(decoded!.seeds[1].isBlackHole).toBe(true);
    expect(decoded!.seeds[1].isStar).toBe(false);

    expect(decodeSystemFromHash('#sys=!!!invalid_base64!!!')).toBeNull();
    expect(decodeSystemFromHash('')).toBeNull();
  });
});
