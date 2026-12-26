import './style.css';
import { buildCommandPaletteItems as buildCommandItems } from './app/commandItems';
import { collectDomRefs } from './app/domRefs';
import { InspectorController } from './app/inspectorController';
import { MissionsController } from './app/missionsController';
import {
  downloadSnapshotPng,
  downloadTelemetryCsv,
  renderBookmarksListUi
} from './app/studioActions';
import { SpaceAudioEngine } from './audio/spaceAudio';
import {
  applyDomTranslations,
  getPresetLocalized,
  loadSavedLocale,
  saveLocale,
  t,
  type Locale
} from './i18n/translations';
import { SurvivalTracker } from './lab/survival';
import type {
  BodyKind,
  IntegratorMode,
  CollisionEvent,
  SimulationConfig,
  SimulationEventKind,
  SymplecticScheme
} from './physics/nbody';
import { computeOrbitalElements } from './physics/orbitalElements';
import { predictBodyTrajectory } from './physics/predictor';
import { CELESTIA_PRESETS, type CelestialPreset } from './physics/presets';
import { SimulationEngine, type EngineSnapshot } from './physics/simulationEngine';
import {
  CelestiaScene,
  type RenderQualityTier,
  type SpawnDragResult
} from './render/scene';
import { LabHistoryStack, SceneBookmarkStore, type LabStateMemento } from './state/historyStore';
import {
  parseLabSnapshot,
  serializeLabSnapshot,
  type LabVisualSettings,
  type ParsedLabSnapshot
} from './state/labSnapshot';
import { decodeSystemFromHash, encodeSystemToHashDetailed } from './state/urlCodec';
import { CommandPaletteController, type CommandPaletteItem } from './ui/commandPalette';
import { ICONS, type IconName } from './ui/icons';
import { FirstSteps, shouldAutoStartTour } from './ui/firstSteps';
import { Narrator } from './ui/narrator';
import { getSceneLines, getSceneScript } from './ui/sceneScript';
import { EnergyTelemetryChart, type TelemetryChartMode } from './ui/telemetryChart';
import { nextRateStep, TimeWheel } from './ui/timeWheel';
import { CanvasVideoRecorder } from './ui/videoRecorder';
import { WorkspaceModeController } from './ui/workspaceMode';

interface HrTemplate {
  kind: BodyKind;
  mass: number;
  radius: number;
  color: string;
}

const HR_TEMPLATES: Record<string, HrTemplate> = {
  rocky: { kind: 'planet', mass: 2.4, radius: 0.9, color: '#a9b7bd' },
  comet: { kind: 'planet', mass: 0.25, radius: 0.4, color: '#c4e6ea' },
  gas: { kind: 'planet', mass: 12.5, radius: 1.65, color: '#d9ae7c' },
  'red-dwarf': { kind: 'star', mass: 110, radius: 1.65, color: '#ff7a4d' },
  'blue-giant': { kind: 'star', mass: 460, radius: 2.85, color: '#8fb4ff' },
  blackhole: { kind: 'blackhole', mass: 720, radius: 3.0, color: '#fb923c' }
};

/** Tên cho những thế giới người chơi thả vào. Đi hết một lượt thì thêm số. */
const WORLD_NAMES: Record<Locale, readonly string[]> = {
  vi: ['Mận', 'Khế', 'Cốm', 'Bưởi', 'Sung', 'Na', 'Chanh', 'Dừa', 'Mít', 'Quýt', 'Vải', 'Ổi'],
  en: ['Plum', 'Fig', 'Pear', 'Quince', 'Olive', 'Clove', 'Basil', 'Maple', 'Hazel', 'Sorrel', 'Thyme', 'Juniper']
};

function nameForNewWorld(n: number, locale: Locale): string {
  const list = WORLD_NAMES[locale];
  const name = list[n % list.length];
  const round = Math.floor(n / list.length);
  return round === 0 ? name : `${name} ${round + 1}`;
}

const dom = collectDomRefs();
const {
  appShellEl,
  topBarEl,
  viewport,
  presetListEl,
  bodyListEl,
  bodyListNoteEl,
  curtainEl,
  stageEl,
  sceneNameEl,
  sayLineEl,
  rateTextEl,
  trayTextEl,
  btnDropCancel,
  programmeEl,
  btnProgramme,
  btnCloseProgramme,
  btnMore,
  moreMenuEl,
  recordLabelEl,
  btnCloseSidebar,
  sidebarEl,
  toastEl,
  btnModeToggle,
  modeToggleLabel,
  btnLangToggle,
  langToggleLabel,
  explorerBannerEl,
  metricTime,
  metricBodies,
  metricEnergy,
  metricEngine,
  metricFps,
  diagDriftEl,
  diagVirialEl,
  diagAngularEl,
  energyChartCanvas,
  orbitPreviewHud,
  orbitPreviewStatus,
  orbitPreviewMetrics,
  recBadgeEl,
  recTimerEl,
  btnExitZen,
  missionCardEl,
  helpModalEl,
  btnHelp,
  btnCloseHelp,
  btnRestartTour,
  cmdModalEl,
  cmdInputEl,
  cmdListEl,
  btnCmdPalette,
  btnPlay,
  playLabelEl,
  btnReset,
  btnUndo,
  btnRedo,
  btnExportCsv,
  inputBookmarkName,
  btnSaveBookmark,
  bookmarkListEl,
  btnAutoOrbit,
  btnZen,
  btnSnapshot,
  btnRecord,
  btnExportJson,
  btnImportJson,
  inputImportJson,
  btnAudio,
  audioIconEl,
  audioLabelEl,
  btnShare,
  btnToggleSidebar,
  btnSpawnMode,
  spawnModeLabel,
  btnClearFollow,
  inputGravity,
  labelGravity,
  inputTheta,
  labelTheta,
  inputVolume,
  labelVolume,
  chkTrails,
  chkCollisions,
  chkRelativity,
  chkGw,
  chkTidal,
  chkHabitable,
  chkSynodic,
  chkCoRotating,
  chkVectors,
  chkAsteroidBelt,
  chkShaders,
  chkPredict,
  chkGravityWell,
  chkOctree,
  chkResonance,
  inputSpawnMass,
  labelSpawnMass,
  inputSpawnRadius,
  labelSpawnRadius,
  inputSpawnColor,
  schemeButtons,
  integratorButtons,
  spawnKindButtons,
  hrButtons,
  qualityButtons,
  chartModeButtons
} = dom;

let currentLocale: Locale = loadSavedLocale();

const workspaceMode = new WorkspaceModeController(
  appShellEl,
  btnModeToggle,
  modeToggleLabel,
  explorerBannerEl,
  (mode) => {
    workspaceMode.refreshTranslations(currentLocale);
    if (mode === 'pro') {
      requestAnimationFrame(() => energyChart.render());
      showToast(t('mode.switchedToPro', currentLocale));
    } else {
      inspector.clearHohmannPreview();
      showToast(t('mode.switchedToExplorer', currentLocale));
    }
  }
);

const narrator = new Narrator((line) => {
  sayLineEl.textContent = line.text;
  sayLineEl.classList.toggle('event', line.isEvent);
  // Chạy lại hiệu ứng hiện chữ cho câu mới.
  sayLineEl.style.animation = 'none';
  void sayLineEl.offsetWidth;
  sayLineEl.style.animation = '';
});

const calmMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const firstSteps = new FirstSteps(
  (key) => narrator.pin(key ? t(key, currentLocale) : null),
  window.matchMedia('(pointer: coarse)').matches
);
const survival = new SurvivalTracker();
/** Tên từng vật, giữ lại cả khi vật đã mất để còn kể chuyện về nó. */
const bodyNames = new Map<string, string>();
let mergedInScene = false;
let saidRewind = false;
const lastCloseSaidAt = new Map<string, number>();
const lastRadialForStory = new Map<string, number>();

// Gắn SVG icon sạch vào các slot
document.querySelectorAll<HTMLElement>('[data-icon]').forEach((el) => {
  const key = el.dataset.icon as IconName;
  if (key && ICONS[key]) el.innerHTML = ICONS[key];
});

const audio = new SpaceAudioEngine();
const energyChart = new EnergyTelemetryChart(energyChartCanvas);
const videoRecorder = new CanvasVideoRecorder();
const historyStack = new LabHistoryStack();
const bookmarkStore = new SceneBookmarkStore();

let activePresetId: string | null = CELESTIA_PRESETS[0].id;
let activeSystemLabel = CELESTIA_PRESETS[0].name;
let lastSharedSystem: ReturnType<typeof decodeSystemFromHash> = null;
let lastImportedSnapshot: ParsedLabSnapshot | null = null;
let isPlaying = true;
let reverseTime = false;
let autoOrbit = false;
let zenMode = false;
let timeScale = 1.0;
let spawnMode = false;
let spawnKind: BodyKind = 'planet';
let followingId: string | null = null;
let customBodyCounter = 0;
let toastTimer: number | null = null;
let activeDrag: SpawnDragResult | null = null;
let predictRafId: number | null = null;
let mainRafId = 0;

// Theo dõi nhiệm vụ Lab Missions
const userSpawnedIds = new Set<string>();
const recentEventKinds = new Set<SimulationEventKind>();
let reverseYoshidaStableSec = 0;
let userActionCount = 0;
// Theo dõi vận tốc hướng tâm cũ để phát chuông "Music of the Spheres" đúng lúc hành tinh đi qua cận điểm
const lastRadialSignByBody = new Map<string, number>();

let pendingConfigPatch: Partial<SimulationConfig> | null = null;
let configPatchRafId: number | null = null;

// Fixed-Timestep Accumulator & sticky telemetry flags (bảo toàn chuẩn Symplectic & Time-Reversal!)
const FIXED_STEP_DT = 0.032;
let stepAccumulator = 0;
let pendingDiagnostics = false;
let pendingOctree = false;
let lastFocusedBeforeModal: HTMLElement | null = null;

// Lưu map preset card button để chỉ toggle .active không DOM thrash
const presetButtons = new Map<string, HTMLButtonElement>();

function isMobileViewport(): boolean {
  return window.innerWidth <= 820;
}

function setSidebarCollapsed(collapsed: boolean): void {
  sidebarEl.classList.toggle('collapsed', collapsed);
  sidebarEl.inert = collapsed;
  if (!collapsed) {
    setProgrammeOpen(false);
    setMoreMenuOpen(false);
  }
  btnToggleSidebar.setAttribute('aria-expanded', String(!collapsed));
  if (!collapsed) {
    // Vẽ lại biểu đồ sắc nét sau khi mở sidebar trên mobile
    requestAnimationFrame(() => energyChart.render());
  }
}

function isElementFocusable(el: HTMLElement | null): el is HTMLElement {
  if (!el || !document.contains(el)) return false;
  if (el.offsetParent === null || el.closest('.hidden') || el.closest('[inert]')) return false;
  if (typeof getComputedStyle === 'function' && getComputedStyle(el).visibility === 'hidden') {
    return false;
  }
  return true;
}

/** Bảng hoặc hộp nào mở thì phần còn lại của trang thôi nhận phím. */
function setBackgroundInert(open: boolean): void {
  if (open) hideToast();
  for (const el of [topBarEl, viewport, stageEl, programmeEl, dom.inspectorEl, missionCardEl, btnExitZen]) {
    el.inert = open;
  }
  sidebarEl.inert = open || sidebarEl.classList.contains('collapsed');
}

function setMoreMenuOpen(open: boolean): void {
  if (open) hideToast();
  moreMenuEl.classList.toggle('hidden', !open);
  btnMore.setAttribute('aria-expanded', String(open));
}

function setProgrammeOpen(open: boolean, restoreFocus = false): void {
  const wasOpen = !programmeEl.classList.contains('hidden');
  if (open === wasOpen) return;
  programmeEl.classList.toggle('hidden', !open);
  btnProgramme.setAttribute('aria-expanded', String(open));
  if (open) {
    hideToast();
    if (zenMode) setZenMode(false);
    setMoreMenuOpen(false);
    setSidebarCollapsed(true);
    if (missions.isOpen()) missions.toggle(false);
    if (inspector.getSelectedBodyId()) inspector.selectBody(null);
    const active = activePresetId ? presetButtons.get(activePresetId) : undefined;
    (active ?? presetListEl.querySelector('button'))?.focus();
  } else if (restoreFocus) {
    btnProgramme.focus();
  }
}

function getActiveSystemDisplayName(): string {
  if (activePresetId) {
    const preset = CELESTIA_PRESETS.find((p) => p.id === activePresetId);
    if (preset) return getPresetLocalized(preset, currentLocale).name;
  }
  return activeSystemLabel;
}

function formatBodyMass(mass: number): string {
  if (mass < 0.1) return mass.toFixed(3);
  if (mass < 1) return mass.toFixed(2);
  return mass.toFixed(1);
}

