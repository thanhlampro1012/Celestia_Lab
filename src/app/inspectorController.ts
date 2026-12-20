/**
 * Controller quản lý Body Inspector, Keplerian HUD & Hohmann Transfer Planner (song ngữ VI / EN).
 */

import { t, type Locale } from '../i18n/translations';
import { computeHohmannTransfer, type HohmannTransferPlan } from '../physics/maneuverPlanner';
import { computeOrbitalElements } from '../physics/orbitalElements';
import { predictManeuverTrajectory } from '../physics/predictor';
import type { SimulationEngine } from '../physics/simulationEngine';
import type { BodyPatch } from '../physics/workerProtocol';
import type { CelestiaScene } from '../render/scene';

export interface InspectorControllerDom {
  inspectorEl: HTMLElement;
  inspDotEl: HTMLElement;
  inspTitleEl: HTMLElement;
  inspLiveMetaEl: HTMLElement;
  inspCloseBtn: HTMLButtonElement;
  inspKeplerBox: HTMLElement;
  inspKeplerPrimary: HTMLElement;
  inspKeplerType: HTMLElement;
  inspKA: HTMLElement;
  inspKE: HTMLElement;
  inspKI: HTMLElement;
  inspKT: HTMLElement;
  inspKAp: HTMLElement;
  inspKHill: HTMLElement;
  inspHohmannBox: HTMLElement;
  inspHohmannTarget: HTMLSelectElement;
  inspHohmannSummary: HTMLElement;
  inspHohmannPreviewBtn: HTMLButtonElement;
  inspHohmannBurnBtn: HTMLButtonElement;
  inspNameInput: HTMLInputElement;
  inspColorInput: HTMLInputElement;
  inspMassInput: HTMLInputElement;
  inspMassLabel: HTMLElement;
  inspRadiusInput: HTMLInputElement;
  inspRadiusLabel: HTMLElement;
  inspBrakeBtn: HTMLButtonElement;
  inspCircularBtn: HTMLButtonElement;
  inspBoostBtn: HTMLButtonElement;
  inspFollowBtn: HTMLButtonElement;
  inspFollowLabel: HTMLElement;
  inspSupernovaBtn: HTMLButtonElement;
  inspCollapseBtn: HTMLButtonElement;
  inspDeleteBtn: HTMLButtonElement;
}

export interface InspectorControllerCallbacks {
  getLocale: () => Locale;
  formatBodyMass: (mass: number) => string;
  isOctreeChecked: () => boolean;
  isVectorsChecked: () => boolean;
  isFollowingId: (id: string) => boolean;
  onToggleFollow: (id: string) => void;
  onClearFollowIfMatches: (id: string) => void;
  onBodySelectionChanged: (id: string | null) => void;
  onRestoreFocusAfterClose: () => void;
  onMobileCollapseSidebarIfOpen: () => void;
  onMobileCloseMissionsIfOpen: () => void;
  pushUndoSnapshot: (label: string) => void;
  onUserAction: () => void;
  onPlayBurnSound: (dvMag: number) => void;
  showToast: (msg: string) => void;
}

export class InspectorController {
  private readonly dom: InspectorControllerDom;
  private readonly engine: SimulationEngine;
  private readonly scene: CelestiaScene;
  private readonly cb: InspectorControllerCallbacks;

  private selectedBodyId: string | null = null;
  private isDraggingSlider = false;
  private hohmannPreviewActive = false;
  private currentHohmannPlan: HohmannTransferPlan | null = null;
  private pendingBodyPatch: { id: string; patch: BodyPatch } | null = null;
  private bodyPatchRafId: number | null = null;

  private readonly releaseSlider = () => {
    this.isDraggingSlider = false;
  };

  constructor(
    dom: InspectorControllerDom,
    engine: SimulationEngine,
    scene: CelestiaScene,
    cb: InspectorControllerCallbacks
  ) {
    this.dom = dom;
    this.engine = engine;
    this.scene = scene;
    this.cb = cb;
    this.bindEvents();
  }

  public getSelectedBodyId(): string | null {
    return this.selectedBodyId;
  }

