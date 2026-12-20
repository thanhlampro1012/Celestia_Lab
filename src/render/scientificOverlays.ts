import * as THREE from 'three';
import type { Vec3 } from '../physics/nbody';
import {
  computeHabitableZone,
  computeSynodicSystem,
  type HabitableZoneProfile,
  type OrbitalElements,
  type SynodicSystemProfile
} from '../physics/orbitalElements';
import type { PredictedOrbit } from '../physics/predictor';
import type { EngineSnapshot } from '../physics/simulationEngine';
import { BODY_FLAG_BLACKHOLE, BODY_FLAG_STAR } from '../physics/workerProtocol';
import {
  createCoronalLoopRibbonGeometry,
  createLagrangeBadgeTexture,
  createUnitArrowGeometry,
  hashSeed,
  OCTREE_EDGE_OFFSETS
} from './geometryBuilders';
import {
  createAsteroidRingMaterial,
  createCoronalLoopMaterial,
  createGravityWellMaterial,
  createHabitableZoneMaterial,
  createSynodicShellMaterial,
  MAX_GRAVITY_WELL_BODIES,
  MAX_GW_SOURCES
} from './shaders';

const MAX_PREDICT_POINTS = 260;
const MAX_OCTREE_WIREFRAME_NODES = 700;
const MAX_VECTOR_INSTANCES = 100;
const MAX_OSCULATING_POINTS = 72;
const MAX_CORONAL_LOOPS = 60; // tối đa 6 ngôi sao × 10 vòng nhật hoa
const MAX_ASTEROID_BELT_INSTANCES = 12000;

export type OverlayQualityTier = 'eco' | 'balanced' | 'ultra';

/**
 * Quản lý tập trung toàn bộ lớp hiển thị khoa học 3D & hiệu ứng môi trường:
 * Gravity Well 2.5PN, Habitable Zone, Octree Wireframe, 3D Vector Arrows,
 * Osculating Orbit & Apsides (PE/AP), Synodic L1–L5/Hill/Roche, Hohmann Maneuver Preview,
 * Coronal Magnetic Loops và 12k GPU Keplerian Asteroid Belt.
 */
export class ScientificOverlaysManager {
  private readonly scene: THREE.Scene;

  // Shared geometries thuộc sở hữu của overlays manager
  private readonly unitArrowGeo = createUnitArrowGeometry();
  private readonly coronalLoopGeo = createCoronalLoopRibbonGeometry(20);
  private readonly asteroidRockGeo = new THREE.DodecahedronGeometry(0.18, 0);

  // Gravity Well 2.5PN
  private readonly gravityWellMesh: THREE.Mesh;
  private readonly gravityWellMaterial: THREE.ShaderMaterial;
  private showGravityWell = true;

  // Habitable Zone
  private readonly habitableZoneMesh: THREE.Mesh;
  private readonly habitableZoneMaterial: THREE.ShaderMaterial;
  private showHabitableZone = false;
  private currentHabitableZone: HabitableZoneProfile | null = null;

  // Barnes-Hut Octree Wireframe
  private readonly octreeLines: THREE.LineSegments;
  private readonly octreePosBuffer = new Float32Array(MAX_OCTREE_WIREFRAME_NODES * 24 * 3);
  private readonly octreeColBuffer = new Float32Array(MAX_OCTREE_WIREFRAME_NODES * 24 * 3);
  private showOctree = false;
  private lastOctreeBoundsRef: Float32Array | undefined = undefined;

  // GPU-Instanced 3D Physics Vector Arrows
  private readonly velocityArrows: THREE.InstancedMesh;
  private readonly gravityArrows: THREE.InstancedMesh;
  private showVectors = false;

  // Osculating Orbit Ellipse + 3D Apsides Markers (PE / AP)
  private readonly apsidesGroup = new THREE.Group();
  private readonly osculatingLine: THREE.Line;
  private readonly osculatingPositions = new Float32Array(MAX_OSCULATING_POINTS * 3);
  private readonly periapsisMarker: THREE.Mesh;
  private readonly apoapsisMarker: THREE.Mesh;

  // Synodic Frame + Lagrange L1–L5 + Hill/Roche Shells
  private readonly synodicGroup = new THREE.Group();
  private readonly hillSphereMesh: THREE.Mesh;
  private readonly hillSphereMat: THREE.ShaderMaterial;
  private readonly rocheSphereMesh: THREE.Mesh;
  private readonly rocheSphereMat: THREE.ShaderMaterial;
  private readonly lagrangeSprites: Array<{
    id: 'L1' | 'L2' | 'L3' | 'L4' | 'L5';
    sprite: THREE.Sprite;
    texStable: THREE.CanvasTexture;
    texUnstable: THREE.CanvasTexture;
  }> = [];
  private showSynodicOverlay = false;
  private currentSynodicSystem: SynodicSystemProfile | null = null;

  // Maneuver Burn Preview 3D (Hohmann / Delta-V)
  private readonly maneuverLine: THREE.Line;
  private readonly maneuverPositions = new Float32Array(MAX_PREDICT_POINTS * 3);
  private readonly maneuverColors = new Float32Array(MAX_PREDICT_POINTS * 3);

  // GPU-Instanced Coronal Magnetic Loops
  private readonly coronalLoopsMesh: THREE.InstancedMesh;
  private readonly coronalLoopMaterial: THREE.ShaderMaterial;
  private readonly coronalLoopColors = new Float32Array(MAX_CORONAL_LOOPS * 3);
  private readonly coronalLoopPhases = new Float32Array(MAX_CORONAL_LOOPS);

