import type { PoseLandmarker } from '@mediapipe/tasks-vision';
import type { FromWorker, ToWorker } from './pose-worker';
import type { PoseAssets } from './pose-core';
import { unpackPoses } from './pose-pack';
import type { RawLandmark } from './types';

const asset = (name: string) => new URL(`mediapipe/${name}`, document.baseURI).href;
const SIZES = { lite: 5_777_746, full: 9_398_198, wasm: 13_793_926 };
const CACHE_NAME = 'rumpus-mediapipe-v1';

/** In-memory cache so switching detail or restarting never re-downloads WASM or models. */
const memCache = new Map<string, Uint8Array<ArrayBuffer>>();
const inflight = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();

interface NetInfo { saveData?: boolean; effectiveType?: string }
function netInfo(): NetInfo {
  return ((navigator as unknown as { connection?: NetInfo }).connection) ?? {};
}
export function isLowBandwidth(): boolean {
  const { saveData, effectiveType } = netInfo();
  return !!saveData || effectiveType === 'slow-2g' || effectiveType === '2g' || effectiveType === '3g';
}

async function openCache(): Promise<Cache | null> {
  try { return 'caches' in globalThis ? await caches.open(CACHE_NAME) : null; }
  catch { return null; }
}

async function fetchWithRetry(url: string, attempts = 3): Promise<Response> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { cache: 'force-cache' });
      if (res.ok && res.body) return res;
      lastErr = new Error(`Couldn't download ${url} (${res.status})`);
      if (res.status >= 400 && res.status < 500) break;
    } catch (e) {
      lastErr = e;
    }
    if (i + 1 < attempts) await new Promise((r) => setTimeout(r, 400 * (i + 1)));
  }
  throw lastErr instanceof Error ? lastErr : new Error(`Couldn't download ${url}`);
}

async function download(url: string, fallbackSize: number, onBytes: (n: number) => void, onTotal?: (delta: number) => void): Promise<Uint8Array<ArrayBuffer>> {
  const hit = memCache.get(url);
  if (hit) { onBytes(hit.byteLength); return hit; }

  const existing = inflight.get(url);
  if (existing) {
    const buf = await existing;
    onBytes(buf.byteLength);
    return buf;
  }

  const job = (async (): Promise<Uint8Array<ArrayBuffer>> => {
    const cache = await openCache();
    if (cache) {
      try {
        const cached = await cache.match(url);
        if (cached) {
          const buf = new Uint8Array(await cached.arrayBuffer());
          if (buf.byteLength > 0) {
            if (onTotal) onTotal(buf.byteLength - fallbackSize);
            onBytes(buf.byteLength);
            memCache.set(url, buf);
            return buf;
          }
        }
      } catch { /* fall through to network */ }
    }

    const res = await fetchWithRetry(url);
    const headerLen = Number(res.headers.get('content-length') || 0);
    if (headerLen > 0 && onTotal) onTotal(headerLen - fallbackSize);
    const parts: Uint8Array[] = [];
    let size = 0;
    for (const reader = res.body!.getReader(); ;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); size += value.length; onBytes(value.length);
    }
    const all = new Uint8Array(size);
    let at = 0;
    for (const p of parts) { all.set(p, at); at += p.length; }
    memCache.set(url, all);
    if (cache) {
      const mime = url.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream';
      void cache.put(url, new Response(all.slice().buffer, { headers: { 'Content-Type': mime } })).catch(() => {});
    }
    return all;
  })();

  inflight.set(url, job);
  try { return await job; }
  finally { inflight.delete(url); }
}

/**
 * Quietly warms the Cache Storage for pose assets when the user is on a good connection
 * and has previously enabled the camera, so hitting Play is near-instant.
 */
