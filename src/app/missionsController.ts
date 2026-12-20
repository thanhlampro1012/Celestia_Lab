/**
 * Controller quản lý Học viện Thiên văn (5 Lab Missions + WAI-ARIA Tabs + Huy chương + Auto-Pro).
 */

import { getMissionLocalized, t, type Locale } from '../i18n/translations';
import {
  LAB_MISSIONS,
  loadCompletedMissionIds,
  loadMissionMedals,
  resetAllMissionProgress,
  saveCompletedMissionIds,
  saveMissionMedals,
  type MissionMedal
} from '../lab/missions';
import type { SimulationConfig, SimulationEventKind } from '../physics/nbody';
import type { HabitableZoneProfile } from '../physics/orbitalElements';
import type { EngineSnapshot } from '../physics/simulationEngine';

export interface MissionsControllerDom {
  btnMissions: HTMLButtonElement;
  missionCountBadge: HTMLElement;
  missionCardEl: HTMLElement;
  btnCloseMissions: HTMLButtonElement;
  btnResetMissions: HTMLButtonElement;
  missionTabsEl: HTMLElement;
  missionTabPanelEl: HTMLElement;
  missionActiveTitle: HTMLElement;
  missionActiveBadge: HTMLElement;
  missionActiveMedal: HTMLElement;
  missionActiveGoal: HTMLElement;
  missionBarWrap: HTMLElement;
  missionBarFill: HTMLElement;
  missionActiveStatus: HTMLElement;
  missionActiveHint: HTMLElement;
  btnMissionPreset: HTMLButtonElement;
}

export interface MissionsControllerCallbacks {
  getLocale: () => Locale;
  isElementFocusable: (el: HTMLElement | null) => el is HTMLElement;
  isZenMode: () => boolean;
  exitZenMode: () => void;
  isMobileViewport: () => boolean;
  isSidebarOpen: () => boolean;
  collapseSidebar: () => void;
  hasSelectedBody: () => boolean;
  clearSelectedBody: () => void;
  ensureProModeForMission: () => void;
  loadRecommendedPreset: (presetId: string, missionId: string) => void;
  onUserAction: () => void;
  onResetTracking: () => void;
  showToast: (msg: string) => void;
  requestEvaluate: () => void;
}

export interface MissionEvalInput {
  snapshot: EngineSnapshot;
  config: SimulationConfig;
  habitableZone: HabitableZoneProfile | null;
  reverseTime: boolean;
  isPlaying: boolean;
  userSpawnedIds: ReadonlySet<string>;
  recentEventKinds: ReadonlySet<SimulationEventKind>;
  reverseYoshidaStableSec: number;
  userActionCount: number;
}

export class MissionsController {
  private readonly dom: MissionsControllerDom;
  private readonly cb: MissionsControllerCallbacks;
  private readonly completedIds = loadCompletedMissionIds();
  private readonly medals = loadMissionMedals();
  private readonly tabButtons: HTMLButtonElement[] = [];
  private open = false;
  private activeIdx = 0;

  constructor(dom: MissionsControllerDom, cb: MissionsControllerCallbacks) {
    this.dom = dom;
    this.cb = cb;
    this.initTabs();
    this.bindEvents();
  }

  public isOpen(): boolean {
    return this.open;
  }

  private initTabs(): void {
    this.dom.missionTabsEl.replaceChildren();
    this.tabButtons.length = 0;
    const locale = this.cb.getLocale();
    LAB_MISSIONS.forEach((mission, idx) => {
      const loc = getMissionLocalized(mission, locale);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `mission-tab-${idx}`;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-controls', 'mission-tabpanel');
      btn.setAttribute(
        'aria-label',
        locale === 'en' ? `Mission ${idx + 1}: ${loc.title}` : `Nhiệm vụ ${idx + 1}: ${loc.title}`
      );
      btn.className = 'mission-tab-btn';
      btn.addEventListener('click', () => {
        this.activeIdx = idx;
        this.renderActivePanel();
        this.cb.requestEvaluate();
      });
      btn.addEventListener('keydown', (e) => {
        let nextIdx = -1;
        if (e.key === 'ArrowRight') nextIdx = (idx + 1) % LAB_MISSIONS.length;
        else if (e.key === 'ArrowLeft')
          nextIdx = (idx - 1 + LAB_MISSIONS.length) % LAB_MISSIONS.length;
        else if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = LAB_MISSIONS.length - 1;
        if (nextIdx !== -1) {
          e.preventDefault();
          this.activeIdx = nextIdx;
          this.renderActivePanel();
          this.tabButtons[nextIdx]?.focus();
          this.cb.requestEvaluate();
        }
      });
      this.dom.missionTabsEl.appendChild(btn);
      this.tabButtons.push(btn);
    });
    this.renderActivePanel();
  }

