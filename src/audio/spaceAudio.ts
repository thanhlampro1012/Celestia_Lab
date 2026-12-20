/**
 * Hệ thống tổng hợp âm thanh không gian v4.0 thuần Web Audio API:
 * - Spatial 3D Doppler Audio: dịch tần số theo vận tốc hướng tâm & stereo panner liên tục.
 * - Multi-Event Sonification: chữ ký âm thanh riêng cho Collision, Supernova, Black Hole Collapse, Tidal Disruption & Reverse Time.
 * - Đã vá triệt để: visibilitychange tự suspend/resume, dọn sạch active one-shot voices khi mute (chống nổ bù),
 *   hỗ trợ iOS Safari 'interrupted', setVolume(0) tắt hẳn về 0 và disconnect đầy đủ toàn bộ node trong dispose().
 */

import type { SimulationEventKind } from '../physics/nbody';

export interface OrbitalAudioParams {
  baseFreqHz: number;
  harmonicFreqHz: number;
  filterCutoffHz: number;
  droneGain: number;
}

export interface CollisionAudioParams {
  intensity: number;
  startFreqHz: number;
  endFreqHz: number;
  durationSec: number;
  noiseCutoffHz: number;
  peakGain: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function computeOrbitalAudioParams(
  speed: number,
  isPlaying: boolean,
  radialVel = 0,
  reverseTime = false
): OrbitalAudioParams {
  const safeSpeed = Number.isFinite(speed) && speed > 0 ? speed : 0;
  const norm = clamp(Math.log1p(safeSpeed * 0.42) / Math.log1p(14), 0, 1);

  // Hiệu ứng Doppler: lao lại gần camera (radialVel < 0) dịch tần số lên cao, bay ra xa dịch xuống trầm
  const safeRadial = Number.isFinite(radialVel) ? radialVel : 0;
  const dopplerFactor = clamp(1 - safeRadial * 0.016, 0.82, 1.24);

  const baseFreqHz = (55 + norm * 110) * dopplerFactor;
  // Khi tua ngược thời gian: chuyển hòa âm sang quãng 4 thuận (1.335) & lọc tối mượt
  const harmonicFreqHz = baseFreqHz * (reverseTime ? 1.335 : 1.498);
  const filterCutoffHz = (190 + norm * 960) * (reverseTime ? 0.65 : 1.0);
  const activeGain = 0.08 + norm * 0.14;
  const droneGain = isPlaying ? activeGain : 0.022;

  return {
    baseFreqHz,
    harmonicFreqHz,
    filterCutoffHz,
    droneGain
  };
}

export function computeCollisionAudioParams(impactEnergy: number): CollisionAudioParams {
  const safeEnergy = Number.isFinite(impactEnergy) && impactEnergy > 0 ? impactEnergy : 0.01;
  const intensity = clamp(Math.log1p(safeEnergy * 0.18) / 5.4, 0.16, 1.0);

  return {
    intensity,
    startFreqHz: 78 + intensity * 68,
    endFreqHz: 24 + (1 - intensity) * 14,
    durationSec: 0.45 + intensity * 0.95,
    noiseCutoffHz: 320 + intensity * 980,
    peakGain: 0.16 + intensity * 0.42
  };
}

type WebkitWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};