  public clearHohmannPreview(): void {
    this.hohmannPreviewActive = false;
    this.dom.inspHohmannPreviewBtn.classList.remove('active');
    this.dom.inspHohmannPreviewBtn.setAttribute('aria-pressed', 'false');
    this.dom.inspHohmannPreviewBtn.textContent = t('insp.hohmannPreview', this.cb.getLocale());
    this.scene.setManeuverPreview(null);
  }

  public cancelPendingPatches(): void {
    if (this.bodyPatchRafId !== null) {
      cancelAnimationFrame(this.bodyPatchRafId);
      this.bodyPatchRafId = null;
    }
    this.pendingBodyPatch = null;
    this.isDraggingSlider = false;
  }

  public handleEscapeOnNameInput(): boolean {
    if (document.activeElement === this.dom.inspNameInput && this.selectedBodyId) {
      const b = this.engine.getBodyById(this.selectedBodyId);
      if (b) this.dom.inspNameInput.value = b.name;
      this.dom.inspNameInput.blur();
      return true;
    }
    return false;
  }

  public resetForNewSystem(): void {
    this.selectedBodyId = null;
    this.currentHohmannPlan = null;
    this.clearHohmannPreview();
    this.scene.setSelectedBody(null);
    this.dom.inspectorEl.classList.add('hidden');
  }

  public selectBody(bodyId: string | null, restoreFocus = false): void {
    const hadSelected = this.selectedBodyId !== null;
    this.selectedBodyId = bodyId;
    this.isDraggingSlider = false;
    this.clearHohmannPreview();
    this.scene.setSelectedBody(bodyId);

    if (bodyId) {
      this.cb.onMobileCollapseSidebarIfOpen();
      this.cb.onMobileCloseMissionsIfOpen();
    } else if (hadSelected && restoreFocus) {
      this.cb.onRestoreFocusAfterClose();
    }
    this.syncFields(true);
    this.updateKeplerianAnd3D();
    this.refreshHohmannTargets();
    this.cb.onBodySelectionChanged(bodyId);
  }

  public syncFields(forceInputs: boolean): void {
    if (!this.selectedBodyId) {
      this.dom.inspectorEl.classList.add('hidden');
      return;
    }
    const body = this.engine.getBodyById(this.selectedBodyId);
    if (!body) {
      this.selectedBodyId = null;
      this.scene.setSelectedBody(null);
      this.scene.setOrbitalElements(null);
      this.dom.inspectorEl.classList.add('hidden');
      return;
    }

    const locale = this.cb.getLocale();
    this.dom.inspectorEl.classList.remove('hidden');
    this.dom.inspDotEl.className = `body-dot ${body.isBlackHole ? 'blackhole' : ''}`;
    this.dom.inspDotEl.style.backgroundColor = body.color;
    const kindLabel = body.isBlackHole
      ? t('side.kindBlackhole', locale)
      : body.isStar
        ? t('side.kindStar', locale)
        : t('side.kindPlanet', locale);
    this.dom.inspTitleEl.textContent = `${body.name} (${kindLabel})`;
    const distOrigin = Math.hypot(body.position.x, body.position.y, body.position.z);
    this.dom.inspLiveMetaEl.textContent = `v = ${body.speed.toFixed(2)} • |r| = ${distOrigin.toFixed(1)}`;
    const isFollowing = this.cb.isFollowingId(body.id);
    this.dom.inspFollowBtn.classList.toggle('active', isFollowing);
    this.dom.inspFollowBtn.setAttribute('aria-pressed', String(isFollowing));
    this.dom.inspFollowLabel.textContent = isFollowing
      ? t('insp.unfollow', locale)
      : t('insp.follow', locale);
    this.dom.inspCollapseBtn.disabled = body.isBlackHole;

    if (forceInputs || document.activeElement !== this.dom.inspNameInput) {
      this.dom.inspNameInput.value = body.name;
    }
    if (forceInputs || document.activeElement !== this.dom.inspColorInput) {
      this.dom.inspColorInput.value = /^#[0-9a-fA-F]{6}$/.test(body.color) ? body.color : '#38bdf8';
    }
    if (forceInputs || (!this.isDraggingSlider && document.activeElement !== this.dom.inspMassInput)) {
      const dynMassMin = body.mass < 0.1 ? 0.005 : 0.1;
      const dynMassStep = body.mass < 1 ? 0.005 : 0.1;
      const dynMassMax = Math.max(1500, Math.ceil(body.mass / 100) * 100);
      this.dom.inspMassInput.min = String(dynMassMin);
      this.dom.inspMassInput.step = String(dynMassStep);
      this.dom.inspMassInput.max = String(dynMassMax);
      this.dom.inspMassInput.value = String(body.mass);
      this.dom.inspMassLabel.textContent = this.cb.formatBodyMass(body.mass);
    }
    if (forceInputs || (!this.isDraggingSlider && document.activeElement !== this.dom.inspRadiusInput)) {
      const dynRadMin = body.radius < 0.25 ? 0.18 : 0.25;
      const dynRadMax = Math.max(5.5, Math.ceil(body.radius * 10) / 10);
      this.dom.inspRadiusInput.min = String(dynRadMin);
      this.dom.inspRadiusInput.step = '0.02';
      this.dom.inspRadiusInput.max = String(dynRadMax);
      this.dom.inspRadiusInput.value = String(body.radius);
      this.dom.inspRadiusLabel.textContent = body.radius.toFixed(2);
    }
  }

