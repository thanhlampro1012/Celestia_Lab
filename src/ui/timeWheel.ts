/**
 * Bánh xe thời gian: kéo sang phải thì thời gian đi nhanh dần, sang trái thì quay ngược, giữa là đứng yên.
 * Vạch trên vành trôi theo đúng nhịp thời gian trong cảnh.
 */

export const MAX_RATE = 8;
export const MIN_RATE = 0.1;
const STILL_ZONE = 0.07;
const RATE_SPAN = Math.log(MAX_RATE / MIN_RATE);

/** Các nấc khi dùng bàn phím. */
export const RATE_STEPS: ReadonlyArray<number> = [-8, -4, -2, -1, -0.5, 0, 0.5, 1, 2, 4, 8];

/** Vị trí -1..1 trên vành sang nhịp thời gian. Hút nhẹ về đúng nhịp thường (1 hoặc -1). */
export function rateFromPosition(u: number): number {
  const p = Math.max(-1, Math.min(1, u));
  const a = Math.abs(p);
  if (a < STILL_ZONE) return 0;
  const raw = MIN_RATE * Math.exp(((a - STILL_ZONE) / (1 - STILL_ZONE)) * RATE_SPAN);
  const snapped = Math.abs(Math.log(raw)) < 0.13 ? 1 : Math.round(raw * 10) / 10;
  return Math.sign(p) * Math.max(MIN_RATE, Math.min(MAX_RATE, snapped));
}

export function positionFromRate(rate: number): number {
  if (rate === 0) return 0;
  const a = Math.max(MIN_RATE, Math.min(MAX_RATE, Math.abs(rate)));
  return Math.sign(rate) * (STILL_ZONE + (Math.log(a / MIN_RATE) / RATE_SPAN) * (1 - STILL_ZONE));
}

export function nextRateStep(rate: number, dir: 1 | -1): number {
  if (dir > 0) return RATE_STEPS.find((s) => s > rate + 0.01) ?? MAX_RATE;
  return [...RATE_STEPS].reverse().find((s) => s < rate - 0.01) ?? -MAX_RATE;
}

export interface TimeWheelOptions {
  root: HTMLElement;
  canvas: HTMLCanvasElement;
  describe: (rate: number) => string;
  onRate: (rate: number) => void;
}

export class TimeWheel {
  private readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly opts: TimeWheelOptions;
  private rate = 1;
  /** Vị trí đang vẽ, đuổi theo vị trí thật cho mềm tay. */
  private shown = positionFromRate(1);
  private phase = 0;
  private dragging = false;
  private grab = 0;
  private width = 0;
  private height = 0;
  private color = '#f2c98a';
  private readonly calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly ro: ResizeObserver;

