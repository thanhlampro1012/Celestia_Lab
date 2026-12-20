import { describe, expect, it } from 'vitest';
import { BarnesHutOctree } from '../src/physics/barnesHut';
import { NBodySimulation, type BodySeed } from '../src/physics/nbody';
import { CELESTIA_PRESETS } from '../src/physics/presets';

function makeDeterministicCluster(count: number): BodySeed[] {
  let state = 1337;
  const rand = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const seeds: BodySeed[] = [];
  for (let i = 0; i < count; i++) {
    seeds.push({
      id: `c_${i}`,
      name: `Cluster-${i}`,
      mass: 0.5 + rand() * 5,
      radius: 0.35,
      color: '#38bdf8',
      position: {
        x: (rand() - 0.5) * 60,
        y: (rand() - 0.5) * 60,
        z: (rand() - 0.5) * 60
      },
      velocity: {
        x: (rand() - 0.5) * 2,
        y: (rand() - 0.5) * 2,
        z: (rand() - 0.5) * 2
      }
    });
  }
  return seeds;
}

describe('BarnesHutOctree O(N log N)', () => {
  it('khớp gần như tuyệt đối với tính trực tiếp O(N²) khi theta = 0', () => {
    const seeds = makeDeterministicCluster(48);
    const directSim = new NBodySimulation({
      G: 1.2,
      softening: 0.25,
      integratorMode: 'direct'
    });
    const bhSim = new NBodySimulation({
      G: 1.2,
      softening: 0.25,
      integratorMode: 'barnes-hut',
      theta: 0
    });

    directSim.loadSeeds(seeds);
    bhSim.loadSeeds(seeds);

    for (let i = 0; i < seeds.length; i++) {
      const aDir = directSim.bodies[i].acceleration;
      const aBh = bhSim.bodies[i].acceleration;
      expect(aBh.x).toBeCloseTo(aDir.x, 6);
      expect(aBh.y).toBeCloseTo(aDir.y, 6);
      expect(aBh.z).toBeCloseTo(aDir.z, 6);
    }
  });

  it('đạt độ chính xác cao (sai số tương đối RMS < 3%) khi theta = 0.5', () => {
    const seeds = makeDeterministicCluster(90);
    const directSim = new NBodySimulation({
      G: 1.0,
      softening: 0.3,
      integratorMode: 'direct'
    });
    const bhSim = new NBodySimulation({
      G: 1.0,
      softening: 0.3,
      integratorMode: 'barnes-hut',
      theta: 0.5
    });

    directSim.loadSeeds(seeds);
    bhSim.loadSeeds(seeds);

    let errSqSum = 0;
    let refSqSum = 0;
    for (let i = 0; i < seeds.length; i++) {
      const aDir = directSim.bodies[i].acceleration;
      const aBh = bhSim.bodies[i].acceleration;
      const dx = aBh.x - aDir.x;
      const dy = aBh.y - aDir.y;
      const dz = aBh.z - aDir.z;
      errSqSum += dx * dx + dy * dy + dz * dz;
      refSqSum += aDir.x * aDir.x + aDir.y * aDir.y + aDir.z * aDir.z;
    }

    const relRmsError = Math.sqrt(errSqSum / refSqSum);
    expect(relRmsError).toBeLessThan(0.03);
  });

  it('xử lý an toàn trường hợp nhiều thiên thể trùng tọa độ tuyệt đối mà không lặp vô hạn hay NaN', () => {
    const tree = new BarnesHutOctree(64);
    const posX = new Float64Array([1, 1, 1, 10]);
    const posY = new Float64Array([2, 2, 2, 2]);
    const posZ = new Float64Array([3, 3, 3, 3]);
    const masses = new Float64Array([5, 5, 5, 100]);
    const ax = new Float64Array(4);
    const ay = new Float64Array(4);
    const az = new Float64Array(4);

    tree.build(posX, posY, posZ, masses, 4);
    tree.computeAccelerations(posX, posY, posZ, masses, 4, 1.0, 0.2, 0.5, ax, ay, az);

    for (let i = 0; i < 4; i++) {
      expect(Number.isFinite(ax[i])).toBe(true);
      expect(Number.isFinite(ay[i])).toBe(true);
      expect(Number.isFinite(az[i])).toBe(true);
    }
    // Ba vật tại x=1 đều phải bị vật nặng ở x=10 kéo về phía +X
    expect(ax[0]).toBeGreaterThan(0);
    expect(ax[1]).toBeGreaterThan(0);
    expect(ax[2]).toBeGreaterThan(0);
    // Vật ở x=10 bị kéo về phía -X
    expect(ax[3]).toBeLessThan(0);
  });

  it('xử lý va chạm bằng Spatial Hash Grid khi N > 64 bảo toàn động lượng', () => {
    const seeds = makeDeterministicCluster(72);
    // Ép cặp 0 và 1 va chạm trực diện
    seeds[0].position = { x: 0, y: 0, z: 0 };
    seeds[0].velocity = { x: 3, y: 0, z: 0 };
    seeds[0].mass = 20;
    seeds[0].radius = 1.2;

    seeds[1].position = { x: 0.4, y: 0, z: 0 };
    seeds[1].velocity = { x: -1, y: 0, z: 0 };
    seeds[1].mass = 10;
    seeds[1].radius = 1.2;

    const sim = new NBodySimulation({
      G: 0.05,
      enableCollisions: true,
      integratorMode: 'barnes-hut'
    });
    sim.loadSeeds(seeds);
    const events = sim.step(0.01, 1);

    expect(events.length).toBeGreaterThanOrEqual(1);
    const merged = sim.bodies.find((b) => b.id === 'c_0');
    expect(merged).toBeDefined();
    expect(merged!.mass).toBeCloseTo(30, 4);
    // p_x = 20*3 + 10*(-1) = 50 => v_x ≈ 50/30 = 1.667
    expect(merged!.velocity.x).toBeCloseTo(50 / 30, 1);
  });

  it('mô phỏng 1.600 thiên thể thiên hà bằng Barnes-Hut nhanh và ổn định', () => {
    const galaxyPreset = CELESTIA_PRESETS.find((p) => p.id === 'galaxy-collision');
    expect(galaxyPreset).toBeDefined();
    const seeds = galaxyPreset!.bodies();
    expect(seeds.length).toBe(1600);

    const sim = new NBodySimulation({
      G: galaxyPreset!.defaultG,
      softening: galaxyPreset!.defaultSoftening ?? 0.95,
      enableCollisions: false,
      enableTrails: false,
      integratorMode: 'auto',
      theta: 0.65
    });

    sim.loadSeeds(seeds);
    expect(sim.lastAlgorithmUsed).toBe('barnes-hut');

    const t0 = performance.now();
    sim.step(0.04, 2);
    const elapsedMs = performance.now() - t0;

    // Phải chạy nhanh gọn dưới 250ms ngay cả trong môi trường Vitest
    expect(elapsedMs).toBeLessThan(250);
    const diag = sim.computeDiagnostics();
    expect(Number.isFinite(diag.totalEnergy)).toBe(true);
    expect(diag.potentialEnergy).toBeLessThan(0);
  });
});
