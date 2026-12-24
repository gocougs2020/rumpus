import type { PoseLandmarker } from '@mediapipe/tasks-vision';
import type { FromWorker, ToWorker } from './pose-worker';
import type { PoseAssets } from './pose-core';
import { Follow, LOOK, type Box, type Plan } from './follow';
import { Pace } from './pace';
import { unpackPoses } from './pose-pack';
import { SideBySide, type Region } from './side-by-side';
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
export function prewarmPoseAssets(detail: Detail) {
  if (isLowBandwidth()) return;
  const noop = () => {};
  void Promise.all([
    download(asset('vision_wasm_internal.wasm'), SIZES.wasm, noop),
    download(asset(`pose_${detail}.bin`), SIZES[detail], noop),
  ]).catch(() => {});
}

/** One body tracker: in a worker, or on the page itself where workers can't run it. */
interface Tracker { worker: Worker | null; local: PoseLandmarker | null; delegate: string; people: number }
/** A frame being read. It is finished when every tracker has answered. */
interface Job { t: number; sentAt: number; waiting: number; found: (RawLandmark[][] | null)[]; ms: number; regions: (Region | null)[]; plans: Plan[] }
/** One camera picture, cut out for each tracker at the moment it arrived, and when it was taken. */
interface Shot { t: number; regions: (Region | null)[]; plans: Plan[]; follow: Follow[]; cuts: (Promise<ImageBitmap> | null)[] }
type Detail = 'lite' | 'full';

/**
 * Finds bodies in video frames. It runs in workers so a slow detection never drops a game
 * frame, and falls back to the page itself if a worker can't start. Two players get a
 * tracker each, side by side in parallel; see SideBySide for why.
 */
export class PoseEngine {
  onPoses: (poses: RawLandmark[][], t: number) => void = () => {};
  delegate = '';
  /** Milliseconds the last detection took, and detections per second. */
  ms = 0;
  fps = 0;
  /** Pictures a second the camera is delivering, however many of them are read. */
  cameraFps = 0;
  private pace = new Pace();
  private trackers: Tracker[] = [];
  private halves = new SideBySide();
  /** Keeps a lone player's tracker on them when other people are in the picture. */
  private solo = new Follow();
  private job: Job | null = null;
  /** The newest picture to arrive while the trackers were busy with an earlier one. */
  private next: Shot | null = null;
  /** Goes up on every start and stop, so callbacks left over from an earlier loop end themselves. */
  private run = 0;
  /** Goes up whenever the trackers are replaced, so one that finishes loading late is thrown away. */
  private setup = 0;
  private running = false;
  private people = 1;
  private detail: Detail = 'lite';
  private video: HTMLVideoElement | null = null;
  private lastSent = 0;
  private lastFrame = -1;
  private lastPresented = -1;
  private lastTaken = 0;
  private frameAt = 0;
  private lastResult = 0;
  private crop: HTMLCanvasElement | null = null;
  /** Timestamp (ms) of the latest delivered pose result, used to keep PiP overlays in sync. */
  get poseAt() { return this.lastResult; }

  async init(detail: Detail, people: number, onProgress: (fraction: number) => void) {
    this.close();
    this.people = people; this.detail = detail;
    let total = SIZES.wasm + SIZES[detail];
    let got = 0;
    const count = (n: number) => { got += n; onProgress(Math.min(1, got / Math.max(1, total))); };
    const adjust = (delta: number) => { total = Math.max(1, total + delta); };
    const setup = this.setup;
    const first = await this.makeTracker(1, 'any', count, adjust);
    if (setup !== this.setup) { shut(first); return; }
    this.trackers = [first]; this.delegate = first.delegate;
    await this.matchPeople();
  }

