/**
 * Quản lý chế độ không gian làm việc:
 * - 'explorer': tối giản, thân thiện người mới (ẩn control chuyên sâu có data-pro-only)
 * - 'pro': đầy đủ phòng thí nghiệm vật lý thiên văn (GR 1PN, LIGO 2.5PN, Hohmann Δv, Telemetry, Bookmarks)
 */

import { t, type Locale } from '../i18n/translations';

export type WorkspaceMode = 'explorer' | 'pro';

const WORKSPACE_MODE_KEY = 'celestia_lab_workspace_mode_v1';

export function loadSavedWorkspaceMode(): WorkspaceMode {
  try {
    if (typeof localStorage === 'undefined') return 'explorer';
    const raw = localStorage.getItem(WORKSPACE_MODE_KEY);
    return raw === 'pro' ? 'pro' : 'explorer';
  } catch {
    return 'explorer';
  }
}

export function saveWorkspaceMode(mode: WorkspaceMode): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(WORKSPACE_MODE_KEY, mode);
  } catch {
    // Bỏ qua nếu storage bị chặn
  }
}

export class WorkspaceModeController {
  private readonly appEl: HTMLElement;
  private readonly toggleBtn: HTMLButtonElement;
  private readonly toggleLabelEl: HTMLElement | null;
  private readonly bannerEl: HTMLElement | null;
  private readonly onModeChange?: (mode: WorkspaceMode) => void;
  private mode: WorkspaceMode;

  constructor(
    appEl: HTMLElement,
    toggleBtn: HTMLButtonElement,
    toggleLabelEl: HTMLElement | null,
    bannerEl: HTMLElement | null,
    onModeChange?: (mode: WorkspaceMode) => void
  ) {
    this.appEl = appEl;
    this.toggleBtn = toggleBtn;
    this.toggleLabelEl = toggleLabelEl;
    this.bannerEl = bannerEl;
    this.onModeChange = onModeChange;
    this.mode = loadSavedWorkspaceMode();
    this.apply(false);
  }

  public getMode(): WorkspaceMode {
    return this.mode;
  }

  public setMode(mode: WorkspaceMode, persist = true): void {
    if (this.mode === mode) return;
    this.mode = mode;
    if (persist) saveWorkspaceMode(mode);
    this.apply(true);
  }

  public toggle(): WorkspaceMode {
    this.setMode(this.mode === 'explorer' ? 'pro' : 'explorer', true);
    return this.mode;
  }

  public refreshTranslations(locale: Locale): void {
    const isPro = this.mode === 'pro';
    if (this.toggleLabelEl) {
      this.toggleLabelEl.textContent = isPro ? t('top.modePro', locale) : t('top.modeExplorer', locale);
    }
    this.toggleBtn.setAttribute('aria-pressed', String(isPro));
    this.toggleBtn.classList.toggle('is-pro', isPro);
  }

  private apply(notify: boolean): void {
    this.appEl.dataset.workspaceMode = this.mode;
    const isPro = this.mode === 'pro';
    this.toggleBtn.setAttribute('aria-pressed', String(isPro));
    this.toggleBtn.classList.toggle('is-pro', isPro);
    if (this.bannerEl) {
      this.bannerEl.classList.toggle('hidden', isPro);
    }
    if (notify) {
      this.onModeChange?.(this.mode);
    }
  }
}
