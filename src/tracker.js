import { brightness } from './camcheck.js';

/** Pick a normal colour camera: laptops with face login also expose an infrared one that pose tracking can't use. */
export function preferredCamera(devices, currentLabel) {
  const odd = /\b(ir|infrared|depth|virtual)\b/i;
  if (!odd.test(currentLabel ?? '')) return null;
  return devices.find((d) => d.kind === 'videoinput' && d.label && !odd.test(d.label)) ?? null;
}

// Owns the webcam and the pose worker; calls onPose with each result.
export class Tracker {
  constructor(video) { this.video = video; this.busy = false; this.lastT = 0; this.stats = { ms: 0, fps: 0, delegate: '' }; }

  async start(onPose) {
    this.onPose = onPose;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot open a camera here. Use localhost or HTTPS.');
    const size = { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 } };
    const open = (pick) => navigator.mediaDevices.getUserMedia({ audio: false, video: { ...size, ...pick } });
    this.stream = await open({ facingMode: 'user' });
    // Camera names are only readable once permission is given, so check afterwards and swap if needed.
    const better = preferredCamera(await navigator.mediaDevices.enumerateDevices(), this.stream.getVideoTracks()[0]?.label);
    if (better) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = await open({ deviceId: { exact: better.deviceId } });
    }
    this.video.srcObject = this.stream;
    await this.video.play();
    try { await this.startWorker(); } catch (e) { this.stop(); throw e; }
    this.running = true;
    this.pump();
  }

  startWorker(model = 'full') {
    return new Promise((resolve, reject) => {
      this.worker = new Worker(new URL('./pose.worker.js', import.meta.url), { type: 'module' });
      this.worker.onerror = (e) => reject(new Error(e.message || 'The tracking worker failed to load.'));
      this.worker.onmessage = ({ data }) => {
        if (data.type === 'ready') { this.stats.delegate = data.delegate; resolve(); }
        else if (data.type === 'error') reject(new Error(data.message));
        else {
          this.busy = false;
          if (data.error) { console.warn('pose:', data.error); return; }
          this.stats.ms = data.ms;
          this.stats.fps += (1000 / Math.max(1, data.t - (this.prevT ?? data.t - 33)) - this.stats.fps) * 0.1;
          this.prevT = data.t;
          this.onPose(data);
        }
      };
      const base = new URL('.', document.baseURI).href;
      this.worker.postMessage({ type: 'init', wasmPath: base + 'mediapipe', modelPath: base + `models/pose_landmarker_${model}.task` });
    });
  }

  pump() {
    const next = () => {
      if (!this.running) return;
      if (this.video.requestVideoFrameCallback) this.video.requestVideoFrameCallback(send); else requestAnimationFrame(send);
    };
    const send = async () => {
      next();
      if (this.busy || !this.running || !this.video.videoWidth) return;
      this.busy = true;
      try {
        const { videoWidth: w, videoHeight: h } = this.video;
        const k = Math.min(1, 512 / w);
        const frame = await createImageBitmap(this.video, { resizeWidth: Math.round(w * k), resizeHeight: Math.round(h * k) });
        this.meter(frame);
        const t = Math.max(performance.now(), this.lastT + 1);
        this.lastT = t;
        this.worker.postMessage({ frame, t }, [frame]);
      } catch { this.busy = false; }
    };
    next();
  }

  /** Measures the light about once a second, on a thumbnail. */
  meter(frame) {
    const now = performance.now();
    if (now - (this.metered ?? -1e9) < 1000) return;
    this.metered = now;
    this.thumb ??= Object.assign(document.createElement('canvas'), { width: 32, height: 24 }).getContext('2d', { willReadFrequently: true });
    this.thumb.drawImage(frame, 0, 0, 32, 24);
    this.light = brightness(this.thumb.getImageData(0, 0, 32, 24).data, 32, 24);
  }

  stop() {
    this.running = false;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.worker?.terminate();
    this.video.srcObject = null;
  }
}