  private async makeTracker(people: number, where: 'any' | 'worker' | 'page', onBytes: (n: number) => void = () => {}, onTotal?: (delta: number) => void): Promise<Tracker> {
    const [wasm, model] = await Promise.all([
      download(asset('vision_wasm_internal.wasm'), SIZES.wasm, onBytes, onTotal),
      download(asset(`pose_${this.detail}.bin`), SIZES[this.detail], onBytes, onTotal),
    ]);
    const wasmUrl = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
    const assets = (): PoseAssets => ({ loader: asset('vision_wasm_internal.js'), wasm: wasmUrl, model: model.slice() });
    try {
      if (where !== 'page') {
        try { return await this.startWorker(assets(), people); }
        catch (error) {
          if (where === 'worker') throw error;
          console.warn('Tracking on the main thread instead of a worker.', error);
        }
      }
      const { createLandmarker } = await import('./pose-core');
      const made = await createLandmarker(assets(), people);
      return { worker: null, local: made.landmarker, delegate: made.delegate, people };
    } finally { URL.revokeObjectURL(wasmUrl); }
  }

  /** Lets go of the trackers. `init` starts again. */
  close() {
    this.stop();
    this.setup++;
    this.trackers.forEach(shut);
    this.trackers = []; this.forget();
  }