  public updateLiveTick(): void {
    if (!this.selectedBodyId) return;
    const b = this.engine.getBodyById(this.selectedBodyId);
    if (b) {
      const distOrigin = Math.hypot(b.position.x, b.position.y, b.position.z);
      this.dom.inspLiveMetaEl.textContent = `v = ${b.speed.toFixed(2)} • |r| = ${distOrigin.toFixed(1)}`;
      this.updateKeplerianAnd3D();
    } else {
      this.selectBody(null);
    }
  }

  public refreshTranslations(): void {
    this.syncFields(false);
    this.updateKeplerianAnd3D();
    this.refreshHohmannTargets();
    this.dom.inspHohmannPreviewBtn.textContent = this.hohmannPreviewActive
      ? t('insp.hohmannHidePreview', this.cb.getLocale())
      : t('insp.hohmannPreview', this.cb.getLocale());
  }

  public updateKeplerianAnd3D(): void {
    if (!this.selectedBodyId) {
      this.dom.inspKeplerBox.classList.add('hidden');
      this.scene.setOrbitalElements(null);
      return;
    }
    const snap = this.engine.getSnapshot();
    const idx = this.engine.getBodyIndexById(this.selectedBodyId);
    if (idx === -1 || snap.count < 2 || snap.count > 120) {
      this.dom.inspKeplerBox.classList.add('hidden');
      this.scene.setOrbitalElements(null);
      return;
    }

    const elem = computeOrbitalElements(idx, snap, this.engine.config.G, this.engine.config.softening);
    if (!elem) {
      this.dom.inspKeplerBox.classList.add('hidden');
      this.scene.setOrbitalElements(null);
      return;
    }

    const locale = this.cb.getLocale();
    this.scene.setOrbitalElements(elem);
    this.dom.inspKeplerBox.classList.remove('hidden');
    this.dom.inspKeplerPrimary.textContent = t('insp.around', locale, { name: elem.primaryName });

    const typeLabelMap = {
      circular: locale === 'en' ? 'Circular' : 'Tròn',
      elliptic: 'Elliptic',
      parabolic: 'Parabolic',
      hyperbolic: 'Hyperbolic'
    } as const;
    this.dom.inspKeplerType.textContent = typeLabelMap[elem.orbitType];
    this.dom.inspKeplerType.classList.toggle(
      'hyperbolic',
      elem.orbitType === 'hyperbolic' || elem.orbitType === 'parabolic'
    );

    this.dom.inspKA.textContent = Number.isFinite(elem.semiMajorAxis)
      ? elem.semiMajorAxis.toFixed(2)
      : '∞';
    this.dom.inspKE.textContent = elem.eccentricity.toFixed(3);
    this.dom.inspKI.textContent = `${elem.inclinationDeg.toFixed(1)}°${elem.isRetrograde ? ' (R)' : ''}`;
    this.dom.inspKT.textContent =
      elem.orbitalPeriod !== null
        ? `${elem.orbitalPeriod.toFixed(1)}t`
        : locale === 'en'
          ? 'Escape'
          : 'Thoát';
    this.dom.inspKAp.textContent =
      elem.apoapsisDist !== null
        ? `${elem.periapsisDist.toFixed(1)} / ${elem.apoapsisDist.toFixed(1)}`
        : `${elem.periapsisDist.toFixed(1)} / ∞`;
    this.dom.inspKHill.textContent = elem.hillRadius !== null ? elem.hillRadius.toFixed(2) : '—';
    this.updateHohmannPlanAndPreview();
  }