function getCurrentVisualSettings(): LabVisualSettings {
  return {
    showGravityWell: chkGravityWell.checked,
    showOctree: chkOctree.checked,
    showHabitableZone: chkHabitable.checked,
    showVectors: chkVectors.checked,
    showLagrangeOverlay: chkSynodic.checked,
    coRotatingFrame: chkCoRotating.checked,
    showAsteroidBelt: chkAsteroidBelt.checked,
    customShaders: chkShaders.checked,
    qualityTier: scene.getQualityTier()
  };
}

function applyVisualSettings(v?: LabVisualSettings): void {
  if (!v) return;
  if (typeof v.showGravityWell === 'boolean') {
    chkGravityWell.checked = v.showGravityWell;
    scene.setGravityWellEnabled(v.showGravityWell);
  }
  if (typeof v.showOctree === 'boolean') {
    chkOctree.checked = v.showOctree;
    scene.setShowOctree(v.showOctree);
  }
  if (typeof v.showHabitableZone === 'boolean') {
    chkHabitable.checked = v.showHabitableZone;
    scene.setShowHabitableZone(v.showHabitableZone);
  }
  if (typeof v.showVectors === 'boolean') {
    chkVectors.checked = v.showVectors;
    scene.setShowVectors(v.showVectors);
  }
  if (typeof v.showLagrangeOverlay === 'boolean') {
    chkSynodic.checked = v.showLagrangeOverlay;
    scene.setShowSynodicOverlay(v.showLagrangeOverlay);
  }
  if (typeof v.coRotatingFrame === 'boolean') {
    chkCoRotating.checked = v.coRotatingFrame;
    scene.setCoRotatingFrame(v.coRotatingFrame);
  }
  if (typeof v.showAsteroidBelt === 'boolean') {
    chkAsteroidBelt.checked = v.showAsteroidBelt;
    applyAsteroidBeltForPreset(activePresetId);
  }
  if (typeof v.customShaders === 'boolean') {
    chkShaders.checked = v.customShaders;
    scene.setCustomShadersEnabled(v.customShaders);
  }
  if (v.qualityTier) {
    setQualityTierUi(v.qualityTier);
  }
}

function updateUndoRedoButtons(): void {
  btnUndo.disabled = !historyStack.canUndo();
  btnRedo.disabled = !historyStack.canRedo();
}

function captureCurrentMemento(actionLabel: string): LabStateMemento {
  return {
    actionLabel,
    label: activeSystemLabel,
    presetId: activePresetId,
    timeScale,
    reverseTime,
    config: { ...engine.config },
    visuals: getCurrentVisualSettings(),
    camera: scene.getCameraState(),
    selectedBodyId: inspector.getSelectedBodyId(),
    seeds: engine.getAllBodiesForExport(),
    savedAt: Date.now()
  };
}

function pushUndoSnapshot(actionLabel: string): void {
  if (engine.isEngineLoading() || engine.getSnapshot().count === 0) return;
  historyStack.push(captureCurrentMemento(actionLabel));
  updateUndoRedoButtons();
}

function restoreMemento(m: LabStateMemento, prefix: string): void {
  loadCustomSeedsSystem(m.seeds, m.config, m.label, {
    timeScale: m.timeScale,
    reverseTime: m.reverseTime,
    visuals: m.visuals,
    camera: m.camera,
    presetId: m.presetId,
    preserveImportState: true
  });
  if (m.selectedBodyId && engine.getBodyById(m.selectedBodyId)) {
    inspector.selectBody(m.selectedBodyId);
  }
  updateUndoRedoButtons();
  showToast(`${prefix}: ${m.actionLabel}`);
}

function cancelPendingInteractions(): void {
  inspector.cancelPendingPatches();
  if (configPatchRafId !== null) {
    cancelAnimationFrame(configPatchRafId);
    configPatchRafId = null;
  }
  pendingConfigPatch = null;
  if (predictRafId !== null) {
    cancelAnimationFrame(predictRafId);
    predictRafId = null;
  }
  activeDrag = null;
  inspector.clearHohmannPreview();
  hideOrbitPreviewHud();
}

function applyAsteroidBeltForPreset(presetId: string | null): void {
  if (!chkAsteroidBelt.checked) {
    scene.setShowAsteroidBelt(false);
    return;
  }
  if (presetId === 'solar-mini') {
    scene.setShowAsteroidBelt(true, 22.0, 27.5);
  } else if (presetId === 'lagrange-trojans') {
    scene.setShowAsteroidBelt(true, 24.5, 31.0);
  } else if (presetId === 'accretion-disk' || presetId === 'black-hole-system') {
    scene.setShowAsteroidBelt(true, 11.5, 22.0);
  } else if (presetId === null) {
    const snap = engine.getSnapshot();
    scene.setShowAsteroidBelt(snap.count > 0 && snap.count <= 100, 22.0, 28.0);
  } else {
    // Tắt vành đai ở các cảnh thuần toán học / LIGO / Thiên hà để giữ cảnh rõ ràng
    scene.setShowAsteroidBelt(false);
  }
}

