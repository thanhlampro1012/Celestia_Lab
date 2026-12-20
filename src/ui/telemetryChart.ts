/**
 * Biểu đồ Astrophysics Telemetry Studio 3 chế độ (Năng lượng E/K/U, Sóng hấp dẫn LIGO h+/h×,
 * và Không gian pha quỹ đạo Phase-Space r-vr) + Xuất CSV 1 chạm cho Celestia Lab v5.0.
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

    ctx.fillStyle = 'rgba(4, 7, 18, 0.78)';
    ctx.fillRect(0, 0, cssW, cssH);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      const y = (cssH * i) / 4;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(cssW, y);
      ctx.stroke();
    }

    const n = this.samples.length;
    if (n < 2) {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.6)';
      ctx.font = '11px "JetBrains Mono", monospace';
      ctx.fillText(
        this.locale === 'en' ? 'Collecting telemetry data...' : 'Đang thu thập dữ liệu đo đạc...',
        10,
        cssH / 2 + 4
      );
      ctx.restore();
      return;
    }

    if (this.mode === 'gw') {
      this.renderGwStrain(ctx, cssW, cssH);
      ctx.restore();
      return;
    }

    if (this.mode === 'phase') {
      this.renderPhaseSpace(ctx, cssW, cssH);
      ctx.restore();
      return;
    }

    let minVal = Infinity;
    let maxVal = -Infinity;
    for (let i = 0; i < n; i++) {
      const s = this.samples[i];
      if (s.total < minVal) minVal = s.total;
      if (s.total > maxVal) maxVal = s.total;
      if (s.kinetic < minVal) minVal = s.kinetic;
      if (s.kinetic > maxVal) maxVal = s.kinetic;
      if (s.potential < minVal) minVal = s.potential;
      if (s.potential > maxVal) maxVal = s.potential;
    }

    const pad = Math.max((maxVal - minVal) * 0.12, 1);
    minVal -= pad;
    maxVal += pad;
    const range = Math.max(maxVal - minVal, 1e-6);

    const mapY = (v: number): number => {
      const norm = (v - minVal) / range;
      return cssH - 6 - norm * (cssH - 12);
    };

    if (minVal < 0 && maxVal > 0) {
      const y0 = mapY(0);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(0, y0);
      ctx.lineTo(cssW, y0);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const drawSeries = (getter: (s: EnergySample) => number, color: string, width: number): void => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = (i / (this.maxSamples - 1)) * (cssW - 12) + 6;
        const y = mapY(getter(this.samples[i]));
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      const lastX = ((n - 1) / (this.maxSamples - 1)) * (cssW - 12) + 6;
      const lastY = mapY(getter(this.samples[n - 1]));
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(lastX, lastY, width + 0.8, 0, Math.PI * 2);
      ctx.fill();
    };

    drawSeries((s) => s.potential, '#a78bfa', 1.3);
    drawSeries((s) => s.kinetic, '#fbbf24', 1.3);
    drawSeries((s) => s.total, '#38bdf8', 2.0);

    ctx.restore();
  }

  private renderGwStrain(ctx: CanvasRenderingContext2D, cssW: number, cssH: number): void {
    const n = this.samples.length;
    let peak = 0.15;
    for (let i = 0; i < n; i++) {
      const a = Math.abs(this.samples[i].gwPlus ?? 0);
      const b = Math.abs(this.samples[i].gwCross ?? 0);
      if (a > peak) peak = a;
      if (b > peak) peak = b;
    }
    const midY = cssH * 0.5;
    const scaleY = (cssH * 0.42) / peak;

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.3)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(cssW, midY);
    ctx.stroke();
    ctx.setLineDash([]);

    const drawWave = (getter: (s: EnergySample) => number, color: string, width: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = (i / (this.maxSamples - 1)) * (cssW - 12) + 6;
        const y = midY - getter(this.samples[i]) * scaleY;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    drawWave((s) => s.gwCross ?? 0, '#c084fc', 1.25);
    drawWave((s) => s.gwPlus ?? 0, '#22d3ee', 1.9);

    const last = this.samples[n - 1];
    ctx.fillStyle = 'rgba(186, 230, 253, 0.85)';
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillText(
      `h+=${(last.gwPlus ?? 0).toFixed(2)}  f=${(last.gwFreq ?? 0).toFixed(2)} Hz`,
      8,
      13
    );
  }

  private renderPhaseSpace(ctx: CanvasRenderingContext2D, cssW: number, cssH: number): void {
    const pts: Array<{ r: number; vr: number }> = [];
    for (let i = 0; i < this.samples.length; i++) {
      const s = this.samples[i];
      if (s.phaseR !== undefined && s.phaseR !== null && s.phaseVr !== undefined && s.phaseVr !== null) {
        pts.push({ r: s.phaseR, vr: s.phaseVr });
      }
    }
    if (pts.length < 2) {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
      ctx.font = '10.5px "JetBrains Mono", monospace';
      ctx.fillText(
        this.locale === 'en'
          ? 'Click a body to plot Phase-Space (r, vr)'
          : 'Click 1 thiên thể để vẽ Phase-Space (r, vr)',
        8,
        cssH / 2 + 4
      );
      return;
    }

    let minR = Infinity;
    let maxR = -Infinity;
    let maxVr = 0.5;
    for (const p of pts) {
      if (p.r < minR) minR = p.r;
      if (p.r > maxR) maxR = p.r;
      if (Math.abs(p.vr) > maxVr) maxVr = Math.abs(p.vr);
    }
    const spanR = Math.max(maxR - minR, 0.5);
    const padR = spanR * 0.14;
    minR -= padR;
    maxR += padR;

    const midY = cssH * 0.5;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(6, midY);
    ctx.lineTo(cssW - 6, midY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const x = 10 + ((pts[i].r - minR) / (maxR - minR)) * (cssW - 20);
      const y = midY - (pts[i].vr / (maxVr * 1.15)) * (cssH * 0.42);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    const last = pts[pts.length - 1];
    const lx = 10 + ((last.r - minR) / (maxR - minR)) * (cssW - 20);
    const ly = midY - (last.vr / (maxVr * 1.15)) * (cssH * 0.42);
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(lx, ly, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(167, 243, 208, 0.85)';
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillText(`r=${last.r.toFixed(1)}  vr=${last.vr.toFixed(2)}`, 8, 13);
  }

  public dispose(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
  }
}