  public refreshHohmannTargets(): void {
    if (!this.selectedBodyId) {
      this.dom.inspHohmannBox.classList.add('hidden');
      this.currentHohmannPlan = null;
      this.scene.setManeuverPreview(null);
      return;
    }
    const snap = this.engine.getSnapshot();
    const selIdx = this.engine.getBodyIndexById(this.selectedBodyId);
    if (selIdx === -1 || snap.count < 2 || snap.count > 100) {
      this.dom.inspHohmannBox.classList.add('hidden');
      this.currentHohmannPlan = null;
      this.scene.setManeuverPreview(null);
      return;
    }

    const elem = computeOrbitalElements(selIdx, snap, this.engine.config.G, this.engine.config.softening);
    if (!elem) {
      this.dom.inspHohmannBox.classList.add('hidden');
      this.currentHohmannPlan = null;
      this.scene.setManeuverPreview(null);
      return;
    }

    const en = this.cb.getLocale() === 'en';
    this.dom.inspHohmannBox.classList.remove('hidden');
    const prevVal = this.dom.inspHohmannTarget.value;
    this.dom.inspHohmannTarget.replaceChildren();

    const presetTargets: Array<{ value: string; label: string }> = [
      {
        value: 'scale:1.5',
        label: en
          ? `Raise orbit 1.5× (r≈${(elem.distance * 1.5).toFixed(1)})`
          : `Mở rộng quỹ đạo 1.5× (r≈${(elem.distance * 1.5).toFixed(1)})`
      },
      {
        value: 'scale:0.65',
        label: en
          ? `Lower orbit 0.65× (r≈${(elem.distance * 0.65).toFixed(1)})`
          : `Thu hẹp quỹ đạo 0.65× (r≈${(elem.distance * 0.65).toFixed(1)})`
      }
    ];
    for (let i = 0; i < snap.count; i++) {
      const id = snap.meta[i]?.id;
      if (!id || id === this.selectedBodyId || id === elem.primaryId) continue;
      presetTargets.push({
        value: `body:${id}`,
        label: en
          ? `Transfer to ${snap.meta[i]?.name ?? id}`
          : `Tới quỹ đạo ${snap.meta[i]?.name ?? id}`
      });
    }

    for (const opt of presetTargets) {
      const el = document.createElement('option');
      el.value = opt.value;
      el.textContent = opt.label;
      this.dom.inspHohmannTarget.appendChild(el);
    }
    if (presetTargets.some((o) => o.value === prevVal)) {
      this.dom.inspHohmannTarget.value = prevVal;
    }
    this.updateHohmannPlanAndPreview();
  }