function setQualityTierUi(tier: RenderQualityTier): void {
  scene.setQualityTier(tier);
  for (const btn of qualityButtons) {
    const active = btn.dataset.quality === tier;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
}

function setChartModeUi(mode: TelemetryChartMode): void {
  energyChart.setMode(mode);
  for (const btn of chartModeButtons) {
    const active = btn.dataset.chartMode === mode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
}

function renderBookmarksList(): void {
  renderBookmarksListUi({
    bookmarkListEl,
    bookmarkStore,
    getLocale: () => currentLocale,
    onLoad: (id, name) => {
      const parsed = bookmarkStore.parseEntry(id);
      if (!parsed) {
        showToast(t('toast.importInvalid', currentLocale));
        return;
      }
      pushUndoSnapshot(t('toast.beforeBookmark', currentLocale, { name }));
      lastSharedSystem = null;
      lastImportedSnapshot = parsed;
      if (window.location.hash.startsWith('#sys=')) {
        safeReplaceHistory(window.location.pathname + window.location.search);
      }
      loadCustomSeedsSystem(parsed.seeds, parsed.config, parsed.label, {
        timeScale: parsed.timeScale,
        reverseTime: parsed.reverseTime,
        visuals: parsed.visuals,
        camera: parsed.camera,
        preserveImportState: true
      });
      showToast(t('toast.bmLoaded', currentLocale, { name }));
    },
    onRemoved: () => {
      showToast(t('toast.bmDeleted', currentLocale));
    }
  });
}

/** Người xem vừa mở thứ khác thì cất thông báo đi, đừng che. */
function hideToast(): void {
  toastEl.classList.remove('visible');
}

function showToast(message: string): void {
  toastEl.textContent = message;
  toastEl.classList.add('visible');
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('visible'), 3000);
}

function safeReplaceHistory(url: string): void {
  try {
    window.history.replaceState(null, '', url);
  } catch {
    // Bỏ qua trong môi trường iframe sandbox hoặc file://
  }
}

const scene = new CelestiaScene(viewport, {
  onSpawnDragUpdate: (drag) => {
    activeDrag = drag;
    if (!drag) {
      if (predictRafId !== null) {
        cancelAnimationFrame(predictRafId);
        predictRafId = null;
      }
      hideOrbitPreviewHud();
      return;
    }
    if (predictRafId === null) {
      predictRafId = requestAnimationFrame(() => {
        predictRafId = null;
        updatePredictedOrbitVisual();
      });
    }
  },
  onSpawnComplete: (drag) => {
    activeDrag = null;
    hideOrbitPreviewHud();
    pushUndoSnapshot(t('toast.spawnBodyAction', currentLocale));
    userActionCount++;
    const mass = Number(inputSpawnMass.value);
    const radius = Number(inputSpawnRadius.value);
    const color = inputSpawnColor.value;
    const name = nameForNewWorld(customBodyCounter++, currentLocale);
    const speed = Math.hypot(drag.velocity.x, drag.velocity.y, drag.velocity.z);
    const customId = `body_user_${Date.now()}_${customBodyCounter}`;
    userSpawnedIds.add(customId);
    survival.add(customId, name);
    bodyNames.set(customId, name);
    narrator.say(t('say.thrown', currentLocale, { name }));
    firstSteps.did('drop');

    engine.addBody(
      {
        id: customId,
        name,
        mass,
        radius,
        color,
        isStar: spawnKind === 'star',
        isBlackHole: spawnKind === 'blackhole',
        position: drag.position,
        velocity: drag.velocity
      },
      chkOctree.checked,
      chkVectors.checked
    );

    audio.playLaunch(speed, spawnKind === 'blackhole');
  },
  onBodySelect: (bodyId) => {
    // Nếu đang ở Zen Mode mà click vào thiên thể 3D, tự thoát Zen để không mở Inspector tàng hình
    if (bodyId && zenMode) {
      setZenMode(false);
    }
    inspector.selectBody(bodyId);
  },
  onContextLost: (lost) => {
    showToast(t(lost ? 'toast.webglLost' : 'toast.webglRestored', currentLocale));
  }
});

function rememberBodyNames(): void {
  for (const m of engine.getSnapshot().meta) {
    if (m) bodyNames.set(m.id, m.name);
  }
}

function lapsText(n: number): string {
  if (n < 1) return t('say.lapsZero', currentLocale);
  return n === 1 ? t('say.lapsOne', currentLocale) : t('say.lapsN', currentLocale, { n });
}

/** Kể lại chuyện vừa xảy ra bằng một câu. Cảnh đông thì chỉ kể chuyện lớn. */
function tellEvent(kind: SimulationEventKind, evt: CollisionEvent): void {
  const a = bodyNames.get(evt.survivorId);
  const b = bodyNames.get(evt.absorbedId);
  const mine = survival.finish(evt.absorbedId);
  if (kind === 'collision' || kind === 'merger') mergedInScene = true;
  if (kind === 'merger') {
    narrator.say(t('say.merger', currentLocale), 9);
  } else if (kind === 'supernova') {
    narrator.say(t('say.supernova', currentLocale));
  } else if (mine) {
    narrator.say(
      kind === 'tidal'
        ? t('say.torn', currentLocale, { name: mine.name, laps: lapsText(mine.laps) })
        : t('say.fell', currentLocale, { name: mine.name, into: a ?? '', laps: lapsText(mine.laps) })
    );
    refreshTray();
  } else if (kind === 'tidal' && a && b) {
    narrator.say(t('say.tidal', currentLocale, { a, b }));
  } else if (evt.createdStar && a && b) {
    narrator.say(t('say.star', currentLocale, { a, b }), 9);
  } else if (kind === 'collision' && a && b && engine.getSnapshot().count <= 40) {
    narrator.say(t('say.hit', currentLocale, { a, b }));
  }
}

const engine = new SimulationEngine(undefined, {
  onCollisions: (events) => {
    for (const evt of events) {
      const kind = evt.kind ?? 'collision';
      recentEventKinds.add(kind);
      tellEvent(kind, evt);
      scene.spawnCollisionBurst(evt);
      const pan = scene.projectWorldToStereoPan(evt.position);
      audio.playEventSound(kind, evt.impactEnergy, pan, Boolean(evt.createdStar));
    }
  },
  onStructureChanged: () => {
    if (followingId && !engine.getBodyById(followingId)) {
      followingId = null;
      scene.setFollowBody(null);
    }
    rememberBodyNames();
    renderBodyList();
    inspector.syncFields(false);
    inspector.updateKeplerianAnd3D();
    inspector.refreshHohmannTargets();
  },
  onDiagnostics: (diag, reason) => {
    const snap = engine.getSnapshot();
    const gw = snap.gwTelemetry;
    let phaseR: number | null = null;
    let phaseVr: number | null = null;
    const selId = inspector.getSelectedBodyId();
    if (selId) {
      const selIdx = engine.getBodyIndexById(selId);
      if (selIdx !== -1 && snap.count >= 2 && snap.count <= 120) {
        const elem = computeOrbitalElements(selIdx, snap, engine.config.G, engine.config.softening);
        if (elem) {
          const sel3 = selIdx * 3;
          const pIdx = engine.getBodyIndexById(elem.primaryId);
          if (pIdx !== -1) {
            const p3 = pIdx * 3;
            const rx = snap.positions[sel3] - snap.positions[p3];
            const ry = snap.positions[sel3 + 1] - snap.positions[p3 + 1];
            const rz = snap.positions[sel3 + 2] - snap.positions[p3 + 2];
            const vx = snap.velocities[sel3] - snap.velocities[p3];
            const vy = snap.velocities[sel3 + 1] - snap.velocities[p3 + 1];
            const vz = snap.velocities[sel3 + 2] - snap.velocities[p3 + 2];
            const r = Math.hypot(rx, ry, rz) || 1;
            phaseR = r;
            phaseVr = (rx * vx + ry * vy + rz * vz) / r;
          }
        }
      }
    }

    if (reason === 'step' || reason === 'load') {
      energyChart.push({
        time: snap.elapsedTime,
        total: diag.totalEnergy,
        kinetic: diag.kineticEnergy,
        potential: diag.potentialEnergy,
        gwPlus: gw?.strainPlus ?? 0,
        gwCross: gw?.strainCross ?? 0,
        gwFreq: gw?.frequency ?? 0,
        phaseR,
        phaseVr
      });
    }
    const absDrift = Math.abs(diag.energyDriftPct);
    diagDriftEl.textContent = `${diag.energyDriftPct >= 0 ? '+' : ''}${diag.energyDriftPct.toFixed(3)}%`;
    diagDriftEl.className = absDrift < 0.1 ? 'good' : absDrift < 1.0 ? 'warn' : 'bad';
    diagVirialEl.textContent = diag.virialRatio.toFixed(2);
    diagAngularEl.textContent = (gw?.amplitude ?? 0).toFixed(2);
  },
  onError: (msg) => {
    showToast(t('toast.engineError', currentLocale, { msg }));
  }
});

const missions = new MissionsController(
  {
    btnMissions: dom.btnMissions,
    missionCountBadge: dom.missionCountBadge,
    missionCardEl: dom.missionCardEl,
    btnCloseMissions: dom.btnCloseMissions,
    btnResetMissions: dom.btnResetMissions,
    missionTabsEl: dom.missionTabsEl,
    missionTabPanelEl: dom.missionTabPanelEl,
    missionActiveTitle: dom.missionActiveTitle,
    missionActiveMedal: dom.missionActiveMedal,
    missionActiveGoal: dom.missionActiveGoal,
    missionBarWrap: dom.missionBarWrap,
    missionBarFill: dom.missionBarFill,
    missionActiveStatus: dom.missionActiveStatus,
    missionActiveHint: dom.missionActiveHint,
    btnMissionPreset: dom.btnMissionPreset
  },
  {
    getLocale: () => currentLocale,
    isElementFocusable,
    isZenMode: () => zenMode,
    exitZenMode: () => setZenMode(false),
    isMobileViewport,
    isSidebarOpen: () => !sidebarEl.classList.contains('collapsed'),
    collapseSidebar: () => setSidebarCollapsed(true),
    hasSelectedBody: () => inspector.getSelectedBodyId() !== null,
    clearSelectedBody: () => inspector.selectBody(null),
    ensureProModeForMission: () => {
      if (workspaceMode.getMode() !== 'pro') {
        workspaceMode.setMode('pro');
        showToast(t('mission.autoProToast', currentLocale));
      }
    },
    loadRecommendedPreset: (presetId, missionId) => {
      loadPreset(presetId);
      if (missionId === 'habitable-engineer') {
        chkHabitable.checked = true;
        scene.setShowHabitableZone(true);
      }
    },
    onUserAction: () => {
      userActionCount++;
    },
    onResetTracking: () => {
      reverseYoshidaStableSec = 0;
      recentEventKinds.clear();
    },
    showToast,
    requestEvaluate: () => evaluateLabMissions()
  }
);

const inspector = new InspectorController(
  {
    inspectorEl: dom.inspectorEl,
    inspDotEl: dom.inspDotEl,
    inspTitleEl: dom.inspTitleEl,
    inspLiveMetaEl: dom.inspLiveMetaEl,
    inspCloseBtn: dom.inspCloseBtn,
    inspKeplerBox: dom.inspKeplerBox,
    inspKeplerPrimary: dom.inspKeplerPrimary,
    inspKeplerType: dom.inspKeplerType,
    inspKA: dom.inspKA,
    inspKE: dom.inspKE,
    inspKI: dom.inspKI,
    inspKT: dom.inspKT,
    inspKAp: dom.inspKAp,
    inspKHill: dom.inspKHill,
    inspHohmannBox: dom.inspHohmannBox,
    inspHohmannTarget: dom.inspHohmannTarget,
    inspHohmannSummary: dom.inspHohmannSummary,
    inspHohmannPreviewBtn: dom.inspHohmannPreviewBtn,
    inspHohmannBurnBtn: dom.inspHohmannBurnBtn,
    inspNameInput: dom.inspNameInput,
    inspColorInput: dom.inspColorInput,
    inspMassInput: dom.inspMassInput,
    inspMassLabel: dom.inspMassLabel,
    inspRadiusInput: dom.inspRadiusInput,
    inspRadiusLabel: dom.inspRadiusLabel,
    inspBrakeBtn: dom.inspBrakeBtn,
    inspCircularBtn: dom.inspCircularBtn,
    inspBoostBtn: dom.inspBoostBtn,
    inspFollowBtn: dom.inspFollowBtn,
    inspFollowLabel: dom.inspFollowLabel,
    inspSupernovaBtn: dom.inspSupernovaBtn,
    inspCollapseBtn: dom.inspCollapseBtn,
    inspDeleteBtn: dom.inspDeleteBtn
  },
  engine,
  scene,
  {
    getLocale: () => currentLocale,
    formatBodyMass,
    isOctreeChecked: () => chkOctree.checked,
    isVectorsChecked: () => chkVectors.checked,
    isFollowingId: (id) => followingId === id,
    onToggleFollow: (id) => {
      followingId = followingId === id ? null : id;
      scene.setFollowBody(followingId);
      renderBodyList();
      inspector.syncFields(false);
    },
    onClearFollowIfMatches: (id) => {
      if (followingId === id) {
        followingId = null;
        scene.setFollowBody(null);
      }
    },
    onBodySelectionChanged: () => renderBodyList(),
    onRestoreFocusAfterClose: () => {
      const fallbackBtn = isElementFocusable(btnToggleSidebar) ? btnToggleSidebar : btnPlay;
      if (isElementFocusable(fallbackBtn)) fallbackBtn.focus();
    },
    onMobileCollapseSidebarIfOpen: () => {
      if (isMobileViewport() && !sidebarEl.classList.contains('collapsed')) {
        setSidebarCollapsed(true);
      }
    },
    onMobileCloseMissionsIfOpen: () => {
      setProgrammeOpen(false);
      if (missions.isOpen()) {
        missions.toggle(false);
      }
    },
    pushUndoSnapshot,
    onUserAction: () => {
      userActionCount++;
    },
    onPlayBurnSound: (dvMag) => audio.playLaunch(dvMag * 2.2, false),
    showToast
  }
);

function evaluateLabMissions(): void {
  if (engine.isEngineLoading()) return;
  missions.evaluate({
    snapshot: engine.getSnapshot(),
    config: engine.config,
    habitableZone: scene.getCurrentHabitableZone(),
    reverseTime,
    isPlaying,
    userSpawnedIds,
    recentEventKinds,
    reverseYoshidaStableSec,
    userActionCount
  });
}

function hideOrbitPreviewHud(): void {
  orbitPreviewHud.classList.remove('visible', 'escape', 'collision');
  orbitPreviewHud.setAttribute('aria-hidden', 'true');
  scene.setPredictedOrbit(null, Number(inputSpawnRadius.value), inputSpawnColor.value);
}

function updatePredictedOrbitVisual(): void {
  if (!activeDrag) {
    hideOrbitPreviewHud();
    return;
  }

  const mass = Number(inputSpawnMass.value);
  const radius = Number(inputSpawnRadius.value);
  const color = spawnKind === 'blackhole' ? '#fb923c' : inputSpawnColor.value;

  if (!chkPredict.checked) {
    scene.setPredictedOrbit(null, radius, color);
    const v = Math.hypot(activeDrag.velocity.x, activeDrag.velocity.y, activeDrag.velocity.z);
    orbitPreviewHud.classList.remove('escape', 'collision');
    orbitPreviewHud.classList.add('visible');
    orbitPreviewHud.setAttribute('aria-hidden', 'false');
    orbitPreviewStatus.textContent = t('toast.orbitPredOff', currentLocale);
    orbitPreviewMetrics.textContent = t('toast.orbitSpeedOnly', currentLocale, { v: v.toFixed(1) });
    return;
  }

  const predicted = predictBodyTrajectory(
    engine.getPredictorSnapshots(),
    {
      mass,
      radius,
      isBlackHole: spawnKind === 'blackhole',
      position: activeDrag.position,
      velocity: activeDrag.velocity
    },
    {
      G: engine.config.G,
      softening: engine.config.softening,
      steps: 80,
      stepDt: 0.12,
      substeps: 2,
      enableCollisions: engine.config.enableCollisions,
      enableRelativity: engine.config.enableRelativity,
      enableTidalDisruption: engine.config.enableTidalDisruption,
      symplecticScheme: engine.config.symplecticScheme,
      theta: engine.config.theta
    }
  );

  scene.setPredictedOrbit(predicted, radius, color);

  orbitPreviewHud.classList.remove('escape', 'collision');
  orbitPreviewHud.classList.add('visible');
  orbitPreviewHud.setAttribute('aria-hidden', 'false');

  if (predicted.classification === 'collision') {
    orbitPreviewHud.classList.add('collision');
    orbitPreviewStatus.textContent = t('toast.orbitPredCollision', currentLocale, {
      name: predicted.collisionBodyName ?? t('cmd.catBody', currentLocale)
    });
  } else if (predicted.rocheWarning) {
    orbitPreviewHud.classList.add('collision');
    orbitPreviewStatus.textContent = t('toast.orbitPredRoche', currentLocale, {
      name: predicted.rocheBodyName ?? t('side.kindBlackhole', currentLocale)
    });
  } else if (predicted.classification === 'escape') {
    orbitPreviewHud.classList.add('escape');
    orbitPreviewStatus.textContent = t('toast.orbitPredEscape', currentLocale);
  } else {
    orbitPreviewStatus.textContent = t('toast.orbitPredBound', currentLocale);
  }

  // Hiển thị vận tốc tương đối đồng nhất hệ quy chiếu với v_esc (không còn nghịch lý!)
  orbitPreviewMetrics.textContent = t('toast.orbitSpeed', currentLocale, {
    v: predicted.relativeLaunchSpeed.toFixed(1),
    e: predicted.escapeSpeed.toFixed(1)
  });
}

function updateSchemeButtonsUi(scheme: SymplecticScheme): void {
  for (const btn of schemeButtons) {
    const active = btn.dataset.scheme === scheme;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
}

function updateIntegratorButtonsUi(mode: IntegratorMode): void {
  for (const btn of integratorButtons) {
    const active = btn.dataset.integrator === mode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
}

function updatePresetActiveState(): void {
  for (const [id, btn] of presetButtons.entries()) {
    const active = id === activePresetId;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
}

function initPresetListOnce(): void {
  presetListEl.replaceChildren();
  presetButtons.clear();
  for (const preset of CELESTIA_PRESETS) {
    const loc = getPresetLocalized(preset, currentLocale);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'scene-item';
    btn.style.setProperty('--star', getSceneScript(preset.id).star);
    btn.setAttribute('aria-pressed', 'false');

    const nameSpan = document.createElement('span');
    nameSpan.className = 'preset-name';
    nameSpan.textContent = loc.name;
    const desc = document.createElement('span');
    desc.className = 'preset-desc';
    desc.textContent = loc.description;

    btn.append(nameSpan, desc);
    btn.addEventListener('click', () => {
      setProgrammeOpen(false, true);
      changeScene(preset.id);
    });
    presetListEl.appendChild(btn);
    presetButtons.set(preset.id, btn);
  }
}

function refreshPresetListTranslations(): void {
  for (const preset of CELESTIA_PRESETS) {
    const btn = presetButtons.get(preset.id);
    if (!btn) continue;
    const loc = getPresetLocalized(preset, currentLocale);
    const nameEl = btn.querySelector('.preset-name');
    const descEl = btn.querySelector('.preset-desc');
    if (nameEl) nameEl.textContent = loc.name;
    if (descEl) descEl.textContent = loc.description;
  }
}

/** Tên cảnh, lời dẫn, màu ngôi sao: mọi thứ đổi khi sang cảnh khác. */
function openSceneStory(): void {
  mergedInScene = false;
  saidRewind = false;
  lastCloseSaidAt.clear();
  lastRadialForStory.clear();
  bodyNames.clear();
  survival.reset(activePresetId ?? 'custom');
  const script = getSceneScript(activePresetId);
  document.documentElement.style.setProperty('--star', script.star);
  timeWheel.setColor(script.star);
  sceneNameEl.textContent = getActiveSystemDisplayName();
  narrator.setScene(...sceneNarration());
  refreshTray();
}

function sceneNarration(): [string, string[]] {
  const lines = getSceneLines(activePresetId, currentLocale);
  const preset = CELESTIA_PRESETS.find((p) => p.id === activePresetId);
  if (preset) return [getPresetLocalized(preset, currentLocale).description, lines];
  return [lines[0], lines.slice(1)];
}

/** Khay thả: lúc nhắm thì chỉ cách bắn, lúc rảnh thì nhắc kỷ lục của cảnh. */
function refreshTray(): void {
  const best = survival.record();
  trayTextEl.textContent = spawnMode
    ? t('drop.aim', currentLocale)
    : best > 0
      ? `${t('drop.title', currentLocale)}. ${t('say.best', currentLocale, { laps: lapsText(best) })}`
      : t('drop.title', currentLocale);
  btnDropCancel.classList.toggle('hidden', !spawnMode);
}

/** Hạ màn, đổi cảnh, kéo màn. Máy quay lùi nhẹ vào chỗ. */
let curtainTimer: number | null = null;
function changeScene(presetId: string): void {
  if (curtainTimer !== null) window.clearTimeout(curtainTimer);
  pushUndoSnapshot(
    t('toast.beforeScene', currentLocale, {
      name: getPresetLocalized(CELESTIA_PRESETS.find((p) => p.id === presetId)!, currentLocale).name
    })
  );
  if (calmMotion.matches) {
    loadPreset(presetId);
    return;
  }
  curtainEl.classList.remove('open');
  curtainTimer = window.setTimeout(() => {
    curtainTimer = null;
    loadPreset(presetId);
    scene.glideIn(1.45, 0.35, 3.2);
    curtainEl.classList.add('open');
  }, 320);
}

function applyCameraForPreset(preset: CelestialPreset): void {
  const cam = preset.recommendedCamera;
  if (cam) {
    const k = window.innerHeight > window.innerWidth ? (cam.portraitDistance ?? 1) : 1;
    scene.setCameraView({ x: cam.position.x * k, y: cam.position.y * k, z: cam.position.z * k }, cam.target);
  } else {
    scene.resetCamera();
  }
}

function loadPreset(presetId: string): void {
  cancelPendingInteractions();
  const preset = CELESTIA_PRESETS.find((p) => p.id === presetId) ?? CELESTIA_PRESETS[0];
  activePresetId = preset.id;
  activeSystemLabel = preset.name;
  lastSharedSystem = null;
  lastImportedSnapshot = null;
  lastRadialSignByBody.clear();
  if (window.location.hash.startsWith('#sys=')) {
    safeReplaceHistory(window.location.pathname + window.location.search);
  }

  const softening = preset.defaultSoftening ?? 0.18;
  const enableCollisions = preset.defaultCollisions ?? true;
  const enableTrails = preset.defaultTrails ?? true;
  const enableRelativity = preset.defaultRelativity ?? false;
  const enableGravitationalWaves = preset.defaultGravitationalWaves ?? false;
  const enableTidalDisruption = preset.defaultTidalDisruption ?? false;
  const scheme: SymplecticScheme = preset.recommendedScheme ?? 'verlet';
  const speed = preset.recommendedSpeed ?? 1.0;

  reverseTime = false;
  reverseYoshidaStableSec = 0;
  stepAccumulator = 0;
  userSpawnedIds.clear();
  recentEventKinds.clear();

  timeScale = speed;
  syncClock();

  inputGravity.value = String(preset.defaultG);
  labelGravity.textContent = preset.defaultG.toFixed(2);
  scene.setGravityConstant(preset.defaultG);

  inputTheta.value = '0.65';
  labelTheta.textContent = '0.65';

  chkCollisions.checked = enableCollisions;
  chkTrails.checked = enableTrails;
  chkRelativity.checked = enableRelativity;
  chkGw.checked = enableGravitationalWaves;
  chkTidal.checked = enableTidalDisruption;
  scene.setShowTrails(enableTrails);
  updateSchemeButtonsUi(scheme);
  updateIntegratorButtonsUi('auto');

  // Tự động bật biểu đồ Sóng GW khi mở preset LIGO Merger để quan sát tức thì!
  if (preset.id === 'binary-black-hole-merger') {
    setChartModeUi('gw');
    chkGravityWell.checked = true;
    scene.setGravityWellEnabled(true);
  } else if (energyChart.getMode() === 'gw') {
    setChartModeUi('energy');
  }

  // Reset lớp Synodic & Camera Đồng Quay theo preset mới (tránh kẹt góc xoay khi chuyển sang Thiên Hà / Số 8)
  chkSynodic.checked = preset.id === 'lagrange-trojans';
  scene.setShowSynodicOverlay(chkSynodic.checked);
  chkCoRotating.checked = false;
  scene.setCoRotatingFrame(false);

  followingId = null;
  scene.setFollowBody(null);
  inspector.resetForNewSystem();
  scene.clearTransientEffects();
  applyCameraForPreset(preset);
  energyChart.clear();
  applyAsteroidBeltForPreset(preset.id);

  engine.loadSeeds(
    preset.bodies(),
    {
      G: preset.defaultG,
      softening,
      theta: 0.65,
      integratorMode: 'auto',
      symplecticScheme: scheme,
      enableCollisions,
      enableTrails,
      enableRelativity,
      enableGravitationalWaves,
      enableTidalDisruption
    },
    chkOctree.checked,
    chkVectors.checked
  );

  updatePresetActiveState();
  openSceneStory();
}

function loadCustomSeedsSystem(
  seeds: NonNullable<ReturnType<typeof decodeSystemFromHash>>['seeds'],
  cfg: Partial<SimulationConfig>,
  label: string,
  opts?: {
    timeScale?: number;
    reverseTime?: boolean;
    visuals?: LabVisualSettings;
    presetId?: string | null;
    preserveImportState?: boolean;
    camera?: {
      position: { x: number; y: number; z: number };
      target: { x: number; y: number; z: number };
    };
  }
): void {
  cancelPendingInteractions();
  activePresetId = opts?.presetId ?? null;
  activeSystemLabel = label;
  if (!opts?.preserveImportState) {
    lastImportedSnapshot = null;
  }
  lastRadialSignByBody.clear();
  reverseTime = Boolean(opts?.reverseTime);
  reverseYoshidaStableSec = 0;
  stepAccumulator = 0;
  userSpawnedIds.clear();
  recentEventKinds.clear();

  // Reset toàn bộ về default chuẩn trước khi áp patch để tránh rò rỉ config từ preset cũ!
  const fullConfig: Partial<SimulationConfig> = {
    G: cfg.G ?? 1.0,
    softening: cfg.softening ?? 0.18,
    theta: cfg.theta ?? 0.65,
    integratorMode: cfg.integratorMode ?? 'auto',
    symplecticScheme: cfg.symplecticScheme ?? 'verlet',
    enableCollisions: cfg.enableCollisions ?? true,
    enableTrails: cfg.enableTrails ?? true,
    enableRelativity: cfg.enableRelativity ?? false,
    enableGravitationalWaves: cfg.enableGravitationalWaves ?? false,
    enableTidalDisruption: cfg.enableTidalDisruption ?? false
  };

  const nextSpeed = opts?.timeScale ?? 1.0;
  timeScale = nextSpeed;
  syncClock();

  inputGravity.value = String(fullConfig.G);
  labelGravity.textContent = (fullConfig.G ?? 1.0).toFixed(2);
  scene.setGravityConstant(fullConfig.G ?? 1.0);

  inputTheta.value = String(fullConfig.theta);
  labelTheta.textContent = (fullConfig.theta ?? 0.65).toFixed(2);

  chkCollisions.checked = Boolean(fullConfig.enableCollisions);
  chkTrails.checked = Boolean(fullConfig.enableTrails);
  chkRelativity.checked = Boolean(fullConfig.enableRelativity);
  chkGw.checked = Boolean(fullConfig.enableGravitationalWaves);
  chkTidal.checked = Boolean(fullConfig.enableTidalDisruption);
  scene.setShowTrails(Boolean(fullConfig.enableTrails));

  if (opts?.visuals) {
    applyVisualSettings(opts.visuals);
  }

  updateIntegratorButtonsUi(fullConfig.integratorMode ?? 'auto');
  updateSchemeButtonsUi(fullConfig.symplecticScheme ?? 'verlet');

  followingId = null;
  scene.setFollowBody(null);
  inspector.resetForNewSystem();
  scene.clearTransientEffects();
  if (opts?.camera) {
    scene.setCameraView(opts.camera.position, opts.camera.target);
  } else {
    scene.resetCamera();
  }
  energyChart.clear();
  applyAsteroidBeltForPreset(activePresetId);

  engine.loadSeeds(seeds, fullConfig, chkOctree.checked, chkVectors.checked);
  updatePresetActiveState();
  openSceneStory();
}

function loadSharedSystem(decoded: NonNullable<ReturnType<typeof decodeSystemFromHash>>): void {
  lastSharedSystem = decoded;
  loadCustomSeedsSystem(decoded.seeds, decoded, t('toast.sharedSystemLabel', currentLocale));
  showToast(t('toast.sharedSystemLoaded', currentLocale));
}

function bodyMetaText(mass: number, speed: number): string {
  return t('body.meta', currentLocale, { m: formatBodyMass(mass), v: speed.toFixed(1) });
}

function renderBodyList(): void {
  dom.btnClearFollow.classList.toggle('hidden', followingId === null);
  const snap = engine.getSnapshot();
  const displayLimit = 40;
  const entries = engine.getTopBodiesForList(displayLimit);

  if (snap.count > displayLimit) {
    bodyListNoteEl.textContent = t('side.bodiesNote', currentLocale, {
      shown: entries.length,
      total: snap.count.toLocaleString(currentLocale === 'en' ? 'en-US' : 'vi-VN')
    });
    bodyListNoteEl.classList.remove('hidden');
  } else {
    bodyListNoteEl.classList.add('hidden');
  }

  const frag = document.createDocumentFragment();
  for (const body of entries) {
    const li = document.createElement('li');
    const cls = ['body-item'];
    if (followingId === body.id) cls.push('following');
    if (inspector.getSelectedBodyId() === body.id) cls.push('selected');
    li.className = cls.join(' ');
    li.dataset.bodyId = body.id;

    // Dùng nút <button> semantic để người dùng bàn phím có thể mở Body Inspector bằng Tab + Enter/Space
    const selectBtn = document.createElement('button');
    selectBtn.type = 'button';
    selectBtn.className = 'body-select-btn';
    selectBtn.dataset.action = 'select';
    selectBtn.dataset.bodyId = body.id;
    selectBtn.setAttribute('aria-pressed', String(inspector.getSelectedBodyId() === body.id));

    const dot = document.createElement('span');
    dot.className = `body-dot ${body.isBlackHole ? 'blackhole' : ''}`;
    dot.style.backgroundColor = body.color;

    const info = document.createElement('span');
    info.className = 'body-info';

    const nameRow = document.createElement('span');
    nameRow.className = 'body-name-row';
    const nameSpan = document.createElement('span');
    nameSpan.className = 'body-name';
    nameSpan.textContent = body.name;
    nameRow.appendChild(nameSpan);

    if (body.isBlackHole || body.isStar) {
      const badge = document.createElement('span');
      badge.className = `body-badge ${body.isBlackHole ? 'bh' : 'star'}`;
      badge.textContent = body.isBlackHole
        ? t('body.badgeBh', currentLocale)
        : t('body.badgeStar', currentLocale);
      nameRow.appendChild(badge);
    }

    const metaSpan = document.createElement('span');
    metaSpan.className = 'body-meta';
    metaSpan.dataset.metaFor = body.id;
    metaSpan.textContent = bodyMetaText(body.mass, body.speed);

    info.append(nameRow, metaSpan);
    selectBtn.append(dot, info);

    const actions = document.createElement('div');
    actions.className = 'body-actions';

    const followBtn = document.createElement('button');
    followBtn.type = 'button';
    followBtn.className = `mini-btn ${followingId === body.id ? 'active' : ''}`;
    followBtn.dataset.action = 'follow';
    followBtn.dataset.bodyId = body.id;
    followBtn.title = t('body.followTitle', currentLocale);
    followBtn.setAttribute('aria-label', t('body.followAria', currentLocale, { name: body.name }));
    followBtn.setAttribute('aria-pressed', String(followingId === body.id));
    followBtn.innerHTML = ICONS.target;

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'mini-btn danger';
    deleteBtn.dataset.action = 'delete';
    deleteBtn.dataset.bodyId = body.id;
    deleteBtn.title = t('body.deleteTitle', currentLocale);
    deleteBtn.setAttribute('aria-label', t('body.deleteAria', currentLocale, { name: body.name }));
    deleteBtn.innerHTML = ICONS.trash;

    actions.append(followBtn, deleteBtn);
    li.append(selectBtn, actions);
    frag.appendChild(li);
  }
  bodyListEl.replaceChildren(frag);
}

bodyListEl.addEventListener('click', (event) => {
  const el = event.target as HTMLElement | null;
  if (!el) return;
  const actionBtn = el.closest<HTMLButtonElement>('button[data-action]');
  if (!actionBtn) return;
  const bodyId = actionBtn.dataset.bodyId;
  const action = actionBtn.dataset.action;
  if (!bodyId || !action) return;

  if (action === 'select') {
    inspector.selectBody(bodyId);
  } else if (action === 'follow') {
    followingId = followingId === bodyId ? null : bodyId;
    scene.setFollowBody(followingId);
    renderBodyList();
    inspector.syncFields(false);
  } else if (action === 'delete') {
    pushUndoSnapshot(t('toast.deleteBodyAction', currentLocale));
    engine.removeBody(bodyId, chkOctree.checked, chkVectors.checked);
    if (followingId === bodyId) {
      followingId = null;
      scene.setFollowBody(null);
    }
    if (inspector.getSelectedBodyId() === bodyId) {
      inspector.selectBody(null);
    }
  }
});

function scheduleConfigPatch(patch: Partial<SimulationConfig>, includeDiagnostics = false): void {
  if (includeDiagnostics) {
    if (configPatchRafId !== null) {
      cancelAnimationFrame(configPatchRafId);
      configPatchRafId = null;
    }
    pendingConfigPatch = null;
    engine.updateConfig(patch, chkOctree.checked, true, chkVectors.checked);
    return;
  }

  pendingConfigPatch = { ...(pendingConfigPatch ?? {}), ...patch };
  if (configPatchRafId === null) {
    configPatchRafId = requestAnimationFrame(() => {
      configPatchRafId = null;
      if (pendingConfigPatch) {
        const req = pendingConfigPatch;
        pendingConfigPatch = null;
        engine.updateConfig(req, chkOctree.checked, false, chkVectors.checked);
      }
    });
  }
}

// Thời gian: một con số duy nhất, dương là đi tới, âm là quay ngược, 0 là đứng yên
function currentRate(): number {
  return isPlaying ? (reverseTime ? -timeScale : timeScale) : 0;
}

function describeRate(rate: number): string {
  if (rate === 0) return t('wheel.still', currentLocale);
  const a = Math.abs(rate);
  const back = rate < 0;
  if (Math.abs(a - 1) < 0.01) return t(back ? 'wheel.backNormal' : 'wheel.normal', currentLocale);
  if (a < 1) {
    return t(back ? 'wheel.backSlow' : 'wheel.slow', currentLocale, { n: Math.round(a * 100) });
  }
  const n = a.toLocaleString(currentLocale === 'en' ? 'en-US' : 'vi-VN', { maximumFractionDigits: 1 });
  return t(back ? 'wheel.backFast' : 'wheel.fast', currentLocale, { n });
}

/** Đưa mọi thứ trên màn hình về đúng nhịp thời gian đang chạy. */
function syncClock(): void {
  const rate = currentRate();
  timeWheel.setRate(rate);
  rateTextEl.textContent = describeRate(rate);
  btnPlay.dataset.playing = String(isPlaying);
  btnPlay.setAttribute('aria-pressed', String(isPlaying));
  const iconSlot = btnPlay.querySelector('.icon-slot');
  if (iconSlot) iconSlot.innerHTML = isPlaying ? ICONS.pause : ICONS.play;
  playLabelEl.textContent = t(isPlaying ? 'wheel.pause' : 'wheel.play', currentLocale);
  scene.setSimulationPaused(!isPlaying);
}

function setRate(rate: number): void {
  const wasBack = isPlaying && reverseTime;
  if (rate === 0) {
    isPlaying = false;
  } else {
    isPlaying = true;
    timeScale = Math.abs(rate);
    reverseTime = rate < 0;
  }
  if (reverseTime !== wasBack) {
    stepAccumulator = 0;
    lastRadialSignByBody.clear();
  }
  if (!reverseTime) reverseYoshidaStableSec = 0;
  syncClock();
  if (rate < 0) {
    firstSteps.did('wheel');
    if (!saidRewind) {
      saidRewind = true;
      narrator.say(t(mergedInScene ? 'say.rewindMerged' : 'say.rewind', currentLocale));
    }
  }
}

function togglePlay(): void {
  isPlaying = !isPlaying;
  syncClock();
}

function toggleReverseTime(): void {
  setRate(reverseTime ? timeScale : -timeScale);
}

const timeWheel = new TimeWheel({
  root: dom.timeWheelEl,
  canvas: dom.timeWheelCanvas,
  describe: describeRate,
  onRate: setRate
});

function updateAudioUi(): void {
  const on = audio.isEnabled;
  btnAudio.classList.toggle('active', on);
  audioIconEl.innerHTML = on ? ICONS.volumeOn : ICONS.volumeOff;
  audioLabelEl.textContent = t(on ? 'top.audioOn' : 'top.audioOff', currentLocale);
}

async function toggleAudio(): Promise<void> {
  const enabled = await audio.setEnabled(!audio.isEnabled);
  updateAudioUi();
  showToast(t(enabled ? 'toast.audioOn' : 'toast.audioOff', currentLocale));
}

function toggleAutoOrbit(): void {
  autoOrbit = !autoOrbit;
  scene.setAutoRotate(autoOrbit);
  btnAutoOrbit.classList.toggle('active', autoOrbit);
  btnAutoOrbit.setAttribute('aria-pressed', String(autoOrbit));
  showToast(t(autoOrbit ? 'toast.autoOrbitOn' : 'toast.autoOrbitOff', currentLocale));
}

function setZenMode(enabled: boolean): void {
  zenMode = enabled;
  appShellEl.classList.toggle('zen-mode', zenMode);
  btnExitZen.classList.toggle('hidden', !zenMode);
  btnZen.classList.toggle('active', zenMode);
  btnZen.setAttribute('aria-pressed', String(zenMode));
  if (zenMode) {
    setMoreMenuOpen(false);
    setProgrammeOpen(false);
    showToast(t('toast.zenOn', currentLocale));
  }
}

function updateRecordUi(recording: boolean): void {
  btnRecord.classList.toggle('recording', recording);
  recordLabelEl.textContent = t(recording ? 'top.recordStop' : 'top.record', currentLocale);
  recBadgeEl.classList.toggle('hidden', !recording);
}

function toggleVideoRecording(): void {
  if (videoRecorder.isRecording) {
    videoRecorder.stop();
    updateRecordUi(false);
    return;
  }
  recTimerEl.textContent = t('rec.time', currentLocale, { time: '00:00' });
  const audioStream = audio.getAudioStream();
  const started = videoRecorder.start(
    scene.getCanvasElement(),
    (blob, durationSec, ext) => {
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `celestia-lab-${activePresetId ?? 'custom'}.${ext}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast(
        t('toast.recSaved', currentLocale, {
          ext: ext.toUpperCase(),
          sec: durationSec.toFixed(1)
        })
      );
    },
    (errMsg) => {
      updateRecordUi(false);
      showToast(errMsg);
    },
    audioStream,
    currentLocale
  );
  if (started) {
    updateRecordUi(true);
    showToast(t(audioStream ? 'toast.recStartedAudio' : 'toast.recStartedSilent', currentLocale));
  }
}

function setSymplecticScheme(scheme: SymplecticScheme): void {
  engine.updateConfig({ symplecticScheme: scheme }, chkOctree.checked, true, chkVectors.checked);
  updateSchemeButtonsUi(scheme);
}

function setIntegratorMode(mode: IntegratorMode): void {
  engine.updateConfig({ integratorMode: mode }, chkOctree.checked, true, chkVectors.checked);
  updateIntegratorButtonsUi(mode);
}

function setSpawnKind(kind: BodyKind, fromTemplate = false): void {
  spawnKind = kind;
  for (const btn of spawnKindButtons) {
    const active = btn.dataset.spawnKind === kind;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
  if (!fromTemplate) {
    hrButtons.forEach((b) => {
      b.classList.remove('active');
      b.setAttribute('aria-pressed', 'false');
    });
    if (kind === 'planet') {
      inputSpawnMass.value = '2.5';
      inputSpawnRadius.value = '0.85';
      inputSpawnColor.value = '#38bdf8';
    } else if (kind === 'star') {
      inputSpawnMass.value = '220';
      inputSpawnRadius.value = '2.1';
      inputSpawnColor.value = '#fbbf24';
    } else {
      inputSpawnMass.value = '650';
      inputSpawnRadius.value = '2.9';
      inputSpawnColor.value = '#fb923c';
    }
    labelSpawnMass.textContent = Number(inputSpawnMass.value).toFixed(1);
    labelSpawnRadius.textContent = Number(inputSpawnRadius.value).toFixed(2);
  }
  updateSpawnButtonLabel();
  updatePredictedOrbitVisual();
}

function applyHrTemplate(templateId: string): void {
  const tpl = HR_TEMPLATES[templateId];
  if (!tpl) return;
  hrButtons.forEach((b) => {
    const active = b.dataset.hr === templateId;
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', String(active));
  });
  inputSpawnMass.value = String(tpl.mass);
  inputSpawnRadius.value = String(tpl.radius);
  inputSpawnColor.value = tpl.color;
  labelSpawnMass.textContent = Number(inputSpawnMass.value).toFixed(1);
  labelSpawnRadius.textContent = Number(inputSpawnRadius.value).toFixed(2);
  setSpawnKind(tpl.kind, true);
  if (!spawnMode) toggleSpawnMode(true);
}

function updateSpawnButtonLabel(): void {
  const kindKey =
    spawnKind === 'blackhole'
      ? 'side.kindBlackhole'
      : spawnKind === 'star'
        ? 'side.kindStar'
        : 'side.kindPlanet';
  const kindText = t(kindKey, currentLocale).toLowerCase();
  spawnModeLabel.textContent = spawnMode
    ? t('side.spawnOff', currentLocale)
    : t('side.spawnOn', currentLocale, { kind: kindText });
}

function toggleSpawnMode(force?: boolean): void {
  spawnMode = force ?? !spawnMode;
  scene.setSpawnMode(spawnMode);
  btnSpawnMode.classList.toggle('active', spawnMode);
  btnSpawnMode.setAttribute('aria-pressed', String(spawnMode));
  updateSpawnButtonLabel();
  refreshTray();
  if (spawnMode) {
    setProgrammeOpen(false);
  } else {
    clearActiveHrTemplateChip();
    activeDrag = null;
    hideOrbitPreviewHud();
  }
}

// Accessible Help Modal với Focus Trap hoàn chỉnh + inert cho toàn bộ nền (kể cả btnExitZen)
function setHelpModalOpen(open: boolean): void {
  if (open && commandPalette.isOpen()) {
    commandPalette.setOpen(false);
  }
  if (open) setMoreMenuOpen(false);
  const wasOpen = !helpModalEl.classList.contains('hidden');
  if (open && !wasOpen) {
    lastFocusedBeforeModal =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }
  helpModalEl.classList.toggle('hidden', !open);
  setBackgroundInert(open);
  if (open) {
    btnCloseHelp.focus();
  } else if (wasOpen) {
    const restoreTarget = isElementFocusable(lastFocusedBeforeModal)
      ? lastFocusedBeforeModal
      : btnMore;
    if (isElementFocusable(restoreTarget)) {
      restoreTarget.focus();
    }
    lastFocusedBeforeModal = null;
  }
}

// Command Palette (Ctrl+K) với Focus/Inert & tìm kiếm mờ không dấu tiếng Việt
function buildCommandPaletteItems(): CommandPaletteItem[] {
  return buildCommandItems({
    getLocale: () => currentLocale,
    isProMode: () => workspaceMode.getMode() === 'pro',
    isPlaying: () => isPlaying,
    isReverseTime: () => reverseTime,
    isZenMode: () => zenMode,
    isRecording: () => videoRecorder.isRecording,
    isRelativityChecked: () => chkRelativity.checked,
    isGwChecked: () => chkGw.checked,
    isSynodicChecked: () => chkSynodic.checked,
    isCoRotatingChecked: () => chkCoRotating.checked,
    isAsteroidBeltChecked: () => chkAsteroidBelt.checked,
    listBookmarks: () => bookmarkStore.list(),
    listTopBodies: () => engine.getTopBodiesForList(20),
    formatBodyMass,
    onLoadPreset: (presetId) => changeScene(presetId),
    onLoadBookmark: (id, name) => {
      const parsed = bookmarkStore.parseEntry(id);
      if (!parsed) return;
      pushUndoSnapshot(t('toast.beforeBookmark', currentLocale, { name }));
      lastSharedSystem = null;
      lastImportedSnapshot = parsed;
      loadCustomSeedsSystem(parsed.seeds, parsed.config, parsed.label, {
        timeScale: parsed.timeScale,
        reverseTime: parsed.reverseTime,
        visuals: parsed.visuals,
        camera: parsed.camera,
        preserveImportState: true
      });
      showToast(t('toast.bmLoaded', currentLocale, { name }));
    },
    onFocusBody: (id) => {
      followingId = id;
      scene.setFollowBody(id);
      inspector.selectBody(id);
    },
    onTogglePlay: () => togglePlay(),
    onToggleReverse: () => toggleReverseTime(),
    onUndo: () => triggerUndo(),
    onRedo: () => triggerRedo(),
    onToggleRelativity: () => {
      chkRelativity.checked = !chkRelativity.checked;
      chkRelativity.dispatchEvent(new Event('change'));
    },
    onToggleGw: () => {
      chkGw.checked = !chkGw.checked;
      chkGw.dispatchEvent(new Event('change'));
    },
    onToggleSynodic: () => {
      chkSynodic.checked = !chkSynodic.checked;
      chkSynodic.dispatchEvent(new Event('change'));
    },
    onToggleCoRotating: () => {
      chkCoRotating.checked = !chkCoRotating.checked;
      chkCoRotating.dispatchEvent(new Event('change'));
    },
    onToggleAsteroidBelt: () => {
      chkAsteroidBelt.checked = !chkAsteroidBelt.checked;
      chkAsteroidBelt.dispatchEvent(new Event('change'));
    },
    onSetQualityTier: (tier) => setQualityTierUi(tier),
    onExportCsv: () => triggerCsvExport(),
    onSnapshot: () => triggerSnapshotDownload(),
    onToggleRecord: () => toggleVideoRecording(),
    onToggleZen: () => setZenMode(!zenMode),
    onToggleLanguage: () => toggleLanguage(),
    onToggleWorkspaceMode: () => {
      workspaceMode.toggle();
    },
    onReplayTour: () => firstSteps.start()
  });
}

const commandPalette = new CommandPaletteController(
  cmdModalEl,
  cmdInputEl,
  cmdListEl,
  buildCommandPaletteItems,
  (open) => {
    if (open) setMoreMenuOpen(false);
    setBackgroundInert(open);
  }
);

function triggerUndo(): void {
  if (!historyStack.canUndo()) {
    showToast(t('toast.undoEmpty', currentLocale));
    return;
  }
  const prev = historyStack.undo(captureCurrentMemento(t('toast.currentState', currentLocale)));
  if (prev) restoreMemento(prev, t('toast.undone', currentLocale));
}

function triggerRedo(): void {
  if (!historyStack.canRedo()) {
    showToast(t('toast.redoEmpty', currentLocale));
    return;
  }
  const next = historyStack.redo(captureCurrentMemento(t('toast.currentState', currentLocale)));
  if (next) restoreMemento(next, t('toast.redone', currentLocale));
}

function triggerCsvExport(): void {
  downloadTelemetryCsv(energyChart, activePresetId, currentLocale, showToast);
}

function resetCurrentSystem(): void {
  if (lastSharedSystem) {
    loadSharedSystem(lastSharedSystem);
  } else if (lastImportedSnapshot) {
    loadCustomSeedsSystem(
      lastImportedSnapshot.seeds,
      lastImportedSnapshot.config,
      lastImportedSnapshot.label,
      {
        timeScale: lastImportedSnapshot.timeScale,
        reverseTime: lastImportedSnapshot.reverseTime,
        visuals: lastImportedSnapshot.visuals,
        camera: lastImportedSnapshot.camera,
        preserveImportState: true
      }
    );
    showToast(t('toast.resetImported', currentLocale, { label: lastImportedSnapshot.label }));
  } else {
    loadPreset(activePresetId ?? CELESTIA_PRESETS[0].id);
  }
}

helpModalEl.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab') return;
  const focusables = Array.from(
    helpModalEl.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  );
  if (focusables.length === 0) return;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const active = document.activeElement;
  if (!active || !helpModalEl.contains(active)) {
    e.preventDefault();
    first.focus();
    return;
  }
  if (e.shiftKey && active === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
});

btnPlay.addEventListener('click', () => togglePlay());

btnProgramme.addEventListener('click', () => setProgrammeOpen(programmeEl.classList.contains('hidden')));
btnCloseProgramme.addEventListener('click', () => setProgrammeOpen(false, true));
btnDropCancel.addEventListener('click', () => toggleSpawnMode(false));
btnCloseSidebar.addEventListener('click', () => {
  setSidebarCollapsed(true);
  btnToggleSidebar.focus();
});

btnMore.addEventListener('click', () => setMoreMenuOpen(moreMenuEl.classList.contains('hidden')));
moreMenuEl.addEventListener('click', (e) => {
  if ((e.target as HTMLElement).closest('button')) {
    setMoreMenuOpen(false);
    if (!moreMenuEl.contains(document.activeElement)) return;
    btnMore.focus();
  }
});
document.addEventListener('pointerdown', (e) => {
  if (!(e.target as HTMLElement).closest('.more')) setMoreMenuOpen(false);
});

// Người mới xoay hoặc lại gần cảnh lần đầu
let lookStart: { x: number; y: number } | null = null;
viewport.addEventListener('pointerdown', (e) => {
  lookStart = { x: e.clientX, y: e.clientY };
});
viewport.addEventListener('pointermove', (e) => {
  if (lookStart && e.buttons && !spawnMode && Math.hypot(e.clientX - lookStart.x, e.clientY - lookStart.y) > 40) {
    lookStart = null;
    firstSteps.did('look');
  }
});
viewport.addEventListener('wheel', () => firstSteps.did('look'), { passive: true });

btnReset.addEventListener('click', () => resetCurrentSystem());
btnUndo.addEventListener('click', () => triggerUndo());
btnRedo.addEventListener('click', () => triggerRedo());
btnExportCsv.addEventListener('click', () => triggerCsvExport());
btnCmdPalette.addEventListener('click', () => commandPalette.setOpen(true));

btnSaveBookmark.addEventListener('click', () => {
  if (engine.isEngineLoading()) return;
  const bodies = engine.getAllBodiesForExport();
  if (bodies.length === 0) {
    showToast(t('toast.bmEmpty', currentLocale));
    return;
  }
  if (bodies.length > 400) {
    showToast(t('toast.bmTooLarge', currentLocale));
    return;
  }
  const timeLocale = currentLocale === 'en' ? 'en-US' : 'vi-VN';
  const name =
    inputBookmarkName.value.trim() ||
    `${getActiveSystemDisplayName()} (${new Date().toLocaleTimeString(timeLocale, { hour: '2-digit', minute: '2-digit' })})`;
  const saved = bookmarkStore.save({
    name,
    timeScale,
    reverseTime,
    config: engine.config,
    visuals: getCurrentVisualSettings(),
    camera: scene.getCameraState(),
    bodies
  });
  if (!saved) {
    showToast(t('toast.bmFail', currentLocale));
    return;
  }
  inputBookmarkName.value = '';
  renderBookmarksList();
  showToast(t('toast.bmSaved', currentLocale, { name: saved.name }));
});

btnAutoOrbit.addEventListener('click', () => toggleAutoOrbit());
btnZen.addEventListener('click', () => setZenMode(!zenMode));
btnExitZen.addEventListener('click', () => setZenMode(false));

function triggerSnapshotDownload(): void {
  downloadSnapshotPng(
    () => scene.captureSnapshotDataUrl(),
    activePresetId,
    currentLocale,
    showToast
  );
}

btnSnapshot.addEventListener('click', triggerSnapshotDownload);

btnRecord.addEventListener('click', () => toggleVideoRecording());

// Xuất / Nhập file JSON Snapshot đầy đủ (giữ đủ 1.600+ thiên thể + camera + solver)
btnExportJson.addEventListener('click', () => {
  if (engine.isEngineLoading()) {
    showToast(t('toast.exportLoading', currentLocale));
    return;
  }
  const allBodies = engine.getAllBodiesForExport();
  if (allBodies.length === 0) {
    showToast(t('toast.exportEmpty', currentLocale));
    return;
  }
  const json = serializeLabSnapshot({
    label: getActiveSystemDisplayName(),
    timeScale,
    reverseTime,
    config: engine.config,
    visuals: getCurrentVisualSettings(),
    camera: scene.getCameraState(),
    bodies: allBodies
  });
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `celestia-lab-${activePresetId ?? 'snapshot'}.celestia.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  showToast(
    t('toast.exportDone', currentLocale, {
      count: allBodies.length.toLocaleString(currentLocale === 'en' ? 'en-US' : 'vi-VN')
    })
  );
});

btnImportJson.addEventListener('click', () => inputImportJson.click());
inputImportJson.addEventListener('change', async () => {
  const file = inputImportJson.files?.[0];
  inputImportJson.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = parseLabSnapshot(text);
    if (!parsed) {
      showToast(t('toast.importInvalid', currentLocale));
      return;
    }
    pushUndoSnapshot(t('toast.beforeImport', currentLocale, { label: parsed.label }));
    lastSharedSystem = null;
    lastImportedSnapshot = parsed;
    if (window.location.hash.startsWith('#sys=')) {
      safeReplaceHistory(window.location.pathname + window.location.search);
    }
    loadCustomSeedsSystem(parsed.seeds, parsed.config, parsed.label, {
      timeScale: parsed.timeScale,
      reverseTime: parsed.reverseTime,
      visuals: parsed.visuals,
      camera: parsed.camera,
      preserveImportState: true
    });
    showToast(
      t('toast.importDone', currentLocale, {
        label: parsed.label,
        count: parsed.seeds.length.toLocaleString(currentLocale === 'en' ? 'en-US' : 'vi-VN')
      })
    );
  } catch {
    showToast(t('toast.importError', currentLocale));
  }
});

btnAudio.addEventListener('click', () => {
  void toggleAudio();
});

btnHelp.addEventListener('click', () => setHelpModalOpen(true));
btnCloseHelp.addEventListener('click', () => setHelpModalOpen(false));
helpModalEl.addEventListener('click', (e) => {
  if (e.target === helpModalEl) setHelpModalOpen(false);
});

btnToggleSidebar.addEventListener('click', () => {
  const nextCollapsed = !sidebarEl.classList.contains('collapsed');
  if (!nextCollapsed && isMobileViewport()) {
    // Đóng Inspector & Mission Card trên mobile khi mở Sidebar tránh đè chồng nhau
    if (inspector.getSelectedBodyId()) inspector.selectBody(null);
    if (missions.isOpen()) missions.toggle(false);
  }
  setSidebarCollapsed(nextCollapsed);
});

btnSpawnMode.addEventListener('click', () => toggleSpawnMode());

btnClearFollow.addEventListener('click', () => {
  followingId = null;
  scene.setFollowBody(null);
  renderBodyList();
  inspector.syncFields(false);
});

btnShare.addEventListener('click', async () => {
  if (engine.isEngineLoading()) {
    showToast(t('toast.exportLoading', currentLocale));
    return;
  }
  const totalCount = engine.getSnapshot().count;
  if (totalCount === 0) {
    showToast(t('toast.shareEmpty', currentLocale));
    return;
  }

  const bodies = engine.getBodiesForShare(40);
  const encoded = encodeSystemToHashDetailed(
    {
      G: engine.config.G,
      softening: engine.config.softening,
      theta: engine.config.theta,
      integratorMode: engine.config.integratorMode,
      symplecticScheme: engine.config.symplecticScheme,
      enableCollisions: engine.config.enableCollisions,
      enableTrails: engine.config.enableTrails,
      enableRelativity: engine.config.enableRelativity,
      enableGravitationalWaves: engine.config.enableGravitationalWaves,
      enableTidalDisruption: engine.config.enableTidalDisruption
    },
    bodies,
    totalCount
  );

  // Nếu hệ bị cắt bớt (> 40 vật), KHÔNG ghi đè thanh địa chỉ gốc (tránh F5 làm mất thiên hà 1.600 sao!)
  if (!encoded.truncated) {
    safeReplaceHistory(encoded.hash);
  }
  const shareUrl = `${window.location.origin}${window.location.pathname}${window.location.search}${encoded.hash}`;

  try {
    await navigator.clipboard.writeText(shareUrl);
    if (encoded.truncated) {
      showToast(
        t('toast.shareTruncatedFull', currentLocale, {
          encoded: encoded.encodedCount,
          total: encoded.totalCount
        })
      );
    } else {
      showToast(t('toast.shareCopiedFull', currentLocale));
    }
  } catch {
    showToast(t(encoded.truncated ? 'toast.shareUseJson' : 'toast.shareUpdatedUrl', currentLocale));
  }
});

inputGravity.addEventListener('input', () => {
  const g = Number(inputGravity.value);
  labelGravity.textContent = g.toFixed(2);
  scene.setGravityConstant(g);
  scheduleConfigPatch({ G: g }, false);
  updatePredictedOrbitVisual();
});
inputGravity.addEventListener('change', () => {
  scheduleConfigPatch({ G: Number(inputGravity.value) }, true);
});

inputTheta.addEventListener('input', () => {
  const theta = Number(inputTheta.value);
  labelTheta.textContent = theta.toFixed(2);
  scheduleConfigPatch({ theta }, false);
});
inputTheta.addEventListener('change', () => {
  scheduleConfigPatch({ theta: Number(inputTheta.value) }, true);
});

inputVolume.addEventListener('input', () => {
  const vol = Number(inputVolume.value);
  labelVolume.textContent = `${Math.round(vol * 100)}%`;
  audio.setVolume(vol);
});

for (const btn of schemeButtons) {
  btn.addEventListener('click', () => {
    const scheme = btn.dataset.scheme as SymplecticScheme;
    if (scheme) setSymplecticScheme(scheme);
  });
}

for (const btn of integratorButtons) {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.integrator as IntegratorMode;
    if (mode) setIntegratorMode(mode);
  });
}

for (const btn of spawnKindButtons) {
  btn.addEventListener('click', () => {
    const kind = btn.dataset.spawnKind as BodyKind;
    if (kind) setSpawnKind(kind);
  });
}

for (const btn of hrButtons) {
  btn.addEventListener('click', () => {
    const hrId = btn.dataset.hr;
    if (hrId) applyHrTemplate(hrId);
  });
}

for (const btn of qualityButtons) {
  btn.addEventListener('click', () => {
    const q = btn.dataset.quality as RenderQualityTier;
    if (q) {
      setQualityTierUi(q);
      showToast(t('toast.qualitySwitched', currentLocale, { tier: (btn.textContent ?? '').toLowerCase() }));
    }
  });
}

for (const btn of chartModeButtons) {
  btn.addEventListener('click', () => {
    const m = btn.dataset.chartMode as TelemetryChartMode;
    if (m) setChartModeUi(m);
  });
}

function clearActiveHrTemplateChip(): void {
  hrButtons.forEach((b) => {
    b.classList.remove('active');
    b.setAttribute('aria-pressed', 'false');
  });
}

chkTrails.addEventListener('change', () => {
  scene.setShowTrails(chkTrails.checked);
  engine.updateConfig({ enableTrails: chkTrails.checked }, chkOctree.checked, true, chkVectors.checked);
});

chkCollisions.addEventListener('change', () => {
  engine.updateConfig(
    { enableCollisions: chkCollisions.checked },
    chkOctree.checked,
    true,
    chkVectors.checked
  );
  updatePredictedOrbitVisual();
});

chkRelativity.addEventListener('change', () => {
  userActionCount++;
  engine.updateConfig(
    { enableRelativity: chkRelativity.checked },
    chkOctree.checked,
    true,
    chkVectors.checked
  );
  updatePredictedOrbitVisual();
  showToast(t(chkRelativity.checked ? 'toast.relativityOn' : 'toast.relativityOff', currentLocale));
});

chkGw.addEventListener('change', () => {
  userActionCount++;
  engine.updateConfig(
    { enableGravitationalWaves: chkGw.checked },
    chkOctree.checked,
    true,
    chkVectors.checked
  );
  showToast(t(chkGw.checked ? 'toast.gwOn' : 'toast.gwOff', currentLocale));
});

chkTidal.addEventListener('change', () => {
  userActionCount++;
  engine.updateConfig(
    { enableTidalDisruption: chkTidal.checked },
    chkOctree.checked,
    true,
    chkVectors.checked
  );
  showToast(t(chkTidal.checked ? 'toast.tidalOn' : 'toast.tidalOff', currentLocale));
});

chkHabitable.addEventListener('change', () => {
  scene.setShowHabitableZone(chkHabitable.checked);
  showToast(t(chkHabitable.checked ? 'toast.hzOn' : 'toast.hzOff', currentLocale));
});

chkSynodic.addEventListener('change', () => {
  scene.setShowSynodicOverlay(chkSynodic.checked);
  showToast(t(chkSynodic.checked ? 'toast.synodicOn' : 'toast.synodicOff', currentLocale));
});

chkCoRotating.addEventListener('change', () => {
  scene.setCoRotatingFrame(chkCoRotating.checked);
  showToast(t(chkCoRotating.checked ? 'toast.corotatingOn' : 'toast.corotatingOff', currentLocale));
});

chkAsteroidBelt.addEventListener('change', () => {
  applyAsteroidBeltForPreset(activePresetId);
  showToast(t(chkAsteroidBelt.checked ? 'toast.beltOn' : 'toast.beltOff', currentLocale));
});

chkResonance.addEventListener('change', () => {
  audio.setResonanceEnabled(chkResonance.checked);
  showToast(t(chkResonance.checked ? 'toast.resonanceOn' : 'toast.resonanceOff', currentLocale));
});

chkVectors.addEventListener('change', () => {
  scene.setShowVectors(chkVectors.checked);
  engine.updateConfig({}, chkOctree.checked, false, chkVectors.checked);
  showToast(t(chkVectors.checked ? 'toast.vectorsOn' : 'toast.vectorsOff', currentLocale));
});

chkShaders.addEventListener('change', () => {
  scene.setCustomShadersEnabled(chkShaders.checked);
  showToast(t(chkShaders.checked ? 'toast.shadersOn' : 'toast.shadersOff', currentLocale));
});

chkPredict.addEventListener('change', () => {
  updatePredictedOrbitVisual();
});

chkGravityWell.addEventListener('change', () => {
  scene.setGravityWellEnabled(chkGravityWell.checked);
});

chkOctree.addEventListener('change', () => {
  scene.setShowOctree(chkOctree.checked);
  engine.updateConfig({}, chkOctree.checked, false, chkVectors.checked);
  showToast(t(chkOctree.checked ? 'toast.octreeOn' : 'toast.octreeOff', currentLocale));
});

inputSpawnMass.addEventListener('input', () => {
  clearActiveHrTemplateChip();
  labelSpawnMass.textContent = formatBodyMass(Number(inputSpawnMass.value));
  updatePredictedOrbitVisual();
});

inputSpawnRadius.addEventListener('input', () => {
  clearActiveHrTemplateChip();
  labelSpawnRadius.textContent = Number(inputSpawnRadius.value).toFixed(2);
  updatePredictedOrbitVisual();
});

inputSpawnColor.addEventListener('input', () => {
  clearActiveHrTemplateChip();
  updatePredictedOrbitVisual();
});

window.addEventListener('resize', () => {
  if (isMobileViewport()) {
    const sidebarOpen = !sidebarEl.classList.contains('collapsed');
    if (sidebarOpen && (inspector.getSelectedBodyId() || missions.isOpen())) {
      setSidebarCollapsed(true);
    }
  }
});

window.addEventListener('keydown', (e) => {
  // Phím tắt Ctrl/Cmd + K (Command Palette), Ctrl+Z (Undo), Ctrl+Y / Ctrl+Shift+Z (Redo)
  if (e.ctrlKey || e.metaKey) {
    const k = e.key.toLowerCase();
    if (k === 'k') {
      e.preventDefault();
      if (!helpModalEl.classList.contains('hidden')) setHelpModalOpen(false);
      commandPalette.setOpen(!commandPalette.isOpen());
      return;
    }
    const isTextInput =
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement ||
      e.target instanceof HTMLSelectElement;
    if (!isTextInput && !e.altKey) {
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        triggerUndo();
        return;
      }
      if (k === 'y' || (k === 'z' && e.shiftKey)) {
        e.preventDefault();
        triggerRedo();
        return;
      }
    }
    return;
  }
  if (e.altKey) return;

  if (e.key === 'Escape') {
    if (commandPalette.isOpen()) {
      commandPalette.setOpen(false);
      return;
    }
    // Nếu đang gõ tên thiên thể trong Body Inspector, hoàn tác chuỗi & blur (không đóng Inspector!)
    if (inspector.handleEscapeOnNameInput()) {
      return;
    }
    if (!helpModalEl.classList.contains('hidden')) {
      setHelpModalOpen(false);
    } else if (!moreMenuEl.classList.contains('hidden')) {
      setMoreMenuOpen(false);
      btnMore.focus();
    } else if (!programmeEl.classList.contains('hidden')) {
      setProgrammeOpen(false, true);
    } else if (zenMode) {
      setZenMode(false);
    } else if (inspector.getSelectedBodyId()) {
      inspector.selectBody(null, true);
    } else if (missions.isOpen()) {
      missions.toggle(false, true);
    } else if (spawnMode) {
      toggleSpawnMode(false);
    } else if (firstSteps.isActive()) {
      firstSteps.stop();
    } else if (!sidebarEl.classList.contains('collapsed')) {
      setSidebarCollapsed(true);
      btnToggleSidebar.focus();
    }
    return;
  }

  if (commandPalette.isOpen() || !helpModalEl.classList.contains('hidden')) {
    return;
  }

  if (
    e.target instanceof HTMLInputElement ||
    e.target instanceof HTMLTextAreaElement ||
    e.target instanceof HTMLSelectElement
  ) {
    return;
  }

  if (e.key === '?') {
    e.preventDefault();
    setHelpModalOpen(true);
    return;
  }

  const key = e.key.toLowerCase();
  if (e.code === 'Space') {
    if (e.target instanceof HTMLButtonElement) return;
    e.preventDefault();
    togglePlay();
  } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !e.defaultPrevented) {
    e.preventDefault();
    setRate(nextRateStep(currentRate(), e.key === 'ArrowRight' ? 1 : -1));
  } else if (key === 'p') {
    setProgrammeOpen(programmeEl.classList.contains('hidden'), true);
  } else if (key === 's') {
    toggleSpawnMode();
  } else if (key === 't') {
    toggleReverseTime();
  } else if (key === 'o') {
    toggleAutoOrbit();
  } else if (key === 'h') {
    setZenMode(!zenMode);
  } else if (key === 'l') {
    missions.toggle();
  } else if (key === 'v') {
    chkVectors.checked = !chkVectors.checked;
    chkVectors.dispatchEvent(new Event('change'));
  } else if (key === 'g') {
    chkRelativity.checked = !chkRelativity.checked;
    chkRelativity.dispatchEvent(new Event('change'));
  } else if (key === 'r') {
    resetCurrentSystem();
  } else if (key === 'm') {
    void toggleAudio();
  } else if (key === 'c') {
    const preset = activePresetId
      ? CELESTIA_PRESETS.find((p) => p.id === activePresetId)
      : undefined;
    followingId = null;
    scene.setFollowBody(null);
    if (lastImportedSnapshot?.camera) {
      scene.setCameraView(lastImportedSnapshot.camera.position, lastImportedSnapshot.camera.target);
    } else if (preset) {
      applyCameraForPreset(preset);
    } else {
      scene.resetCamera();
    }
    renderBodyList();
    inspector.syncFields(false);
  }
});

