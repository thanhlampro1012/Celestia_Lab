/**
 * Command Palette (`Ctrl+K` / `Cmd+K`) cho Celestia Lab v5.0:
 * Tìm kiếm mờ không dấu tiếng Việt + điều hướng bàn phím đầy đủ tới Kịch bản, Thiên thể,
 * Lệnh Vật lý/Đồ họa, Camera, Bookmarks & Công cụ xuất dữ liệu.
 */

export interface CommandPaletteItem {
  id: string;
  category: string;
  title: string;
  subtitle?: string;
  shortcut?: string;
  keywords?: string;
  run: () => void;
}

export function normalizeSearchText(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim();
}

export function scoreCommandMatch(item: CommandPaletteItem, normalizedQuery: string): number {
  if (!normalizedQuery) return 1;
  const title = normalizeSearchText(item.title);
  const haystack = normalizeSearchText(
    `${item.title} ${item.category} ${item.subtitle ?? ''} ${item.keywords ?? ''}`
  );
  if (title.startsWith(normalizedQuery)) return 100;
  if (title.includes(normalizedQuery)) return 75;
  if (haystack.includes(normalizedQuery)) return 50;

  // Khớp theo từng từ rời rạc (ví dụ: "ho den ligo")
  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
  if (tokens.length > 1 && tokens.every((t) => haystack.includes(t))) {
    return 40;
  }

  // Subsequence fuzzy match nhẹ
  let qi = 0;
  for (let i = 0; i < title.length && qi < normalizedQuery.length; i++) {
    if (title[i] === normalizedQuery[qi]) qi++;
  }
  return qi === normalizedQuery.length ? 20 : 0;
}

export class CommandPaletteController {
  private readonly modalEl: HTMLElement;
  private readonly inputEl: HTMLInputElement;
  private readonly listEl: HTMLElement;
  private readonly getItems: () => CommandPaletteItem[];
  private readonly onOpenChange?: (open: boolean) => void;
  private filtered: CommandPaletteItem[] = [];
  private activeIdx = 0;
  private open = false;
  private lastTrigger: HTMLElement | null = null;
  private emptyMessage = 'Không tìm thấy lệnh hoặc thiên thể phù hợp.';

  constructor(
    modalEl: HTMLElement,
    inputEl: HTMLInputElement,
    listEl: HTMLElement,
    getItems: () => CommandPaletteItem[],
    onOpenChange?: (open: boolean) => void
  ) {
    this.modalEl = modalEl;
    this.inputEl = inputEl;
    this.listEl = listEl;
    this.getItems = getItems;
    this.onOpenChange = onOpenChange;

    this.inputEl.addEventListener('input', () => {
      this.activeIdx = 0;
      this.renderList();
    });

    this.inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (this.filtered.length > 0) {
          this.activeIdx = (this.activeIdx + 1) % this.filtered.length;
          this.syncActiveHighlight();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (this.filtered.length > 0) {
          this.activeIdx = (this.activeIdx - 1 + this.filtered.length) % this.filtered.length;
          this.syncActiveHighlight();
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const chosen = this.filtered[this.activeIdx];
        if (chosen) {
          this.setOpen(false);
          chosen.run();
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.setOpen(false);
      }
    });

    this.modalEl.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        // Giữ focus trong ô tìm kiếm Command Palette (không lọt ra ngoài nền inert)
        e.preventDefault();
        this.inputEl.focus();
      }
    });

    this.modalEl.addEventListener('click', (e) => {
      if (e.target === this.modalEl) {
        this.setOpen(false);
      }
    });
  }

  public setEmptyMessage(msg: string): void {
    this.emptyMessage = msg;
  }

  public isOpen(): boolean {
    return this.open;
  }

  public setOpen(show: boolean): void {
    if (this.open === show) return;
    this.open = show;
    if (show) {
      this.lastTrigger =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      this.modalEl.classList.remove('hidden');
      this.inputEl.value = '';
      this.activeIdx = 0;
      this.renderList();
      this.onOpenChange?.(true);
      this.inputEl.focus();
    } else {
      this.modalEl.classList.add('hidden');
      this.onOpenChange?.(false);
      if (
        this.lastTrigger &&
        document.contains(this.lastTrigger) &&
        getComputedStyle(this.lastTrigger).visibility !== 'hidden' &&
        !this.lastTrigger.closest('[inert]')
      ) {
        this.lastTrigger.focus();
      }
      this.lastTrigger = null;
    }
  }

  private renderList(): void {
    const q = normalizeSearchText(this.inputEl.value);
    const items = this.getItems();
    const scored: Array<{ item: CommandPaletteItem; score: number }> = [];
    for (const item of items) {
      const score = scoreCommandMatch(item, q);
      if (score > 0) scored.push({ item, score });
    }
    scored.sort((a, b) => b.score - a.score);
    this.filtered = scored.slice(0, 28).map((s) => s.item);
    if (this.activeIdx >= this.filtered.length) {
      this.activeIdx = 0;
    }

    this.listEl.replaceChildren();
    if (this.filtered.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'cmd-empty';
      empty.textContent = this.emptyMessage;
      this.listEl.appendChild(empty);
      return;
    }

    this.filtered.forEach((item, idx) => {
      const li = document.createElement('li');
      li.role = 'option';
      li.id = `cmd-opt-${idx}`;
      li.setAttribute('aria-selected', String(idx === this.activeIdx));
      li.className = `cmd-item${idx === this.activeIdx ? ' active' : ''}`;

      const left = document.createElement('div');
      left.className = 'cmd-item-main';
      const cat = document.createElement('span');
      cat.className = 'cmd-cat';
      cat.textContent = item.category;
      const title = document.createElement('span');
      title.className = 'cmd-title';
      title.textContent = item.title;
      left.append(cat, title);
      if (item.subtitle) {
        const sub = document.createElement('span');
        sub.className = 'cmd-sub';
        sub.textContent = item.subtitle;
        left.appendChild(sub);
      }
      li.appendChild(left);

      if (item.shortcut) {
        const kbd = document.createElement('kbd');
        kbd.textContent = item.shortcut;
        li.appendChild(kbd);
      }

      li.addEventListener('mouseenter', () => {
        if (this.activeIdx !== idx) {
          this.activeIdx = idx;
          this.syncActiveHighlight();
        }
      });
      li.addEventListener('click', () => {
        this.setOpen(false);
        item.run();
      });
      this.listEl.appendChild(li);
    });

    this.inputEl.setAttribute(
      'aria-activedescendant',
      this.filtered.length > 0 ? `cmd-opt-${this.activeIdx}` : ''
    );
  }

  private syncActiveHighlight(): void {
    const children = this.listEl.children;
    for (let i = 0; i < children.length; i++) {
      const isAct = i === this.activeIdx;
      children[i].classList.toggle('active', isAct);
      children[i].setAttribute('aria-selected', String(isAct));
    }
    (children[this.activeIdx] as HTMLElement | undefined)?.scrollIntoView({ block: 'nearest' });
    this.inputEl.setAttribute(
      'aria-activedescendant',
      this.filtered.length > 0 ? `cmd-opt-${this.activeIdx}` : ''
    );
  }
}
