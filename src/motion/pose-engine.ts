import type { PoseLandmarker } from '@mediapipe/tasks-vision';
import type { FromWorker, ToWorker } from './pose-worker';
import type { PoseAssets } from './pose-core';
import type { RawLandmark } from './types';

const asset = (name: string) => new URL(`mediapipe/${name}`, document.baseURI).href;
const SIZES = { lite: 5_777_746, full: 9_398_198, wasm: 13_793_926 };

async function download(url: string, onBytes: (n: number) => void): Promise<Uint8Array<ArrayBuffer>> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Couldn't download ${url} (${res.status})`);
  const parts: Uint8Array[] = [];
  let size = 0;
  for (const reader = res.body.getReader(); ;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); size += value.length; onBytes(value.length);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return all;
}

/**
 * Finds bodies in video frames. It runs in a worker so a slow detection never
 * drops a game frame, and falls back to the page itself if the worker can't start.
 */
export class PoseEngine {
  onPoses: (poses: RawLandmark[][], t: number) => void = () => {};
  delegate = '';
  /** Milliseconds the last detection took, and detections per second. */
  ms = 0;
  fps = 0;
  private worker: Worker | null = null;
  private local: PoseLandmarker | null = null;
  private busy = false;
  /** Goes up on every start and stop, so callbacks left over from an earlier loop end themselves. */
  private run = 0;
  private running = false;
  private lastSent = 0;
  private lastFrame = -1;
  private lastResult = 0;

  async init(detail: 'lite' | 'full', people: number, onProgress: (fraction: number) => void) {
    this.stop(); this.close();
    const total = SIZES.wasm + SIZES[detail];
    let got = 0;
    const count = (n: number) => { got += n; onProgress(Math.min(1, got / total)); };
    const [wasm, model] = await Promise.all([
      download(asset('vision_wasm_internal.wasm'), count),
      download(asset(`pose_${detail}.bin`), count),
    ]);
    const wasmUrl = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
    const assets: PoseAssets = { loader: asset('vision_wasm_internal.js'), wasm: wasmUrl, model };
    try { await this.startWorker(assets, people); }
    catch (error) {
      console.warn('Tracking on the main thread instead of a worker.', error);
      this.close();
      const { createLandmarker } = await import('./pose-core');
      const made = await createLandmarker(assets, people);
      this.local = made.landmarker; this.delegate = made.delegate;
    } finally { URL.revokeObjectURL(wasmUrl); }
  }

  private close() {
    this.worker?.terminate(); this.worker = null;
    this.local?.close(); this.local = null;
  }

  private startWorker(assets: PoseAssets, people: number) {
    return new Promise<void>((resolve, reject) => {
      // Classic, because MediaPipe loads its runtime with importScripts(). The Vite dev
      // server can't bundle classic workers, so `npm run dev` tracks on the main thread.
      const worker = new Worker(new URL('./pose-worker.ts', import.meta.url));
      this.worker = worker;
      const timer = setTimeout(() => reject(new Error('The tracking worker took too long to start')), 25_000);
      worker.onerror = (e) => { clearTimeout(timer); reject(new Error(e.message || 'The tracking worker failed to load')); };
      worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
        if (data.type === 'ready') { clearTimeout(timer); this.delegate = data.delegate; resolve(); }
        else if (data.type === 'error') { clearTimeout(timer); this.busy = false; console.warn('Tracking:', data.message); reject(new Error(data.message)); }
        else { this.busy = false; this.deliver(data.poses, data.t, data.ms); }
      };
      this.send({ type: 'init', assets, people });
    });
  }

  private send(m: ToWorker, transfer: Transferable[] = []) { this.worker?.postMessage(m, transfer); }

  setPeople(people: number) {
    if (this.worker) this.send({ type: 'people', people });
    else void this.local?.setOptions({ numPoses: people });
  }

  private deliver(poses: RawLandmark[][], t: number, ms: number) {
    if (!this.running) return;
    this.ms += (ms - this.ms) * 0.1;
    if (this.lastResult) this.fps += (1000 / Math.max(1, t - this.lastResult) - this.fps) * 0.1;
    this.lastResult = t;
    this.onPoses(poses, t / 1000);
  }

  start(video: HTMLVideoElement) {
    this.stop();
    this.running = true;
    const run = this.run;
    const loop = async () => {
      if (run !== this.run) return;
      next();
      if (this.busy || video.readyState < 2 || video.currentTime === this.lastFrame) return;
      this.lastFrame = video.currentTime;
      const t = Math.max(performance.now(), this.lastSent + 1);
      this.lastSent = t;
      if (this.worker) {
        this.busy = true;
        try {
          const bitmap = await createImageBitmap(video);
          this.send({ type: 'frame', bitmap, t }, [bitmap]);
        } catch { this.busy = false; }
      } else if (this.local) {
        const start = performance.now();
        const r = this.local.detectForVideo(video, t);
        this.deliver(r.landmarks, t, performance.now() - start);
      }
    };
    const next = () => { if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(() => void loop()); else requestAnimationFrame(() => void loop()); };
    next();
  }
  stop() { this.run++; this.running = false; this.busy = false; }
}