  private bindEvents(): void {
    this.dom.btnMissions.addEventListener('click', () => this.toggle());
    this.dom.btnCloseMissions.addEventListener('click', () => this.toggle(false, true));
    this.dom.btnResetMissions.addEventListener('click', () => {
      this.completedIds.clear();
      this.medals.clear();
      resetAllMissionProgress();
      this.cb.onResetTracking();
      this.renderActivePanel();
      this.cb.showToast(t('mission.resetDoneToast', this.cb.getLocale()));
    });
    this.dom.btnMissionPreset.addEventListener('click', () => {
      const mission = LAB_MISSIONS[this.activeIdx];
      this.cb.onUserAction();
      const needsPro =
        mission.id === 'symplectic-rewind' ||
        mission.id === 'extreme-astrophysics' ||
        mission.id === 'ligo-gw-hunter';
      if (needsPro) {
        this.cb.ensureProModeForMission();
      }
      this.cb.loadRecommendedPreset(mission.recommendedPresetId, mission.id);
    });
  }

  public updateBadgeCount(): void {
    this.dom.missionCountBadge.textContent = `${this.completedIds.size}/${LAB_MISSIONS.length}`;
  }

  public refreshTranslations(): void {
    const locale = this.cb.getLocale();
    this.tabButtons.forEach((btn, idx) => {
      const loc = getMissionLocalized(LAB_MISSIONS[idx], locale);
      btn.setAttribute(
        'aria-label',
        locale === 'en' ? `Mission ${idx + 1}: ${loc.title}` : `Nhiệm vụ ${idx + 1}: ${loc.title}`
      );
    });
    this.renderActivePanel();
  }

  public renderActivePanel(liveProgress?: {
    progress: number;
    statusText: string;
    completed: boolean;
    medal?: MissionMedal;
  }): void {
    const locale = this.cb.getLocale();
    const mission = LAB_MISSIONS[this.activeIdx];
    const loc = getMissionLocalized(mission, locale);
    const isDone = this.completedIds.has(mission.id) || Boolean(liveProgress?.completed);
    const medal = this.medals.get(mission.id) ?? liveProgress?.medal;

    this.tabButtons.forEach((btn, idx) => {
      const m = LAB_MISSIONS[idx];
      const done = this.completedIds.has(m.id);
      const isAct = idx === this.activeIdx;
      btn.classList.toggle('active', isAct);
      btn.classList.toggle('done', done);
      btn.setAttribute('aria-selected', String(isAct));
      btn.tabIndex = isAct ? 0 : -1;
      btn.textContent = done ? `✓ #${idx + 1}` : `#${idx + 1}`;
    });

    this.dom.missionTabPanelEl.setAttribute('aria-labelledby', `mission-tab-${this.activeIdx}`);
    this.dom.missionActiveTitle.textContent = `${isDone ? '✓ ' : ''}${loc.title}`;
    this.dom.missionActiveBadge.textContent = loc.badge;
    if (isDone && medal) {
      const medalLabels: Record<MissionMedal, string> = {
        gold: t('mission.medalGold', locale),
        silver: t('mission.medalSilver', locale),
        bronze: t('mission.medalBronze', locale)
      };
      this.dom.missionActiveMedal.textContent = medalLabels[medal];
      this.dom.missionActiveMedal.className = `medal-badge ${medal}`;
    } else {
      this.dom.missionActiveMedal.className = 'medal-badge hidden';
    }
    this.dom.missionActiveGoal.textContent = loc.goal;
    this.dom.missionActiveHint.textContent = `${locale === 'en' ? 'Hint' : 'Gợi ý'}: ${loc.hint}`;

    const pct = isDone ? 100 : Math.round((liveProgress?.progress ?? 0) * 100);
    this.dom.missionBarFill.style.width = `${pct}%`;
    this.dom.missionBarWrap.setAttribute('aria-valuenow', String(pct));
    this.dom.missionActiveStatus.textContent = isDone
      ? liveProgress?.completed
        ? liveProgress.statusText
        : t('mission.badgeDone', locale)
      : liveProgress?.statusText ??
        (locale === 'en' ? 'Tracking live physics telemetry...' : 'Đang theo dõi số liệu vật lý...');
    this.dom.missionActiveStatus.classList.toggle('done', isDone);
    this.updateBadgeCount();
  }