window.addEventListener('hashchange', () => {
  const nextShared = decodeSystemFromHash(window.location.hash);
  if (nextShared) {
    loadSharedSystem(nextShared);
  } else if (window.location.hash.startsWith('#sys=')) {
    showToast(
      currentLocale === 'en'
        ? 'Shared system link is invalid or corrupted.'
        : 'Đường dẫn hệ sao chia sẻ không hợp lệ hoặc bị hỏng.'
    );
  } else if (window.location.hash === '' && lastSharedSystem !== null) {
    loadPreset(CELESTIA_PRESETS[0].id);
  }
});

function applyLocale(locale: Locale, announce = false): void {
  currentLocale = locale;
  saveLocale(locale);
  applyDomTranslations(locale);
  langToggleLabel.textContent = t('top.langTitle', locale);
  energyChart.setLocale(locale);
  commandPalette.setEmptyMessage(t('cmd.empty', locale));
  workspaceMode.refreshTranslations(locale);
  refreshPresetListTranslations();
  missions.refreshTranslations();
  renderBookmarksList();
  renderBodyList();
  inspector.refreshTranslations();
  syncClock();
  refreshTray();
  sceneNameEl.textContent = getActiveSystemDisplayName();
  narrator.translate(...sceneNarration());
  updateAudioUi();
  updateRecordUi(videoRecorder.isRecording);
  updateSpawnButtonLabel();
  updateSchemeButtonsUi(engine.config.symplecticScheme);
  updateIntegratorButtonsUi(engine.config.integratorMode);
  firstSteps.refresh();
  if (announce) {
    showToast(t('toast.langSwitched', locale));
  }
}

