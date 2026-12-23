import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { CollisionEvent, Vec3 } from '../physics/nbody';
import {
  type HabitableZoneProfile,
  type OrbitalElements,
  type SynodicSystemProfile
} from '../physics/orbitalElements';
import type { PredictedOrbit } from '../physics/predictor';
import type { EngineSnapshot } from '../physics/simulationEngine';
import { BODY_FLAG_BLACKHOLE, BODY_FLAG_STAR } from '../physics/workerProtocol';
import {
  createBodyVisualMesh,
  disposeBodyVisual,
  MAX_TRAIL_CAPACITY,
  updateBodyVisualColorInPlace,
  type BodyVisual,
  type VisualKind
} from './bodyVisualFactory';
import {
  createRadialGlowTexture,
  createTwinPolarJetGeometry
} from './geometryBuilders';
import { ScientificOverlaysManager } from './scientificOverlays';
import {
  createGalaxyPointsMaterial,
  createNebulaBackdropMaterial,
  createShockwaveShellMaterial,
  createStarfieldMaterial,
  createVolumetricDebrisMaterial,
  MAX_ECLIPSE_OCCLUDERS,
  MAX_SHADER_STARS
} from './shaders';

export type RenderQualityTier = 'eco' | 'balanced' | 'ultra';

export interface RenderTelemetry {
  fps: number;
  drawCalls: number;
  triangles: number;
  resolutionScale: number;
  qualityTier: RenderQualityTier;
}

interface ShockwaveSlot {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  active: boolean;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
}

interface CameraFlyState {
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  startTarget: THREE.Vector3;
  endTarget: THREE.Vector3;
  elapsed: number;
  duration: number;
}

const MAX_PREDICT_POINTS = 260;
const RICH_VISUAL_ENTER_SWARM = 100;
const RICH_VISUAL_EXIT_SWARM = 80;
const MAX_LAUNCH_SPEED = 32;
const MAX_SPAWN_RADIUS = 240;
const MAX_DEBRIS_PARTICLES = 2048;
const MAX_SHOCKWAVE_SLOTS = 6;

export interface SpawnDragResult {
  position: Vec3;
  velocity: Vec3;
}

export interface SceneCallbacks {
  onSpawnComplete?: (result: SpawnDragResult) => void;
  onSpawnDragUpdate?: (result: SpawnDragResult | null) => void;
  onBodySelect?: (bodyId: string | null) => void;
  onContextLost?: (lost: boolean) => void;
}

export class CelestiaScene {
  private readonly container: HTMLElement;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly composerRenderTarget: THREE.WebGLRenderTarget;
  private readonly bloomPass: UnrealBloomPass;
  private readonly outputPass: OutputPass;
  private readonly controls: OrbitControls;
  private resizeObserver: ResizeObserver | null = null;

  private starfieldPoints: THREE.Points | null = null;
  private nebulaMesh: THREE.Mesh | null = null;
  private nebulaMaterial: THREE.ShaderMaterial | null = null;
  private nebulaCubeRT: THREE.WebGLCubeRenderTarget | null = null;
  private nebulaBaked = false;
  private readonly supportsHalfFloat: boolean;
  private readonly maxHardwareSamples: number;
  private qualityTier: RenderQualityTier = 'balanced';
  private drsScale = 1.0;
  private emaFrameMs = 16.6;
  private drsLowFpsDuration = 0;
  private drsHighFpsDuration = 0;
  private readonly visuals = new Map<string, BodyVisual>();
  private readonly glowTexture: THREE.CanvasTexture;
  private readonly raycaster = new THREE.Raycaster();
  private readonly spawnPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly callbacks: SceneCallbacks;

  // Shared unit geometries (giảm mạnh bộ nhớ GPU & tránh cấp phát thừa)
  private readonly unitSphereHighGeo = new THREE.SphereGeometry(1, 44, 32);
  private readonly unitSphereMedGeo = new THREE.SphereGeometry(1, 32, 24);
  private readonly shockwaveUnitGeo = new THREE.SphereGeometry(1, 72, 48);
  private readonly twinJetUnitGeo = createTwinPolarJetGeometry(0.28, 1.85, 1.08, 8.6, 24);

  // Quản lý tập trung các lớp hiển thị khoa học 3D & môi trường (Gravity Well, HZ, Octree, Vectors, L1-L5, Belt, Coronal Loops)
  private readonly overlays: ScientificOverlaysManager;
  private coRotatingFrame = false;
  private lastSynodicElapsedTime = 0;

  // Render hiệu năng cao cho 1.600+ sao thiên hà trong 1 draw call duy nhất
  private galaxyPoints: THREE.Points | null = null;
  private galaxyCapacity = 0;
  private galaxyPosBuffer = new Float32Array(0);
  private galaxyColBuffer = new Float32Array(0);
  private galaxySizeBuffer = new Float32Array(0);
  private readonly galaxyMaterial: THREE.ShaderMaterial;

  // GPU Ring-Buffer Volumetric Debris + Pooled Shockwave Shells + Damped Camera Shake
  private readonly debrisPoints: THREE.Points;
  private readonly debrisMaterial: THREE.ShaderMaterial;
  private readonly debrisOrigins = new Float32Array(MAX_DEBRIS_PARTICLES * 3);
  private readonly debrisVelocities = new Float32Array(MAX_DEBRIS_PARTICLES * 3);
  private readonly debrisBirths = new Float32Array(MAX_DEBRIS_PARTICLES);
  private readonly debrisLives = new Float32Array(MAX_DEBRIS_PARTICLES);
  private readonly debrisColors = new Float32Array(MAX_DEBRIS_PARTICLES * 3);
  private readonly debrisSizes = new Float32Array(MAX_DEBRIS_PARTICLES);
  private debrisCursor = 0;
  private readonly shockwaves: ShockwaveSlot[] = [];
  private cameraShakeIntensity = 0;
  private lastShakeOffset = new THREE.Vector3();

  // Thời gian shader, nguồn sáng sao & occluders cho Soft Eclipse Shadows
  private shaderTime = 0;
  private fxTime = 0;
  private simulationPaused = false;
  private customShadersEnabled = true;
  private isSwarmModeActive = false;
  private readonly starLightPositions: THREE.Vector3[] = [];
  private readonly starLightColors: THREE.Color[] = [];
  private readonly starLightRadii: number[] = [];
  private readonly occluderSlots: THREE.Vector4[] = [];

  private showTrails = true;
  private followBodyId: string | null = null;
  private selectedBodyId: string | null = null;
  private pendingFlyToId: string | null = null;
  private lastFollowPos: THREE.Vector3 | null = null;
  private cameraFly: CameraFlyState | null = null;

  private spawnMode = false;
  private activePointerId: number | null = null;
  private readonly activePointers = new Set<number>();
  private pointerDownInfo: { x: number; y: number; pointerId: number } | null = null;
  private dragStartWorld: THREE.Vector3 | null = null;
  private lastSnapshotRef: EngineSnapshot | null = null;
  private lastTrailElapsedTime = -Infinity;
  private lastPixelRatio = 1;
  private lastViewportW = 0;
  private lastViewportH = 0;

  // Mảng tái sử dụng trong syncSnapshot tránh cấp phát rác GC mỗi frame
  private readonly reusableLightCands: Array<{ idx: number; mass: number; isBH: boolean }> = [];
  private readonly reusableOccCands: Array<{ idx: number; radius: number }> = [];
  private readonly reusableActiveRichIds = new Set<string>();
  private readonly tmpVec3 = new THREE.Vector3();
  private readonly tmpColorAlt = new THREE.Color();

  private readonly previewGroup = new THREE.Group();
  private readonly previewSphere: THREE.Mesh;
  private readonly previewLine: THREE.Line;

  // Vòng khóa mục tiêu 3D hướng mặt camera (Screen-aligned Selection Reticle)
  private readonly selectionReticle: THREE.Group;
  private readonly reticleOuter: THREE.Mesh;
  private readonly reticleInner: THREE.Mesh;

  // Đường dự đoán quỹ đạo 80 bước (Predicted Orbit Preview)
  private readonly predictedLine: THREE.Line;
  private readonly predictedPositions = new Float32Array(MAX_PREDICT_POINTS * 3);
  private readonly predictedColors = new Float32Array(MAX_PREDICT_POINTS * 3);
  private readonly collisionMarker: THREE.Mesh;

  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpVec2 = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpColor = new THREE.Color();