  public toggle(force?: boolean, restoreFocus = false): void {
    const wasOpen = this.open;
    this.open = force ?? !this.open;
    if (this.open && this.cb.isZenMode()) {
      this.cb.exitZenMode();
    }
    this.dom.missionCardEl.classList.toggle('hidden', !this.open);
    this.dom.btnMissions.classList.toggle('active', this.open);
    this.dom.btnMissions.setAttribute('aria-pressed', String(this.open));
    if (this.open) {
      if (this.cb.isMobileViewport() && this.cb.isSidebarOpen()) {
        this.cb.collapseSidebar();
      }
      if (this.cb.hasSelectedBody() && (this.cb.isMobileViewport() || window.innerHeight <= 880)) {
        this.cb.clearSelectedBody();
      }
      this.cb.requestEvaluate();
    } else if (wasOpen && restoreFocus && this.cb.isElementFocusable(this.dom.btnMissions)) {
      this.dom.btnMissions.focus();
    }
  }

  public evaluate(input: MissionEvalInput): void {
    if (input.snapshot.count === 0) return;
    if (!this.open && this.completedIds.size >= LAB_MISSIONS.length) return;

    const locale = this.cb.getLocale();
    let activeResult:
      | { progress: number; statusText: string; completed: boolean; medal?: MissionMedal }
      | undefined;

    LAB_MISSIONS.forEach((mission, idx) => {
      const isAct = idx === this.activeIdx;
      const alreadyDone = this.completedIds.has(mission.id);
      if (alreadyDone && (!this.open || !isAct)) return;

      const res = mission.evaluate({
        snapshot: input.snapshot,
        config: input.config,
        habitableZone: input.habitableZone,
        reverseTime: input.reverseTime,
        isPlaying: input.isPlaying,
        userSpawnedIds: input.userSpawnedIds,
        recentEventKinds: input.recentEventKinds,
        reverseYoshidaStableSec: input.reverseYoshidaStableSec,
        userActionCount: input.userActionCount,
        isActiveMission: this.open && isAct,
        locale
      });

      if (res.completed && !alreadyDone) {
        this.completedIds.add(mission.id);
        saveCompletedMissionIds(this.completedIds);
        if (res.medal) {
          this.medals.set(mission.id, res.medal);
          saveMissionMedals(this.medals);
        }
        this.updateBadgeCount();
        const loc = getMissionLocalized(mission, locale);
        const medalLabel = res.medal
          ? res.medal === 'gold'
            ? t('mission.medalGold', locale)
            : res.medal === 'silver'
              ? t('mission.medalSilver', locale)
              : t('mission.medalBronze', locale)
          : '';
        this.cb.showToast(
          t('mission.completedToast', locale, {
            title: loc.title,
            medal: medalLabel || `${this.completedIds.size}/${LAB_MISSIONS.length}`
          })
        );
      }
      if (isAct) activeResult = res;
    });

    if (this.open && activeResult) {
      this.renderActivePanel(activeResult);
    }
  }
}
