/**
 * Các thao tác xuất dữ liệu Studio (CSV, PNG, JSON Snapshot) & render Bookmarks song ngữ VI / EN.
 */

import { t, type Locale } from '../i18n/translations';
import type { SceneBookmarkStore } from '../state/historyStore';
import { ICONS } from '../ui/icons';
import type { EnergyTelemetryChart } from '../ui/telemetryChart';

export interface BookmarkRenderDeps {
  bookmarkListEl: HTMLElement;
  bookmarkStore: SceneBookmarkStore;
  getLocale: () => Locale;
  onLoad: (id: string, name: string) => void;
  onRemoved: (name: string) => void;
}

export function renderBookmarksListUi(deps: BookmarkRenderDeps): void {
  const locale = deps.getLocale();
  const en = locale === 'en';
  const entries = deps.bookmarkStore.list();
  deps.bookmarkListEl.replaceChildren();
  deps.bookmarkListEl.classList.toggle('hidden', entries.length === 0);

  for (const bm of entries) {
    const li = document.createElement('li');
    li.className = 'bookmark-item';

    const loadBtn = document.createElement('button');
    loadBtn.type = 'button';
    loadBtn.className = 'bookmark-load-btn';
    const title = document.createElement('strong');
    title.textContent = bm.name;
    const sub = document.createElement('span');
    sub.textContent = en ? `${bm.bodyCount} bodies` : `${bm.bodyCount} vật`;
    loadBtn.append(title, sub);
    loadBtn.addEventListener('click', () => deps.onLoad(bm.id, bm.name));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'mini-btn danger';
    delBtn.setAttribute('aria-label', `${t('toast.bmDelBtn', locale)} ${bm.name}`);
    delBtn.innerHTML = ICONS.trash;
    delBtn.addEventListener('click', () => {
      deps.bookmarkStore.remove(bm.id);
      renderBookmarksListUi(deps);
      deps.onRemoved(bm.name);
    });

    li.append(loadBtn, delBtn);
    deps.bookmarkListEl.appendChild(li);
  }
}

export function downloadTelemetryCsv(
  energyChart: EnergyTelemetryChart,
  activePresetId: string | null,
  locale: Locale,
  showToast: (msg: string) => void
): void {
  if (energyChart.getSampleCount() < 2) {
    showToast(t('toast.csvEmpty', locale));
    return;
  }
  const csv = energyChart.exportCsv();
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `celestia-telemetry-${activePresetId ?? 'custom'}.csv`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  showToast(t('toast.csvDone', locale, { count: energyChart.getSampleCount() }));
}

export function downloadSnapshotPng(
  captureDataUrl: () => string | null,
  activePresetId: string | null,
  locale: Locale,
  showToast: (msg: string) => void
): void {
  try {
    const dataUrl = captureDataUrl();
    if (!dataUrl) {
      showToast(t('toast.snapshotLost', locale));
      return;
    }
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `celestia-lab-${activePresetId ?? 'custom'}.png`;
    link.click();
    showToast(t('toast.snapshotDone', locale));
  } catch {
    showToast(t('toast.snapshotFail', locale));
  }
}