  constructor(container: HTMLElement, callbacks: SceneCallbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#030304');

    for (let i = 0; i < MAX_SHADER_STARS; i++) {
      this.starLightPositions.push(new THREE.Vector3());
      this.starLightColors.push(new THREE.Color('#ffffff'));
      this.starLightRadii.push(2.2);
    }
    for (let i = 0; i < MAX_ECLIPSE_OCCLUDERS; i++) {
      this.occluderSlots.push(new THREE.Vector4(0, 0, 0, 0));
    }

    const width = Math.max(2, container.clientWidth || window.innerWidth || 800);
    const height = Math.max(2, container.clientHeight || window.innerHeight || 600);
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    this.lastPixelRatio = pixelRatio;
    this.lastViewportW = width;
    this.lastViewportH = height;

    this.camera = new THREE.PerspectiveCamera(52, width / height, 0.1, 2600);
    this.camera.position.set(0, 38, 62);
    this.applyViewLift();

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.domElement.style.cursor = 'grab';
    container.appendChild(this.renderer.domElement);

    // Kiểm tra chính xác extension HalfFloat color-renderable + clamp samples theo GPU thực tế
    const gl = this.renderer.getContext();
    const isWebGL2 = this.renderer.capabilities.isWebGL2;
    const supportsHalfFloat = isWebGL2
      ? Boolean(
          gl.getExtension('EXT_color_buffer_float') ||
            gl.getExtension('EXT_color_buffer_half_float')
        )
      : Boolean(gl.getExtension('EXT_color_buffer_half_float'));
    this.supportsHalfFloat = supportsHalfFloat;
    this.maxHardwareSamples = isWebGL2 ? Math.min(4, this.renderer.capabilities.maxSamples || 0) : 0;

    this.composerRenderTarget = new THREE.WebGLRenderTarget(
      Math.max(2, Math.floor(width * pixelRatio)),
      Math.max(2, Math.floor(height * pixelRatio)),
      {
        type: supportsHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
        samples: Math.min(2, this.maxHardwareSamples)
      }
    );
    this.composer = new EffectComposer(this.renderer, this.composerRenderTarget);
    // renderTarget2 chỉ dùng để blit quad post-processing -> tắt MSAA giảm 50% VRAM!
    this.composer.renderTarget2.samples = 0;
    this.composer.setPixelRatio(pixelRatio);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // Chạy Bloom ở độ phân giải CSS 0.5x (Balanced) để đồng nhất quầng sáng mọi DPR & tiết kiệm ~75% fillrate
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(2, Math.floor(width * 0.5)), Math.max(2, Math.floor(height * 0.5))),
      0.48,
      0.52,
      0.94
    );
    this.composer.addPass(this.bloomPass);
    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 680;
    // Hủy fly-to animation ngay khi người dùng chủ động xoay/kéo chuột
    this.controls.addEventListener('start', () => {
      if (this.cameraFly) {
        this.cameraFly = null;
        this.controls.enableDamping = true;
      }
    });

    this.glowTexture = createRadialGlowTexture();
    this.galaxyMaterial = createGalaxyPointsMaterial(pixelRatio);

    this.setupLighting();
    this.setupNebulaBackdrop();
    this.setupStarfield();

    // Khởi tạo manager quản lý toàn bộ lớp hiển thị khoa học 3D & môi trường
    this.overlays = new ScientificOverlaysManager(this.scene, this.unitSphereMedGeo);

    // GPU Ring-Buffer Volumetric Debris (0 GC allocation khi nổ va chạm / Supernova / TDE)
    const debrisGeo = new THREE.BufferGeometry();
    debrisGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(MAX_DEBRIS_PARTICLES * 3), 3)
    );
    const attrOrigin = new THREE.BufferAttribute(this.debrisOrigins, 3);
    const attrVel = new THREE.BufferAttribute(this.debrisVelocities, 3);
    const attrBirth = new THREE.BufferAttribute(this.debrisBirths, 1);
    const attrLife = new THREE.BufferAttribute(this.debrisLives, 1);
    const attrColor = new THREE.BufferAttribute(this.debrisColors, 3);
    const attrSize = new THREE.BufferAttribute(this.debrisSizes, 1);
    attrOrigin.setUsage(THREE.DynamicDrawUsage);
    attrVel.setUsage(THREE.DynamicDrawUsage);
    attrBirth.setUsage(THREE.DynamicDrawUsage);
    attrLife.setUsage(THREE.DynamicDrawUsage);
    attrColor.setUsage(THREE.DynamicDrawUsage);
    attrSize.setUsage(THREE.DynamicDrawUsage);
    debrisGeo.setAttribute('aOrigin', attrOrigin);
    debrisGeo.setAttribute('aVelocity', attrVel);
    debrisGeo.setAttribute('aBirthTime', attrBirth);
    debrisGeo.setAttribute('aLifeTime', attrLife);
    debrisGeo.setAttribute('aColor', attrColor);
    debrisGeo.setAttribute('aSize', attrSize);

    this.debrisMaterial = createVolumetricDebrisMaterial(pixelRatio);
    this.debrisPoints = new THREE.Points(debrisGeo, this.debrisMaterial);
    this.debrisPoints.frustumCulled = false;
    this.scene.add(this.debrisPoints);

    // Pool 6 vỏ sóng xung kích giãn nở (Shockwave Shells)
    for (let i = 0; i < MAX_SHOCKWAVE_SLOTS; i++) {
      const mat = createShockwaveShellMaterial();
      const mesh = new THREE.Mesh(this.shockwaveUnitGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.shockwaves.push({
        mesh,
        material: mat,
        active: false,
        life: 0,
        maxLife: 1,
        startScale: 1,
        endScale: 10
      });
    }

    // Vòng khóa mục tiêu 3D hướng mặt camera (Screen-aligned Selection Reticle — không bị dẹt khi nhìn ngang)
    this.selectionReticle = new THREE.Group();
    this.reticleOuter = new THREE.Mesh(
      new THREE.RingGeometry(1.38, 1.52, 48),
      new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
        depthWrite: false
      })
    );
    this.reticleInner = new THREE.Mesh(
      new THREE.RingGeometry(1.14, 1.22, 32),
      new THREE.MeshBasicMaterial({
        color: '#facc15',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.78,
        depthWrite: false
      })
    );
    this.selectionReticle.add(this.reticleOuter, this.reticleInner);
    this.selectionReticle.visible = false;
    this.scene.add(this.selectionReticle);

    // Công cụ preview khi kéo thả phóng thiên thể + đường dự đoán quỹ đạo 80 bước
    this.previewSphere = new THREE.Mesh(
      this.unitSphereMedGeo,
      new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        wireframe: true,
        transparent: true,
        opacity: 0.85
      })
    );

    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, 0)
    ]);
    this.previewLine = new THREE.Line(
      lineGeo,
      new THREE.LineBasicMaterial({ color: '#facc15' })
    );
    this.previewLine.frustumCulled = false;

    const predGeo = new THREE.BufferGeometry();
    const predPosAttr = new THREE.BufferAttribute(this.predictedPositions, 3);
    predPosAttr.setUsage(THREE.DynamicDrawUsage);
    const predColAttr = new THREE.BufferAttribute(this.predictedColors, 3);
    predColAttr.setUsage(THREE.DynamicDrawUsage);
    predGeo.setAttribute('position', predPosAttr);
    predGeo.setAttribute('color', predColAttr);
    predGeo.setDrawRange(0, 0);

    this.predictedLine = new THREE.Line(
      predGeo,
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    this.predictedLine.frustumCulled = false;

    this.collisionMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.45, 32),
      new THREE.MeshBasicMaterial({
        color: '#fb7185',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
        depthWrite: false
      })
    );
    this.collisionMarker.rotation.x = -Math.PI / 2;
    this.collisionMarker.visible = false;

    this.previewGroup.add(
      this.previewSphere,
      this.previewLine,
      this.predictedLine,
      this.collisionMarker
    );
    this.previewGroup.visible = false;
    this.scene.add(this.previewGroup);

    this.bindEvents();
  }

  private setupLighting(): void {
    const ambient = new THREE.AmbientLight('#94a3b8', 0.42);
    const hemi = new THREE.HemisphereLight('#cbd5e1', '#0f172a', 0.35);
    this.scene.add(ambient, hemi);
  }

  private setupNebulaBackdrop(): void {
    const geo = new THREE.SphereGeometry(1200, 32, 24);
    this.nebulaMaterial = createNebulaBackdropMaterial();
    this.nebulaMesh = new THREE.Mesh(geo, this.nebulaMaterial);
    this.nebulaMesh.renderOrder = 1000;
    this.nebulaMesh.frustumCulled = false;
    this.scene.add(this.nebulaMesh);
    // Bake tinh vân 1 lần ra CubeMap 512px -> tiết kiệm ~30 triệu phép snoise/frame ở màn 4K!
    this.bakeNebulaCubeMap();
  }

  private bakeNebulaCubeMap(): void {
    // Chỉ bake ra HalfFloat CubeMap để giữ chính xác Linear-sRGB nền tối (tránh lượng tử hóa 8-bit làm đen bệt)
    if (!this.nebulaMaterial || !this.supportsHalfFloat || this.renderer.getContext().isContextLost()) {
      this.nebulaBaked = false;
      if (this.nebulaMesh) this.nebulaMesh.visible = true;
      return;
    }
    try {
      if (!this.nebulaCubeRT) {
        this.nebulaCubeRT = new THREE.WebGLCubeRenderTarget(512, {
          type: THREE.HalfFloatType,
          generateMipmaps: false,
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter
        });
      }
      const bakeScene = new THREE.Scene();
      const bakeGeo = new THREE.SphereGeometry(80, 32, 24);
      const bakeMesh = new THREE.Mesh(bakeGeo, this.nebulaMaterial);
      bakeScene.add(bakeMesh);
      const cubeCam = new THREE.CubeCamera(0.5, 200, this.nebulaCubeRT);
      cubeCam.update(this.renderer, bakeScene);
      bakeGeo.dispose();

      this.scene.background = this.nebulaCubeRT.texture;
      this.nebulaBaked = true;
      if (this.nebulaMesh) this.nebulaMesh.visible = false;
    } catch {
      this.nebulaBaked = false;
      if (this.nebulaMesh) this.nebulaMesh.visible = true;
    }
  }

  /**
   * Trời sao: phần lớn rất mờ, chỉ vài chục ngôi thật sáng, và dày lên dọc theo dải Ngân Hà.
   * Vị trí cố định theo hạt giống nên mỗi lần mở vẫn là đúng bầu trời ấy.
   */
  private setupStarfield(): void {
    const count = 9000;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    let seed = 20151;
    const rand = (): number => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const tints = ['#ffffff', '#fff4e4', '#ffe2c0', '#ffcfa3', '#dfe8ff', '#c4d5ff'].map(
      (h) => new THREE.Color(h)
    );
    // Trục của dải Ngân Hà, khớp với createNebulaBackdropMaterial
    const pole = new THREE.Vector3(0.34, 0.88, 0).normalize();
    const e1 = new THREE.Vector3(0, 0, 1);
    const e2 = new THREE.Vector3().crossVectors(pole, e1);
    const v = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      if (i % 5 < 2) {
        const a = rand() * Math.PI * 2;
        const h = (rand() + rand() + rand() - 1.5) * 0.36;
        v.copy(e1).multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a)).addScaledVector(pole, h);
      } else {
        const z = rand() * 2 - 1;
        const a = rand() * Math.PI * 2;
        const q = Math.sqrt(1 - z * z);
        v.set(q * Math.cos(a), z, q * Math.sin(a));
      }
      v.normalize().multiplyScalar(1100);
      positions.set([v.x, v.y, v.z], i * 3);
      const bright = Math.pow(rand(), 22);
      const c = tints[Math.floor(rand() * tints.length)];
      const k = 0.07 + 0.2 * Math.pow(rand(), 2) + bright * 1.2;
      colors.set([c.r * k, c.g * k, c.b * k], i * 3);
      sizes[i] = 1.4 + rand() * 0.5 + bright * 3.2;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    const material = createStarfieldMaterial(this.renderer.getPixelRatio());
    this.starfieldPoints = new THREE.Points(geometry, material);
    this.starfieldPoints.frustumCulled = false;
    this.scene.add(this.starfieldPoints);
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.container);
    }
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.handlePointerDown);
    dom.addEventListener('pointermove', this.handlePointerMove);
    dom.addEventListener('pointerup', this.handlePointerUp);
    dom.addEventListener('webglcontextlost', this.handleContextLost);
    dom.addEventListener('webglcontextrestored', this.handleContextRestored);
    window.addEventListener('pointercancel', this.handlePointerCancel);
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.callbacks.onContextLost?.(true);
  };

  private handleContextRestored = (): void => {
    this.callbacks.onContextLost?.(false);
    // Reset toàn bộ cache viewport/trails/texture để khôi phục trọn vẹn sau WebGL context restore
    this.lastViewportW = 0;
    this.lastViewportH = 0;
    this.overlays.resetOctreeCache();
    this.lastTrailElapsedTime = -Infinity;
    this.glowTexture.needsUpdate = true;
    this.nebulaBaked = false;
    for (const vis of this.visuals.values()) {
      vis.trailDirty = true;
    }
    this.handleResize();
    this.bakeNebulaCubeMap();
  };

  private getEffectivePixelRatio(): number {
    const rawDpr = window.devicePixelRatio || 1;
    const tierCap = this.qualityTier === 'eco' ? 1.0 : this.qualityTier === 'balanced' ? 1.5 : 2.0;
    return Math.max(0.7, Math.min(rawDpr, tierCap) * this.drsScale);
  }

  private getBloomResolutionScale(): number {
    if (this.qualityTier === 'eco') return 0.25;
    if (this.qualityTier === 'balanced') return 0.5;
    return 1.0;
  }

  public setQualityTier(tier: RenderQualityTier): void {
    if (this.qualityTier === tier) return;
    this.qualityTier = tier;
    this.drsScale = 1.0;
    this.drsLowFpsDuration = 0;
    this.drsHighFpsDuration = 0;

    const targetSamples =
      tier === 'eco'
        ? 0
        : tier === 'balanced'
          ? Math.min(2, this.maxHardwareSamples)
          : this.maxHardwareSamples;
    this.composerRenderTarget.samples = targetSamples;
    this.composer.renderTarget1.samples = targetSamples;
    this.composer.renderTarget2.samples = 0;
    // Ép WebGL2 tái tạo renderbuffer MSAA thật kể cả trên màn hình DPR=1
    this.composer.renderTarget1.dispose();
    this.bloomPass.enabled = tier !== 'eco';
    this.overlays.syncQualityTier(tier);

    // Ép cập nhật lại pixelRatio và kích thước BloomPass sạch sẽ
    this.lastViewportW = 0;
    this.handleResize();
  }

  public getQualityTier(): RenderQualityTier {
    return this.qualityTier;
  }

  public getRenderTelemetry(): RenderTelemetry {
    const fps = this.emaFrameMs > 0.5 ? Math.round(1000 / this.emaFrameMs) : 60;
    return {
      fps: Math.max(1, Math.min(240, fps)),
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      resolutionScale: Math.round(this.drsScale * 100) / 100,
      qualityTier: this.qualityTier
    };
  }

  private handleResize = (): void => {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    // Chặn width/height = 0 tránh 1/0 = Infinity -> NaN blackout trong UnrealBloomPass!
    if (width < 2 || height < 2) return;
    const pixelRatio = this.getEffectivePixelRatio();
    const dprChanged = Math.abs(pixelRatio - this.lastPixelRatio) > 0.005;
    const sizeChanged = width !== this.lastViewportW || height !== this.lastViewportH;
    if (!sizeChanged && !dprChanged) {
      return;
    }
    this.lastViewportW = width;
    this.lastViewportH = height;

    this.camera.aspect = width / height;
    this.applyViewLift();
    if (dprChanged) {
      this.lastPixelRatio = pixelRatio;
      this.renderer.setPixelRatio(pixelRatio);
      this.galaxyMaterial.uniforms.uPixelRatio.value = pixelRatio;
      this.debrisMaterial.uniforms.uPixelRatio.value = pixelRatio;
    }
    this.renderer.setSize(width, height);
    if (dprChanged) {
      // composer.setPixelRatio() tự động gọi composer.setSize() -> không gọi thừa lần 2!
      this.composer.setPixelRatio(pixelRatio);
    } else {
      this.composer.setSize(width, height);
    }
    // Giữ UnrealBloomPass ở CSS pixel (0.5x/1.0x) để bán kính quầng Bloom đồng nhất mọi DPR và giảm 75% fillrate
    const bloomScale = this.getBloomResolutionScale();
    this.bloomPass.setSize(
      Math.max(2, Math.floor(width * bloomScale)),
      Math.max(2, Math.floor(height * bloomScale))
    );
  };

  /** Chữ nằm ở phần dưới màn hình, nên nâng tâm cảnh lên một đoạn cho khỏi bị che. */
  private applyViewLift(): void {
    const w = this.lastViewportW;
    const h = this.lastViewportH;
    const lift = w <= 820 && h > w ? 0.19 : h > 560 ? 0.055 : 0;
    this.camera.setViewOffset(w, h, 0, h * lift, w, h);
  }

  private pointerToOrbitalPlane(event: PointerEvent): THREE.Vector3 | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return null;
    const ndc = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const target = new THREE.Vector3();
    const hit = this.raycaster.ray.intersectPlane(this.spawnPlane, target);
    if (!hit) return null;
    // Clamp bán kính spawn tránh điểm giao ở vô cực khi nhìn sát đường chân trời
    const dist = Math.hypot(hit.x, hit.z);
    if (dist > MAX_SPAWN_RADIUS) {
      const k = MAX_SPAWN_RADIUS / dist;
      hit.x *= k;
      hit.z *= k;
    }
    return hit;
  }

  private buildDragResult(start: THREE.Vector3, current: THREE.Vector3): SpawnDragResult {
    const dragVec = current.clone().sub(start);
    const velocityScale = 0.28;
    let vx = -dragVec.x * velocityScale;
    let vz = -dragVec.z * velocityScale;
    const spd = Math.hypot(vx, vz);
    if (spd > MAX_LAUNCH_SPEED) {
      const k = MAX_LAUNCH_SPEED / spd;
      vx *= k;
      vz *= k;
    }
    return {
      position: { x: start.x, y: 0, z: start.z },
      velocity: { x: vx, y: 0, z: vz }
    };
  }

  private handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    this.activePointers.add(event.pointerId);

    // Chạm >=2 ngón (pinch-to-zoom) lập tức hủy tap-pick để tránh chọn nhầm thiên thể trên mobile!
    if (this.activePointers.size > 1) {
      this.pointerDownInfo = null;
      return;
    }

    if (!this.spawnMode) {
      this.pointerDownInfo = {
        x: event.clientX,
        y: event.clientY,
        pointerId: event.pointerId
      };
      return;
    }

    if (this.activePointerId !== null) return;
    const hit = this.pointerToOrbitalPlane(event);
    if (!hit) return;
    this.activePointerId = event.pointerId;
    try {
      this.renderer.domElement.setPointerCapture(event.pointerId);
    } catch {
      // ignore
    }
    this.dragStartWorld = hit.clone();
    this.previewSphere.position.copy(hit);
    this.updatePreviewLine(hit, hit);
    this.previewGroup.visible = true;
    this.controls.enabled = false;
    this.callbacks.onSpawnDragUpdate?.(this.buildDragResult(hit, hit));
  };

  private handlePointerMove = (event: PointerEvent): void => {
    if (!this.spawnMode || !this.dragStartWorld || event.pointerId !== this.activePointerId) return;
    const current = this.pointerToOrbitalPlane(event);
    if (!current) return;
    this.updatePreviewLine(this.dragStartWorld, current);
    this.callbacks.onSpawnDragUpdate?.(this.buildDragResult(this.dragStartWorld, current));
  };

  private releaseActivePointer(pointerId: number): void {
    try {
      if (this.renderer.domElement.hasPointerCapture(pointerId)) {
        this.renderer.domElement.releasePointerCapture(pointerId);
      }
    } catch {
      // ignore
    }
    this.activePointerId = null;
  }

  private pickBodyAtEvent(event: PointerEvent): string | null {
    const snap = this.lastSnapshotRef;
    if (!snap || snap.count === 0) return null;

    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return null;
    const ndc = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const ray = this.raycaster.ray;

    let bestDirectId: string | null = null;
    let bestDirectDist = Infinity;
    let bestConeId: string | null = null;
    let bestConeAngle = Infinity;

    const bodyPos = this.tmpVec;
    const toBody = this.tmpVec2;

    for (let i = 0; i < snap.count; i++) {
      const i3 = i * 3;
      bodyPos.set(snap.positions[i3], snap.positions[i3 + 1], snap.positions[i3 + 2]);
      toBody.subVectors(bodyPos, ray.origin);
      const forwardDist = toBody.dot(ray.direction);
      // Loại bỏ hoàn toàn vật thể nằm sau lưng camera!
      if (forwardDist <= 0.05) continue;

      const camDist = toBody.length();
      const radius = snap.radii[i];
      const distToRay = ray.distanceToPoint(bodyPos);

      // Ưu tiên 1: trúng trực tiếp vào thân thiên thể gần camera nhất
      if (distToRay <= radius * 1.08 && camDist < bestDirectDist) {
        bestDirectDist = camDist;
        bestDirectId = snap.meta[i]?.id ?? null;
      }

      // Ưu tiên 2: chọn thiên thể có góc lệch nhỏ nhất trong vùng chạm mở rộng
      const hitRadius = Math.max(radius * 1.45, camDist * 0.025);
      if (distToRay <= hitRadius) {
        const angularError = distToRay / Math.max(camDist, 0.1);
        if (angularError < bestConeAngle) {
          bestConeAngle = angularError;
          bestConeId = snap.meta[i]?.id ?? null;
        }
      }
    }

    return bestDirectId ?? bestConeId;
  }

  private handlePointerUp = (event: PointerEvent): void => {
    this.activePointers.delete(event.pointerId);
    if (!this.spawnMode) {
      if (
        this.pointerDownInfo &&
        event.button === 0 &&
        event.pointerId === this.pointerDownInfo.pointerId &&
        this.activePointers.size === 0
      ) {
        const moveDist = Math.hypot(
          event.clientX - this.pointerDownInfo.x,
          event.clientY - this.pointerDownInfo.y
        );
        this.pointerDownInfo = null;
        if (moveDist < 6) {
          const picked = this.pickBodyAtEvent(event);
          this.setSelectedBody(picked);
          this.callbacks.onBodySelect?.(picked);
        }
      }
      return;
    }

    if (!this.dragStartWorld || event.pointerId !== this.activePointerId) return;
    const end = this.pointerToOrbitalPlane(event) ?? this.dragStartWorld.clone();
    const result = this.buildDragResult(this.dragStartWorld, end);
    this.releaseActivePointer(event.pointerId);
    this.dragStartWorld = null;
    this.previewGroup.visible = false;
    this.collisionMarker.visible = false;
    this.controls.enabled = true;
    this.callbacks.onSpawnDragUpdate?.(null);
    this.callbacks.onSpawnComplete?.(result);
  };

  private handlePointerCancel = (event: PointerEvent): void => {
    this.activePointers.delete(event.pointerId);
    if (this.pointerDownInfo && event.pointerId === this.pointerDownInfo.pointerId) {
      this.pointerDownInfo = null;
    }
    if (this.activePointerId === null || event.pointerId !== this.activePointerId) return;
    this.releaseActivePointer(event.pointerId);
    this.dragStartWorld = null;
    this.previewGroup.visible = false;
    this.collisionMarker.visible = false;
    this.controls.enabled = true;
    this.callbacks.onSpawnDragUpdate?.(null);
  };

  private updatePreviewLine(start: THREE.Vector3, end: THREE.Vector3): void {
    const dir = start.clone().sub(end);
    const maxLen = MAX_LAUNCH_SPEED / 0.28;
    if (dir.length() > maxLen) {
      dir.setLength(maxLen);
    }
    const launchTip = start.clone().add(dir);
    const attr = this.previewLine.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.setXYZ(0, start.x, start.y, start.z);
    attr.setXYZ(1, launchTip.x, launchTip.y, launchTip.z);
    attr.needsUpdate = true;
  }

  public setPredictedOrbit(
    orbit: PredictedOrbit | null,
    previewRadius = 0.85,
    previewColor = '#38bdf8'
  ): void {
    this.previewSphere.scale.setScalar(Math.max(0.25, previewRadius));
    (this.previewSphere.material as THREE.MeshBasicMaterial).color.set(previewColor);

    if (!orbit || orbit.points.length < 2) {
      this.predictedLine.geometry.setDrawRange(0, 0);
      this.collisionMarker.visible = false;
      return;
    }

    const count = Math.min(orbit.points.length, MAX_PREDICT_POINTS);
    const baseHex =
      orbit.classification === 'collision'
        ? '#fb7185'
        : orbit.classification === 'escape'
          ? '#fbbf24'
          : '#38bdf8';
    const baseCol = new THREE.Color(baseHex);

    for (let i = 0; i < count; i++) {
      const pt = orbit.points[i];
      const fade = 1 - (i / Math.max(count - 1, 1)) * 0.82;
      const i3 = i * 3;
      this.predictedPositions[i3] = pt.x;
      this.predictedPositions[i3 + 1] = pt.y;
      this.predictedPositions[i3 + 2] = pt.z;

      this.predictedColors[i3] = baseCol.r * fade;
      this.predictedColors[i3 + 1] = baseCol.g * fade;
      this.predictedColors[i3 + 2] = baseCol.b * fade;
    }

    const posAttr = this.predictedLine.geometry.getAttribute('position') as THREE.BufferAttribute;
    const colAttr = this.predictedLine.geometry.getAttribute('color') as THREE.BufferAttribute;
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    this.predictedLine.geometry.setDrawRange(0, count);

    if (orbit.willCollide && orbit.collisionPoint) {
      this.collisionMarker.position.set(
        orbit.collisionPoint.x,
        orbit.collisionPoint.y + 0.08,
        orbit.collisionPoint.z
      );
      this.collisionMarker.visible = true;
    } else {
      this.collisionMarker.visible = false;
    }
  }

  public setShowTrails(show: boolean): void {
    this.showTrails = show;
    if (!show) {
      for (const v of this.visuals.values()) {
        v.trailLine.visible = false;
      }
    } else {
      this.lastTrailElapsedTime = -Infinity;
    }
  }

  public setCustomShadersEnabled(enabled: boolean): void {
    if (this.customShadersEnabled === enabled) return;
    this.customShadersEnabled = enabled;
    for (const [id, vis] of this.visuals.entries()) {
      disposeBodyVisual(this.scene, vis);
      this.visuals.delete(id);
    }
  }

  public setGravityWellEnabled(enabled: boolean): void {
    this.overlays.setGravityWellEnabled(enabled, this.spawnMode);
  }

  public setGravityConstant(G: number): void {
    this.overlays.setGravityConstant(G);
  }

  public setSimulationPaused(paused: boolean): void {
    this.simulationPaused = paused;
  }

  public setShowOctree(show: boolean): void {
    this.overlays.setShowOctree(show);
  }

  public setShowHabitableZone(show: boolean): void {
    this.overlays.setShowHabitableZone(show);
  }

  public setShowVectors(show: boolean): void {
    this.overlays.setShowVectors(show);
  }

  public setShowSynodicOverlay(show: boolean): void {
    this.overlays.setShowSynodicOverlay(show);
  }

  public setCoRotatingFrame(enabled: boolean): void {
    this.coRotatingFrame = enabled;
    if (this.lastSnapshotRef) {
      this.lastSynodicElapsedTime = this.lastSnapshotRef.elapsedTime;
    }
  }

  public getCurrentSynodicSystem(): SynodicSystemProfile | null {
    return this.overlays.getCurrentSynodicSystem();
  }

  public setShowAsteroidBelt(show: boolean, innerR?: number, outerR?: number): void {
    this.overlays.setShowAsteroidBelt(show, innerR, outerR);
  }

  public setManeuverPreview(orbit: PredictedOrbit | null): void {
    this.overlays.setManeuverPreview(orbit);
  }

  public setOrbitalElements(elements: OrbitalElements | null): void {
    this.overlays.setOrbitalElements(elements);
  }

  public getCurrentHabitableZone(): HabitableZoneProfile | null {
    return this.overlays.getCurrentHabitableZone();
  }

  public setSelectedBody(id: string | null): void {
    this.selectedBodyId = id;
    if (!id) {
      this.selectionReticle.visible = false;
      this.setOrbitalElements(null);
    }
  }

  public setAutoRotate(enabled: boolean): void {
    this.controls.autoRotate = enabled;
    this.controls.autoRotateSpeed = 0.72;
  }

  /**
   * Chụp ảnh khung hình 3D sạch điện ảnh (tạm ẩn reticle, preview, octree & maneuver line trong đúng 1 lượt render).
   */
  public captureSnapshotDataUrl(): string | null {
    if (this.renderer.getContext().isContextLost()) return null;
    const prevReticle = this.selectionReticle.visible;
    const prevPreview = this.previewGroup.visible;
    const prevGuides = this.overlays.captureGuideVisibility();
    this.selectionReticle.visible = false;
    this.previewGroup.visible = false;
    this.overlays.setGuidesHiddenForSnapshot(true);

    this.composer.render();
    const url = this.renderer.domElement.toDataURL('image/png');

    this.selectionReticle.visible = prevReticle;
    this.previewGroup.visible = prevPreview;
    this.overlays.setGuidesHiddenForSnapshot(false, prevGuides);
    return url;
  }

  public getCanvasElement(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  public getCameraState(): { position: Vec3; target: Vec3 } {
    return {
      position: {
        x: this.camera.position.x - this.lastShakeOffset.x,
        y: this.camera.position.y - this.lastShakeOffset.y,
        z: this.camera.position.z - this.lastShakeOffset.z
      },
      target: {
        x: this.controls.target.x,
        y: this.controls.target.y,
        z: this.controls.target.z
      }
    };
  }

  public getCameraPosition(): Vec3 {
    return {
      x: this.camera.position.x - this.lastShakeOffset.x,
      y: this.camera.position.y - this.lastShakeOffset.y,
      z: this.camera.position.z - this.lastShakeOffset.z
    };
  }

  public setSpawnMode(enabled: boolean): void {
    this.spawnMode = enabled;
    this.renderer.domElement.style.cursor = enabled ? 'crosshair' : 'grab';
    this.overlays.syncGravityWellForSpawnMode(enabled);
    if (!enabled) {
      if (this.activePointerId !== null) this.releaseActivePointer(this.activePointerId);
      this.dragStartWorld = null;
      this.previewGroup.visible = false;
      this.collisionMarker.visible = false;
      this.controls.enabled = true;
      this.callbacks.onSpawnDragUpdate?.(null);
    }
  }

  public setFollowBody(id: string | null): void {
    if (this.followBodyId !== id) {
      this.followBodyId = id;
      this.lastFollowPos = null;
      if (id) {
        this.flyToBody(id);
      } else {
        this.controls.minDistance = 4;
      }
    }
  }

  /**
   * Bay camera mượt (easeOutCubic) tới khung hình điện ảnh tối ưu quanh 1 thiên thể.
   */
  public flyToBody(id: string): void {
    const snap = this.lastSnapshotRef;
    if (!snap) {
      // Nếu gọi trước snapshot đầu tiên, xếp hàng để bay ngay khi snapshot đầu đến
      this.pendingFlyToId = id;
      return;
    }
    this.pendingFlyToId = null;
    let idx = -1;
    for (let i = 0; i < snap.count; i++) {
      if (snap.meta[i]?.id === id) {
        idx = i;
        break;
      }
    }
    if (idx === -1) return;

    // Loại bỏ offset rung cũ trước khi clone điểm xuất phát
    if (this.lastShakeOffset.lengthSq() > 0) {
      this.camera.position.sub(this.lastShakeOffset);
      this.lastShakeOffset.set(0, 0, 0);
    }

    const i3 = idx * 3;
    const targetPos = new THREE.Vector3(
      snap.positions[i3],
      snap.positions[i3 + 1],
      snap.positions[i3 + 2]
    );
    const r = snap.radii[idx];
    const isBH = (snap.flags[idx] & BODY_FLAG_BLACKHOLE) !== 0;
    const isBigPlanet = r >= 1.35 || snap.masses[idx] >= 8;
    const idealDist = isBH
      ? Math.max(22, r * 9.5)
      : isBigPlanet
        ? Math.max(12, r * 7.8)
        : Math.max(7.5, r * 6.5);

    this.controls.minDistance = Math.max(1.4, r * (isBH ? 3.2 : 2.1));

    const viewDir = this.camera.position.clone().sub(this.controls.target);
    if (viewDir.lengthSq() < 1e-4) {
      viewDir.set(0, 0.5, 1);
    }
    viewDir.normalize();
    const endPos = targetPos.clone().addScaledVector(viewDir, idealDist);
    if (Math.abs(endPos.y - targetPos.y) < idealDist * 0.22) {
      endPos.y = targetPos.y + idealDist * 0.34;
    }

    // Tạm tắt damping khi đang bay để quán tính cũ không kéo ngược animation
    this.controls.enableDamping = false;
    this.cameraFly = {
      startPos: this.camera.position.clone(),
      endPos,
      startTarget: this.controls.target.clone(),
      endTarget: targetPos,
      elapsed: 0,
      duration: 0.65
    };
  }

  public setCameraView(position: Vec3, target: Vec3 = { x: 0, y: 0, z: 0 }): void {
    this.followBodyId = null;
    this.pendingFlyToId = null;
    this.lastFollowPos = null;
    this.cameraFly = null;
    this.cameraShakeIntensity = 0;
    this.lastShakeOffset.set(0, 0, 0);
    this.controls.enableDamping = true;
    this.controls.minDistance = 4;
    this.camera.position.set(position.x, position.y, position.z);
    this.controls.target.set(target.x, target.y, target.z);
    this.controls.update();
  }

  /**
   * Bay về đúng góc nhìn hiện tại từ một chỗ khác: gần hơn (scale < 1) hoặc xa hơn (scale > 1),
   * lệch một góc quanh trục đứng. Người xem chạm vào là dừng ngay.
   */
  public glideIn(scale: number, angle: number, duration: number): void {
    const endPos = this.camera.position.clone();
    const target = this.controls.target.clone();
    const off = endPos.clone().sub(target).multiplyScalar(scale);
    off.applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
    this.camera.position.copy(target).add(off);
    this.controls.enableDamping = false;
    this.controls.update();
    this.cameraFly = {
      startPos: this.camera.position.clone(),
      endPos,
      startTarget: target.clone(),
      endTarget: target,
      elapsed: 0,
      duration
    };
  }

  public resetCamera(): void {
    this.setCameraView({ x: 0, y: 38, z: 62 }, { x: 0, y: 0, z: 0 });
  }

  public projectWorldToStereoPan(pos: Vec3): number {
    // Dùng tích vô hướng hướng nguồn âm với trục phải camera (không đảo dấu trái/phải khi nguồn âm ở sau lưng camera!)
    this.tmpVec.set(pos.x, pos.y, pos.z).sub(this.camera.position);
    const dist = this.tmpVec.length();
    if (dist < 1e-4) return 0;
    this.tmpVec.divideScalar(dist);
    // Cột 0 của camera.matrixWorld chính là vector đơn vị trục phải (cameraRight)
    this.tmpVec2.setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();
    const pan = this.tmpVec.dot(this.tmpVec2);
    if (!Number.isFinite(pan)) return 0;
    return Math.max(-0.92, Math.min(0.92, pan));
  }

  /**
   * Dọn sạch mọi hiệu ứng va chạm/sóng xung kích/rung camera khi đổi Preset.
   */
  public clearTransientEffects(): void {
    this.debrisLives.fill(0);
    const lifeAttr = this.debrisPoints.geometry.getAttribute('aLifeTime') as THREE.BufferAttribute;
    // Xóa updateRanges cũ của spawnCollisionBurst để đảm bảo xóa sạch đủ 2.048 hạt trên GPU
    lifeAttr.clearUpdateRanges();
    lifeAttr.needsUpdate = true;
    for (const slot of this.shockwaves) {
      slot.active = false;
      slot.mesh.visible = false;
    }
    this.cameraShakeIntensity = 0;
    this.lastShakeOffset.set(0, 0, 0);
    this.overlays.resetOctreeCache();
    this.lastTrailElapsedTime = -Infinity;
    this.setOrbitalElements(null);
    this.setManeuverPreview(null);
  }

  /**
   * Phát hiệu ứng Volumetric Debris + Shockwave Shell + Camera Shake theo từng loại sự kiện vũ trụ (0 GC!).
   */
  public spawnCollisionBurst(event: CollisionEvent): void {
    const kind = event.kind ?? 'collision';
    const energyScale = Math.min(3.5, Math.max(0.6, Math.log10(1 + Math.max(0, event.impactEnergy)) * 0.72));

    let count = Math.round(56 * energyScale);
    let maxSpeed = 7.5 * energyScale;
    let lifeBase = 1.35;
    let sizeBase = 0.85;
    let shockEndScale = 6.5 * energyScale;
    let shockMaxLife = 0.95;
    let shakeWeight = 0.25 * energyScale;
    let shockColorHex = event.color || '#fb923c';

    if (kind === 'supernova') {
      count = 320;
      maxSpeed = 22.0;
      lifeBase = 2.6;
      sizeBase = 1.45;
      shockEndScale = 28.0;
      shockMaxLife = 1.85;
      shakeWeight = 1.45;
      shockColorHex = '#fff1cf';
    } else if (kind === 'collapse') {
      count = 200;
      maxSpeed = 14.0;
      lifeBase = 2.0;
      sizeBase = 1.2;
      shockEndScale = 22.0;
      shockMaxLife = 1.5;
      shakeWeight = 1.05;
      shockColorHex = '#d9d6e6';
    } else if (kind === 'merger') {
      count = 280;
      maxSpeed = 19.0;
      lifeBase = 2.4;
      sizeBase = 1.35;
      shockEndScale = 34.0;
      shockMaxLife = 2.1;
      shakeWeight = 1.55;
      shockColorHex = '#e8e4da';
    } else if (kind === 'tidal') {
      count = 160;
      maxSpeed = 11.5;
      lifeBase = 2.1;
      sizeBase = 1.05;
      shockEndScale = 14.0;
      shockMaxLife = 1.35;
      shakeWeight = 0.65;
      shockColorHex = '#f0d9b8';
    }

    const baseCol = this.tmpColor.set(shockColorHex);
    const altCol = this.tmpColorAlt.set(event.color || '#fb923c');
    const startCursor = this.debrisCursor;

    for (let i = 0; i < count; i++) {
      const slot = this.debrisCursor;
      this.debrisCursor = (this.debrisCursor + 1) % MAX_DEBRIS_PARTICLES;
      const s3 = slot * 3;

      this.debrisOrigins[s3] = event.position.x;
      this.debrisOrigins[s3 + 1] = event.position.y;
      this.debrisOrigins[s3 + 2] = event.position.z;

      const speed = maxSpeed * (0.22 + Math.random() * 0.78);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      // Với Supernova/TDE/Merger hơi dẹt theo mặt phẳng xích đạo tạo vẻ điện ảnh
      const yFlatten = kind === 'tidal' || kind === 'merger' ? 0.45 : 0.85;
      this.debrisVelocities[s3] = speed * Math.sin(phi) * Math.cos(theta);
      this.debrisVelocities[s3 + 1] = speed * Math.cos(phi) * yFlatten;
      this.debrisVelocities[s3 + 2] = speed * Math.sin(phi) * Math.sin(theta);

      this.debrisBirths[slot] = this.fxTime;
      this.debrisLives[slot] = lifeBase * (0.65 + Math.random() * 0.55);

      const useAlt = i % 3 === 0;
      const c = useAlt ? altCol : baseCol;
      this.debrisColors[s3] = c.r;
      this.debrisColors[s3 + 1] = c.g;
      this.debrisColors[s3 + 2] = c.b;
      this.debrisSizes[slot] = sizeBase * (0.55 + Math.random() * 0.9);
    }

    // Chỉ upload đúng đoạn ring-buffer mới ghi bằng addUpdateRange thay vì upload cả 98 KB!
    const geo = this.debrisPoints.geometry;
    const markAttrRange = (name: string, stride: number) => {
      const attr = geo.getAttribute(name) as THREE.BufferAttribute;
      attr.clearUpdateRanges();
      const firstCount = Math.min(count, MAX_DEBRIS_PARTICLES - startCursor);
      attr.addUpdateRange(startCursor * stride, firstCount * stride);
      if (firstCount < count) {
        attr.addUpdateRange(0, (count - firstCount) * stride);
      }
      attr.needsUpdate = true;
    };
    markAttrRange('aOrigin', 3);
    markAttrRange('aVelocity', 3);
    markAttrRange('aBirthTime', 1);
    markAttrRange('aLifeTime', 1);
    markAttrRange('aColor', 3);
    markAttrRange('aSize', 1);

    // Kích hoạt 1 Shockwave Shell từ pool (tái dùng slot cũ nhất nếu đã đầy)
    let chosenSlot = this.shockwaves.find((s) => !s.active);
    if (!chosenSlot) {
      chosenSlot = this.shockwaves.reduce((oldest, cur) =>
        cur.life / cur.maxLife > oldest.life / oldest.maxLife ? cur : oldest
      );
    }
    chosenSlot.active = true;
    chosenSlot.life = 0;
    chosenSlot.maxLife = shockMaxLife;
    chosenSlot.startScale = 0.6;
    chosenSlot.endScale = shockEndScale;
    chosenSlot.material.uniforms.uColor.value.set(shockColorHex);
    chosenSlot.material.uniforms.uProgress.value = 0;
    chosenSlot.mesh.position.set(event.position.x, event.position.y, event.position.z);
    chosenSlot.mesh.scale.setScalar(chosenSlot.startScale);
    chosenSlot.mesh.visible = true;

    // Damped Micro Camera Shake tỉ lệ nghịch với khoảng cách camera
    const camDist = this.camera.position.distanceTo(
      this.tmpVec.set(event.position.x, event.position.y, event.position.z)
    );
    const distAtten = Math.min(1.0, 48 / Math.max(camDist, 12));
    this.cameraShakeIntensity = Math.min(1.6, this.cameraShakeIntensity + shakeWeight * distAtten);
  }

  private ensureGalaxyPointsCapacity(needed: number): void {
    if (this.galaxyPoints && needed <= this.galaxyCapacity) return;
    const cap = Math.max(512, Math.ceil(needed * 1.25));

    if (this.galaxyPoints) {
      this.scene.remove(this.galaxyPoints);
      this.galaxyPoints.geometry.dispose();
    }

    this.galaxyCapacity = cap;
    this.galaxyPosBuffer = new Float32Array(cap * 3);
    this.galaxyColBuffer = new Float32Array(cap * 3);
    this.galaxySizeBuffer = new Float32Array(cap);

    const geometry = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(this.galaxyPosBuffer, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    const colAttr = new THREE.BufferAttribute(this.galaxyColBuffer, 3);
    colAttr.setUsage(THREE.DynamicDrawUsage);
    const sizeAttr = new THREE.BufferAttribute(this.galaxySizeBuffer, 1);
    sizeAttr.setUsage(THREE.DynamicDrawUsage);

    geometry.setAttribute('position', posAttr);
    geometry.setAttribute('aColor', colAttr);
    geometry.setAttribute('aSize', sizeAttr);
    geometry.setDrawRange(0, 0);

    this.galaxyPoints = new THREE.Points(geometry, this.galaxyMaterial);
    this.galaxyPoints.frustumCulled = false;
    this.scene.add(this.galaxyPoints);
  }

  public syncSnapshot(snapshot: EngineSnapshot, frameDelta: number): void {
    const safeDelta = Math.max(0, Math.min(frameDelta, 0.1));
    if (safeDelta > 0.0005) {
      this.emaFrameMs = this.emaFrameMs * 0.92 + safeDelta * 1000 * 0.08;
      // Dynamic Resolution Scaling nhẹ cho mức Balanced/Ultra khi FPS tụt dài dưới 38 FPS
      if (this.qualityTier !== 'eco') {
        if (this.emaFrameMs > 26.5) {
          this.drsLowFpsDuration += safeDelta;
          this.drsHighFpsDuration = 0;
          if (this.drsLowFpsDuration > 1.8 && this.drsScale > 0.78) {
            this.drsScale = 0.78;
            this.drsLowFpsDuration = 0;
            this.handleResize();
          }
        } else if (this.emaFrameMs < 18.5 && this.drsScale < 1.0) {
          this.drsHighFpsDuration += safeDelta;
          this.drsLowFpsDuration = 0;
          if (this.drsHighFpsDuration > 3.0) {
            this.drsScale = 1.0;
            this.drsHighFpsDuration = 0;
            this.handleResize();
          }
        }
      }
    }

    this.fxTime += safeDelta;
    if (!this.simulationPaused) {
      this.shaderTime += safeDelta;
    }
    this.lastSnapshotRef = snapshot;

    // Xử lý pending flyToBody nếu được gọi trước khi snapshot đầu tiên sẵn sàng
    if (this.pendingFlyToId) {
      const targetId = this.pendingFlyToId;
      this.pendingFlyToId = null;
      this.flyToBody(targetId);
    }

    if (this.nebulaMaterial && !this.nebulaBaked) {
      this.nebulaMaterial.uniforms.uTime.value = this.shaderTime;
    }
    this.debrisMaterial.uniforms.uTime.value = this.fxTime;

    this.overlays.updateOctreeWireframe(snapshot.octreeBounds);
    this.overlays.updateHabitableZone(snapshot, this.shaderTime);
    this.overlays.updatePhysicsVectors(snapshot);
    this.overlays.updateSynodicSystem(
      snapshot,
      this.selectedBodyId,
      this.coRotatingFrame,
      this.camera.position,
      this.fxTime
    );

    const n = snapshot.count;
    // Hysteresis tránh pop/recreate toàn bộ mesh liên tục ở ranh giới số lượng thiên thể
    if (!this.isSwarmModeActive && n > RICH_VISUAL_ENTER_SWARM) {
      this.isSwarmModeActive = true;
    } else if (this.isSwarmModeActive && n <= RICH_VISUAL_EXIT_SWARM) {
      this.isSwarmModeActive = false;
    }
    const swarmMode = this.isSwarmModeActive;

    this.overlays.updateCoronalLoops(
      snapshot,
      this.shaderTime,
      this.customShadersEnabled,
      this.isSwarmModeActive,
      this.qualityTier
    );
    this.overlays.updateAsteroidBelt(snapshot, this.shaderTime, this.isSwarmModeActive);

    // Chọn TOP 4 ngôi sao / hố đen nặng nhất làm nguồn sáng đa sao (tái sử dụng mảng 0-GC)
    const lightCandidates = this.reusableLightCands;
    lightCandidates.length = 0;
    for (let i = 0; i < n; i++) {
      const f = snapshot.flags[i];
      const isBH = (f & BODY_FLAG_BLACKHOLE) !== 0;
      const isStar = (f & BODY_FLAG_STAR) !== 0;
      if (isStar || isBH) {
        lightCandidates.push({ idx: i, mass: snapshot.masses[i], isBH });
      }
    }
    if (lightCandidates.length > MAX_SHADER_STARS) {
      lightCandidates.sort((a, b) => b.mass - a.mass);
    }
    const starCount = Math.min(lightCandidates.length, MAX_SHADER_STARS);
    for (let s = 0; s < starCount; s++) {
      const cand = lightCandidates[s];
      const i3 = cand.idx * 3;
      this.starLightPositions[s].set(
        snapshot.positions[i3],
        snapshot.positions[i3 + 1],
        snapshot.positions[i3 + 2]
      );
      this.starLightRadii[s] = snapshot.radii[cand.idx];
      if (cand.isBH) {
        this.starLightColors[s].set('#fb923c');
      } else {
        this.starLightColors[s].setRGB(
          snapshot.colorsRgb[i3],
          snapshot.colorsRgb[i3 + 1],
          snapshot.colorsRgb[i3 + 2],
          THREE.SRGBColorSpace
        );
      }
    }

    // Thu thập tối đa 8 thiên thể che khuất lớn nhất (hành tinh / vệ tinh) cho Soft Eclipse Shadows
    let occluderCount = 0;
    if (!swarmMode && this.customShadersEnabled) {
      const occCandidates = this.reusableOccCands;
      occCandidates.length = 0;
      for (let i = 0; i < n; i++) {
        const f = snapshot.flags[i];
        if ((f & BODY_FLAG_STAR) !== 0 || (f & BODY_FLAG_BLACKHOLE) !== 0) continue;
        if (snapshot.radii[i] >= 0.3) {
          occCandidates.push({ idx: i, radius: snapshot.radii[i] });
        }
      }
      if (occCandidates.length > MAX_ECLIPSE_OCCLUDERS) {
        occCandidates.sort((a, b) => b.radius - a.radius);
      }
      occluderCount = Math.min(occCandidates.length, MAX_ECLIPSE_OCCLUDERS);
      for (let k = 0; k < occluderCount; k++) {
        const idx = occCandidates[k].idx;
        const i3 = idx * 3;
        this.occluderSlots[k].set(
          snapshot.positions[i3],
          snapshot.positions[i3 + 1],
          snapshot.positions[i3 + 2],
          snapshot.radii[idx]
        );
      }
    }

    const activeRichIds = this.reusableActiveRichIds;
    activeRichIds.clear();
    let swarmPointCount = 0;

    if (swarmMode) {
      this.ensureGalaxyPointsCapacity(n);
    }

    const trailCounts = snapshot.trails?.counts;
    const trailCoords = snapshot.trails?.coords;
    const trailsNeedUpload = snapshot.elapsedTime !== this.lastTrailElapsedTime;
    let trailOffset = 0;

    for (let i = 0; i < n; i++) {
      const i3 = i * 3;
      const f = snapshot.flags[i];
      const isBlackHole = (f & BODY_FLAG_BLACKHOLE) !== 0;
      const isStar = !isBlackHole && (f & BODY_FLAG_STAR) !== 0;
      const kind: VisualKind = isBlackHole ? 'blackhole' : isStar ? 'star' : 'planet';
      const trailLen = trailCounts ? trailCounts[i] : 0;

      if (swarmMode && !isBlackHole) {
        const s3 = swarmPointCount * 3;
        this.galaxyPosBuffer[s3] = snapshot.positions[i3];
        this.galaxyPosBuffer[s3 + 1] = snapshot.positions[i3 + 1];
        this.galaxyPosBuffer[s3 + 2] = snapshot.positions[i3 + 2];

        this.galaxyColBuffer[s3] = snapshot.colorsRgb[i3];
        this.galaxyColBuffer[s3 + 1] = snapshot.colorsRgb[i3 + 1];
        this.galaxyColBuffer[s3 + 2] = snapshot.colorsRgb[i3 + 2];

        this.galaxySizeBuffer[swarmPointCount] = Math.max(0.4, snapshot.radii[i] * 2.5);
        swarmPointCount++;
        trailOffset += trailLen * 3;
        continue;
      }

      const id = snapshot.meta[i]?.id ?? `body_${i}`;
      const colorHex = snapshot.meta[i]?.color ?? '#38bdf8';
      const radius = snapshot.radii[i];
      const mass = snapshot.masses[i];

      activeRichIds.add(id);

      const wantAtmo = kind === 'planet' && this.customShadersEnabled && radius >= 0.42;
      const wantGasGiant = kind === 'planet' && (radius >= 1.35 || mass >= 8);

      let vis = this.visuals.get(id);
      if (
        vis &&
        (vis.kind !== kind ||
          vis.shaderEnabled !== this.customShadersEnabled ||
          vis.hasAtmosphere !== wantAtmo ||
          vis.isGasGiant !== wantGasGiant)
      ) {
        disposeBodyVisual(this.scene, vis);
        this.visuals.delete(id);
        vis = undefined;
      }

      if (!vis) {
        vis = createBodyVisualMesh(
          {
            scene: this.scene,
            unitSphereHighGeo: this.unitSphereHighGeo,
            unitSphereMedGeo: this.unitSphereMedGeo,
            twinJetUnitGeo: this.twinJetUnitGeo,
            glowTexture: this.glowTexture,
            customShadersEnabled: this.customShadersEnabled
          },
          id,
          kind,
          radius,
          mass,
          colorHex
        );
        this.visuals.set(id, vis);
      } else if (vis.colorHex !== colorHex) {
        // Cập nhật màu in-place (không phá hủy/tạo lại GPU mesh 60Hz khi kéo Color Picker!)
        updateBodyVisualColorInPlace(vis, colorHex, this.tmpColor);
        this.lastTrailElapsedTime = -Infinity;
      }

      vis.group.position.set(
        snapshot.positions[i3],
        snapshot.positions[i3 + 1],
        snapshot.positions[i3 + 2]
      );

      if (Math.abs(radius - vis.lastRadius) > 0.01) {
        const scaleFactor = radius / vis.baseRadius;
        vis.group.scale.setScalar(scaleFactor);
        vis.lastRadius = radius;
      }

      for (const sm of vis.shaderMaterials) {
        if (sm.uniforms.uTime) {
          sm.uniforms.uTime.value = this.shaderTime;
        }
      }
      if (vis.ringMaterial) {
        (vis.ringMaterial.uniforms.uPlanetCenter.value as THREE.Vector3).set(
          snapshot.positions[i3],
          snapshot.positions[i3 + 1],
          snapshot.positions[i3 + 2]
        );
        vis.ringMaterial.uniforms.uPlanetRadius.value = radius;
      }
      for (const lsm of vis.litShaderMaterials) {
        lsm.uniforms.uStarCount.value = starCount;
        const posArr = lsm.uniforms.uStarPositions.value as THREE.Vector3[];
        const colArr = lsm.uniforms.uStarColors.value as THREE.Color[];
        const radArr = lsm.uniforms.uStarRadii.value as number[];
        for (let s = 0; s < starCount; s++) {
          posArr[s].copy(this.starLightPositions[s]);
          colArr[s].copy(this.starLightColors[s]);
          radArr[s] = this.starLightRadii[s];
        }
        if (lsm.uniforms.uOccluderCount && lsm.uniforms.uOccluders) {
          lsm.uniforms.uOccluderCount.value = occluderCount;
          const occArr = lsm.uniforms.uOccluders.value as THREE.Vector4[];
          for (let k = 0; k < occluderCount; k++) {
            occArr[k].copy(this.occluderSlots[k]);
          }
        }
      }

      const drawCount = Math.min(trailLen, MAX_TRAIL_CAPACITY);
      vis.trailLine.visible = this.showTrails && !swarmMode && drawCount >= 2;
      if (vis.trailLine.visible && trailCoords && (trailsNeedUpload || vis.trailDirty)) {
        const startIdx = (trailLen - drawCount) * 3;
        const coords = vis.trailPositions;
        const cols = vis.trailColors;
        // Chuyển sRGB -> Linear nhanh (c*c) tránh Double Gamma trên trails
        let cr = snapshot.colorsRgb[i3] * snapshot.colorsRgb[i3];
        let cg = snapshot.colorsRgb[i3 + 1] * snapshot.colorsRgb[i3 + 1];
        let cb = snapshot.colorsRgb[i3 + 2] * snapshot.colorsRgb[i3 + 2];
        // Vệt bay chỉ gợi màu của vật, như vệt phấn, để không lấn át chính vật đó
        const grey = (0.3 * cr + 0.5 * cg + 0.2 * cb) * 0.5 + 0.2;
        cr = (cr * 0.4 + grey * 0.6) * 0.8;
        cg = (cg * 0.4 + grey * 0.6) * 0.8;
        cb = (cb * 0.4 + grey * 0.6) * 0.8;
        const denom = Math.max(drawCount - 1, 1);

        for (let k = 0; k < drawCount; k++) {
          const k3 = k * 3;
          coords[k3] = trailCoords[trailOffset + startIdx + k3];
          coords[k3 + 1] = trailCoords[trailOffset + startIdx + k3 + 1];
          coords[k3 + 2] = trailCoords[trailOffset + startIdx + k3 + 2];

          const fade = 0.04 + 0.96 * Math.pow(k / denom, 1.75);
          cols[k3] = cr * fade;
          cols[k3 + 1] = cg * fade;
          cols[k3 + 2] = cb * fade;
        }
        (vis.trailGeometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
        (vis.trailGeometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
        vis.trailGeometry.setDrawRange(0, drawCount);
        vis.trailDirty = false;
      }

      trailOffset += trailLen * 3;
    }

    if (trailsNeedUpload) {
      this.lastTrailElapsedTime = snapshot.elapsedTime;
    }

    for (const [id, vis] of this.visuals.entries()) {
      if (!activeRichIds.has(id)) {
        disposeBodyVisual(this.scene, vis);
        this.visuals.delete(id);
      }
    }

    if (this.galaxyPoints) {
      this.galaxyPoints.visible = swarmMode && swarmPointCount > 0;
      if (this.galaxyPoints.visible) {
        const geo = this.galaxyPoints.geometry;
        (geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
        (geo.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
        (geo.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
        geo.setDrawRange(0, swarmPointCount);
      }
    }

    if (this.collisionMarker.visible) {
      const pulse = 1 + Math.sin(this.fxTime * 7.5) * 0.16;
      this.collisionMarker.scale.setScalar(pulse);
    }

    // Xoay nhẹ 2 marker PE/AP cho nổi bật
    this.overlays.rotateApsidesMarkers(this.fxTime);

    // Cập nhật Shockwave Shells
    for (const slot of this.shockwaves) {
      if (!slot.active) continue;
      slot.life += safeDelta;
      const p = Math.min(1, slot.life / slot.maxLife);
      const eased = 1 - Math.pow(1 - p, 2.4);
      slot.mesh.scale.setScalar(slot.startScale + (slot.endScale - slot.startScale) * eased);
      slot.material.uniforms.uProgress.value = p;
      slot.material.uniforms.uTime.value = this.fxTime;
      if (p >= 1) {
        slot.active = false;
        slot.mesh.visible = false;
      }
    }

    // Cập nhật Screen-aligned Selection Reticle (luôn hướng mặt về camera, không bao giờ bị dẹt!)
    if (this.selectedBodyId) {
      let selIdx = -1;
      for (let i = 0; i < n; i++) {
        if (snapshot.meta[i]?.id === this.selectedBodyId) {
          selIdx = i;
          break;
        }
      }
      if (selIdx !== -1) {
        const i3 = selIdx * 3;
        this.selectionReticle.position.set(
          snapshot.positions[i3],
          snapshot.positions[i3 + 1],
          snapshot.positions[i3 + 2]
        );
        const rScale = Math.max(0.55, snapshot.radii[selIdx] * 1.15);
        this.selectionReticle.scale.setScalar(rScale);
        this.selectionReticle.quaternion.copy(this.camera.quaternion);
        this.reticleOuter.rotation.z = this.fxTime * 0.7;
        this.reticleInner.rotation.z = -this.fxTime * 1.25;
        this.selectionReticle.visible = true;
      } else {
        this.selectedBodyId = null;
        this.selectionReticle.visible = false;
        this.setOrbitalElements(null);
      }
    }

    // Hoàn trả phần rung camera của frame trước trước khi tính chuyển động camera thật
    if (this.lastShakeOffset.lengthSq() > 0) {
      this.camera.position.sub(this.lastShakeOffset);
      this.lastShakeOffset.set(0, 0, 0);
    }

    // Cinematic Fly-To Camera animation (easeOutCubic — tắt damping trong khi bay để không bị giật ngược)
    const activeSynodic = this.overlays.getCurrentSynodicSystem();
    if (this.cameraFly) {
      this.cameraFly.elapsed += safeDelta;
      const t = Math.min(1, this.cameraFly.elapsed / this.cameraFly.duration);
      const ease = 1 - Math.pow(1 - t, 3);
      if (this.followBodyId) {
        for (let i = 0; i < n; i++) {
          if (snapshot.meta[i]?.id === this.followBodyId) {
            const i3 = i * 3;
            this.tmpVec.set(
              snapshot.positions[i3],
              snapshot.positions[i3 + 1],
              snapshot.positions[i3 + 2]
            );
            this.tmpVec2.subVectors(this.tmpVec, this.cameraFly.endTarget);
            this.cameraFly.endTarget.copy(this.tmpVec);
            this.cameraFly.endPos.add(this.tmpVec2);
            if (!this.lastFollowPos) this.lastFollowPos = new THREE.Vector3();
            this.lastFollowPos.copy(this.tmpVec);
            break;
          }
        }
      }
      this.camera.position.lerpVectors(this.cameraFly.startPos, this.cameraFly.endPos, ease);
      this.controls.target.lerpVectors(this.cameraFly.startTarget, this.cameraFly.endTarget, ease);
      if (t >= 1) {
        this.cameraFly = null;
        this.controls.enableDamping = true;
      }
    } else if (this.followBodyId) {
      let foundIdx = -1;
      for (let i = 0; i < n; i++) {
        if (snapshot.meta[i]?.id === this.followBodyId) {
          foundIdx = i;
          break;
        }
      }
      if (foundIdx !== -1) {
        const i3 = foundIdx * 3;
        const r = snapshot.radii[foundIdx];
        const isBH = (snapshot.flags[foundIdx] & BODY_FLAG_BLACKHOLE) !== 0;
        // Cập nhật động minDistance nếu vật đang follow phồng to sau va chạm
        this.controls.minDistance = Math.max(1.4, r * (isBH ? 3.2 : 2.1));

        this.tmpVec.set(
          snapshot.positions[i3],
          snapshot.positions[i3 + 1],
          snapshot.positions[i3 + 2]
        );
        if (this.lastFollowPos) {
          const deltaX = this.tmpVec.x - this.lastFollowPos.x;
          const deltaY = this.tmpVec.y - this.lastFollowPos.y;
          const deltaZ = this.tmpVec.z - this.lastFollowPos.z;
          this.camera.position.x += deltaX;
          this.camera.position.y += deltaY;
          this.camera.position.z += deltaZ;
          this.controls.target.x += deltaX;
          this.controls.target.y += deltaY;
          this.controls.target.z += deltaZ;
        } else {
          this.lastFollowPos = this.tmpVec.clone();
        }
        const smooth = 1 - Math.exp(-8 * Math.max(safeDelta, 0.001));
        this.controls.target.lerp(this.tmpVec, smooth);
        this.lastFollowPos.copy(this.tmpVec);
      } else {
        this.followBodyId = null;
        this.lastFollowPos = null;
        this.controls.minDistance = 4;
      }
    } else if (this.coRotatingFrame && activeSynodic) {
      // Hệ quy chiếu Đồng Quay (Co-Rotating Synodic Frame): xoay camera theo ω = (r × v)/r² quanh Barycenter
      const dtSim = snapshot.elapsedTime - this.lastSynodicElapsedTime;
      if (!this.simulationPaused && Math.abs(dtSim) > 1e-6 && Math.abs(dtSim) < 2.0) {
        const syn = activeSynodic;
        const wMag = syn.angularSpeed;
        if (wMag > 1e-5 && wMag < 4.0) {
          this.tmpVec.set(
            syn.angularVelocity.x / wMag,
            syn.angularVelocity.y / wMag,
            syn.angularVelocity.z / wMag
          );
          this.tmpQuat.setFromAxisAngle(this.tmpVec, wMag * dtSim);
          this.tmpVec3.set(syn.barycenter.x, syn.barycenter.y, syn.barycenter.z);
          this.camera.position.sub(this.tmpVec3).applyQuaternion(this.tmpQuat).add(this.tmpVec3);
          this.controls.target.sub(this.tmpVec3).applyQuaternion(this.tmpQuat).add(this.tmpVec3);
        }
      }
    }
    this.lastSynodicElapsedTime = snapshot.elapsedTime;

    this.controls.update();

    // Áp Damped Micro Camera Shake sau controls.update() rồi trừ lại ở frame sau (không làm trôi OrbitControls!)
    if (this.cameraShakeIntensity > 0.004) {
      const amp = this.cameraShakeIntensity * 0.65;
      this.lastShakeOffset.set(
        (Math.random() - 0.5) * 2 * amp,
        (Math.random() - 0.5) * 2 * amp,
        (Math.random() - 0.5) * 2 * amp
      );
      this.camera.position.add(this.lastShakeOffset);
      this.cameraShakeIntensity *= Math.exp(-5.5 * safeDelta);
    } else {
      this.cameraShakeIntensity = 0;
    }

    // Đồng bộ bầu sao, tinh vân, reticle & Gravity Well sau controls.update() (0-frame lag & không bao giờ thoát khỏi bầu sao)
    if (this.nebulaMesh && !this.nebulaBaked) {
      this.nebulaMesh.position.copy(this.camera.position);
    }
    if (this.starfieldPoints) {
      this.starfieldPoints.position.copy(this.camera.position);
    }
    if (this.selectionReticle.visible) {
      this.selectionReticle.quaternion.copy(this.camera.quaternion);
    }
    this.overlays.updateGravityWellUniforms(snapshot, this.controls.target, this.shaderTime);

    if (this.renderer.getContext().isContextLost()) {
      return;
    }
    this.composer.render();
  }

  public dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('pointercancel', this.handlePointerCancel);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    dom.removeEventListener('pointermove', this.handlePointerMove);
    dom.removeEventListener('pointerup', this.handlePointerUp);
    dom.removeEventListener('webglcontextlost', this.handleContextLost);
    dom.removeEventListener('webglcontextrestored', this.handleContextRestored);

    for (const vis of this.visuals.values()) {
      disposeBodyVisual(this.scene, vis);
    }
    this.visuals.clear();

    if (this.starfieldPoints) {
      this.scene.remove(this.starfieldPoints);
      this.starfieldPoints.geometry.dispose();
      (this.starfieldPoints.material as THREE.Material).dispose();
      this.starfieldPoints = null;
    }

    if (this.nebulaMesh) {
      this.scene.remove(this.nebulaMesh);
      this.nebulaMesh.geometry.dispose();
      this.nebulaMaterial?.dispose();
      this.nebulaMesh = null;
      this.nebulaMaterial = null;
    }
    if (this.nebulaCubeRT) {
      this.nebulaCubeRT.dispose();
      this.nebulaCubeRT = null;
    }

    this.overlays.dispose();

    if (this.galaxyPoints) {
      this.scene.remove(this.galaxyPoints);
      this.galaxyPoints.geometry.dispose();
      this.galaxyPoints = null;
    }

    this.scene.remove(this.debrisPoints);
    this.debrisPoints.geometry.dispose();
    this.debrisMaterial.dispose();

    for (const slot of this.shockwaves) {
      this.scene.remove(slot.mesh);
      slot.material.dispose();
    }
    this.shockwaves.length = 0;

    this.scene.remove(this.selectionReticle);
    this.reticleOuter.geometry.dispose();
    (this.reticleOuter.material as THREE.Material).dispose();
    this.reticleInner.geometry.dispose();
    (this.reticleInner.material as THREE.Material).dispose();

    (this.previewSphere.material as THREE.Material).dispose();
    this.previewLine.geometry.dispose();
    (this.previewLine.material as THREE.Material).dispose();
    this.predictedLine.geometry.dispose();
    (this.predictedLine.material as THREE.Material).dispose();
    this.collisionMarker.geometry.dispose();
    (this.collisionMarker.material as THREE.Material).dispose();

    this.unitSphereHighGeo.dispose();
    this.unitSphereMedGeo.dispose();
    this.shockwaveUnitGeo.dispose();
    this.twinJetUnitGeo.dispose();

    this.galaxyMaterial.dispose();
    this.glowTexture.dispose();
    this.bloomPass.dispose();
    this.outputPass.dispose();
    this.composerRenderTarget.dispose();
    this.composer.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