  // GPU-Instanced 12k Keplerian Asteroid Belt
  private readonly asteroidBeltMesh: THREE.InstancedMesh;
  private readonly asteroidBeltMaterial: THREE.ShaderMaterial;
  private readonly asteroidOrbitParams = new Float32Array(MAX_ASTEROID_BELT_INSTANCES * 4);
  private readonly asteroidRockMeta = new Float32Array(MAX_ASTEROID_BELT_INSTANCES * 4);
  private showAsteroidBelt = true;
  private asteroidBeltActiveCount = 6500;
  private asteroidBeltInner = 23.0;
  private asteroidBeltOuter = 29.0;

  // Mảng & biến tạm tái sử dụng 0-GC
  private readonly reusableTopIndices: number[] = [];
  private readonly reusableTopMasses: number[] = [];
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpVec2 = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpMat4 = new THREE.Matrix4();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpColor = new THREE.Color();
  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(scene: THREE.Scene, unitSphereMedGeo: THREE.BufferGeometry) {
    this.scene = scene;

    // 1. Lưới Không-Thời Gian Cong 3D + Spacetime Gravitational Wave Ripples
    const wellGeo = new THREE.PlaneGeometry(192, 192, 112, 112);
    wellGeo.rotateX(-Math.PI / 2);
    this.gravityWellMaterial = createGravityWellMaterial();
    this.gravityWellMesh = new THREE.Mesh(wellGeo, this.gravityWellMaterial);
    this.gravityWellMesh.position.y = -0.45;
    this.gravityWellMesh.renderOrder = -2;
    this.gravityWellMesh.frustumCulled = false;
    this.scene.add(this.gravityWellMesh);

    // 2. Vành Đai Vùng Sự Sống (Habitable / Goldilocks Zone)
    const hzGeo = new THREE.RingGeometry(1, 360, 128, 1);
    this.habitableZoneMaterial = createHabitableZoneMaterial();
    this.habitableZoneMesh = new THREE.Mesh(hzGeo, this.habitableZoneMaterial);
    this.habitableZoneMesh.rotation.x = -Math.PI / 2;
    this.habitableZoneMesh.position.y = -0.08;
    this.habitableZoneMesh.visible = false;
    this.habitableZoneMesh.frustumCulled = false;
    this.habitableZoneMesh.renderOrder = -1;
    this.scene.add(this.habitableZoneMesh);

    // 3. GPU-Instanced Coronal Magnetic Loops
    const loopColorAttr = new THREE.InstancedBufferAttribute(this.coronalLoopColors, 3);
    const loopPhaseAttr = new THREE.InstancedBufferAttribute(this.coronalLoopPhases, 1);
    loopColorAttr.setUsage(THREE.DynamicDrawUsage);
    this.coronalLoopGeo.setAttribute('aLoopColor', loopColorAttr);
    this.coronalLoopGeo.setAttribute('aLoopPhase', loopPhaseAttr);
    this.coronalLoopMaterial = createCoronalLoopMaterial();
    this.coronalLoopsMesh = new THREE.InstancedMesh(
      this.coronalLoopGeo,
      this.coronalLoopMaterial,
      MAX_CORONAL_LOOPS
    );
    this.coronalLoopsMesh.count = 0;
    this.coronalLoopsMesh.visible = false;
    this.coronalLoopsMesh.frustumCulled = false;
    this.scene.add(this.coronalLoopsMesh);

    // 4. GPU-Instanced 3D Keplerian Asteroid Belt (0 CPU physics!)
    this.asteroidBeltMaterial = createAsteroidRingMaterial();
    this.asteroidRockGeo.setAttribute(
      'aOrbitParams',
      new THREE.InstancedBufferAttribute(this.asteroidOrbitParams, 4)
    );
    this.asteroidRockGeo.setAttribute(
      'aRockMeta',
      new THREE.InstancedBufferAttribute(this.asteroidRockMeta, 4)
    );
    this.asteroidBeltMesh = new THREE.InstancedMesh(
      this.asteroidRockGeo,
      this.asteroidBeltMaterial,
      MAX_ASTEROID_BELT_INSTANCES
    );
    this.populateAsteroidBeltAttributes(22.5, 29.5);
    this.asteroidBeltMesh.count = this.asteroidBeltActiveCount;
    this.asteroidBeltMesh.visible = false;
    this.asteroidBeltMesh.frustumCulled = false;
    this.scene.add(this.asteroidBeltMesh);

    // 5. 3D Lagrange Points (L1–L5) + Hill Sphere & Roche Limit Fresnel Shells
    this.hillSphereMat = createSynodicShellMaterial('#34d399', 0.42);
    this.hillSphereMesh = new THREE.Mesh(unitSphereMedGeo, this.hillSphereMat);
    this.hillSphereMesh.visible = false;
    this.hillSphereMesh.frustumCulled = false;

    this.rocheSphereMat = createSynodicShellMaterial('#fb7185', 0.48);
    this.rocheSphereMesh = new THREE.Mesh(unitSphereMedGeo, this.rocheSphereMat);
    this.rocheSphereMesh.visible = false;
    this.rocheSphereMesh.frustumCulled = false;

    this.synodicGroup.add(this.hillSphereMesh, this.rocheSphereMesh);
    const lagrangeIds: Array<'L1' | 'L2' | 'L3' | 'L4' | 'L5'> = ['L1', 'L2', 'L3', 'L4', 'L5'];
    for (const lid of lagrangeIds) {
      const texStable = createLagrangeBadgeTexture(lid, true);
      const texUnstable = createLagrangeBadgeTexture(lid, false);
      const mat = new THREE.SpriteMaterial({
        map: lid === 'L4' || lid === 'L5' ? texStable : texUnstable,
        transparent: true,
        depthWrite: false,
        depthTest: false
      });
      const sprite = new THREE.Sprite(mat);
      sprite.scale.setScalar(3.2);
      sprite.renderOrder = 25;
      this.synodicGroup.add(sprite);
      this.lagrangeSprites.push({ id: lid, sprite, texStable, texUnstable });
    }
    this.synodicGroup.visible = false;
    this.scene.add(this.synodicGroup);

    // 6. Đường dự đoán đốt động cơ Maneuver Burn (Hohmann / Delta-V)
    const manGeo = new THREE.BufferGeometry();
    const manPosAttr = new THREE.BufferAttribute(this.maneuverPositions, 3);
    manPosAttr.setUsage(THREE.DynamicDrawUsage);
    const manColAttr = new THREE.BufferAttribute(this.maneuverColors, 3);
    manColAttr.setUsage(THREE.DynamicDrawUsage);
    manGeo.setAttribute('position', manPosAttr);
    manGeo.setAttribute('color', manColAttr);
    manGeo.setDrawRange(0, 0);
    this.maneuverLine = new THREE.Line(
      manGeo,
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    this.maneuverLine.frustumCulled = false;
    this.maneuverLine.visible = false;
    this.scene.add(this.maneuverLine);

    // 7. GPU-Instanced 3D Physics Vector Arrows
    const velMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.85,
      depthWrite: false
    });
    const gravMat = new THREE.MeshBasicMaterial({
      color: '#fb923c',
      transparent: true,
      opacity: 0.85,
      depthWrite: false
    });
    this.velocityArrows = new THREE.InstancedMesh(this.unitArrowGeo, velMat, MAX_VECTOR_INSTANCES);
    this.gravityArrows = new THREE.InstancedMesh(this.unitArrowGeo, gravMat, MAX_VECTOR_INSTANCES);
    this.velocityArrows.count = 0;
    this.gravityArrows.count = 0;
    this.velocityArrows.visible = false;
    this.gravityArrows.visible = false;
    this.velocityArrows.frustumCulled = false;
    this.gravityArrows.frustumCulled = false;
    this.scene.add(this.velocityArrows, this.gravityArrows);

