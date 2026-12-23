import { describe, expect, it } from 'vitest';
import { NBodySimulation, type SimulationConfig } from '../src/physics/nbody';
import { CELESTIA_PRESETS } from '../src/physics/presets';
import * as shaders from '../src/render/shaders';
import * as THREE from 'three';

/** Chạy một cảnh như trong app (nhịp 2.1 đơn vị thời gian mỗi giây) và ghi lại ai đâm vào ai. */
function watch(id: string, seconds: number): string[] {
  const p = CELESTIA_PRESETS.find((x) => x.id === id)!;
  const config: Partial<SimulationConfig> = {
    G: p.defaultG,
    softening: p.defaultSoftening ?? 0.18,
    enableCollisions: true,
    enableRelativity: p.defaultRelativity ?? false,
    enableTidalDisruption: p.defaultTidalDisruption ?? false,
    symplecticScheme: p.recommendedScheme ?? 'verlet'
  };
  const sim = new NBodySimulation(config);
  sim.loadSeeds(p.bodies());
  const pace = 2.1 * (p.recommendedSpeed ?? 1);
  const log: string[] = [];
  for (let time = 0; time < seconds * pace; time += 0.032) {
    for (const e of sim.step(0.032, 2)) log.push(`${e.absorbedId} > ${e.survivorId}`);
  }
  return log;
}

describe('Các cảnh đúng như lời giới thiệu', () => {
  it('mặt trăng còn bám theo Terra sau ba phút', () => {
    expect(watch('solar-mini', 180)).toEqual([]);
  });

  it('tiểu hành tinh và kính JWST còn nguyên sau hai phút', () => {
    expect(watch('lagrange-trojans', 120)).toEqual([]);
  });

  it('các thế giới quanh Gargantua không rơi vào hố đen trong hai phút', () => {
    const log = watch('black-hole-system', 120);
    for (const name of ['miller-world', 'mann-ice', 'pantagruel', 'edmunds']) {
      expect(log.filter((l) => l.startsWith(name))).toEqual([]);
    }
    // Mảnh vụn được phép dính vào nhau hoặc rơi dần, nhưng không rơi sạch
    expect(log.length).toBeLessThan(14);
  });
});

describe('Shader', () => {
  it('fragment shader không dùng biến chỉ có ở vertex shader', () => {
    const c = new THREE.Color('#ffffff');
    const make: Record<string, () => unknown> = {
      createPlanetSurfaceMaterial: () => shaders.createPlanetSurfaceMaterial(c, 1, false),
      createAccretionDiskMaterial: () => shaders.createAccretionDiskMaterial(1, 2, c),
      createPlanetaryRingMaterial: () => shaders.createPlanetaryRingMaterial(1, 2, 1, c),
      createSynodicShellMaterial: () => shaders.createSynodicShellMaterial('#ffffff')
    };
    let checked = 0;
    for (const [name, fn] of Object.entries(shaders)) {
      if (!/^create\w+Material$/.test(name)) continue;
      const mat = (make[name] ?? (() => (fn as (...a: unknown[]) => unknown)(/Points|Debris/.test(name) ? 1 : c, 1)))() as THREE.ShaderMaterial;
      expect(mat.fragmentShader, name).not.toMatch(/\b(modelMatrix|modelViewMatrix|projectionMatrix|normalMatrix)\b/);
      checked++;
    }
    expect(checked).toBeGreaterThanOrEqual(14);
  });
});
