import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CELESTIA_PRESETS } from '../src/physics/presets';
import { SimulationEngine } from '../src/physics/simulationEngine';
import {
  createAccretionDiskMaterial,
  createAsteroidRingMaterial,
  createBlackHoleHorizonMaterial,
  createCoronalLoopMaterial,
  createGalaxyPointsMaterial,
  createGravitationalLensingMaterial,
  createGravityWellMaterial,
  createHabitableZoneMaterial,
  createNebulaBackdropMaterial,
  createPlanetAtmosphereMaterial,
  createPlanetaryRingMaterial,
  createPlanetSurfaceMaterial,
  createRelativisticJetMaterial,
  createShockwaveShellMaterial,
  createStarPlasmaMaterial,
  createSynodicShellMaterial,
  createVolumetricDebrisMaterial,
  MAX_ECLIPSE_OCCLUDERS,
  MAX_GRAVITY_WELL_BODIES,
  MAX_GW_SOURCES,
  MAX_SHADER_STARS
} from '../src/render/shaders';

function assertBalancedBraces(glsl: string): void {
  let curly = 0;
  let paren = 0;
  for (const ch of glsl) {
    if (ch === '{') curly++;
    else if (ch === '}') curly--;
    else if (ch === '(') paren++;
    else if (ch === ')') paren--;
    expect(curly).toBeGreaterThanOrEqual(0);
    expect(paren).toBeGreaterThanOrEqual(0);
  }
  expect(curly).toBe(0);
  expect(paren).toBe(0);
}

describe('SimulationEngine & 17 Custom GLSL Shaders (v5.0)', () => {
  it('SimulationEngine xử lý đầy đủ vòng đời 1.600 thiên thể và giới hạn danh sách top 40 ưu tiên Hố đen', () => {
    const galaxy = CELESTIA_PRESETS.find((p) => p.id === 'galaxy-collision')!;
    const engine = new SimulationEngine();
    engine.loadSeeds(galaxy.bodies(), {
      G: galaxy.defaultG,
      softening: galaxy.defaultSoftening,
      enableCollisions: false,
      enableTrails: false
    });

    const snap0 = engine.getSnapshot();
    expect(snap0.count).toBe(1600);
    expect(snap0.algorithm).toBe('barnes-hut');
    expect(snap0.positions.length).toBe(1600 * 3);

    engine.requestStep(0.05, 2, true);
    const snap1 = engine.getSnapshot();
    expect(snap1.elapsedTime).toBeCloseTo(0.05, 4);
    expect(snap1.diagnostics).toBeDefined();
    expect(Number.isFinite(snap1.diagnostics!.totalEnergy)).toBe(true);

    const top40 = engine.getTopBodiesForList(40);
    expect(top40.length).toBe(40);
    expect(top40[0].isBlackHole).toBe(true);
    expect(top40[1].isBlackHole).toBe(true);

    engine.addBody({
      id: 'custom_probe',
      name: 'Voyager-X',
      mass: 2,
      radius: 0.7,
      color: '#38bdf8',
      position: { x: 10, y: 0, z: 0 },
      velocity: { x: 0, y: 0, z: 2 }
    });
    expect(engine.getSnapshot().count).toBe(1601);
    expect(engine.getBodySpeedById('custom_probe')).toBeCloseTo(2, 3);

    engine.removeBody('custom_probe');
    expect(engine.getSnapshot().count).toBe(1600);
    engine.dispose();
  });

  it('toàn bộ 17 Custom GLSL Shaders v5.0 sạch, cân bằng ngoặc và đủ uniforms (bao gồm GW Ripples, Coronal Loops, Synodic Shells & Asteroid Belt)', () => {
    const color = new THREE.Color('#fb923c');
    const materials = [
      createStarPlasmaMaterial(color, 1.2),
      createPlanetSurfaceMaterial(new THREE.Color('#38bdf8'), 0.5, false),
      createPlanetSurfaceMaterial(new THREE.Color('#c084fc'), 2.1, true),
      createPlanetAtmosphereMaterial(new THREE.Color('#38bdf8')),
      createBlackHoleHorizonMaterial(color),
      createAccretionDiskMaterial(4.5, 14.5, color),
      createGravitationalLensingMaterial(color),
      createRelativisticJetMaterial(color),
      createGalaxyPointsMaterial(2),
      createGravityWellMaterial(),
      createPlanetaryRingMaterial(2.2, 4.1, 1.65, new THREE.Color('#c084fc')),
      createNebulaBackdropMaterial(),
      createVolumetricDebrisMaterial(2),
      createShockwaveShellMaterial(),
      createHabitableZoneMaterial(),
      createCoronalLoopMaterial(),
      createSynodicShellMaterial('#34d399', 0.45),
      createAsteroidRingMaterial()
    ];

    for (const mat of materials) {
      expect(mat).toBeInstanceOf(THREE.ShaderMaterial);
      expect(mat.vertexShader).toContain('void main()');
      expect(mat.fragmentShader).toContain('void main()');
      expect(mat.fragmentShader).toContain('gl_FragColor');
      assertBalancedBraces(mat.vertexShader);
      assertBalancedBraces(mat.fragmentShader);

      for (const uniformKey of Object.keys(mat.uniforms)) {
        const declared =
          mat.vertexShader.includes(uniformKey) || mat.fragmentShader.includes(uniformKey);
        expect(declared).toBe(true);
      }
      mat.dispose();
    }

    const planetMat = createPlanetSurfaceMaterial(new THREE.Color('#38bdf8'), 1, false);
    expect((planetMat.uniforms.uStarPositions.value as THREE.Vector3[]).length).toBe(MAX_SHADER_STARS);
    expect((planetMat.uniforms.uStarColors.value as THREE.Color[]).length).toBe(MAX_SHADER_STARS);
    expect((planetMat.uniforms.uOccluders.value as THREE.Vector4[]).length).toBe(MAX_ECLIPSE_OCCLUDERS);
    planetMat.dispose();

    const wellMat = createGravityWellMaterial();
    expect((wellMat.uniforms.uWellBodies.value as THREE.Vector4[]).length).toBe(MAX_GRAVITY_WELL_BODIES);
    expect((wellMat.uniforms.uGwSources.value as THREE.Vector4[]).length).toBe(MAX_GW_SOURCES);
    expect(wellMat.uniforms.uGravityG.value).toBe(1.0);
    wellMat.dispose();
  });

  it('SimulationEngine giữ cache octreeBounds giữa các frame xen kẽ và xóa sạch accelerations khi tắt Vector 3D', () => {
    const engine = new SimulationEngine();
    engine.loadSeeds(CELESTIA_PRESETS[0].bodies(), undefined, true, true);
    const firstSnap = engine.getSnapshot();
    const firstBounds = firstSnap.octreeBounds;
    expect(firstBounds).toBeDefined();
    expect(firstBounds!.length).toBeGreaterThan(0);
    expect(firstSnap.accelerations).toBeDefined();
    expect(firstSnap.accelerations!.length).toBe(firstSnap.count * 3);

    engine.requestStep(0.04, 2, false, false, true);
    expect(engine.getSnapshot().octreeBounds).toBe(firstBounds);
    expect(engine.getSnapshot().accelerations).toBeDefined();

    // Tắt Vector 3D: accelerations không bị đóng băng stale mà chuyển về undefined
    engine.requestStep(0.04, 2, false, false, false);
    expect(engine.getSnapshot().accelerations).toBeUndefined();
    engine.dispose();
  });
});