    // 8. Osculating Orbit Ellipse + 3D Apsides Markers (PE / AP)
    const oscGeo = new THREE.BufferGeometry();
    const oscAttr = new THREE.BufferAttribute(this.osculatingPositions, 3);
    oscAttr.setUsage(THREE.DynamicDrawUsage);
    oscGeo.setAttribute('position', oscAttr);
    oscGeo.setDrawRange(0, 0);
    this.osculatingLine = new THREE.Line(
      oscGeo,
      new THREE.LineBasicMaterial({
        color: '#2dd4bf',
        transparent: true,
        opacity: 0.52,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    this.osculatingLine.frustumCulled = false;

    const diamondGeo = new THREE.OctahedronGeometry(0.45, 0);
    this.periapsisMarker = new THREE.Mesh(
      diamondGeo,
      new THREE.MeshBasicMaterial({ color: '#34d399' })
    );
    this.apoapsisMarker = new THREE.Mesh(
      diamondGeo,
      new THREE.MeshBasicMaterial({ color: '#f472b6' })
    );
    this.periapsisMarker.visible = false;
    this.apoapsisMarker.visible = false;
    this.apsidesGroup.add(this.osculatingLine, this.periapsisMarker, this.apoapsisMarker);
    this.apsidesGroup.visible = false;
    this.scene.add(this.apsidesGroup);

    // 9. Khung dây Barnes-Hut Octree 3D
    const octGeo = new THREE.BufferGeometry();
    const octPosAttr = new THREE.BufferAttribute(this.octreePosBuffer, 3);
    octPosAttr.setUsage(THREE.DynamicDrawUsage);
    const octColAttr = new THREE.BufferAttribute(this.octreeColBuffer, 3);
    octColAttr.setUsage(THREE.DynamicDrawUsage);
    octGeo.setAttribute('position', octPosAttr);
    octGeo.setAttribute('color', octColAttr);
    octGeo.setDrawRange(0, 0);
    this.octreeLines = new THREE.LineSegments(
      octGeo,
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    this.octreeLines.frustumCulled = false;
    this.octreeLines.visible = false;
    this.scene.add(this.octreeLines);
  }

  public syncQualityTier(tier: OverlayQualityTier): void {
    this.asteroidBeltActiveCount =
      tier === 'eco' ? 3000 : tier === 'balanced' ? 6500 : MAX_ASTEROID_BELT_INSTANCES;
    this.asteroidBeltMesh.count = this.asteroidBeltActiveCount;
  }

  public setGravityWellEnabled(enabled: boolean, spawnMode: boolean): void {
    this.showGravityWell = enabled;
    this.gravityWellMesh.visible = enabled || spawnMode;
    this.gravityWellMaterial.uniforms.uWellStrength.value = enabled ? 1.0 : 0.0;
  }

  public syncGravityWellForSpawnMode(spawnMode: boolean): void {
    this.gravityWellMesh.visible = this.showGravityWell || spawnMode;
    this.gravityWellMaterial.uniforms.uGridOpacity.value = spawnMode ? 0.76 : 0.52;
  }

  public setGravityConstant(G: number): void {
    this.gravityWellMaterial.uniforms.uGravityG.value = Math.max(0.05, G);
  }

  public setShowOctree(show: boolean): void {
    this.showOctree = show;
    this.octreeLines.visible = show;
    this.lastOctreeBoundsRef = undefined;
    if (!show) {
      this.octreeLines.geometry.setDrawRange(0, 0);
    }
  }

  public resetOctreeCache(): void {
    this.lastOctreeBoundsRef = undefined;
  }

  public setShowHabitableZone(show: boolean): void {
    this.showHabitableZone = show;
    if (!show) {
      this.habitableZoneMesh.visible = false;
    }
  }

  public getCurrentHabitableZone(): HabitableZoneProfile | null {
    return this.currentHabitableZone;
  }

  public setShowVectors(show: boolean): void {
    this.showVectors = show;
    if (!show) {
      this.velocityArrows.visible = false;
      this.gravityArrows.visible = false;
    }
  }

  public setShowSynodicOverlay(show: boolean): void {
    this.showSynodicOverlay = show;
    if (!show) {
      this.synodicGroup.visible = false;
    }
  }

  public getCurrentSynodicSystem(): SynodicSystemProfile | null {
    return this.currentSynodicSystem;
  }

  public setShowAsteroidBelt(show: boolean, innerR?: number, outerR?: number): void {
    this.showAsteroidBelt = show;
    if (innerR !== undefined && outerR !== undefined && outerR > innerR + 1) {
      if (
        Math.abs(innerR - this.asteroidBeltInner) > 0.5 ||
        Math.abs(outerR - this.asteroidBeltOuter) > 0.5
      ) {
        this.populateAsteroidBeltAttributes(innerR, outerR);
      }
    }
    if (!show) {
      this.asteroidBeltMesh.visible = false;
    }
  }

  public setManeuverPreview(orbit: PredictedOrbit | null): void {
    if (!orbit || orbit.points.length < 2) {
      this.maneuverLine.geometry.setDrawRange(0, 0);
      this.maneuverLine.visible = false;
      return;
    }
    const count = Math.min(orbit.points.length, MAX_PREDICT_POINTS);
    const colHex =
      orbit.classification === 'collision'
        ? '#fb7185'
        : orbit.classification === 'escape'
          ? '#facc15'
          : '#34d399';
    const baseCol = this.tmpColor.set(colHex);
    for (let i = 0; i < count; i++) {
      const pt = orbit.points[i];
      const fade = 1 - (i / Math.max(count - 1, 1)) * 0.72;
      const i3 = i * 3;
      this.maneuverPositions[i3] = pt.x;
      this.maneuverPositions[i3 + 1] = pt.y;
      this.maneuverPositions[i3 + 2] = pt.z;
      this.maneuverColors[i3] = baseCol.r * fade;
      this.maneuverColors[i3 + 1] = baseCol.g * fade;
      this.maneuverColors[i3 + 2] = baseCol.b * fade;
    }
    const geo = this.maneuverLine.geometry;
    (geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (geo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    geo.setDrawRange(0, count);
    this.maneuverLine.visible = true;
  }

  public captureGuideVisibility(): { octree: boolean; maneuver: boolean } {
    return {
      octree: this.octreeLines.visible,
      maneuver: this.maneuverLine.visible
    };
  }

  public setGuidesHiddenForSnapshot(hidden: boolean, saved?: { octree: boolean; maneuver: boolean }): void {
    if (hidden) {
      this.octreeLines.visible = false;
      this.maneuverLine.visible = false;
    } else if (saved) {
      this.octreeLines.visible = saved.octree;
      this.maneuverLine.visible = saved.maneuver;
    }
  }

  public setOrbitalElements(elements: OrbitalElements | null): void {
    if (!elements) {
      this.apsidesGroup.visible = false;
      this.periapsisMarker.visible = false;
      this.apoapsisMarker.visible = false;
      this.osculatingLine.geometry.setDrawRange(0, 0);
      return;
    }

    this.apsidesGroup.visible = true;
    this.periapsisMarker.position.set(
      elements.periapsisPos.x,
      elements.periapsisPos.y,
      elements.periapsisPos.z
    );
    this.periapsisMarker.visible =
      Number.isFinite(elements.periapsisPos.x) && elements.periapsisDist < 400;

    if (elements.apoapsisPos && Number.isFinite(elements.apoapsisPos.x)) {
      this.apoapsisMarker.position.set(
        elements.apoapsisPos.x,
        elements.apoapsisPos.y,
        elements.apoapsisPos.z
      );
      this.apoapsisMarker.visible = true;
    } else {
      this.apoapsisMarker.visible = false;
    }

    const pts = elements.orbitCurve;
    const count = Math.min(pts.length, MAX_OSCULATING_POINTS);
    if (count >= 2) {
      for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        this.osculatingPositions[i3] = pts[i].x;
        this.osculatingPositions[i3 + 1] = pts[i].y;
        this.osculatingPositions[i3 + 2] = pts[i].z;
      }
      (this.osculatingLine.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate =
        true;
      this.osculatingLine.geometry.setDrawRange(0, count);
      this.osculatingLine.visible = true;
    } else {
      this.osculatingLine.geometry.setDrawRange(0, 0);
      this.osculatingLine.visible = false;
    }
  }

  public rotateApsidesMarkers(fxTime: number): void {
    if (this.apsidesGroup.visible) {
      this.periapsisMarker.rotation.y = fxTime * 1.8;
      this.apoapsisMarker.rotation.y = -fxTime * 1.8;
    }
  }

  public updateGravityWellUniforms(
    snapshot: EngineSnapshot,
    controlTarget: THREE.Vector3,
    shaderTime: number
  ): void {
    if (!this.gravityWellMesh.visible) return;

    // Căn lưới bám theo controls.target.xz (snap theo bước lưới 6.0 để không bị trôi vạch)
    const snapX = Math.round(controlTarget.x / 6) * 6;
    const snapZ = Math.round(controlTarget.z / 6) * 6;
    this.gravityWellMesh.position.x = snapX;
    this.gravityWellMesh.position.z = snapZ;
    (this.gravityWellMaterial.uniforms.uGridCenter.value as THREE.Vector2).set(snapX, snapZ);

    const n = snapshot.count;
    if (n === 0) {
      this.gravityWellMaterial.uniforms.uWellCount.value = 0;
      return;
    }

    const topIndices = this.reusableTopIndices;
    const topMasses = this.reusableTopMasses;
    topIndices.length = 0;
    topMasses.length = 0;
    for (let i = 0; i < n; i++) {
      const m = snapshot.masses[i];
      if (topIndices.length < MAX_GRAVITY_WELL_BODIES) {
        topIndices.push(i);
        topMasses.push(m);
      } else {
        let minSlot = 0;
        for (let k = 1; k < MAX_GRAVITY_WELL_BODIES; k++) {
          if (topMasses[k] < topMasses[minSlot]) minSlot = k;
        }
        if (m > topMasses[minSlot]) {
          topIndices[minSlot] = i;
          topMasses[minSlot] = m;
        }
      }
    }

    const uniformArr = this.gravityWellMaterial.uniforms.uWellBodies.value as THREE.Vector4[];
    for (let k = 0; k < topIndices.length; k++) {
      const idx = topIndices[k];
      const i3 = idx * 3;
      uniformArr[k].set(
        snapshot.positions[i3],
        snapshot.positions[i3 + 1],
        snapshot.positions[i3 + 2],
        snapshot.masses[idx]
      );
    }
    this.gravityWellMaterial.uniforms.uWellCount.value = topIndices.length;

    // Truyền nguồn phát Sóng Hấp Dẫn Tứ Cực (2.5PN Inspiral & Merger Ringdown)
    this.gravityWellMaterial.uniforms.uTime.value = shaderTime;
    const gwSources = snapshot.gwTelemetry?.sources;
    const gwArr = this.gravityWellMaterial.uniforms.uGwSources.value as THREE.Vector4[];
    const gwPhases = this.gravityWellMaterial.uniforms.uGwPhases.value as number[];
    const gwIsBurst = this.gravityWellMaterial.uniforms.uGwIsBurst.value as number[];
    const gwCount = gwSources ? Math.min(gwSources.length, MAX_GW_SOURCES) : 0;
    for (let k = 0; k < gwCount; k++) {
      const src = gwSources![k];
      gwArr[k].set(src.position.x, src.position.z, src.amplitude, src.frequency);
      gwPhases[k] = src.phase;
      gwIsBurst[k] = src.isBurst ? 1 : 0;
    }
    this.gravityWellMaterial.uniforms.uGwCount.value = gwCount;
  }

  public updateCoronalLoops(
    snapshot: EngineSnapshot,
    shaderTime: number,
    customShadersEnabled: boolean,
    isSwarmModeActive: boolean,
    qualityTier: OverlayQualityTier
  ): void {
    if (!customShadersEnabled || isSwarmModeActive || qualityTier === 'eco') {
      this.coronalLoopsMesh.visible = false;
      return;
    }
    this.coronalLoopMaterial.uniforms.uTime.value = shaderTime;

    let loopIdx = 0;
    const loopsPerStar = 8;
    const n = snapshot.count;
    for (let i = 0; i < n && loopIdx + loopsPerStar <= MAX_CORONAL_LOOPS; i++) {
      const f = snapshot.flags[i];
      if ((f & BODY_FLAG_STAR) === 0 || (f & BODY_FLAG_BLACKHOLE) !== 0) continue;
      const i3 = i * 3;
      const sx = snapshot.positions[i3];
      const sy = snapshot.positions[i3 + 1];
      const sz = snapshot.positions[i3 + 2];
      const r = snapshot.radii[i];
      const seed = hashSeed(snapshot.meta[i]?.id ?? `star_${i}`);

      this.tmpColor.setRGB(
        snapshot.colorsRgb[i3],
        snapshot.colorsRgb[i3 + 1],
        snapshot.colorsRgb[i3 + 2],
        THREE.SRGBColorSpace
      );

      for (let k = 0; k < loopsPerStar; k++) {
        const lat = (((k * 0.618 + seed) % 1) - 0.5) * 2.1;
        const lon = (k / loopsPerStar) * Math.PI * 2 + seed * 1.9 + shaderTime * 0.08;
        const twist = seed * 3.1 + k * 1.3;
        this.tmpEuler.set(lat, lon, twist, 'YXZ');
        this.tmpQuat.setFromEuler(this.tmpEuler);
        const loopScale = r * (0.95 + ((k * 37) % 10) * 0.045);
        this.tmpVec.set(sx, sy, sz);
        this.tmpScale.setScalar(loopScale);
        this.tmpMat4.compose(this.tmpVec, this.tmpQuat, this.tmpScale);
        this.coronalLoopsMesh.setMatrixAt(loopIdx, this.tmpMat4);

        const c3 = loopIdx * 3;
        this.coronalLoopColors[c3] = this.tmpColor.r;
        this.coronalLoopColors[c3 + 1] = this.tmpColor.g;
        this.coronalLoopColors[c3 + 2] = this.tmpColor.b;
        this.coronalLoopPhases[loopIdx] = seed * 2.0 + k * 0.9;
        loopIdx++;
      }
    }

    this.coronalLoopsMesh.count = loopIdx;
    this.coronalLoopsMesh.visible = loopIdx > 0;
    if (loopIdx > 0) {
      this.coronalLoopsMesh.instanceMatrix.needsUpdate = true;
      (this.coronalLoopGeo.getAttribute('aLoopColor') as THREE.BufferAttribute).needsUpdate = true;
      (this.coronalLoopGeo.getAttribute('aLoopPhase') as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  public updateAsteroidBelt(
    snapshot: EngineSnapshot,
    shaderTime: number,
    isSwarmModeActive: boolean
  ): void {
    if (!this.showAsteroidBelt || isSwarmModeActive || snapshot.count === 0) {
      this.asteroidBeltMesh.visible = false;
      return;
    }

    let centerIdx = -1;
    let bestMass = -1;
    for (let i = 0; i < snapshot.count; i++) {
      const f = snapshot.flags[i];
      if ((f & (BODY_FLAG_STAR | BODY_FLAG_BLACKHOLE)) !== 0 && snapshot.masses[i] > bestMass) {
        bestMass = snapshot.masses[i];
        centerIdx = i;
      }
    }
    if (centerIdx === -1) {
      this.asteroidBeltMesh.visible = false;
      return;
    }

    const i3 = centerIdx * 3;
    const u = this.asteroidBeltMaterial.uniforms;
    u.uTime.value = shaderTime;
    (u.uCenter.value as THREE.Vector3).set(
      snapshot.positions[i3],
      snapshot.positions[i3 + 1],
      snapshot.positions[i3 + 2]
    );
    (u.uStarPos.value as THREE.Vector3).copy(u.uCenter.value as THREE.Vector3);
    if ((snapshot.flags[centerIdx] & BODY_FLAG_BLACKHOLE) !== 0) {
      (u.uStarColor.value as THREE.Color).set('#fb923c');
    } else {
      (u.uStarColor.value as THREE.Color).setRGB(
        snapshot.colorsRgb[i3],
        snapshot.colorsRgb[i3 + 1],
        snapshot.colorsRgb[i3 + 2],
        THREE.SRGBColorSpace
      );
    }
    this.asteroidBeltMesh.count = this.asteroidBeltActiveCount;
    this.asteroidBeltMesh.visible = true;
  }

  public updateSynodicSystem(
    snapshot: EngineSnapshot,
    selectedBodyId: string | null,
    coRotatingFrame: boolean,
    cameraPos: THREE.Vector3,
    fxTime: number
  ): void {
    if (!this.showSynodicOverlay && !coRotatingFrame) {
      this.currentSynodicSystem = null;
      this.synodicGroup.visible = false;
      return;
    }

    let selIdx = -1;
    if (selectedBodyId) {
      for (let i = 0; i < snapshot.count; i++) {
        if (snapshot.meta[i]?.id === selectedBodyId) {
          selIdx = i;
          break;
        }
      }
    }

    const syn = computeSynodicSystem(snapshot, selIdx);
    this.currentSynodicSystem = syn;
    if (!syn) {
      this.synodicGroup.visible = false;
      return;
    }

    if (this.showSynodicOverlay) {
      this.synodicGroup.visible = true;
      this.hillSphereMat.uniforms.uTime.value = fxTime;
      this.rocheSphereMat.uniforms.uTime.value = fxTime;

      const showHill = syn.hillRadius > syn.secondaryRadius * 1.15 && syn.hillRadius < 120;
      this.hillSphereMesh.visible = showHill;
      if (showHill) {
        this.hillSphereMesh.position.set(
          syn.secondaryPos.x,
          syn.secondaryPos.y,
          syn.secondaryPos.z
        );
        this.hillSphereMesh.scale.setScalar(syn.hillRadius);
      }

      const showRoche = syn.rocheRadius > syn.primaryRadius * 1.1 && syn.rocheRadius < 80;
      this.rocheSphereMesh.visible = showRoche;
      if (showRoche) {
        this.rocheSphereMesh.position.set(syn.primaryPos.x, syn.primaryPos.y, syn.primaryPos.z);
        this.rocheSphereMesh.scale.setScalar(syn.rocheRadius);
      }

      for (let i = 0; i < this.lagrangeSprites.length; i++) {
        const item = this.lagrangeSprites[i];
        const pt = syn.lagrangePoints[i];
        if (!pt) continue;
        item.sprite.position.set(pt.position.x, pt.position.y + 0.35, pt.position.z);
        const mat = item.sprite.material as THREE.SpriteMaterial;
        const desiredTex = pt.stable ? item.texStable : item.texUnstable;
        if (mat.map !== desiredTex) {
          mat.map = desiredTex;
          mat.needsUpdate = true;
        }
        const camDist = cameraPos.distanceTo(item.sprite.position);
        const s = Math.max(1.8, Math.min(7.5, camDist * 0.045));
        item.sprite.scale.setScalar(s);
      }
    } else {
      this.synodicGroup.visible = false;
    }
  }

  public updateOctreeWireframe(bounds: Float32Array | undefined): void {
    if (!this.showOctree || !bounds || bounds.length === 0) {
      this.octreeLines.visible = false;
      return;
    }

    if (bounds === this.lastOctreeBoundsRef) {
      this.octreeLines.visible = true;
      return;
    }
    this.lastOctreeBoundsRef = bounds;

    const nodeCount = Math.min(Math.floor(bounds.length / 5), MAX_OCTREE_WIREFRAME_NODES);
    let pCursor = 0;
    let cCursor = 0;

    for (let n = 0; n < nodeCount; n++) {
      const b5 = n * 5;
      const cx = bounds[b5];
      const cy = bounds[b5 + 1];
      const cz = bounds[b5 + 2];
      const h = bounds[b5 + 3];
      const depth = bounds[b5 + 4];
      const t = Math.min(depth / 5, 1);
      const r = 0.04 + t * 0.52;
      const g = 0.36 - t * 0.14;
      const b = 0.72 - t * 0.38;

      for (let e = 0; e < 12; e++) {
        const edge = OCTREE_EDGE_OFFSETS[e];
        this.octreePosBuffer[pCursor++] = cx + edge[0] * h;
        this.octreePosBuffer[pCursor++] = cy + edge[1] * h;
        this.octreePosBuffer[pCursor++] = cz + edge[2] * h;
        this.octreePosBuffer[pCursor++] = cx + edge[3] * h;
        this.octreePosBuffer[pCursor++] = cy + edge[4] * h;
        this.octreePosBuffer[pCursor++] = cz + edge[5] * h;

        this.octreeColBuffer[cCursor++] = r;
        this.octreeColBuffer[cCursor++] = g;
        this.octreeColBuffer[cCursor++] = b;
        this.octreeColBuffer[cCursor++] = r;
        this.octreeColBuffer[cCursor++] = g;
        this.octreeColBuffer[cCursor++] = b;
      }
    }

    const geo = this.octreeLines.geometry;
    (geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (geo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    geo.setDrawRange(0, nodeCount * 24);
    this.octreeLines.visible = nodeCount > 0;
  }

  public updateHabitableZone(snapshot: EngineSnapshot, shaderTime: number): void {
    let starIdx = -1;
    let bestMass = -1;
    for (let i = 0; i < snapshot.count; i++) {
      const f = snapshot.flags[i];
      if ((f & BODY_FLAG_STAR) !== 0 && (f & BODY_FLAG_BLACKHOLE) === 0) {
        if (snapshot.masses[i] > bestMass) {
          bestMass = snapshot.masses[i];
          starIdx = i;
        }
      }
    }

    if (starIdx === -1) {
      this.currentHabitableZone = null;
      this.habitableZoneMesh.visible = false;
      return;
    }

    const i3 = starIdx * 3;
    const center: Vec3 = {
      x: snapshot.positions[i3],
      y: snapshot.positions[i3 + 1],
      z: snapshot.positions[i3 + 2]
    };
    const meta = snapshot.meta[starIdx];
    const hz = computeHabitableZone(
      meta?.id ?? `star_${starIdx}`,
      meta?.name ?? 'Star',
      snapshot.masses[starIdx],
      center
    );
    this.currentHabitableZone = hz;

    if (!this.showHabitableZone) {
      this.habitableZoneMesh.visible = false;
      return;
    }

    this.habitableZoneMesh.position.set(center.x, center.y - 0.08, center.z);
    this.habitableZoneMaterial.uniforms.uInnerHot.value = hz.innerHot;
    this.habitableZoneMaterial.uniforms.uHzInner.value = hz.hzInner;
    this.habitableZoneMaterial.uniforms.uHzOuter.value = hz.hzOuter;
    this.habitableZoneMaterial.uniforms.uFrostLine.value = hz.frostLine;
    this.habitableZoneMaterial.uniforms.uTime.value = shaderTime;
    this.habitableZoneMesh.visible = true;
  }

  public updatePhysicsVectors(snapshot: EngineSnapshot): void {
    if (!this.showVectors || snapshot.count === 0 || snapshot.count > MAX_VECTOR_INSTANCES) {
      this.velocityArrows.visible = false;
      this.gravityArrows.visible = false;
      return;
    }

    const n = snapshot.count;
    let velCount = 0;
    let gravCount = 0;
    const accel = snapshot.accelerations;

    for (let i = 0; i < n; i++) {
      const i3 = i * 3;
      const px = snapshot.positions[i3];
      const py = snapshot.positions[i3 + 1];
      const pz = snapshot.positions[i3 + 2];
      const r = snapshot.radii[i];

      const vx = snapshot.velocities[i3];
      const vy = snapshot.velocities[i3 + 1];
      const vz = snapshot.velocities[i3 + 2];
      const vMag = Math.hypot(vx, vy, vz);
      if (vMag > 0.05) {
        const arrowLen = Math.min(14, 1.2 + Math.log1p(vMag) * 2.15);
        this.tmpVec.set(vx / vMag, vy / vMag, vz / vMag);
        this.tmpQuat.setFromUnitVectors(this.tmpUp, this.tmpVec);
        this.tmpVec2.set(
          px + this.tmpVec.x * (r + 0.15),
          py + this.tmpVec.y * (r + 0.15),
          pz + this.tmpVec.z * (r + 0.15)
        );
        const thickness = Math.max(0.75, Math.min(2.1, r * 0.9));
        this.tmpScale.set(thickness, arrowLen, thickness);
        this.tmpMat4.compose(this.tmpVec2, this.tmpQuat, this.tmpScale);
        this.velocityArrows.setMatrixAt(velCount++, this.tmpMat4);
      }

      if (accel) {
        const ax = accel[i3];
        const ay = accel[i3 + 1];
        const az = accel[i3 + 2];
        const aMag = Math.hypot(ax, ay, az);
        if (aMag > 0.02) {
          const arrowLen = Math.min(12, 1.0 + Math.log1p(aMag * 2.2) * 2.0);
          this.tmpVec.set(ax / aMag, ay / aMag, az / aMag);
          this.tmpQuat.setFromUnitVectors(this.tmpUp, this.tmpVec);
          this.tmpVec2.set(
            px + this.tmpVec.x * (r + 0.15),
            py + this.tmpVec.y * (r + 0.15),
            pz + this.tmpVec.z * (r + 0.15)
          );
          const thickness = Math.max(0.7, Math.min(1.9, r * 0.82));
          this.tmpScale.set(thickness, arrowLen, thickness);
          this.tmpMat4.compose(this.tmpVec2, this.tmpQuat, this.tmpScale);
          this.gravityArrows.setMatrixAt(gravCount++, this.tmpMat4);
        }
      }
    }

    this.velocityArrows.count = velCount;
    this.velocityArrows.visible = velCount > 0;
    if (velCount > 0) this.velocityArrows.instanceMatrix.needsUpdate = true;

    this.gravityArrows.count = gravCount;
    this.gravityArrows.visible = gravCount > 0;
    if (gravCount > 0) this.gravityArrows.instanceMatrix.needsUpdate = true;
  }

  private populateAsteroidBeltAttributes(innerR: number, outerR: number): void {
    this.asteroidBeltInner = innerR;
    this.asteroidBeltOuter = outerR;
    const n = MAX_ASTEROID_BELT_INSTANCES;
    const orbitParams = this.asteroidOrbitParams;
    const rockMeta = this.asteroidRockMeta;

    // Bộ sinh xác định nhanh (Mulberry32) cho vành đai tiểu hành tinh mượt mà & đẹp mắt
    let s = 0x51a7f3c9;
    const rand = () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    const ident = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      const u = (rand() + rand()) * 0.5;
      const r = innerR + u * (outerR - innerR);
      const angle = rand() * Math.PI * 2;
      const omega = 14.5 / Math.pow(Math.max(r, 3), 1.5);
      const yOff = (rand() - 0.5) * (outerR - innerR) * 0.24;

      const i4 = i * 4;
      orbitParams[i4] = r;
      orbitParams[i4 + 1] = angle;
      orbitParams[i4 + 2] = omega;
      orbitParams[i4 + 3] = yOff;

      rockMeta[i4] = 0.35 + Math.pow(rand(), 2.2) * 1.45;
      rockMeta[i4 + 1] = (rand() - 0.5) * 0.7;
      rockMeta[i4 + 2] = (rand() - 0.5) * 2.4;
      rockMeta[i4 + 3] = rand();

      this.asteroidBeltMesh.setMatrixAt(i, ident);
    }
    this.asteroidBeltMesh.instanceMatrix.needsUpdate = true;
    const orbitAttr = this.asteroidRockGeo.getAttribute('aOrbitParams') as
      | THREE.BufferAttribute
      | undefined;
    const metaAttr = this.asteroidRockGeo.getAttribute('aRockMeta') as
      | THREE.BufferAttribute
      | undefined;
    if (orbitAttr) orbitAttr.needsUpdate = true;
    if (metaAttr) metaAttr.needsUpdate = true;
  }

  public dispose(): void {
    this.scene.remove(this.coronalLoopsMesh);
    this.coronalLoopMaterial.dispose();
    this.coronalLoopsMesh.dispose();
    this.coronalLoopGeo.dispose();

    this.scene.remove(this.asteroidBeltMesh);
    this.asteroidBeltMaterial.dispose();
    this.asteroidBeltMesh.dispose();
    this.asteroidRockGeo.dispose();

    this.scene.remove(this.synodicGroup);
    this.hillSphereMat.dispose();
    this.rocheSphereMat.dispose();
    for (const item of this.lagrangeSprites) {
      item.texStable.dispose();
      item.texUnstable.dispose();
      (item.sprite.material as THREE.Material).dispose();
    }
    this.lagrangeSprites.length = 0;

    this.scene.remove(this.maneuverLine);
    this.maneuverLine.geometry.dispose();
    (this.maneuverLine.material as THREE.Material).dispose();

    this.scene.remove(this.gravityWellMesh);
    this.gravityWellMesh.geometry.dispose();
    this.gravityWellMaterial.dispose();

    this.scene.remove(this.habitableZoneMesh);
    this.habitableZoneMesh.geometry.dispose();
    this.habitableZoneMaterial.dispose();

    this.scene.remove(this.velocityArrows, this.gravityArrows);
    (this.velocityArrows.material as THREE.Material).dispose();
    (this.gravityArrows.material as THREE.Material).dispose();
    this.velocityArrows.dispose();
    this.gravityArrows.dispose();

    this.scene.remove(this.apsidesGroup);
    this.osculatingLine.geometry.dispose();
    (this.osculatingLine.material as THREE.Material).dispose();
    this.periapsisMarker.geometry.dispose();
    (this.periapsisMarker.material as THREE.Material).dispose();
    (this.apoapsisMarker.material as THREE.Material).dispose();

    this.scene.remove(this.octreeLines);
    this.octreeLines.geometry.dispose();
    (this.octreeLines.material as THREE.Material).dispose();

    this.unitArrowGeo.dispose();
  }
}