function toggleLanguage(): void {
  applyLocale(currentLocale === 'vi' ? 'en' : 'vi', true);
}

btnModeToggle.addEventListener('click', () => {
  workspaceMode.toggle();
});

btnLangToggle.addEventListener('click', () => {
  toggleLanguage();
});

btnRestartTour.addEventListener('click', () => {
  setHelpModalOpen(false);
  firstSteps.start();
});

window.addEventListener('beforeunload', () => {
  cancelAnimationFrame(mainRafId);
  inspector.dispose();
  timeWheel.dispose();
  videoRecorder.dispose();
  energyChart.dispose();
  audio.dispose();
  engine.dispose();
  scene.dispose();
});

// Đồng bộ trạng thái DOM ban đầu (tránh Firefox/Safari soft-reload form restore gây lệch renderer/audio)
function syncInitialDomStatesToEngine(): void {
  scene.setShowHabitableZone(chkHabitable.checked);
  scene.setShowSynodicOverlay(chkSynodic.checked);
  scene.setCoRotatingFrame(chkCoRotating.checked);
  scene.setShowVectors(chkVectors.checked);
  scene.setCustomShadersEnabled(chkShaders.checked);
  scene.setGravityWellEnabled(chkGravityWell.checked);
  scene.setShowOctree(chkOctree.checked);
  const initVol = Number(inputVolume.value);
  labelVolume.textContent = `${Math.round(initVol * 100)}%`;
  audio.setVolume(initVol);
  audio.setResonanceEnabled(chkResonance.checked);
  audio.setStateChangeListener(() => updateAudioUi());
  setQualityTierUi('balanced');
}

