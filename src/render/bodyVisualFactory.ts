import * as THREE from 'three';
import { hashSeed } from './geometryBuilders';
import {
  createAccretionDiskMaterial,
  createBlackHoleHorizonMaterial,
  createGravitationalLensingMaterial,
  createPlanetAtmosphereMaterial,
  createPlanetaryRingMaterial,
  createPlanetSurfaceMaterial,
  createRelativisticJetMaterial,
  createStarPlasmaMaterial
} from './shaders';

export type VisualKind = 'planet' | 'star' | 'blackhole';

export const MAX_TRAIL_CAPACITY = 300;

export interface BodyVisual {
  group: THREE.Group;
  kind: VisualKind;
  mesh: THREE.Mesh;
  materials: THREE.Material[];
  ownedGeometries: THREE.BufferGeometry[];
  shaderMaterials: THREE.ShaderMaterial[];
  litShaderMaterials: THREE.ShaderMaterial[];
  ringMaterial?: THREE.ShaderMaterial;
  halo?: THREE.Sprite;
  light?: THREE.PointLight;
  trailLine: THREE.Line;
  trailGeometry: THREE.BufferGeometry;
  trailPositions: Float32Array;
  trailColors: Float32Array;
  trailDirty: boolean;
  baseRadius: number;
  lastRadius: number;
  colorHex: string;
  hasAtmosphere: boolean;
  isGasGiant: boolean;
  shaderEnabled: boolean;
}

export interface BodyVisualFactoryContext {
  scene: THREE.Scene;
  unitSphereHighGeo: THREE.BufferGeometry;
  unitSphereMedGeo: THREE.BufferGeometry;
  twinJetUnitGeo: THREE.BufferGeometry;
  glowTexture: THREE.CanvasTexture;
  customShadersEnabled: boolean;
}

/**
 * Tạo visual 3D hoàn chỉnh cho 1 thiên thể (Hố đen / Ngôi sao / Hành tinh) cùng đường quỹ đạo trail riêng.
 */