  private updateHohmannPlanAndPreview(): void {
    if (!this.selectedBodyId || this.dom.inspHohmannBox.classList.contains('hidden')) {
      this.currentHohmannPlan = null;
      this.scene.setManeuverPreview(null);
      return;
    }
    const snap = this.engine.getSnapshot();
    const selIdx = this.engine.getBodyIndexById(this.selectedBodyId);
    if (selIdx === -1) {
      this.currentHohmannPlan = null;
      this.scene.setManeuverPreview(null);
      return;
    }

    const val = this.dom.inspHohmannTarget.value || 'scale:1.5';
    let plan: HohmannTransferPlan | null = null;
    if (val.startsWith('body:')) {
      const tId = val.slice(5);
      const tIdx = this.engine.getBodyIndexById(tId);
      if (tIdx !== -1) {
        plan = computeHohmannTransfer(
          selIdx,
          { targetBodyIndex: tIdx },
          snap,
          this.engine.config.G,
          this.engine.config.softening
        );
      }
    } else if (val.startsWith('scale:')) {
      const mult = Number(val.slice(6)) || 1.5;
      const elem = computeOrbitalElements(selIdx, snap, this.engine.config.G, this.engine.config.softening);
      if (elem) {
        plan = computeHohmannTransfer(
          selIdx,
          { targetRadius: Math.max(1.5, elem.distance * mult), targetName: `${mult}×r` },
          snap,
          this.engine.config.G,
          this.engine.config.softening
        );
      }
    }

    this.currentHohmannPlan = plan;
    const en = this.cb.getLocale() === 'en';
    if (!plan) {
      this.dom.inspHohmannSummary.textContent = t('insp.hohmannNeedTarget', this.cb.getLocale());
      this.scene.setManeuverPreview(null);
      return;
    }

    const sign1 = plan.deltaV1 >= 0 ? '+' : '';
    const sign2 = plan.deltaV2 >= 0 ? '+' : '';
    const phaseTxt =
      plan.phaseErrorDeg !== null
        ? en
          ? ` • Phase err ${plan.phaseErrorDeg >= 0 ? '+' : ''}${plan.phaseErrorDeg.toFixed(0)}°`
          : ` • Pha lệch ${plan.phaseErrorDeg >= 0 ? '+' : ''}${plan.phaseErrorDeg.toFixed(0)}°`
        : '';
    const modeHint =
      plan.recommendedMode === 'bi-elliptic'
        ? en
          ? ' (Bi-Elliptic better!)'
          : ' (Gợi ý Bi-Elliptic!)'
        : '';
    this.dom.inspHohmannSummary.textContent = `Δv₁=${sign1}${plan.deltaV1.toFixed(2)} | Δv₂=${sign2}${plan.deltaV2.toFixed(2)} | T=${plan.transferTime.toFixed(1)}t${phaseTxt}${modeHint}`;

    if (this.hohmannPreviewActive) {
      const pred = predictManeuverTrajectory(
        this.engine.getPredictorSnapshots(),
        this.selectedBodyId,
        plan.burnVector1,
        {
          G: this.engine.config.G,
          softening: this.engine.config.softening,
          steps: 90,
          stepDt: Math.max(0.08, Math.min(0.24, plan.transferTime / 65)),
          substeps: 2,
          enableCollisions: this.engine.config.enableCollisions,
          enableRelativity: this.engine.config.enableRelativity,
          symplecticScheme: this.engine.config.symplecticScheme
        }
      );
      this.scene.setManeuverPreview(pred);
    } else {
      this.scene.setManeuverPreview(null);
    }
  }

  private scheduleBodyPatch(id: string, patch: BodyPatch, includeDiagnostics = false): void {
    if (includeDiagnostics) {
      if (this.bodyPatchRafId !== null) {
        cancelAnimationFrame(this.bodyPatchRafId);
        this.bodyPatchRafId = null;
      }
      this.pendingBodyPatch = null;
      this.engine.updateBody(id, patch, this.cb.isOctreeChecked(), true, this.cb.isVectorsChecked());
      return;
    }

    this.pendingBodyPatch = {
      id,
      patch:
        this.pendingBodyPatch && this.pendingBodyPatch.id === id
          ? { ...this.pendingBodyPatch.patch, ...patch }
          : patch
    };
    if (this.bodyPatchRafId === null) {
      this.bodyPatchRafId = requestAnimationFrame(() => {
        this.bodyPatchRafId = null;
        if (this.pendingBodyPatch) {
          const req = this.pendingBodyPatch;
          this.pendingBodyPatch = null;
          this.engine.updateBody(
            req.id,
            req.patch,
            this.cb.isOctreeChecked(),
            false,
            this.cb.isVectorsChecked()
          );
        }
      });
    }
  }

  private scaleSelectedVelocity(factor: number): void {
    if (!this.selectedBodyId) return;
    const b = this.engine.getBodyById(this.selectedBodyId);
    if (!b) return;
    this.cb.pushUndoSnapshot(factor > 1 ? 'Boost ×1.25' : 'Brake ×0.75');
    this.cb.onUserAction();
    this.engine.updateBody(
      this.selectedBodyId,
      {
        velocity: {
          x: b.velocity.x * factor,
          y: b.velocity.y * factor,
          z: b.velocity.z * factor
        }
      },
      this.cb.isOctreeChecked(),
      true,
      this.cb.isVectorsChecked()
    );
  }

