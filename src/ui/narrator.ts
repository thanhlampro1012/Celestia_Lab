/**
 * Người dẫn chuyện: một câu ở góc dưới. Bình thường đọc lần lượt lời dẫn của cảnh,
 * có chuyện xảy ra thì nói chuyện đó trước rồi mới quay lại.
 */

export const LINE_HOLD_SEC = 11;
export const EVENT_HOLD_SEC = 6.5;

export interface NarratorState {
  text: string;
  isEvent: boolean;
}

export class Narrator {
  private lines: string[] = [];
  private idx = -1;
  private left = 0;
  private current: NarratorState = { text: '', isEvent: false };
  private queue: Array<{ text: string; hold: number }> = [];
  private pinned: string | null = null;
  private readonly show: (s: NarratorState) => void;

  constructor(show: (s: NarratorState) => void) {
    this.show = show;
  }

  /** Vào cảnh mới. opening là câu mô tả cảnh, đọc trước tiên. */
  public setScene(opening: string, lines: string[]): void {
    this.lines = [opening, ...lines];
    this.idx = -1;
    this.queue = [];
    this.next();
  }

  /** Đổi ngôn ngữ, giữ nguyên chỗ đang đọc. */
  public translate(opening: string, lines: string[]): void {
    this.lines = [opening, ...lines];
    if (!this.pinned && this.idx >= 0) this.set(this.lines[this.idx % this.lines.length], false, this.left);
  }

  /** Báo một chuyện vừa xảy ra. Giữ tối đa hai câu chờ để không bị trễ so với hình. */
  public say(text: string, hold = EVENT_HOLD_SEC): void {
    if (this.current.isEvent && this.left > 2.2) {
      this.queue.push({ text, hold });
      if (this.queue.length > 2) this.queue.shift();
      return;
    }
    this.set(text, true, hold);
  }

  /** Đang kể một chuyện vừa xảy ra, hoặc còn chuyện chờ kể. */
  public isBusy(): boolean {
    return this.current.isEvent || this.queue.length > 0;
  }

  /** Ghim một lời chỉ dẫn cho tới khi người chơi làm xong. */
  public pin(text: string | null): void {
    this.pinned = text;
    if (text) this.set(text, false, Number.POSITIVE_INFINITY);
    else this.next();
  }

  public tick(dt: number): void {
    if (this.pinned && !this.current.isEvent) return;
    this.left -= dt;
    if (this.left > 0) return;
    const q = this.queue.shift();
    if (q) this.set(q.text, true, q.hold);
    else if (this.pinned) this.set(this.pinned, false, Number.POSITIVE_INFINITY);
    else this.next();
  }

  private next(): void {
    if (this.lines.length === 0) return;
    this.idx = (this.idx + 1) % this.lines.length;
    this.set(this.lines[this.idx], false, LINE_HOLD_SEC);
  }

  private set(text: string, isEvent: boolean, hold: number): void {
    this.left = hold;
    if (text === this.current.text && isEvent === this.current.isEvent) return;
    this.current = { text, isEvent };
    this.show(this.current);
  }
}
