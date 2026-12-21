/**
 * Onboarding Tour 3 bước nhẹ nhàng (không khóa đen toàn màn hình):
 * 1) Xoay/zoom/click 3D viewport
 * 2) Chọn 9 kịch bản mẫu & phóng thiên thể (S)
 * 3) Chuyển Explorer ↔ Pro Lab & đổi ngôn ngữ VI/EN
 */

import { t, type Locale, type TranslationKey } from '../i18n/translations';

const TOUR_DONE_KEY = 'celestia_lab_tour_done_v1';

interface TourStepDef {
  selector: string;
  fallbackSelector?: string;
  titleKey: TranslationKey;
  bodyKey: TranslationKey;
}

const TOUR_STEPS: ReadonlyArray<TourStepDef> = [
  {
    selector: '#viewport',
    titleKey: 'tour.step1Title',
    bodyKey: 'tour.step1Body'
  },
  {
    selector: '#preset-list',
    fallbackSelector: '#btn-toggle-sidebar',
    titleKey: 'tour.step2Title',
    bodyKey: 'tour.step2Body'
  },
  {
    selector: '#btn-mode-toggle',
    titleKey: 'tour.step3Title',
    bodyKey: 'tour.step3Body'
  }
];

export function isTourCompleted(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(TOUR_DONE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setTourCompleted(done: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (done) localStorage.setItem(TOUR_DONE_KEY, '1');
    else localStorage.removeItem(TOUR_DONE_KEY);
  } catch {
    // Bỏ qua lỗi storage
  }
}

export function shouldAutoStartTour(hash: string, search: string): boolean {
  if (hash.startsWith('#sys=')) return false;
  if (search.includes('notour=1')) return false;
  return !isTourCompleted();
}

export interface OnboardingTourElements {
  cardEl: HTMLElement;
  ringEl: HTMLElement;
  stepCounterEl: HTMLElement;
  titleEl: HTMLElement;
  bodyEl: HTMLElement;
  dotsEl: HTMLElement;
  skipBtn: HTMLButtonElement;
  backBtn: HTMLButtonElement;
  nextBtn: HTMLButtonElement;
}

export class OnboardingTourController {
  private readonly els: OnboardingTourElements;
  private readonly getLocale: () => Locale;
  private open = false;
  private stepIdx = 0;
  private readonly handleResize = () => {
    if (this.open) this.positionSpotlight();
  };
  private readonly handleKeyDown = (e: KeyboardEvent) => {
    if (!this.open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.stop(true);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.next();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.prev();
    }
  };

  constructor(els: OnboardingTourElements, getLocale: () => Locale) {
    this.els = els;
    this.getLocale = getLocale;

    this.els.skipBtn.addEventListener('click', () => this.stop(true));
    this.els.backBtn.addEventListener('click', () => this.prev());
    this.els.nextBtn.addEventListener('click', () => this.next());

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
  }

  public isOpen(): boolean {
    return this.open;
  }

  public start(force = false): void {
    if (!force && isTourCompleted()) return;
    this.open = true;
    this.stepIdx = 0;
    this.els.cardEl.classList.remove('hidden');
    this.els.ringEl.classList.remove('hidden');
    this.render();
    this.els.nextBtn.focus();
  }

  public stop(markDone = true): void {
    if (!this.open) return;
    this.open = false;
    this.els.cardEl.classList.add('hidden');
    this.els.ringEl.classList.add('hidden');
    if (markDone) {
      setTourCompleted(true);
    }
  }

  public next(): void {
    if (this.stepIdx >= TOUR_STEPS.length - 1) {
      this.stop(true);
      return;
    }
    this.stepIdx++;
    this.render();
  }

  public prev(): void {
    if (this.stepIdx <= 0) return;
    this.stepIdx--;
    this.render();
  }

  public refreshTranslations(): void {
    if (this.open) this.render();
  }

  private render(): void {
    const locale = this.getLocale();
    const step = TOUR_STEPS[this.stepIdx];
    const total = TOUR_STEPS.length;

    this.els.stepCounterEl.textContent = t('tour.stepCounter', locale, {
      cur: this.stepIdx + 1,
      total
    });
    this.els.titleEl.textContent = t(step.titleKey, locale);
    this.els.bodyEl.textContent = t(step.bodyKey, locale);
    this.els.skipBtn.textContent = t('tour.skip', locale);
    this.els.backBtn.textContent = t('tour.back', locale);
    this.els.backBtn.disabled = this.stepIdx === 0;
    this.els.nextBtn.textContent =
      this.stepIdx === total - 1 ? t('tour.finish', locale) : t('tour.next', locale);

    this.els.dotsEl.replaceChildren();
    for (let i = 0; i < total; i++) {
      const dot = document.createElement('span');
      dot.className = `tour-dot${i === this.stepIdx ? ' active' : ''}`;
      this.els.dotsEl.appendChild(dot);
    }

    this.positionSpotlight();
  }

  private positionSpotlight(): void {
    const step = TOUR_STEPS[this.stepIdx];
    let target = document.querySelector<HTMLElement>(step.selector);
    if (target) {
      const r = target.getBoundingClientRect();
      const hidden = r.width < 8 || r.height < 8 || target.closest('.collapsed') !== null;
      if (hidden && step.fallbackSelector) {
        target = document.querySelector<HTMLElement>(step.fallbackSelector);
      }
    } else if (step.fallbackSelector) {
      target = document.querySelector<HTMLElement>(step.fallbackSelector);
    }

    if (!target || step.selector === '#viewport') {
      this.els.ringEl.classList.add('is-ambient');
      this.els.ringEl.style.left = '';
      this.els.ringEl.style.top = '';
      this.els.ringEl.style.width = '';
      this.els.ringEl.style.height = '';
      return;
    }

    const rect = target.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) {
      this.els.ringEl.classList.add('is-ambient');
      return;
    }

    this.els.ringEl.classList.remove('is-ambient');
    const pad = 6;
    this.els.ringEl.style.left = `${Math.max(2, rect.left - pad)}px`;
    this.els.ringEl.style.top = `${Math.max(2, rect.top - pad)}px`;
    this.els.ringEl.style.width = `${Math.min(window.innerWidth - 4, rect.width + pad * 2)}px`;
    this.els.ringEl.style.height = `${Math.min(window.innerHeight - 4, rect.height + pad * 2)}px`;
  }

  public dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
  }
}
