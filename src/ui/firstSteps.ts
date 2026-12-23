/**
 * Ba lời chỉ cho người mới. Mỗi lời đứng yên tới khi người chơi tự làm được việc đó.
 */
import type { TranslationKey } from '../i18n/translations';

const DONE_KEY = 'celestia_lab_tour_done_v1';

export type FirstStep = 'look' | 'wheel' | 'drop';
const ORDER: ReadonlyArray<FirstStep> = ['look', 'wheel', 'drop'];

export function hasDoneFirstSteps(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(DONE_KEY) !== null;
  } catch {
    return false;
  }
}

/** Người mở từ đường dẫn được gửi, hoặc có ?notour=1, thì để yên cho họ xem. */
export function shouldAutoStartTour(hash: string, search: string): boolean {
  if (hash.startsWith('#sys=')) return false;
  if (new URLSearchParams(search).get('notour') === '1') return false;
  return !hasDoneFirstSteps();
}

export class FirstSteps {
  private idx = -1;
  private readonly onChange: (key: TranslationKey | null) => void;
  private readonly touch: boolean;

  constructor(onChange: (key: TranslationKey | null) => void, touch: boolean) {
    this.onChange = onChange;
    this.touch = touch;
  }

  public start(): void {
    this.idx = 0;
    this.emit();
  }

  public isActive(): boolean {
    return this.idx >= 0;
  }

  /** Người chơi vừa làm một việc. Làm trước lượt cũng tính là đã biết tới đó. */
  public did(step: FirstStep): void {
    if (this.idx < 0) return;
    const at = ORDER.indexOf(step);
    if (at < this.idx) return;
    this.idx = at + 1;
    if (this.idx >= ORDER.length) this.stop();
    else this.emit();
  }

  public stop(): void {
    if (this.idx < 0) return;
    this.idx = -1;
    try {
      localStorage.setItem(DONE_KEY, '1');
    } catch {
      // Không lưu được thì lần sau chỉ lại, không sao.
    }
    this.onChange(null);
  }

  public refresh(): void {
    if (this.idx >= 0) this.emit();
  }

  private emit(): void {
    const step = ORDER[this.idx];
    this.onChange(
      step === 'look' ? (this.touch ? 'hint.lookTouch' : 'hint.look') : step === 'wheel' ? 'hint.wheel' : 'hint.drop'
    );
  }
}