// Khởi tạo giao diện 1 lần & nạp hệ ban đầu
initPresetListOnce();
renderBookmarksList();
updateUndoRedoButtons();
syncInitialDomStatesToEngine();
applyLocale(currentLocale, false);

const shared = decodeSystemFromHash(window.location.hash);
if (shared) {
  loadSharedSystem(shared);
} else {
  const brokenLink = window.location.hash.startsWith('#sys=');
  loadPreset(CELESTIA_PRESETS[0].id);
  if (brokenLink) showToast(t('toast.linkBroken', currentLocale));
}

// Mở màn: phòng tối, ngôi sao sáng lên, máy quay lùi ra, rồi mới hiện chữ
const autoStart = shouldAutoStartTour(window.location.hash, window.location.search);
const skipOpening =
  calmMotion.matches ||
  window.location.hash.startsWith('#sys=') ||
  new URLSearchParams(window.location.search).get('notour') === '1';
if (skipOpening) {
  curtainEl.classList.add('open');
} else {
  appShellEl.classList.add('opening');
  scene.glideIn(0.2, -0.9, 6);
  requestAnimationFrame(() => curtainEl.classList.add('open', 'slow'));
  const reveal = (): void => appShellEl.classList.remove('opening');
  window.setTimeout(reveal, 2600);
  window.addEventListener('pointerdown', reveal, { once: true });
  window.addEventListener('keydown', reveal, { once: true });
}
if (autoStart) window.setTimeout(() => firstSteps.start(), skipOpening ? 2500 : 8000);