  private startWorker(assets: PoseAssets, people: number) {
    return new Promise<Tracker>((resolve, reject) => {
      // Classic, because MediaPipe loads its runtime with importScripts(). The Vite dev
      // server can't bundle classic workers, so `npm run dev` tracks on the main thread.
      const worker = new Worker(new URL('./pose-worker.ts', import.meta.url));
      const tracker: Tracker = { worker, local: null, delegate: '', people };
      let settled = false;
      const fail = (message: string) => {
        clearTimeout(timer);
        if (!settled) { settled = true; worker.terminate(); reject(new Error(message)); }
      };
      const timer = setTimeout(() => fail('The tracking worker took too long to start'), 25_000);
      worker.onerror = (e) => fail(e.message || 'The tracking worker failed to load');
      worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
        if (data.type === 'ready') {
          clearTimeout(timer);
          if (!settled) { settled = true; tracker.delegate = data.delegate; resolve(tracker); }
        } else if (data.type === 'error') {
          console.warn('Tracking:', data.message);
          fail(data.message);
          // Let the other half finish the frame; this one simply saw nobody.
          if (this.job) this.answer(tracker, this.job.t, [], 0);
        } else this.answer(tracker, data.t, unpackPoses(data.packed), data.ms);
      };
      // Transfer model bytes zero-copy into the worker to halve peak memory during startup.
      send(tracker, { type: 'init', assets, people }, [assets.model.buffer]);
    });
  }

  /** Changing the number of players keeps the first tracker running while the second one loads. */
  setPeople(people: number) {
    this.people = people;
    void this.matchPeople();
  }

  private async matchPeople() {
    const setup = this.setup, [first, second] = this.trackers;
    if (!first) return;
    if (this.people === 1) {
      if (second) { shut(second); this.trackers = [first]; this.forget(); }
      look(first, 1);
      return;
    }
    if (second) return;
    let extra: Tracker;
    try { extra = await this.makeTracker(1, first.worker ? 'worker' : 'page'); } catch (error) {
      console.warn('Tracking two players with one tracker.', error);
      if (setup === this.setup && this.people === 2) look(first, 2);
      return;
    }
    if (setup !== this.setup || this.people !== 2 || this.trackers.length !== 1) { shut(extra); return; }
    look(first, 1);
    this.halves = new SideBySide();
    this.trackers = [first, extra]; this.forget();
  }

  /** Gives up on the picture being read and the one waiting. Both were cut for trackers that have changed. */
  private forget() { this.job = null; drop(this.next); this.next = null; for (const f of [this.solo, ...this.halves.follow]) f.reset(); }

  private answer(from: Tracker, t: number, poses: RawLandmark[][], ms: number) {
    const job = this.job, i = this.trackers.indexOf(from);
    // A late reply to a frame we gave up on.
    if (!job || i < 0 || job.t !== t || job.found[i]) return;
    job.found[i] = poses;
    job.ms = Math.max(job.ms, ms);
    if (--job.waiting > 0) return;
    this.job = null;
    const [plan] = job.plans, alone = job.found[0] ?? [];
    let seen: RawLandmark[][];
    if (job.regions.length > 1) seen = this.halves.merge(job.found.map((f) => f?.[0]), job.regions, job.plans, t / 1000);
    else if (plan !== LOOK) { const player = this.solo.take(alone[0], plan, t / 1000); seen = player ? [player] : []; }
    else seen = alone;
    this.deliver(seen, t, job.ms);
    // A picture that arrived while the trackers were busy is read at once, which saves up to a
    // whole camera frame of delay on slower machines.
    const { next } = this;
    this.next = null;
    if (next) this.read(next, this.run);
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

  /**
   * Takes the picture the camera has just delivered. Only called as each one arrives, because
   * that is the only moment the picture and the time it was taken are known to belong together.
   * Reading whatever the video showed when the trackers came free sometimes read one picture
   * twice, or gave a picture the time of the one before, and either makes a steady hand look
   * as if it stopped and then leapt.
   */
  private pump(run: number, presented?: number) {
    if (run !== this.run || !this.running) return;
    const video = this.video, now = performance.now();
    if (!video || video.readyState < 2 || !video.videoWidth) return;
    // Safety watchdog: never allow a dropped worker reply to permanently stall tracking.
    if (this.job && now - this.job.sentAt > 2500) this.job = null;
    if (presented !== undefined) {
      if (presented === this.lastPresented) return;
    } else if (video.currentTime === this.lastFrame) return;
    // Speeds are distance over time, so use the moment the camera took the picture. The moment
    // we got round to it can be a whole frame later, which made steady swings look jerky.
    const taken = this.frameAt && this.frameAt <= now && now - this.frameAt < 250 ? this.frameAt : now;
    const t = Math.max(taken, this.lastSent + 1);
    const since = taken - this.lastTaken;
    if (this.lastTaken && since > 0 && since < 500) this.cameraFps += (1000 / since - this.cameraFps) * (this.cameraFps ? 0.08 : 1);
    this.lastTaken = taken;
    this.lastFrame = video.currentTime;
    if (presented !== undefined) this.lastPresented = presented;
    // A fast camera is worth reading in full only if that leaves the computer time to draw the game.
    if (t - this.lastSent < this.pace.gap(this.ms)) return;
    this.lastSent = t;

    const split = this.trackers.length > 1, regions = this.trackers.map((_, i) => (split ? { ...this.halves.regions[i] } : null));
    // One tracker asked for two people has nobody in particular to stay on.
    const follow = split ? this.halves.follow : this.people === 1 && this.trackers[0]?.people === 1 ? [this.solo] : [];
    const plans = this.trackers.map((_, i) => {
      if (!follow[i]) return LOOK;
      follow[i].aspect = video.videoWidth / video.videoHeight;
      return follow[i].plan(t / 1000);
    });
    const cuts = this.trackers.map((tracker, i) => {
      if (!tracker.worker) return null;
      const cut = cutOf(video, regions[i], this.people), plan = plans[i];
      let made: Promise<ImageBitmap>;
      if (plan.kind === 'blank') made = createImageBitmap(new ImageData(32, 32));
      else if (plan.hide.length) {
        const canvas = typeof OffscreenCanvas === 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(cut.toW, cut.toH);
        paint(canvas, video, cut, regions[i], plan);
        made = canvas instanceof HTMLCanvasElement ? createImageBitmap(canvas) : Promise.resolve(canvas.transferToImageBitmap());
      } else made = createImageBitmap(video, cut.x, 0, cut.w, video.videoHeight, { resizeWidth: cut.toW, resizeHeight: cut.toH, resizeQuality: 'low' });
      // It may be dropped before anyone is listening.
      made.catch(() => {});
      return made;
    });
    const shot: Shot = { t, regions, plans, follow, cuts };
    // Only the newest one waits. An older one must never be read after it.
    drop(this.next); this.next = null;
    if (this.job) this.next = shot; else this.read(shot, run);
  }

  private read(shot: Shot, run: number) {
    const { t, regions, plans } = shot, video = this.video;
    if (run !== this.run || !this.running || !video || shot.cuts.length !== this.trackers.length) { drop(shot); return; }
    const job: Job = { t, sentAt: performance.now(), waiting: this.trackers.length, found: this.trackers.map(() => null), ms: 0, regions, plans };
    this.job = job;
    // Only now is it certain this picture will be read, and not dropped for a newer one.
    shot.follow.forEach((f, i) => f.sent(plans[i], t / 1000));
    this.trackers.forEach((tracker, i) => {
      const made = shot.cuts[i];
      if (tracker.worker && made) {
        made.then((bitmap) => {
          if (run !== this.run || this.job !== job) bitmap.close();
          else send(tracker, { type: 'frame', bitmap, t }, [bitmap]);
        }).catch(() => this.answer(tracker, t, [], 0));
      } else if (tracker.local) {
        // On the page itself a reading is finished before the next picture arrives, so this is still that picture.
        const start = performance.now(), cut = cutOf(video, regions[i], this.people);
        this.crop ??= document.createElement('canvas');
        paint(this.crop, video, cut, regions[i], plans[i]);
        let found: RawLandmark[][] = [];
        try { found = tracker.local.detectForVideo(this.crop, t).landmarks; } catch (error) { console.warn('Tracking:', error); }
        this.answer(tracker, t, found, performance.now() - start);
      } else this.answer(tracker, t, [], 0);
    });
  }

  start(video: HTMLVideoElement) {
    this.stop();
    this.running = true;
    this.video = video;
    this.lastFrame = -1;
    this.lastPresented = -1;
    this.lastResult = this.frameAt = this.lastTaken = this.cameraFps = 0;
    this.pace.reset();
    const run = this.run;
    let drawn = 0;
    const watch = (now: number) => {
      if (run !== this.run) return;
      requestAnimationFrame(watch);
      if (drawn) this.pace.drew(now - drawn, now, this.ms);
      drawn = now;
    };
    requestAnimationFrame(watch);
    const loop = (_now: number, frame?: VideoFrameCallbackMetadata) => {
      if (run !== this.run) return;
      this.frameAt = frame?.captureTime ?? 0;
      next();
      this.pump(run, frame?.presentedFrames);
    };
    const next = () => {
      if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(loop);
      else requestAnimationFrame((now) => loop(now));
    };
    next();
  }
  stop() { this.run++; this.running = false; this.forget(); this.video = null; }
}

