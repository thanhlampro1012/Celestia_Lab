/**
 * Quay video 60fps trực tiếp từ WebGL Canvas (không dính HTML HUD) kèm âm thanh không gian 3D (v5.0).
 * An toàn với Stop -> Start nhanh (per-session state), guard isTypeSupported, báo lỗi khi blob rỗng,
 * hỗ trợ cả WebM (Chrome/Firefox) và MP4 (Safari).
 */

export class CanvasVideoRecorder {
  private recorder: MediaRecorder | null = null;
  private videoStream: MediaStream | null = null;
  private recording = false;
  private startedAtMs = 0;

  public get isRecording(): boolean {
    return this.recording;
  }

  public get elapsedSeconds(): number {
    if (!this.recording) return 0;
    return Math.max(0, (performance.now() - this.startedAtMs) / 1000);
  }

  public static isSupported(canvas: HTMLCanvasElement): boolean {
    return (
      typeof MediaRecorder !== 'undefined' &&
      typeof canvas.captureStream === 'function'
    );
  }

  public start(
    canvas: HTMLCanvasElement,
    onFinished: (blob: Blob, durationSec: number, ext: 'webm' | 'mp4') => void,
    onError: (msg: string) => void,
    audioStream?: MediaStream | null,
    locale: 'vi' | 'en' = 'vi'
  ): boolean {
    const en = locale === 'en';
    if (this.recording) return false;
    if (!CanvasVideoRecorder.isSupported(canvas)) {
      onError(
        en
          ? 'This browser does not support recording video from Canvas.'
          : 'Trình duyệt không hỗ trợ ghi video từ Canvas.'
      );
      return false;
    }

    let localVideoStream: MediaStream | null = null;
    try {
      localVideoStream = canvas.captureStream(60);
      const tracks: MediaStreamTrack[] = [...localVideoStream.getVideoTracks()];
      const hasAudio = Boolean(audioStream && audioStream.getAudioTracks().length > 0);
      if (hasAudio && audioStream) {
        tracks.push(...audioStream.getAudioTracks());
      }
      const combinedStream = new MediaStream(tracks);

      const candidates = hasAudio
        ? [
            'video/webm;codecs=vp9,opus',
            'video/webm;codecs=vp8,opus',
            'video/webm',
            'video/mp4'
          ]
        : [
            'video/webm;codecs=vp9',
            'video/webm;codecs=vp8',
            'video/webm',
            'video/mp4'
          ];
      const canCheckMime = typeof MediaRecorder.isTypeSupported === 'function';
      const mimeType = canCheckMime
        ? candidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? ''
        : '';

      const localRecorder = mimeType
        ? new MediaRecorder(combinedStream, { mimeType, videoBitsPerSecond: 6_500_000 })
        : new MediaRecorder(combinedStream);

      const localChunks: Blob[] = [];
      const localStartMs = performance.now();
      const capturedVideoStream = localVideoStream;

      this.videoStream = localVideoStream;
      this.recorder = localRecorder;
      this.startedAtMs = localStartMs;
      this.recording = true;

      const releaseSession = () => {
        // Chỉ stop video tracks tạo bởi canvas.captureStream; giữ nguyên audioStream đang chạy của Web Audio
        for (const track of capturedVideoStream.getTracks()) {
          track.stop();
        }
        if (this.recorder === localRecorder) {
          this.recorder = null;
          this.videoStream = null;
          this.recording = false;
        }
      };

      localRecorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          localChunks.push(ev.data);
        }
      };

      localRecorder.onerror = () => {
        releaseSession();
        onError(en ? 'Video recording encountered an error.' : 'Ghi video gặp lỗi kỹ thuật.');
      };

      localRecorder.onstop = () => {
        const durationSec = Math.max(0.1, (performance.now() - localStartMs) / 1000);
        const resolvedMime = localRecorder.mimeType || mimeType || 'video/webm';
        const ext: 'webm' | 'mp4' = resolvedMime.includes('mp4') ? 'mp4' : 'webm';
        const blob = new Blob(localChunks, { type: resolvedMime });
        releaseSession();
        if (blob.size > 0) {
          onFinished(blob, durationSec, ext);
        } else {
          onError(
            en
              ? 'Empty recording (no frames were captured).'
              : 'Video trống (trình duyệt chưa ghi được khung hình nào).'
          );
        }
      };

      localRecorder.start(250);
      return true;
    } catch {
      if (localVideoStream) {
        for (const track of localVideoStream.getTracks()) track.stop();
      }
      this.recording = false;
      this.recorder = null;
      this.videoStream = null;
      onError(
        en
          ? 'Could not initialize MediaRecorder on this device.'
          : 'Không thể khởi tạo MediaRecorder trên thiết bị này.'
      );
      return false;
    }
  }

  public stop(): void {
    const rec = this.recorder;
    if (!this.recording || !rec) return;
    this.recording = false;
    try {
      if (rec.state !== 'inactive') {
        rec.stop();
      }
    } catch {
      if (this.videoStream) {
        for (const track of this.videoStream.getTracks()) track.stop();
      }
      this.videoStream = null;
      this.recorder = null;
    }
  }

  public dispose(): void {
    const rec = this.recorder;
    if (rec) {
      rec.ondataavailable = null;
      rec.onstop = null;
      rec.onerror = null;
      try {
        if (rec.state !== 'inactive') rec.stop();
      } catch {
        // ignore
      }
    }
    if (this.videoStream) {
      for (const track of this.videoStream.getTracks()) {
        track.stop();
      }
      this.videoStream = null;
    }
    this.recorder = null;
    this.recording = false;
  }
}