export function createBodyVisualMesh(
  ctx: BodyVisualFactoryContext,
  id: string,
  kind: VisualKind,
  radius: number,
  mass: number,
  colorHex: string
): BodyVisual {
  const group = new THREE.Group();
  const color = new THREE.Color(colorHex);
  const ownedGeometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const shaderMaterials: THREE.ShaderMaterial[] = [];
  const litShaderMaterials: THREE.ShaderMaterial[] = [];

  let mainMesh: THREE.Mesh;
  let ringMaterial: THREE.ShaderMaterial | undefined;
  let halo: THREE.Sprite | undefined;
  let light: THREE.PointLight | undefined;

  if (kind === 'blackhole') {
    // 1. Chân trời sự kiện (dùng shared unitSphereHighGeo + scale theo radius)
    const horizonMat = ctx.customShadersEnabled
      ? createBlackHoleHorizonMaterial(color)
      : new THREE.MeshBasicMaterial({ color: '#000000' });
    materials.push(horizonMat);
    if (horizonMat instanceof THREE.ShaderMaterial) shaderMaterials.push(horizonMat);

    mainMesh = new THREE.Mesh(ctx.unitSphereHighGeo, horizonMat);
    mainMesh.scale.setScalar(radius);
    group.add(mainMesh);

    // 2. Đĩa bồi tụ tương đối tính (Relativistic Accretion Disk)
    const innerR = radius * 1.42;
    const outerR = radius * 4.55;
    const diskGeo = new THREE.RingGeometry(innerR, outerR, 112, 4);
    const diskMat = ctx.customShadersEnabled
      ? createAccretionDiskMaterial(innerR, outerR, color)
      : new THREE.MeshBasicMaterial({
          color,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.65,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        });
    ownedGeometries.push(diskGeo);
    materials.push(diskMat);
    if (diskMat instanceof THREE.ShaderMaterial) shaderMaterials.push(diskMat);

    const diskMesh = new THREE.Mesh(diskGeo, diskMat);
    diskMesh.rotation.x = -Math.PI / 2;
    diskMesh.rotation.y = 0.12;
    group.add(diskMesh);

    // 3. Quầng thấu kính hấp dẫn ôm sát photon sphere (~2.15R) + Doppler đồng nhất 3D
    if (ctx.customShadersEnabled) {
      const lensMat = createGravitationalLensingMaterial(color);
      materials.push(lensMat);
      shaderMaterials.push(lensMat);
      const lensMesh = new THREE.Mesh(ctx.unitSphereHighGeo, lensMat);
      lensMesh.scale.setScalar(radius * 2.15);
      group.add(lensMesh);

      // 4. Twin Relativistic Polar Jets (vuông góc đĩa bồi tụ, nghiêng khớp rotation.y = 0.12 -> Z = -0.12)
      const jetMat = createRelativisticJetMaterial(color);
      materials.push(jetMat);
      shaderMaterials.push(jetMat);
      const jetMesh = new THREE.Mesh(ctx.twinJetUnitGeo, jetMat);
      jetMesh.scale.setScalar(radius);
      jetMesh.rotation.z = -0.12;
      group.add(jetMesh);
    }

    const spriteMat = new THREE.SpriteMaterial({
      map: ctx.glowTexture,
      color,
      transparent: true,
      opacity: ctx.customShadersEnabled ? 0.34 : 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false
    });
    materials.push(spriteMat);
    halo = new THREE.Sprite(spriteMat);
    halo.scale.setScalar(radius * 7.8);
    group.add(halo);

    if (!ctx.customShadersEnabled) {
      light = new THREE.PointLight('#fb923c', 140, 260, 1.5);
      group.add(light);
    }
  } else if (kind === 'star') {
    const starMat = ctx.customShadersEnabled
      ? createStarPlasmaMaterial(color, hashSeed(id))
      : new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: 1.65,
          roughness: 0.2
        });
    materials.push(starMat);
    if (starMat instanceof THREE.ShaderMaterial) shaderMaterials.push(starMat);

    mainMesh = new THREE.Mesh(ctx.unitSphereHighGeo, starMat);
    mainMesh.scale.setScalar(radius);
    group.add(mainMesh);

    const spriteMat = new THREE.SpriteMaterial({
      map: ctx.glowTexture,
      color,
      transparent: true,
      opacity: ctx.customShadersEnabled ? 0.52 : 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false
    });
    materials.push(spriteMat);
    halo = new THREE.Sprite(spriteMat);
    halo.scale.setScalar(radius * 5.8);
    group.add(halo);

    if (!ctx.customShadersEnabled) {
      light = new THREE.PointLight(color, 180, 280, 1.45);
      group.add(light);
    }
  } else {
    const isGasGiant = radius >= 1.35 || mass >= 8;
    const planetMat = ctx.customShadersEnabled
      ? createPlanetSurfaceMaterial(color, hashSeed(id), isGasGiant)
      : new THREE.MeshStandardMaterial({
          color,
          emissive: color.clone().multiplyScalar(0.18),
          emissiveIntensity: 0.42,
          roughness: 0.62,
          metalness: 0.15
        });
    materials.push(planetMat);
    if (planetMat instanceof THREE.ShaderMaterial) {
      shaderMaterials.push(planetMat);
      litShaderMaterials.push(planetMat);
    }

    mainMesh = new THREE.Mesh(ctx.unitSphereMedGeo, planetMat);
    mainMesh.scale.setScalar(radius);
    group.add(mainMesh);

    if (ctx.customShadersEnabled && radius >= 0.42) {
      const atmoMat = createPlanetAtmosphereMaterial(color);
      materials.push(atmoMat);
      litShaderMaterials.push(atmoMat);
      const atmoMesh = new THREE.Mesh(ctx.unitSphereMedGeo, atmoMat);
      atmoMesh.scale.setScalar(radius * 1.15);
      atmoMesh.renderOrder = 2;
      group.add(atmoMesh);
    }

    if (ctx.customShadersEnabled && isGasGiant) {
      const ringInner = radius * 1.42;
      const ringOuter = radius * 2.52;
      const ringGeo = new THREE.RingGeometry(ringInner, ringOuter, 96, 1);
      ringMaterial = createPlanetaryRingMaterial(ringInner, ringOuter, radius, color);
      ownedGeometries.push(ringGeo);
      materials.push(ringMaterial);
      litShaderMaterials.push(ringMaterial);
      const ringMesh = new THREE.Mesh(ringGeo, ringMaterial);
      ringMesh.rotation.x = -Math.PI / 2 + 0.36;
      ringMesh.rotation.y = 0.28;
      ringMesh.renderOrder = 1;
      group.add(ringMesh);
    }

    const spriteMat = new THREE.SpriteMaterial({
      map: ctx.glowTexture,
      color,
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false
    });
    materials.push(spriteMat);
    halo = new THREE.Sprite(spriteMat);
    halo.scale.setScalar(radius * 2.9);
    group.add(halo);
  }

  const trailPositions = new Float32Array(MAX_TRAIL_CAPACITY * 3);
  const trailColors = new Float32Array(MAX_TRAIL_CAPACITY * 3);
  const trailGeometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(trailPositions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.BufferAttribute(trailColors, 3);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  trailGeometry.setAttribute('position', posAttr);
  trailGeometry.setAttribute('color', colAttr);
  trailGeometry.setDrawRange(0, 0);
  const trailMaterial = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false
  });
  const trailLine = new THREE.Line(trailGeometry, trailMaterial);
  trailLine.frustumCulled = false;

  ctx.scene.add(group);
  ctx.scene.add(trailLine);

  return {
    group,
    kind,
    mesh: mainMesh,
    materials,
    ownedGeometries,
    shaderMaterials,
    litShaderMaterials,
    ringMaterial,
    halo,
    light,
    trailLine,
    trailGeometry,
    trailPositions,
    trailColors,
    trailDirty: true,
    baseRadius: radius,
    lastRadius: radius,
    colorHex,
    hasAtmosphere: kind === 'planet' && ctx.customShadersEnabled && radius >= 0.42,
    isGasGiant: kind === 'planet' && (radius >= 1.35 || mass >= 8),
    shaderEnabled: ctx.customShadersEnabled
  };
}