// Vòng lặp mô phỏng 60fps sử dụng Fixed-Timestep Accumulator + Sticky Telemetry Flags
let lastFrame = performance.now();
let fpsAccum = 0;
let fpsFrames = 0;
let currentFps = 60;
let hudTick = 0;

/** Số vòng của vật được thả, và lúc một vật lướt sát ngôi sao. */
function tellSmallThings(snap: EngineSnapshot, now: number): void {
  if (!isPlaying) return;
  for (const ev of survival.update(snap)) {
    if (ev.kind === 'left') {
      narrator.say(t('say.left', currentLocale, { name: ev.name, laps: lapsText(ev.laps) }));
    } else {
      narrator.say(
        t(ev.record ? 'say.record' : ev.laps === 1 ? 'say.lap1' : 'say.laps', currentLocale, {
          name: ev.name,
          n: ev.laps
        })
      );
    }
    refreshTray();
  }
  // Chuyện vặt thì nhường: đang kể chuyện khác hoặc thời gian chạy quá nhanh thì thôi.
  if (snap.count < 2 || snap.count > 14 || reverseTime || currentRate() > 2 || narrator.isBusy()) return;
  // Chỉ kể chuyện "lại gần" khi cảnh có đúng một vật làm trung tâm, không áp cho hai sao hay ba sao ngang sức.
  let heaviest = 0;
  for (let i = 0; i < snap.count; i++) heaviest = Math.max(heaviest, snap.masses[i]);
  let centres = 0;
  for (let i = 0; i < snap.count; i++) if (snap.masses[i] * 5 > heaviest) centres++;
  if (centres !== 1) return;
  for (let i = 0; i < snap.count; i++) {
    const m = snap.meta[i];
    if (!m) continue;
    const el = computeOrbitalElements(i, snap, engine.config.G, engine.config.softening);
    const p = el ? engine.getBodyIndexById(el.primaryId) : -1;
    if (!el || p === -1 || el.eccentricity < 0.3 || el.eccentricity >= 1) continue;
    if (snap.masses[p] < snap.masses[i] * 5) continue;
    let dot = 0;
    for (let k = 0; k < 3; k++) {
      dot +=
        (snap.positions[i * 3 + k] - snap.positions[p * 3 + k]) *
        (snap.velocities[i * 3 + k] - snap.velocities[p * 3 + k]);
    }
    const prev = lastRadialForStory.get(m.id);
    lastRadialForStory.set(m.id, dot);
    if (prev !== undefined && prev < 0 && dot >= 0 && now - (lastCloseSaidAt.get(m.id) ?? -1e9) > 60_000) {
      lastCloseSaidAt.set(m.id, now);
      narrator.say(t('say.close', currentLocale, { name: m.name, star: el.primaryName }));
    }
  }
}