export function prewarmPoseAssets(detail: 'lite' | 'full') {
  if (isLowBandwidth()) return;
  const noop = () => {};
  void Promise.all([
    download(asset('vision_wasm_internal.wasm'), SIZES.wasm, noop),
    download(asset(`pose_${detail}.bin`), SIZES[detail], noop),
  ]).catch(() => {});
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
  private busySince = 0;
  /** Goes up on every start and stop, so callbacks left over from an earlier loop end themselves. */
  private run = 0;
  private running = false;
  private people = 1;
  private video: HTMLVideoElement | null = null;
  private lastSent = 0;
  private lastFrame = -1;
  private lastResult = 0;

  async init(detail: 'lite' | 'full', people: number, onProgress: (fraction: number) => void) {
    this.stop(); this.close();
    this.people = people;
    let total = SIZES.wasm + SIZES[detail];
    let got = 0;
    const count = (n: number) => { got += n; onProgress(Math.min(1, got / Math.max(1, total))); };
    const adjust = (delta: number) => { total = Math.max(1, total + delta); };
    const [wasm, model] = await Promise.all([
      download(asset('vision_wasm_internal.wasm'), SIZES.wasm, count, adjust),
      download(asset(`pose_${detail}.bin`), SIZES[detail], count, adjust),
    ]);
    const wasmUrl = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
    const assets: PoseAssets = { loader: asset('vision_wasm_internal.js'), wasm: wasmUrl, model: model.slice() };
    try { await this.startWorker(assets, people); }
    catch (error) {
      console.warn('Tracking on the main thread instead of a worker.', error);
      this.close();
      const { createLandmarker } = await import('./pose-core');
      // Pass a fresh copy because the worker attempt may have detached the previous buffer.
      const made = await createLandmarker({ ...assets, model: model.slice() }, people);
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
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) { settled = true; reject(new Error('The tracking worker took too long to start')); }
      }, 25_000);
      worker.onerror = (e) => {
        clearTimeout(timer);
        if (!settled) { settled = true; reject(new Error(e.message || 'The tracking worker failed to load')); }
      };
      worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
        if (data.type === 'ready') {
          clearTimeout(timer);
          if (!settled) { settled = true; this.delegate = data.delegate; resolve(); }
        } else if (data.type === 'error') {
          clearTimeout(timer);
          this.busy = false;
          console.warn('Tracking:', data.message);
          if (!settled) { settled = true; reject(new Error(data.message)); }
        } else {
          this.busy = false;
          this.deliver(unpackPoses(data.packed), data.t, data.ms);
          // Immediately process the latest video frame if one arrived while the worker was busy,
          // cutting up to a full 33ms of latency on slower machines.
          this.pump(this.run);
        }
      };
      // Transfer model bytes zero-copy into the worker to halve peak memory during startup.
      this.send({ type: 'init', assets, people }, [assets.model.buffer]);
    });
  }

  private send(m: ToWorker, transfer: Transferable[] = []) { this.worker?.postMessage(m, transfer); }

  setPeople(people: number) {
    this.people = people;
    if (this.worker) this.send({ type: 'people', people });
    else void this.local?.setOptions({ numPoses: people });
  }

  private deliver(poses: RawLandmark[][], t: number, ms: number) {
    if (!this.running) return;
    this.ms = this.ms ? this.ms + (ms - this.ms) * 0.12 : ms;
    if (this.lastResult) {
      const inst = 1000 / Math.max(1, t - this.lastResult);
      this.fps = this.fps ? this.fps + (inst - this.fps) * 0.12 : inst;
    }
    this.lastResult = t;
    this.onPoses(poses, t / 1000);
  }

  /** Computes the compact ImageBitmap dimensions MediaPipe needs (it runs internally at 256×256). */
  private captureSize(video: HTMLVideoElement): { resizeWidth: number; resizeHeight: number } | null {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !vh) return null;
    // Two players need slightly more horizontal pixels to separate side-by-side bodies cleanly.
    const maxW = this.people > 1 ? 480 : 384;
    if (vw <= maxW) return null;
    const resizeHeight = Math.max(144, Math.round((vh * maxW) / vw));
    return { resizeWidth: maxW, resizeHeight };
  }

  private pump(run: number) {
    if (run !== this.run || !this.running) return;
    const video = this.video;
    if (!video || video.readyState < 2) return;
    // Safety watchdog: never allow a dropped worker reply to permanently stall tracking.
    if (this.busy) {
      if (performance.now() - this.busySince > 2500) this.busy = false;
      else return;
    }
    if (video.currentTime === this.lastFrame) return;
    this.lastFrame = video.currentTime;
    const t = Math.max(performance.now(), this.lastSent + 1);
    this.lastSent = t;

    if (this.worker) {
      this.busy = true;
      this.busySince = performance.now();
      const size = this.captureSize(video);
      const makeBitmap = size
        ? createImageBitmap(video, { ...size, resizeQuality: 'low' })
        : createImageBitmap(video);
      makeBitmap.then((bitmap) => {
        if (run !== this.run || !this.running) {
          bitmap.close();
          this.busy = false;
          return;
        }
        this.send({ type: 'frame', bitmap, t }, [bitmap]);
      }).catch(() => {
        this.busy = false;
      });
    } else if (this.local) {
      const start = performance.now();
      const r = this.local.detectForVideo(video, t);
      this.deliver(r.landmarks, t, performance.now() - start);
    }
  }

  start(video: HTMLVideoElement) {
    this.stop();
    this.running = true;
    this.video = video;
    this.lastFrame = -1;
    this.lastResult = 0;
    const run = this.run;
    const loop = () => {
      if (run !== this.run) return;
      next();
      this.pump(run);
    };
    const next = () => {
      if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(loop);
      else requestAnimationFrame(loop);
    };
    next();
  }
  stop() { this.run++; this.running = false; this.busy = false; this.video = null; }
}
