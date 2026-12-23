/**
 * Biểu đồ số đo trong bàn máy: năng lượng, sóng hấp dẫn, và quãng xa gần của vật đang chọn. Xuất được CSV.
 */

export type TelemetryChartMode = 'energy' | 'gw' | 'phase';

export interface EnergySample {
  time?: number;
  total: number;
  kinetic: number;
  potential: number;
  gwPlus?: number;
  gwCross?: number;
  gwFreq?: number;
  phaseR?: number | null;
  phaseVr?: number | null;
}

const TEXT_FONT = '"Hanken Grotesk", system-ui, sans-serif';
const INK = '#eceae4';
const INK_2 = '#aaa7a0';
/** Hai màu đã kiểm: phân biệt được với người mù màu và đủ rõ trên nền tối. */
const WARM = '#c97a2b';
const COOL = '#5f93d8';

interface Series {
  name: string;
  color: string;
  get: (s: EnergySample) => number;
}

export class EnergyTelemetryChart {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly samples: EnergySample[] = [];
  private readonly maxSamples = 160;
  private mode: TelemetryChartMode = 'energy';
  private locale: 'vi' | 'en' = 'vi';
  private resizeObserver: ResizeObserver | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.render());
      this.resizeObserver.observe(canvas);
    }
    this.render();
  }

  public setLocale(locale: 'vi' | 'en'): void {
    if (this.locale === locale) return;
    this.locale = locale;
    this.render();
  }

  public setMode(mode: TelemetryChartMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.render();
  }

  public getMode(): TelemetryChartMode {
    return this.mode;
  }

  public clear(): void {
    this.samples.length = 0;
    this.render();
  }

  public push(sample: EnergySample): void {
    if (
      !Number.isFinite(sample.total) ||
      !Number.isFinite(sample.kinetic) ||
      !Number.isFinite(sample.potential)
    ) {
      return;
    }
    this.samples.push(sample);
    if (this.samples.length > this.maxSamples) {
      this.samples.shift();
    }
    this.render();
  }

  public exportCsv(): string {
    const header = 'time,total_energy,kinetic_energy,potential_energy,gw_strain_plus,gw_strain_cross,gw_freq_hz,phase_r,phase_vr';
    const rows = this.samples.map((s, idx) => {
      const t = s.time !== undefined && Number.isFinite(s.time) ? s.time.toFixed(4) : String(idx);
      const gp = Number.isFinite(s.gwPlus) ? (s.gwPlus as number).toFixed(6) : '0';
      const gc = Number.isFinite(s.gwCross) ? (s.gwCross as number).toFixed(6) : '0';
      const gf = Number.isFinite(s.gwFreq) ? (s.gwFreq as number).toFixed(4) : '0';
      const pr = s.phaseR !== undefined && s.phaseR !== null && Number.isFinite(s.phaseR) ? s.phaseR.toFixed(4) : '';
      const pv = s.phaseVr !== undefined && s.phaseVr !== null && Number.isFinite(s.phaseVr) ? s.phaseVr.toFixed(4) : '';
      return `${t},${s.total.toFixed(6)},${s.kinetic.toFixed(6)},${s.potential.toFixed(6)},${gp},${gc},${gf},${pr},${pv}`;
    });
    return [header, ...rows].join('\n');
  }

  public getSampleCount(): number {
    return this.samples.length;
  }

  public render(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (
      this.canvas.offsetParent === null ||
      (typeof getComputedStyle === 'function' && getComputedStyle(this.canvas).visibility === 'hidden')
    ) {
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = this.canvas.clientWidth;
    const cssH = this.canvas.clientHeight;
    if (cssW < 10 || cssH < 10) return;

    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.font = `500 13px ${TEXT_FONT}`;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';

    if (this.mode === 'phase') this.renderPhaseSpace(ctx, cssW, cssH);
    else if (this.samples.length < 2) this.note(ctx, cssH, this.locale === 'en' ? 'Gathering readings.' : 'Đang gom số đo.');
    else if (this.mode === 'gw') this.renderGwStrain(ctx, cssW, cssH);
    else this.renderEnergy(ctx, cssW, cssH);
    ctx.restore();
  }

  private note(ctx: CanvasRenderingContext2D, cssH: number, text: string): void {
    ctx.fillStyle = INK_2;
    ctx.fillText(text, 0, cssH / 2);
  }

  private zeroLine(ctx: CanvasRenderingContext2D, y: number, right: number): void {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(right, y);
    ctx.stroke();
  }

  /** Vẽ các đường, rồi ghi tên từng đường ngay cạnh điểm cuối. Tên không đè lên nhau. */
  private drawSeries(ctx: CanvasRenderingContext2D, cssW: number, cssH: number, series: Series[], mapY: (v: number) => number): void {
    const n = this.samples.length;
    const labelW = Math.max(...series.map((s) => ctx.measureText(s.name).width));
    const right = cssW - labelW - 14;
    const lastX = ((n - 1) / (this.maxSamples - 1)) * right;
    const ends: Array<{ y: number; name: string }> = [];
    for (const s of series) {
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = (i / (this.maxSamples - 1)) * right;
        const y = mapY(s.get(this.samples[i]));
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      const y = mapY(s.get(this.samples[n - 1]));
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(lastX, y, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ends.push({ y, name: s.name });
    }
    ends.sort((a, b) => a.y - b.y);
    const gap = 16;
    for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + gap);
    let floor = cssH - 8;
    for (let i = ends.length - 1; i >= 0; i--) {
      ends[i].y = Math.min(ends[i].y, floor);
      floor = ends[i].y - gap;
    }
    ctx.fillStyle = INK;
    for (const e of ends) ctx.fillText(e.name, lastX + 10, Math.max(8, e.y));
  }

  private renderEnergy(ctx: CanvasRenderingContext2D, cssW: number, cssH: number): void {
    const en = this.locale === 'en';
    const series: Series[] = [
      { name: en ? 'pull' : 'lực hút', color: COOL, get: (s) => s.potential },
      { name: en ? 'motion' : 'chuyển động', color: WARM, get: (s) => s.kinetic },
      { name: en ? 'total' : 'tổng', color: INK, get: (s) => s.total }
    ];
    let min = Infinity;
    let max = -Infinity;
    for (const smp of this.samples) {
      for (const s of series) {
        min = Math.min(min, s.get(smp));
        max = Math.max(max, s.get(smp));
      }
    }
    const range = Math.max(max - min, 1);
    const mapY = (v: number): number => cssH - 8 - ((v - min) / range) * (cssH - 16);
    if (min < 0 && max > 0) this.zeroLine(ctx, mapY(0), cssW);
    this.drawSeries(ctx, cssW, cssH, series, mapY);
  }

  private renderGwStrain(ctx: CanvasRenderingContext2D, cssW: number, cssH: number): void {
    const en = this.locale === 'en';
    let peak = 0.15;
    for (const s of this.samples) peak = Math.max(peak, Math.abs(s.gwPlus ?? 0), Math.abs(s.gwCross ?? 0));
    const top = 20;
    const midY = top + (cssH - top) / 2;
    const scaleY = ((cssH - top) * 0.44) / peak;
    this.zeroLine(ctx, midY, cssW);
    this.drawSeries(
      ctx,
      cssW,
      cssH,
      [
        { name: en ? 'slanted' : 'xiên', color: COOL, get: (s) => s.gwCross ?? 0 },
        { name: en ? 'upright' : 'đứng', color: WARM, get: (s) => s.gwPlus ?? 0 }
      ],
      (v) => midY - v * scaleY
    );
    const f = (this.samples[this.samples.length - 1].gwFreq ?? 0).toFixed(2);
    ctx.fillStyle = INK_2;
    ctx.fillText(en ? `${f} waves a second` : `${f} đợt sóng mỗi giây`, 0, 8);
  }

  private renderPhaseSpace(ctx: CanvasRenderingContext2D, cssW: number, cssH: number): void {
    const en = this.locale === 'en';
    const pts: Array<{ r: number; vr: number }> = [];
    for (const s of this.samples) {
      if (s.phaseR !== undefined && s.phaseR !== null && s.phaseVr !== undefined && s.phaseVr !== null) {
        pts.push({ r: s.phaseR, vr: s.phaseVr });
      }
    }
    if (pts.length < 2) {
      this.note(ctx, cssH, en ? 'Select a body to see it here.' : 'Chọn một vật để xem ở đây.');
      return;
    }

    let minR = Infinity;
    let maxR = -Infinity;
    let maxVr = 0.5;
    for (const p of pts) {
      minR = Math.min(minR, p.r);
      maxR = Math.max(maxR, p.r);
      maxVr = Math.max(maxVr, Math.abs(p.vr));
    }
    const pad = Math.max(maxR - minR, 0.5) * 0.14;
    minR -= pad;
    maxR += pad;
    const midY = cssH / 2;
    const mapX = (r: number): number => 6 + ((r - minR) / (maxR - minR)) * (cssW - 12);
    const mapY = (vr: number): number => midY - (vr / maxVr) * (cssH / 2 - 24);
    this.zeroLine(ctx, midY, cssW);

    ctx.strokeStyle = WARM;
    ctx.lineWidth = 2;
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(mapX(p.r), mapY(p.vr)) : ctx.lineTo(mapX(p.r), mapY(p.vr))));
    ctx.stroke();
    const last = pts[pts.length - 1];
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(mapX(last.r), mapY(last.vr), 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = INK_2;
    ctx.fillText(en ? 'moving away' : 'đang ra xa', 0, 8);
    ctx.fillText(en ? 'coming closer' : 'đang lại gần', 0, cssH - 8);
    ctx.textAlign = 'right';
    ctx.fillText(en ? 'far' : 'xa', cssW, cssH - 8);
  }

  public dispose(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
  }
}