function animate(now: number): void {
  mainRafId = requestAnimationFrame(animate);
  if (document.hidden) {
    lastFrame = now;
    return;
  }
  const rawDt = Math.max(0, Math.min(0.05, (now - lastFrame) / 1000));
  lastFrame = now;

  fpsAccum += rawDt;
  fpsFrames++;
  if (fpsAccum >= 0.4) {
    currentFps = Math.round(fpsFrames / fpsAccum);
    metricFps.textContent = String(currentFps);
    fpsAccum = 0;
    fpsFrames = 0;
  }

  hudTick++;
  const snap = engine.getSnapshot();
  const isLargeSystem = snap.count > 100;

  if (hudTick % (isLargeSystem ? 20 : 8) === 0) {
    pendingDiagnostics = true;
  }
  if (chkOctree.checked && hudTick % (isLargeSystem ? 4 : 2) === 0) {
    pendingOctree = true;
  }

  if (isPlaying && !engine.isEngineLoading() && snap.count > 0) {
    // Fixed-Timestep Accumulator chống Batch Amplification khi Worker chạy chậm trên 1.600 sao
    const maxStepsPerDispatch = isLargeSystem ? 1 : 6;
    if (!engine.isStepInFlight()) {
      stepAccumulator = Math.min(
        stepAccumulator + rawDt * 2.1 * timeScale,
        FIXED_STEP_DT * maxStepsPerDispatch
      );
      const stepsToRun = Math.min(
        maxStepsPerDispatch,
        Math.floor(stepAccumulator / FIXED_STEP_DT)
      );
      if (stepsToRun > 0) {
        const sign = reverseTime ? -1 : 1;
        const simDt = sign * stepsToRun * FIXED_STEP_DT;
        const substepsPerStep = isLargeSystem ? 1 : 2;
        const totalSubsteps = Math.max(1, Math.min(16, stepsToRun * substepsPerStep));
        const sent = engine.requestStep(
          simDt,
          totalSubsteps,
          pendingDiagnostics,
          pendingOctree,
          chkVectors.checked
        );
        if (sent) {
          stepAccumulator -= stepsToRun * FIXED_STEP_DT;
          pendingDiagnostics = false;
          pendingOctree = false;
        }
      }
    } else {
      // Đang in-flight: không tích lũy chồng chất gây vòng xoáy giật cục
      stepAccumulator = Math.min(stepAccumulator, FIXED_STEP_DT);
    }

    // Đếm thời gian liên tục ổn định tua ngược Yoshida4 cho Lab Mission #3 (yêu cầu diagnostics thực tế, không fallback 0!)
    if (
      reverseTime &&
      engine.config.symplecticScheme === 'yoshida4' &&
      snap.diagnostics !== undefined &&
      Math.abs(snap.diagnostics.energyDriftPct) < 0.15
    ) {
      reverseYoshidaStableSec += rawDt;
    } else {
      reverseYoshidaStableSec = 0;
    }
  }

  const latest = engine.getSnapshot();
  scene.syncSnapshot(latest, rawDt);
  timeWheel.tick(rawDt);
  narrator.tick(rawDt);
  if (hudTick % 3 === 0) tellSmallThings(latest, now);

  // Spatial 3D Doppler Audio + LIGO Gravitational-Wave Tone + Music of the Spheres Resonance Chimes
  if (audio.isEnabled) {
    const gwFreq = latest.gwTelemetry?.frequency ?? 0;
    const gwAmp = latest.gwTelemetry?.amplitude ?? 0;
    const trackedId = followingId ?? inspector.getSelectedBodyId();
    const tracked = trackedId ? engine.getBodyById(trackedId) : null;
    if (tracked) {
      const camPos = scene.getCameraPosition();
      const dx = tracked.position.x - camPos.x;
      const dy = tracked.position.y - camPos.y;
      const dz = tracked.position.z - camPos.z;
      const dist = Math.hypot(dx, dy, dz) || 1;
      const dirSign = reverseTime ? -1 : 1;
      // Khi đang Pause đặt radialVel = 0 (tránh xoay camera quanh vật đứng yên làm lệch cao độ Doppler)
      const radialVel = isPlaying
        ? (dirSign * (tracked.velocity.x * dx + tracked.velocity.y * dy + tracked.velocity.z * dz)) /
          dist
        : 0;
      const pan = scene.projectWorldToStereoPan(tracked.position);
      audio.updateOrbitalDrone(
        tracked.speed,
        isPlaying,
        radialVel,
        pan,
        reverseTime,
        gwFreq,
        gwAmp
      );
    } else {
      audio.updateOrbitalDrone(latest.meanSpeed, isPlaying, 0, 0, reverseTime, gwFreq, gwAmp);
    }

    // Music of the Spheres: phát tiếng chuông ngũ cung mỗi khi hành tinh đi qua cận điểm (r·v đổi dấu từ âm sang dương)
    if (isPlaying && chkResonance.checked && latest.count >= 2 && latest.count <= 40 && hudTick % 4 === 0) {
      // Tìm vật nặng nhất làm tâm tham chiếu
      let starIdx = 0;
      for (let i = 1; i < latest.count; i++) {
        if (latest.masses[i] > latest.masses[starIdx]) starIdx = i;
      }
      const s3 = starIdx * 3;
      const sx = latest.positions[s3];
      const sy = latest.positions[s3 + 1];
      const sz = latest.positions[s3 + 2];
      const svx = latest.velocities[s3];
      const svy = latest.velocities[s3 + 1];
      const svz = latest.velocities[s3 + 2];
      const checkLimit = Math.min(latest.count, 10);
      for (let i = 0; i < checkLimit; i++) {
        if (i === starIdx) continue;
        const id = latest.meta[i]?.id;
        if (!id) continue;
        const i3 = i * 3;
        const rx = latest.positions[i3] - sx;
        const ry = latest.positions[i3 + 1] - sy;
        const rz = latest.positions[i3 + 2] - sz;
        const vx = latest.velocities[i3] - svx;
        const vy = latest.velocities[i3 + 1] - svy;
        const vz = latest.velocities[i3 + 2] - svz;
        const vr = rx * vx + ry * vy + rz * vz;
        const effVr = (reverseTime ? -1 : 1) * vr;
        const prev = lastRadialSignByBody.get(id);
        if (prev !== undefined && prev < 0 && effVr >= 0) {
          const pan = scene.projectWorldToStereoPan({
            x: latest.positions[i3],
            y: latest.positions[i3 + 1],
            z: latest.positions[i3 + 2]
          });
          audio.playResonanceChime(i, pan);
        }
        lastRadialSignByBody.set(id, effVr);
      }
    }
  }

  // Cập nhật đồng hồ REC nếu đang quay video WebM/MP4
  if (videoRecorder.isRecording && hudTick % 10 === 0) {
    const sec = Math.floor(videoRecorder.elapsedSeconds);
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    recTimerEl.textContent = t('rec.time', currentLocale, { time: `${mm}:${ss}` });
  }

  if (hudTick % 8 === 0) {
    const countLocale = currentLocale === 'en' ? 'en-US' : 'vi-VN';
    metricTime.textContent = latest.elapsedTime.toFixed(1);
    metricBodies.textContent = latest.count.toLocaleString(countLocale);
    if (latest.diagnostics) {
      metricEnergy.textContent = latest.diagnostics.totalEnergy.toFixed(1);
    }
    metricEngine.textContent = t(
      latest.algorithm === 'barnes-hut' ? 'side.intBh' : 'side.intDirect',
      currentLocale
    );
  }

  if (hudTick % 12 === 0) {
    inspector.updateLiveTick();
    if (!sidebarEl.classList.contains('collapsed')) {
      const metaNodes = bodyListEl.querySelectorAll<HTMLElement>('[data-meta-for]');
      for (const node of metaNodes) {
        const id = node.dataset.metaFor;
        if (!id) continue;
        const b = engine.getBodyById(id);
        if (b) {
          node.textContent = bodyMetaText(b.mass, b.speed);
        }
      }
    }
    evaluateLabMissions();
  }
}

mainRafId = requestAnimationFrame(animate);