export class SpaceAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbGain: GainNode | null = null;

  private droneOscMain: OscillatorNode | null = null;
  private droneOscFifth: OscillatorNode | null = null;
  private droneOscSub: OscillatorNode | null = null;
  private droneFifthGain: GainNode | null = null;
  private droneSubGain: GainNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private droneGain: GainNode | null = null;
  private dronePanner: StereoPannerNode | null = null;
  private gwOsc: OscillatorNode | null = null;
  private gwGain: GainNode | null = null;
  private mediaStreamDest: MediaStreamAudioDestinationNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private readonly activeOneShots = new Map<AudioScheduledSourceNode, () => void>();
  private enabled = false;
  private resonanceEnabled = false;
  private volume = 0.6;
  private toggleSeq = 0;
  private suspendTimer: number | null = null;
  private lastDroneUpdateMs = 0;
  private lastCollisionMs = 0;
  private lastEventMs = 0;
  private lastChimeMs = 0;
  private activeCollisionVoices = 0;
  private visibilityBound = false;
  private onStateChanged?: (enabled: boolean) => void;

  public get isEnabled(): boolean {
    return this.enabled;
  }

  public get isResonanceEnabled(): boolean {
    return this.resonanceEnabled;
  }

  public get masterVolume(): number {
    return this.volume;
  }

  public setStateChangeListener(cb: (enabled: boolean) => void): void {
    this.onStateChanged = cb;
  }

  public setResonanceEnabled(enable: boolean): void {
    this.resonanceEnabled = enable;
  }

  /**
   * Trả về MediaStream âm thanh 3D để ghép (mux) trực tiếp vào trình quay video WebM/MP4.
   */
  public getAudioStream(): MediaStream | null {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return null;
    return this.mediaStreamDest?.stream ?? null;
  }

  private readonly handleVisibilityChange = (): void => {
    if (!this.ctx || !this.enabled) return;
    if (document.hidden) {
      this.stopActiveOneShots();
      if (this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => {
          // ignore browser suspend rejection
        });
      }
    } else if (this.ctx.state !== 'running') {
      void this.ctx.resume().catch(() => {
        // Nếu trình duyệt chặn resume sau khi quay lại tab, đồng bộ UI về tắt để người dùng biết
        this.enabled = false;
        this.onStateChanged?.(false);
      });
    }
  };

  private registerOneShot(node: AudioScheduledSourceNode, cleanup: () => void): void {
    this.activeOneShots.set(node, cleanup);
  }

  private unregisterOneShot(node: AudioScheduledSourceNode): void {
    this.activeOneShots.delete(node);
  }

  private stopActiveOneShots(): void {
    for (const [src, cleanup] of this.activeOneShots.entries()) {
      try {
        src.onended = null;
        src.stop();
      } catch {
        // ignore
      }
      try {
        cleanup();
      } catch {
        // ignore
      }
    }
    this.activeOneShots.clear();
    this.activeCollisionVoices = 0;
  }

  private ensureContext(): boolean {
    if (this.ctx) return true;
    if (typeof window === 'undefined') return false;

    const AudioCtx = window.AudioContext || (window as WebkitWindow).webkitAudioContext;
    if (!AudioCtx) return false;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 18;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.18;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0;
    masterGain.connect(compressor);
    compressor.connect(ctx.destination);

    // Nhánh xuất âm thanh vào MediaStream cho tính năng Quay Video kèm Âm thanh 3D
    if (typeof ctx.createMediaStreamDestination === 'function') {
      try {
        const dest = ctx.createMediaStreamDestination();
        compressor.connect(dest);
        this.mediaStreamDest = dest;
      } catch {
        this.mediaStreamDest = null;
      }
    }

    const reverb = ctx.createConvolver();
    reverb.buffer = this.createSpaceImpulseResponse(ctx, 2.1, 2.9);
    const reverbGain = ctx.createGain();
    reverbGain.gain.value = 0.34;
    reverb.connect(reverbGain);
    reverbGain.connect(masterGain);

    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 280;
    droneFilter.Q.value = 1.4;

    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.0001;

    const oscMain = ctx.createOscillator();
    oscMain.type = 'sine';
    oscMain.frequency.value = 65;

    const oscFifth = ctx.createOscillator();
    oscFifth.type = 'triangle';
    oscFifth.frequency.value = 65 * 1.498;
    const fifthGain = ctx.createGain();
    fifthGain.gain.value = 0.32;

    const oscSub = ctx.createOscillator();
    oscSub.type = 'sine';
    oscSub.frequency.value = 32.5;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.42;

    oscMain.connect(droneFilter);
    oscFifth.connect(fifthGain);
    fifthGain.connect(droneFilter);
    oscSub.connect(subGain);
    subGain.connect(droneFilter);

    droneFilter.connect(droneGain);
    if (typeof ctx.createStereoPanner === 'function') {
      const dronePanner = ctx.createStereoPanner();
      dronePanner.pan.value = 0;
      droneGain.connect(dronePanner);
      dronePanner.connect(masterGain);
      dronePanner.connect(reverb);
      this.dronePanner = dronePanner;
    } else {
      droneGain.connect(masterGain);
      droneGain.connect(reverb);
    }

    // Bộ tổng hợp sóng hấp dẫn LIGO liên tục (chỉ nghe rõ khi 2 Hố đen đang xoắn ốc inspiral)
    const gwOsc = ctx.createOscillator();
    gwOsc.type = 'sine';
    gwOsc.frequency.value = 64;
    const gwGain = ctx.createGain();
    gwGain.gain.value = 0.0001;
    gwOsc.connect(gwGain);
    gwGain.connect(masterGain);
    gwGain.connect(reverb);

    oscMain.start();
    oscFifth.start();
    oscSub.start();
    gwOsc.start();

    this.noiseBuffer = this.createNoiseBuffer(ctx, 2.0);
    this.compressor = compressor;
    this.masterGain = masterGain;
    this.reverbNode = reverb;
    this.reverbGain = reverbGain;
    this.droneOscMain = oscMain;
    this.droneOscFifth = oscFifth;
    this.droneOscSub = oscSub;
    this.droneFifthGain = fifthGain;
    this.droneSubGain = subGain;
    this.droneFilter = droneFilter;
    this.droneGain = droneGain;
    this.gwOsc = gwOsc;
    this.gwGain = gwGain;

    if (!this.visibilityBound && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
      this.visibilityBound = true;
    }

    return true;
  }

  private createSpaceImpulseResponse(
    ctx: AudioContext,
    durationSec: number,
    decay: number
  ): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, decay);
        data[i] = (Math.random() * 2 - 1) * env;
      }
    }
    return impulse;
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.08 * white) / 1.08;
      data[i] = clamp(last * 3.2, -1, 1);
    }
    return buffer;
  }

  public async setEnabled(enable: boolean): Promise<boolean> {
    const seq = ++this.toggleSeq;
    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }

    if (enable) {
      if (!this.ensureContext() || !this.ctx || !this.masterGain) {
        this.enabled = false;
        return false;
      }
      // Hỗ trợ cả 'suspended' lẫn 'interrupted' trên iOS Safari
      if (this.ctx.state !== 'running') {
        let timeoutHandle: number | null = null;
        try {
          await Promise.race([
            this.ctx.resume(),
            new Promise<void>((_, reject) => {
              timeoutHandle = window.setTimeout(() => reject(new Error('Audio resume timeout')), 1500);
            })
          ]);
        } catch {
          if (seq === this.toggleSeq) this.enabled = false;
          return false;
        } finally {
          if (timeoutHandle !== null) window.clearTimeout(timeoutHandle);
        }
      }
      if (seq !== this.toggleSeq || !this.ctx || !this.masterGain || this.ctx.state !== 'running') {
        return this.enabled;
      }
      this.enabled = true;
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(this.volume, now + 0.16);
    } else {
      this.enabled = false;
      if (this.ctx && this.masterGain) {
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
        // Ramp tuyến tính chạm đúng 0 trước khi suspend để tuyệt đối không tạo tiếng click/pop!
        this.masterGain.gain.linearRampToValueAtTime(0, now + 0.14);
        const ctxRef = this.ctx;
        this.suspendTimer = window.setTimeout(() => {
          if (!this.enabled && seq === this.toggleSeq) {
            this.stopActiveOneShots();
            if (ctxRef.state === 'running') {
              void ctxRef.suspend().catch(() => {
                // ignore
              });
            }
          }
        }, 180);
      }
    }
    return this.enabled;
  }

  public setVolume(vol: number): void {
    this.volume = clamp(vol, 0, 1);
    if (this.enabled && this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(this.volume, now + 0.08);
    }
  }

  /**
   * Cập nhật tiếng ngân hòa âm + Spatial 3D Doppler + LIGO Gravitational-Wave Inspiral Tone (~15Hz).
   */
  public updateOrbitalDrone(
    speed: number,
    isPlaying: boolean,
    radialVel = 0,
    pan = 0,
    reverseTime = false,
    gwFrequency = 0,
    gwAmplitude = 0
  ): void {
    if (
      !this.enabled ||
      this.volume <= 0.001 ||
      !this.ctx ||
      this.ctx.state !== 'running' ||
      !this.droneOscMain ||
      !this.droneOscFifth ||
      !this.droneOscSub ||
      !this.droneFilter ||
      !this.droneGain
    ) {
      return;
    }

    const nowMs = performance.now();
    if (nowMs - this.lastDroneUpdateMs < 65) return;
    this.lastDroneUpdateMs = nowMs;

    // Khi đang Pause, đặt radialVel = 0 để xoay camera quanh hành tinh đứng yên không tạo Doppler giả
    const effectiveRadial = isPlaying ? radialVel : 0;
    const params = computeOrbitalAudioParams(speed, isPlaying, effectiveRadial, reverseTime);
    const now = this.ctx.currentTime;
    const smooth = 0.14;

    this.droneOscMain.frequency.setTargetAtTime(params.baseFreqHz, now, smooth);
    this.droneOscFifth.frequency.setTargetAtTime(params.harmonicFreqHz, now, smooth);
    this.droneOscSub.frequency.setTargetAtTime(params.baseFreqHz * 0.5, now, smooth);
    this.droneFilter.frequency.setTargetAtTime(params.filterCutoffHz, now, smooth);
    this.droneGain.gain.setTargetAtTime(params.droneGain, now, smooth);
    if (this.dronePanner) {
      this.dronePanner.pan.setTargetAtTime(clamp(pan, -0.85, 0.85), now, 0.16);
    }

    // Tổng hợp tần số chirp liên tục của Sóng Hấp Dẫn LIGO khi 2 Hố đen tiến sát nhau
    if (this.gwOsc && this.gwGain) {
      const safeAmp = isPlaying && Number.isFinite(gwAmplitude) ? clamp(gwAmplitude, 0, 1.5) : 0;
      const targetGwGain = safeAmp > 0.08 ? clamp((safeAmp - 0.08) * 0.14, 0, 0.18) : 0.0001;
      const targetGwFreq = clamp(48 + Math.max(0, gwFrequency) * 145, 48, 420);
      this.gwOsc.frequency.setTargetAtTime(targetGwFreq, now, 0.08);
      this.gwGain.gain.setTargetAtTime(targetGwGain, now, 0.1);
    }
  }

  /**
   * Music of the Spheres: phát tiếng chuông hài hòa ngũ cung (pentatonic) khi hành tinh đi qua cận điểm.
   */
  public playResonanceChime(bodyIndex: number, pan = 0): void {
    if (
      !this.enabled ||
      !this.resonanceEnabled ||
      this.volume <= 0.001 ||
      !this.ctx ||
      this.ctx.state !== 'running' ||
      !this.masterGain ||
      !this.reverbNode
    ) {
      return;
    }
    const nowMs = performance.now();
    if (nowMs - this.lastChimeMs < 240 || this.activeCollisionVoices >= 6) return;
    this.lastChimeMs = nowMs;

    const pentatonicHz = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];
    const freq = pentatonicHz[Math.abs(bodyIndex) % pentatonicHz.length];
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const out = this.createPannedOutput(ctx, pan);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.065, now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.95);

    osc.connect(gain);
    gain.connect(out);
    const clean = () => {
      osc.disconnect();
      gain.disconnect();
      if (out !== this.masterGain) out.disconnect();
    };
    this.registerOneShot(osc, clean);
    osc.start(now);
    osc.stop(now + 1.0);
    osc.onended = () => {
      this.unregisterOneShot(osc);
      clean();
    };
  }

  private createPannedOutput(ctx: AudioContext, pan: number): AudioNode {
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = clamp(pan, -0.95, 0.95);
      panner.connect(this.masterGain!);
      panner.connect(this.reverbNode!);
      return panner;
    }
    return this.masterGain!;
  }

  /**
   * Phát chữ ký âm thanh riêng cho từng sự kiện vũ trụ: Collision / Supernova / Black Hole Collapse / Tidal Disruption.
   */
  public playEventSound(
    kind: SimulationEventKind,
    impactEnergy: number,
    pan = 0,
    createdStar = false
  ): void {
    if (kind === 'collision') {
      this.playCollision(impactEnergy, pan, createdStar);
      return;
    }
    if (
      !this.enabled ||
      !this.ctx ||
      this.ctx.state !== 'running' ||
      !this.masterGain ||
      !this.reverbNode ||
      !this.noiseBuffer
    ) {
      return;
    }

    const nowMs = performance.now();
    if (nowMs - this.lastEventMs < 110 || this.activeCollisionVoices >= 6) {
      return;
    }
    this.lastEventMs = nowMs;
    this.activeCollisionVoices++;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const voiceOut = this.createPannedOutput(ctx, pan);

    if (kind === 'supernova') {
      let remaining = 3;
      const done = () => {
        remaining--;
        if (remaining <= 0) {
          this.activeCollisionVoices = Math.max(0, this.activeCollisionVoices - 1);
          if (voiceOut !== this.masterGain) voiceOut.disconnect();
        }
      };

      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(140, now);
      sub.frequency.exponentialRampToValueAtTime(22, now + 1.65);
      const subG = ctx.createGain();
      subG.gain.setValueAtTime(0.0001, now);
      subG.gain.linearRampToValueAtTime(0.55, now + 0.015);
      subG.gain.exponentialRampToValueAtTime(0.0001, now + 1.7);
      sub.connect(subG);
      subG.connect(voiceOut);
      const cleanSub = () => {
        sub.disconnect();
        subG.disconnect();
        done();
      };
      this.registerOneShot(sub, cleanSub);
      sub.start(now);
      sub.stop(now + 1.75);
      sub.onended = () => {
        this.unregisterOneShot(sub);
        cleanSub();
      };

      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const nf = ctx.createBiquadFilter();
      nf.type = 'lowpass';
      nf.frequency.setValueAtTime(1800, now);
      nf.frequency.exponentialRampToValueAtTime(90, now + 1.8);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, now);
      ng.gain.linearRampToValueAtTime(0.38, now + 0.03);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 1.85);
      noise.connect(nf);
      nf.connect(ng);
      ng.connect(voiceOut);
      const cleanNoise = () => {
        noise.disconnect();
        nf.disconnect();
        ng.disconnect();
        done();
      };
      this.registerOneShot(noise, cleanNoise);
      noise.start(now);
      noise.stop(now + 1.9);
      noise.onended = () => {
        this.unregisterOneShot(noise);
        cleanNoise();
      };

      const chord = ctx.createOscillator();
      chord.type = 'triangle';
      chord.frequency.setValueAtTime(528, now);
      chord.frequency.exponentialRampToValueAtTime(264, now + 1.45);
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.0001, now);
      cg.gain.linearRampToValueAtTime(0.11, now + 0.05);
      cg.gain.exponentialRampToValueAtTime(0.0001, now + 1.5);
      chord.connect(cg);
      cg.connect(voiceOut);
      const cleanChord = () => {
        chord.disconnect();
        cg.disconnect();
        done();
      };
      this.registerOneShot(chord, cleanChord);
      chord.start(now);
      chord.stop(now + 1.55);
      chord.onended = () => {
        this.unregisterOneShot(chord);
        cleanChord();
      };
      return;
    }

    if (kind === 'merger') {
      // LIGO Gravitational-Wave Chirp + Ringdown chuẩn vật lý: tần số tăng vút rồi ngân tắt!
      let remaining = 2;
      const done = () => {
        remaining--;
        if (remaining <= 0) {
          this.activeCollisionVoices = Math.max(0, this.activeCollisionVoices - 1);
          if (voiceOut !== this.masterGain) voiceOut.disconnect();
        }
      };

      const chirp = ctx.createOscillator();
      chirp.type = 'sine';
      chirp.frequency.setValueAtTime(58, now);
      chirp.frequency.exponentialRampToValueAtTime(360, now + 0.34);
      chirp.frequency.exponentialRampToValueAtTime(165, now + 1.15);
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.0001, now);
      cg.gain.linearRampToValueAtTime(0.42, now + 0.30);
      cg.gain.exponentialRampToValueAtTime(0.0001, now + 1.25);
      chirp.connect(cg);
      cg.connect(voiceOut);
      const cleanChirp = () => {
        chirp.disconnect();
        cg.disconnect();
        done();
      };
      this.registerOneShot(chirp, cleanChirp);
      chirp.start(now);
      chirp.stop(now + 1.3);
      chirp.onended = () => {
        this.unregisterOneShot(chirp);
        cleanChirp();
      };

      const ringSub = ctx.createOscillator();
      ringSub.type = 'triangle';
      ringSub.frequency.setValueAtTime(110, now + 0.28);
      ringSub.frequency.exponentialRampToValueAtTime(34, now + 1.5);
      const rg = ctx.createGain();
      rg.gain.setValueAtTime(0.0001, now);
      rg.gain.setValueAtTime(0.0001, now + 0.28);
      rg.gain.linearRampToValueAtTime(0.32, now + 0.34);
      rg.gain.exponentialRampToValueAtTime(0.0001, now + 1.55);
      ringSub.connect(rg);
      rg.connect(voiceOut);
      const cleanRing = () => {
        ringSub.disconnect();
        rg.disconnect();
        done();
      };
      this.registerOneShot(ringSub, cleanRing);
      ringSub.start(now);
      ringSub.stop(now + 1.6);
      ringSub.onended = () => {
        this.unregisterOneShot(ringSub);
        cleanRing();
      };
      return;
    }

    if (kind === 'collapse') {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(175, now);
      osc.frequency.exponentialRampToValueAtTime(20, now + 1.35);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 4.2;
      lp.frequency.setValueAtTime(620, now);
      lp.frequency.exponentialRampToValueAtTime(55, now + 1.35);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.36, now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.42);

      osc.connect(lp);
      lp.connect(g);
      g.connect(voiceOut);
      const cleanOsc = () => {
        osc.disconnect();
        lp.disconnect();
        g.disconnect();
        this.activeCollisionVoices = Math.max(0, this.activeCollisionVoices - 1);
        if (voiceOut !== this.masterGain) voiceOut.disconnect();
      };
      this.registerOneShot(osc, cleanOsc);
      osc.start(now);
      osc.stop(now + 1.48);
      osc.onended = () => {
        this.unregisterOneShot(osc);
        cleanOsc();
      };
      return;
    }

    let remaining = 2;
    const done = () => {
      remaining--;
      if (remaining <= 0) {
        this.activeCollisionVoices = Math.max(0, this.activeCollisionVoices - 1);
        if (voiceOut !== this.masterGain) voiceOut.disconnect();
      }
    };
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 3.2;
    bp.frequency.setValueAtTime(1450, now);
    bp.frequency.exponentialRampToValueAtTime(180, now + 1.15);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.linearRampToValueAtTime(0.34, now + 0.03);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);
    noise.connect(bp);
    bp.connect(ng);
    ng.connect(voiceOut);
    const cleanNoise = () => {
      noise.disconnect();
      bp.disconnect();
      ng.disconnect();
      done();
    };
    this.registerOneShot(noise, cleanNoise);
    noise.start(now);
    noise.stop(now + 1.25);
    noise.onended = () => {
      this.unregisterOneShot(noise);
      cleanNoise();
    };

    const ring = ctx.createOscillator();
    ring.type = 'sine';
    ring.frequency.setValueAtTime(340, now);
    ring.frequency.exponentialRampToValueAtTime(72, now + 0.95);
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(0.0001, now);
    rg.gain.linearRampToValueAtTime(0.24, now + 0.02);
    rg.gain.exponentialRampToValueAtTime(0.0001, now + 1.0);
    ring.connect(rg);
    rg.connect(voiceOut);
    const cleanRing = () => {
      ring.disconnect();
      rg.disconnect();
      done();
    };
    this.registerOneShot(ring, cleanRing);
    ring.start(now);
    ring.stop(now + 1.05);
    ring.onended = () => {
      this.unregisterOneShot(ring);
      cleanRing();
    };
  }

  public playCollision(impactEnergy: number, pan = 0, createdStar = false): void {
    if (
      !this.enabled ||
      !this.ctx ||
      this.ctx.state !== 'running' ||
      !this.masterGain ||
      !this.reverbNode ||
      !this.noiseBuffer
    ) {
      return;
    }

    const nowMs = performance.now();
    if (nowMs - this.lastCollisionMs < 65 || this.activeCollisionVoices >= 6) {
      return;
    }
    this.lastCollisionMs = nowMs;
    this.activeCollisionVoices++;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const p = computeCollisionAudioParams(impactEnergy);
    const voiceOut = this.createPannedOutput(ctx, pan);

    let remainingSources = 2;
    const releaseVoice = (): void => {
      remainingSources--;
      if (remainingSources <= 0) {
        this.activeCollisionVoices = Math.max(0, this.activeCollisionVoices - 1);
        if (voiceOut !== this.masterGain) {
          voiceOut.disconnect();
        }
      }
    };

    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(p.startFreqHz, now);
    subOsc.frequency.exponentialRampToValueAtTime(Math.max(20, p.endFreqHz), now + p.durationSec);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.0001, now);
    subGain.gain.linearRampToValueAtTime(p.peakGain, now + 0.012);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + p.durationSec);

    subOsc.connect(subGain);
    subGain.connect(voiceOut);
    const cleanSub = () => {
      subOsc.disconnect();
      subGain.disconnect();
      releaseVoice();
    };
    this.registerOneShot(subOsc, cleanSub);
    subOsc.start(now);
    subOsc.stop(now + p.durationSec + 0.04);
    subOsc.onended = () => {
      this.unregisterOneShot(subOsc);
      cleanSub();
    };

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'lowpass';
    noiseFilter.Q.value = 1.8;
    noiseFilter.frequency.setValueAtTime(p.noiseCutoffHz, now);
    noiseFilter.frequency.exponentialRampToValueAtTime(65, now + p.durationSec * 0.9);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.0001, now);
    noiseGain.gain.linearRampToValueAtTime(p.peakGain * 0.72, now + 0.018);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + p.durationSec * 0.95);

    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(voiceOut);
    const cleanNoise = () => {
      noise.disconnect();
      noiseFilter.disconnect();
      noiseGain.disconnect();
      releaseVoice();
    };
    this.registerOneShot(noise, cleanNoise);
    noise.start(now);
    noise.stop(now + p.durationSec + 0.02);
    noise.onended = () => {
      this.unregisterOneShot(noise);
      cleanNoise();
    };

    if (createdStar || p.intensity > 0.78) {
      remainingSources++;
      const shimmer = ctx.createOscillator();
      shimmer.type = 'triangle';
      shimmer.frequency.setValueAtTime(createdStar ? 528 : 396, now);
      shimmer.frequency.exponentialRampToValueAtTime(createdStar ? 396 : 264, now + 1.1);

      const shimmerGain = ctx.createGain();
      shimmerGain.gain.setValueAtTime(0.0001, now);
      shimmerGain.gain.linearRampToValueAtTime(0.08 * p.intensity, now + 0.04);
      shimmerGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);

      shimmer.connect(shimmerGain);
      shimmerGain.connect(voiceOut);
      const cleanShimmer = () => {
        shimmer.disconnect();
        shimmerGain.disconnect();
        releaseVoice();
      };
      this.registerOneShot(shimmer, cleanShimmer);
      shimmer.start(now);
      shimmer.stop(now + 1.25);
      shimmer.onended = () => {
        this.unregisterOneShot(shimmer);
        cleanShimmer();
      };
    }
  }

  public playLaunch(speed: number, isBlackHole = false): void {
    if (
      !this.enabled ||
      !this.ctx ||
      this.ctx.state !== 'running' ||
      !this.masterGain ||
      !this.reverbNode
    ) {
      return;
    }
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const norm = clamp(speed / 14, 0.1, 1.0);

    const osc = ctx.createOscillator();
    osc.type = isBlackHole ? 'sawtooth' : 'sine';
    const startF = isBlackHole ? 92 : 180 + norm * 140;
    const endF = isBlackHole ? 38 : 340 + norm * 260;
    osc.frequency.setValueAtTime(startF, now);
    osc.frequency.exponentialRampToValueAtTime(endF, now + 0.22);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = isBlackHole ? 240 : 900;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.09 + norm * 0.06, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    gain.connect(this.reverbNode);

    const cleanLaunch = () => {
      osc.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
    this.registerOneShot(osc, cleanLaunch);
    osc.start(now);
    osc.stop(now + 0.3);
    osc.onended = () => {
      this.unregisterOneShot(osc);
      cleanLaunch();
    };
  }

  public dispose(): void {
    this.enabled = false;
    this.toggleSeq++;
    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
    if (this.visibilityBound && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
      this.visibilityBound = false;
    }
    this.stopActiveOneShots();
    try {
      this.droneOscMain?.stop();
      this.droneOscFifth?.stop();
      this.droneOscSub?.stop();
      this.gwOsc?.stop();
    } catch {
      // ignore
    }
    this.droneOscMain?.disconnect();
    this.droneOscFifth?.disconnect();
    this.droneOscSub?.disconnect();
    this.gwOsc?.disconnect();
    this.gwGain?.disconnect();
    this.droneFifthGain?.disconnect();
    this.droneSubGain?.disconnect();
    this.droneFilter?.disconnect();
    this.droneGain?.disconnect();
    this.dronePanner?.disconnect();
    this.reverbNode?.disconnect();
    this.reverbGain?.disconnect();
    this.masterGain?.disconnect();
    this.compressor?.disconnect();
    this.mediaStreamDest?.disconnect();
    this.mediaStreamDest = null;
    if (this.ctx) {
      void this.ctx.close().catch(() => {
        // ignore
      });
      this.ctx = null;
    }
  }
}