  private bindEvents(): void {
    this.dom.inspCloseBtn.addEventListener('click', () => this.selectBody(null, true));

    this.dom.inspNameInput.addEventListener('change', () => {
      if (!this.selectedBodyId) return;
      this.scheduleBodyPatch(this.selectedBodyId, { name: this.dom.inspNameInput.value }, true);
    });

    this.dom.inspColorInput.addEventListener('input', () => {
      if (!this.selectedBodyId) return;
      this.scheduleBodyPatch(this.selectedBodyId, { color: this.dom.inspColorInput.value }, false);
    });
    this.dom.inspColorInput.addEventListener('change', () => {
      if (!this.selectedBodyId) return;
      this.scheduleBodyPatch(this.selectedBodyId, { color: this.dom.inspColorInput.value }, true);
    });

    for (const slider of [this.dom.inspMassInput, this.dom.inspRadiusInput]) {
      slider.addEventListener('pointerdown', () => {
        this.isDraggingSlider = true;
      });
    }
    window.addEventListener('pointerup', this.releaseSlider);
    window.addEventListener('pointercancel', this.releaseSlider);
    window.addEventListener('blur', this.releaseSlider);

    this.dom.inspMassInput.addEventListener('input', () => {
      if (!this.selectedBodyId) return;
      const m = Number(this.dom.inspMassInput.value);
      this.dom.inspMassLabel.textContent = this.cb.formatBodyMass(m);
      this.scheduleBodyPatch(this.selectedBodyId, { mass: m }, false);
    });
    this.dom.inspMassInput.addEventListener('change', () => {
      this.isDraggingSlider = false;
      if (!this.selectedBodyId) return;
      this.scheduleBodyPatch(this.selectedBodyId, { mass: Number(this.dom.inspMassInput.value) }, true);
    });

    this.dom.inspRadiusInput.addEventListener('input', () => {
      if (!this.selectedBodyId) return;
      const r = Number(this.dom.inspRadiusInput.value);
      this.dom.inspRadiusLabel.textContent = r.toFixed(2);
      this.scheduleBodyPatch(this.selectedBodyId, { radius: r }, false);
    });
    this.dom.inspRadiusInput.addEventListener('change', () => {
      this.isDraggingSlider = false;
      if (!this.selectedBodyId) return;
      this.scheduleBodyPatch(
        this.selectedBodyId,
        { radius: Number(this.dom.inspRadiusInput.value) },
        true
      );
    });

    this.dom.inspBrakeBtn.addEventListener('click', () => {
      this.scaleSelectedVelocity(0.75);
      this.cb.showToast(
        this.cb.getLocale() === 'en' ? 'Reduced orbital speed by 25%.' : 'Đã giảm 25% vận tốc quỹ đạo.'
      );
    });

    this.dom.inspBoostBtn.addEventListener('click', () => {
      this.scaleSelectedVelocity(1.25);
      this.cb.showToast(
        this.cb.getLocale() === 'en' ? 'Boosted orbital speed by 25%.' : 'Đã tăng 25% vận tốc quỹ đạo.'
      );
    });

    this.dom.inspCircularBtn.addEventListener('click', () => {
      if (!this.selectedBodyId) return;
      if (this.engine.getSnapshot().count < 2) {
        this.cb.showToast(t('insp.circularFail', this.cb.getLocale()));
        return;
      }
      const name = this.engine.getBodyById(this.selectedBodyId)?.name ?? 'Body';
      this.cb.pushUndoSnapshot(`Circularize ${name}`);
      this.cb.onUserAction();
      this.engine.setCircularOrbit(
        this.selectedBodyId,
        this.cb.isOctreeChecked(),
        this.cb.isVectorsChecked()
      );
      this.cb.showToast(t('insp.circularOk', this.cb.getLocale(), { name }));
    });

    this.dom.inspHohmannTarget.addEventListener('change', () => this.updateHohmannPlanAndPreview());

    this.dom.inspHohmannPreviewBtn.addEventListener('click', () => {
      this.hohmannPreviewActive = !this.hohmannPreviewActive;
      this.dom.inspHohmannPreviewBtn.classList.toggle('active', this.hohmannPreviewActive);
      this.dom.inspHohmannPreviewBtn.setAttribute('aria-pressed', String(this.hohmannPreviewActive));
      this.dom.inspHohmannPreviewBtn.textContent = this.hohmannPreviewActive
        ? t('insp.hohmannHidePreview', this.cb.getLocale())
        : t('insp.hohmannPreview', this.cb.getLocale());
      this.updateHohmannPlanAndPreview();
    });

    this.dom.inspHohmannBurnBtn.addEventListener('click', () => {
      if (!this.selectedBodyId) return;
      this.updateHohmannPlanAndPreview();
      if (!this.currentHohmannPlan) {
        this.cb.showToast(t('insp.hohmannNoBurn', this.cb.getLocale()));
        return;
      }
      const name = this.engine.getBodyById(this.selectedBodyId)?.name ?? 'Body';
      this.cb.pushUndoSnapshot(`Hohmann Δv₁ → ${this.currentHohmannPlan.targetName}`);
      this.cb.onUserAction();
      this.engine.applyBodyImpulse(
        this.selectedBodyId,
        this.currentHohmannPlan.burnVector1,
        this.cb.isOctreeChecked(),
        this.cb.isVectorsChecked()
      );
      const dvMag = Math.hypot(
        this.currentHohmannPlan.burnVector1.x,
        this.currentHohmannPlan.burnVector1.y,
        this.currentHohmannPlan.burnVector1.z
      );
      this.cb.onPlayBurnSound(dvMag);
      this.clearHohmannPreview();
      this.cb.showToast(
        t('insp.hohmannBurnToast', this.cb.getLocale(), { dv: dvMag.toFixed(2), name })
      );
    });

    this.dom.inspFollowBtn.addEventListener('click', () => {
      if (!this.selectedBodyId) return;
      this.cb.onToggleFollow(this.selectedBodyId);
    });

    this.dom.inspSupernovaBtn.addEventListener('click', () => {
      if (!this.selectedBodyId) return;
      this.cb.pushUndoSnapshot('Supernova');
      this.cb.onUserAction();
      const targetId = this.selectedBodyId;
      this.selectBody(null);
      this.cb.onClearFollowIfMatches(targetId);
      this.engine.triggerSupernova(targetId, 12, this.cb.isOctreeChecked(), this.cb.isVectorsChecked());
      this.cb.showToast(t('insp.supernovaToast', this.cb.getLocale()));
    });

    this.dom.inspCollapseBtn.addEventListener('click', () => {
      if (!this.selectedBodyId) return;
      const name = this.engine.getBodyById(this.selectedBodyId)?.name ?? 'Body';
      this.cb.pushUndoSnapshot('Collapse Black Hole');
      this.cb.onUserAction();
      this.engine.collapseToBlackHole(
        this.selectedBodyId,
        this.cb.isOctreeChecked(),
        this.cb.isVectorsChecked()
      );
      this.cb.showToast(t('insp.collapseToast', this.cb.getLocale(), { name }));
    });

    this.dom.inspDeleteBtn.addEventListener('click', () => {
      if (!this.selectedBodyId) return;
      const name = this.engine.getBodyById(this.selectedBodyId)?.name ?? 'Body';
      this.cb.pushUndoSnapshot(`Delete ${name}`);
      const targetId = this.selectedBodyId;
      this.selectBody(null, true);
      this.cb.onClearFollowIfMatches(targetId);
      this.engine.removeBody(targetId, this.cb.isOctreeChecked(), this.cb.isVectorsChecked());
      this.cb.showToast(t('insp.deletedToast', this.cb.getLocale(), { name }));
    });
  }

  public dispose(): void {
    this.cancelPendingPatches();
    window.removeEventListener('pointerup', this.releaseSlider);
    window.removeEventListener('pointercancel', this.releaseSlider);
    window.removeEventListener('blur', this.releaseSlider);
  }
}