  constructor(opts: TimeWheelOptions) {
    this.opts = opts;
    this.root = opts.root;
    this.canvas = opts.canvas;
    this.ctx = this.canvas.getContext('2d');
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.root);
    this.root.addEventListener('pointerdown', this.onDown);
    this.root.addEventListener('pointermove', this.onMove);
    this.root.addEventListener('pointerup', this.onUp);
    this.root.addEventListener('pointercancel', this.onUp);
    this.root.addEventListener('dblclick', this.onDblClick);
    this.root.addEventListener('keydown', this.onKey);
    this.resize();
    this.sync();
  }

  public setColor(hex: string): void {
    this.color = hex;
  }

  public setRate(rate: number): void {
    this.rate = rate;
    this.sync();
  }

  public getRate(): number {
    return this.rate;
  }

  public isDragging(): boolean {
    return this.dragging;
  }

  public refresh(): void {
    this.sync();
  }

  /** Gọi mỗi khung hình. */
  public tick(dt: number): void {
    const target = positionFromRate(this.rate);
    const k = this.dragging || this.calm.matches ? 1 : 1 - Math.exp(-dt * 14);
    this.shown += (target - this.shown) * k;
    if (!this.calm.matches) {
      // Nhịp trôi nén lại ở tốc độ cao để vạch không nhoè thành một dải.
      this.phase += Math.sign(this.rate) * Math.pow(Math.abs(this.rate), 0.6) * dt * 0.055;
      this.phase -= Math.floor(this.phase);
    }
    this.draw();
  }

  public dispose(): void {
    this.ro.disconnect();
    this.root.removeEventListener('pointerdown', this.onDown);
    this.root.removeEventListener('pointermove', this.onMove);
    this.root.removeEventListener('pointerup', this.onUp);
    this.root.removeEventListener('pointercancel', this.onUp);
    this.root.removeEventListener('dblclick', this.onDblClick);
    this.root.removeEventListener('keydown', this.onKey);
  }

  private onDblClick = (): void => {
    this.request(1);
  };

  private request(rate: number): void {
    this.setRate(rate);
    this.opts.onRate(rate);
  }

  private sync(): void {
    this.root.setAttribute('aria-valuenow', String(this.rate));
    this.root.setAttribute('aria-valuetext', this.opts.describe(this.rate));
  }

  private posFromX(clientX: number): number {
    const r = this.root.getBoundingClientRect();
    return ((clientX - r.left) / Math.max(1, r.width) - 0.5) / 0.44;
  }

  private onDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    this.dragging = true;
    this.root.setPointerCapture(e.pointerId);
    this.root.classList.add('held');
    const at = this.posFromX(e.clientX);
    const cur = positionFromRate(this.rate);
    // Nắm trúng núm thì giữ nguyên độ lệch tay, chạm chỗ khác thì núm chạy tới đó.
    this.grab = Math.abs(at - cur) < 0.14 ? at - cur : 0;
    this.request(rateFromPosition(at - this.grab));
  };

  private onMove = (e: PointerEvent): void => {
    if (!this.dragging) return;
    const next = rateFromPosition(this.posFromX(e.clientX) - this.grab);
    if (next !== this.rate) this.request(next);
  };

  private onUp = (e: PointerEvent): void => {
    if (!this.dragging) return;
    this.dragging = false;
    this.root.classList.remove('held');
    if (this.root.hasPointerCapture(e.pointerId)) this.root.releasePointerCapture(e.pointerId);
  };

  private onKey = (e: KeyboardEvent): void => {
    let next: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = nextRateStep(this.rate, 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = nextRateStep(this.rate, -1);
    else if (e.key === 'Home') next = -MAX_RATE;
    else if (e.key === 'End') next = MAX_RATE;
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation();
    this.request(next);
  };

  private resize(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.width = this.root.clientWidth;
    this.height = this.root.clientHeight;
    this.canvas.width = Math.max(1, Math.round(this.width * dpr));
    this.canvas.height = Math.max(1, Math.round(this.height * dpr));
    this.ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  }

  /** Điểm trên vành: vành là một cung của vòng tròn lớn nằm khuất bên dưới. */
  private rim(u: number): { x: number; y: number; nx: number; ny: number } {
    const half = this.width * 0.44;
    const sag = this.height * 0.3;
    const R = (half * half + sag * sag) / (2 * sag);
    const a = (u * half) / R;
    return {
      x: this.width / 2 + Math.sin(a) * R,
      y: this.height * 0.3 + R - Math.cos(a) * R,
      nx: Math.sin(a),
      ny: -Math.cos(a)
    };
  }

  private draw(): void {
    const g = this.ctx;
    if (!g || this.width < 10) return;
    g.clearRect(0, 0, this.width, this.height);
    const N = 56;
    g.lineCap = 'round';
    for (let i = 0; i < N; i++) {
      const u = (((i / N + this.phase * (4 / N) * 14) % 1) + 1) % 1;
      const p = u * 2 - 1;
      const pt = this.rim(p);
      const edge = 1 - Math.pow(Math.abs(p), 2.4);
      if (edge <= 0.02) continue;
      const between =
        (p > 0 && p < this.shown) || (p < 0 && p > this.shown) ? 1 : 0;
      const len = i % 7 === 0 ? 15 : 9;
      g.strokeStyle = between ? this.color : '#e9e6df';
      g.globalAlpha = edge * (between ? 0.95 : i % 7 === 0 ? 0.5 : 0.3);
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(pt.x, pt.y);
      g.lineTo(pt.x - pt.nx * len, pt.y - pt.ny * len);
      g.stroke();
    }
    // Vạch giữa: thời gian đứng yên.
    const c = this.rim(0);
    g.globalAlpha = 0.9;
    g.strokeStyle = '#e9e6df';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(c.x, c.y - 5);
    g.lineTo(c.x, c.y + 20);
    g.stroke();
    // Núm: một ngôi sao nhỏ mang màu của cảnh.
    const k = this.rim(this.shown);
    const r = this.dragging ? 11 : 9;
    const halo = g.createRadialGradient(k.x, k.y + 5, 2, k.x, k.y + 5, r * 3);
    halo.addColorStop(0, this.color);
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = 0.42;
    g.fillStyle = halo;
    g.beginPath();
    g.arc(k.x, k.y + 5, r * 3, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 1;
    g.fillStyle = this.color;
    g.beginPath();
    g.arc(k.x, k.y + 5, r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,.55)';
    g.beginPath();
    g.arc(k.x - r * 0.28, k.y + 5 - r * 0.3, r * 0.38, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 1;
  }
}