function send(to: Tracker, m: ToWorker, transfer: Transferable[] = []) { to.worker?.postMessage(m, transfer); }
/** Changing this rebuilds the tracker, which takes a moment, so only do it when it differs. */
function look(t: Tracker, people: number) {
  if (t.people === people) return;
  t.people = people;
  if (t.worker) send(t, { type: 'people', people });
  else void t.local?.setOptions({ numPoses: people });
}
function shut(t: Tracker) { t.worker?.terminate(); t.local?.close(); }
function drop(shot: Shot | null) { shot?.cuts.forEach((made) => void made?.then((bitmap) => bitmap.close(), () => {})); }

/** Draws a tracker its part of the picture, with whatever it is not to see painted out. */
function paint(canvas: HTMLCanvasElement | OffscreenCanvas, video: HTMLVideoElement, cut: ReturnType<typeof cutOf>, region: Region | null, plan: Plan) {
  if (canvas.width !== cut.toW || canvas.height !== cut.toH) { canvas.width = cut.toW; canvas.height = cut.toH; }
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  ctx.fillStyle = '#000';
  if (plan.kind === 'blank') { ctx.fillRect(0, 0, cut.toW, cut.toH); return; }
  ctx.drawImage(video, cut.x, 0, cut.w, video.videoHeight, 0, 0, cut.toW, cut.toH);
  const x = region?.x ?? 0, w = region?.w ?? 1;
  for (const b of plan.hide as Box[]) ctx.fillRect(((b.x - x) / w) * cut.toW, b.y * cut.toH, (b.w / w) * cut.toW, b.h * cut.toH);
}

/**
 * Which part of the picture to read, and at what size. MediaPipe cuts each person out and
 * scales them to 256 pixels, so the picture must stay large enough that a small child is
 * still about that tall in it.
 */
function cutOf(video: HTMLVideoElement, region: Region | null, people: number) {
  const vw = video.videoWidth, x = Math.round((region?.x ?? 0) * vw), w = Math.round((region?.w ?? 1) * vw);
  // A phone standing upright films a tall picture, so its height is what to limit.
  const tall = Math.round((853 * w) / video.videoHeight);
  const toW = Math.min(w, region ? Math.round(853 * region.w) : people > 1 ? 853 : 640, tall);
  return { x, w, toW, toH: Math.max(144, Math.round((video.videoHeight * toW) / w)) };
}