/**
 * Cập nhật màu in-place (không phá hủy/tạo lại GPU mesh 60Hz khi kéo Color Picker).
 */
export function updateBodyVisualColorInPlace(
  vis: BodyVisual,
  colorHex: string,
  tmpColor: THREE.Color
): void {
  const newCol = tmpColor.set(colorHex);
  for (const sm of vis.shaderMaterials) {
    if (sm.uniforms.uBaseColor) (sm.uniforms.uBaseColor.value as THREE.Color).copy(newCol);
    if (sm.uniforms.uAccentColor) (sm.uniforms.uAccentColor.value as THREE.Color).copy(newCol);
  }
  for (const lsm of vis.litShaderMaterials) {
    if (lsm.uniforms.uBaseColor) (lsm.uniforms.uBaseColor.value as THREE.Color).copy(newCol);
    if (lsm.uniforms.uAtmoColor) (lsm.uniforms.uAtmoColor.value as THREE.Color).copy(newCol);
  }
  if (vis.mesh.material instanceof THREE.MeshStandardMaterial) {
    vis.mesh.material.color.copy(newCol);
    if (vis.kind === 'star') {
      vis.mesh.material.emissive.copy(newCol);
    } else {
      vis.mesh.material.emissive.copy(newCol).multiplyScalar(0.18);
    }
  }
  for (const mat of vis.materials) {
    if (
      mat instanceof THREE.MeshBasicMaterial &&
      vis.kind === 'blackhole' &&
      mat !== vis.mesh.material
    ) {
      mat.color.copy(newCol);
    }
  }
  if (vis.halo) {
    (vis.halo.material as THREE.SpriteMaterial).color.copy(newCol);
  }
  if (vis.light && vis.kind === 'star') {
    vis.light.color.copy(newCol);
  }
  vis.colorHex = colorHex;
}

export function disposeBodyVisual(scene: THREE.Scene, vis: BodyVisual): void {
  scene.remove(vis.group);
  scene.remove(vis.trailLine);
  vis.light?.dispose();
  for (const geo of vis.ownedGeometries) geo.dispose();
  for (const mat of vis.materials) mat.dispose();
  vis.trailGeometry.dispose();
  (vis.trailLine.material as THREE.Material).dispose();
}
