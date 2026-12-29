import type { Rig } from '../motion/calibration';
import { FLOATS_PER_LM, LANDMARKS_PER_POSE, packPoses } from '../motion/pose-pack';
import type { Moves } from '../motion/tracker';
import type { RawLandmark, Side } from '../motion/types';
import type { Level } from '../settings';
import type { Drill, Want } from './drills';
import type { Score } from './score';
import type { Size } from './sizes';

export const FORMAT = 'wobblebops-training', VERSION = 1;

/** One reading from a camera, not mirrored. Times are in seconds from the start of the take. */
export interface Reading { /** When it arrived. */ at: number; /** When its picture was taken. */ t: number; aspect: number; /** 33 points of x, y, z and visibility for each person. */ points: Float32Array }
/** When each cue was given, in seconds from the start of the take. */
export interface Mark { t: number; rep: number; say: string; go?: boolean }

/** Everything about a take but what the cameras saw. */
export interface TakeInfo {
  id: string; made: string; drill: string; game: Drill['game']; title: string; people: 1 | 2; putter?: boolean;
  /** Whatever they typed to tell people and rooms apart. */
  who: string; note: string; hand: Side;
  /** How tall they are, roughly. */
  size?: Size;
  seconds: number;
  /** What was asked for each time. It is kept here as well, since the drills may change. */
  reps: { shot: boolean; what: string; want?: Want }[];
  marks: Mark[];
  /** Where the second camera was measured to be, or which side they said it is on. */
  rig: Rig | null; told: { side: -1 | 0 | 1; angle: number };
  setup: { cameraFps: number; readsPerSecond: number; readMs: number; detail: string; delegate: string; second: 'none' | 'phone' | 'local' };
  /** The settings that change what counts as a move. */
  tune: { level: Level; sensitivity: number; moves: Moves; flip: boolean };
}
export interface Take extends TakeInfo { main: Reading[]; side: Reading[] }
/** What a game made of a take when it was recorded, with one camera and with two, and with one camera had they been another size. */
export interface Result { game: string; one: Score; two: Score | null; sizes?: { name: string; score: Score }[] }
export interface PackedTake extends TakeInfo { main: Track; side: Track; results: Result[] }
/** One camera's readings, packed small. */
export interface Track { count: number; /** The picture's shape, from this reading on. */ aspects: [number, number][]; how: 'deflate-raw' | 'plain'; data: string }
export interface TrainingFile { format: typeof FORMAT; version: number; made: string; takes: PackedTake[] }

/** Collects what the cameras see while a drill runs. */
export class Recorder {
  readonly main: Reading[] = [];
  readonly side: Reading[] = [];
  readonly marks: Mark[] = [];
  /** @param start now, in seconds, on the clock that readings are timed by. */
  constructor(private start: number) {}
  see(from: 'main' | 'side', bodies: RawLandmark[][], aspect: number, t: number, now: number) { this[from].push({ at: now - this.start, t: t - this.start, aspect, points: packPoses(bodies) }); }
  mark(rep: number, say: string, go: boolean, now: number) { this.marks.push({ t: now - this.start, rep, say, ...(go && { go }) }); }
  seconds(now: number) { return now - this.start; }
}

/** Points are kept to a ten-thousandth of the picture, and times to a hundredth of a millisecond. */
const FINE = 1e4, TICK = 1e5, STRIDE = LANDMARKS_PER_POSE * FLOATS_PER_LM, HEAD = 3;

/** Numbers change little from one reading to the next, so what is kept is the change, with like bytes put side by side. */
export async function packTrack(readings: Reading[]): Promise<Track> {
  const people = readings.map((r) => r.points.length / STRIDE), heads = new Int32Array(readings.length * HEAD), points = new Int16Array(people.reduce((n, p) => n + p, 0) * STRIDE), aspects: Track['aspects'] = [];
  const was = new Int16Array(STRIDE * 2); let k = 0, at = 0, t = 0;
  readings.forEach((r, i) => {
    const a = Math.round(r.at * TICK), b = Math.round(r.t * TICK);
    heads.set([a - at, b - t, people[i]], i * HEAD); at = a; t = b;
    if (aspects.at(-1)?.[1] !== r.aspect) aspects.push([i, r.aspect]);
    r.points.forEach((v, j) => { const n = Math.max(-32767, Math.min(32767, Math.round(v * FINE))); points[k++] = n - (was[j] ?? 0); if (j < was.length) was[j] = n; });
  });
  const bytes = new Uint8Array(heads.byteLength + points.byteLength); bytes.set(apart(new Uint8Array(heads.buffer), 4)); bytes.set(apart(new Uint8Array(points.buffer), 2), heads.byteLength);
  const small = 'CompressionStream' in globalThis;
  return { count: readings.length, aspects, how: small ? 'deflate-raw' : 'plain', data: toText(small ? await through(bytes, new CompressionStream('deflate-raw')) : bytes) };
}
export async function unpackTrack(track: Track): Promise<Reading[]> {
  const raw = fromText(track.data), bytes = track.how === 'plain' ? raw : await through(raw, new DecompressionStream('deflate-raw')), cut = track.count * HEAD * 4;
  const heads = new Int32Array(together(bytes.subarray(0, cut), 4).buffer), points = new Int16Array(together(bytes.subarray(cut), 2).buffer), was = new Int16Array(STRIDE * 2), out: Reading[] = [];
  let k = 0, at = 0, t = 0, aspect = 16 / 9;
  for (let i = 0; i < track.count; i++) {
    at += heads[i * HEAD]; t += heads[i * HEAD + 1]; aspect = track.aspects.find(([from]) => from === i)?.[1] ?? aspect;
    const p = new Float32Array(heads[i * HEAD + 2] * STRIDE);
    for (let j = 0; j < p.length; j++) { was[j] += points[k++]; p[j] = was[j] / FINE; }
    out.push({ at: at / TICK, t: t / TICK, aspect, points: p });
  }
  return out;
}
export async function packTake({ main, side, ...info }: Take, results: Result[]): Promise<PackedTake> { return { ...info, results, main: await packTrack(main), side: await packTrack(side) }; }
export async function unpackTake({ main, side, ...info }: PackedTake): Promise<Take> { return { ...info, main: await unpackTrack(main), side: await unpackTrack(side) }; }

export const toFile = (takes: PackedTake[]): TrainingFile => ({ format: FORMAT, version: VERSION, made: new Date().toISOString(), takes });
/** @throws in plain words when it isn't one of these files. */
export function readFile(text: string): TrainingFile {
  let f: Partial<TrainingFile> | null;
  try { f = JSON.parse(text) as Partial<TrainingFile> | null; } catch { throw new Error('That isn’t a training file.'); }
  if (f?.format !== FORMAT || !Array.isArray(f.takes)) throw new Error('That isn’t a training file.');
  if (f.version !== VERSION) throw new Error(`That file is version ${f.version}, and this reads version ${VERSION}.`);
  return f as TrainingFile;
}

/** All the first bytes, then all the second ones, and so on. The high ones are nearly all alike, and pack away to almost nothing. */
function apart(b: Uint8Array, wide: number) { const n = b.length / wide, out = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) out[(i % wide) * n + Math.floor(i / wide)] = b[i]; return out; }
function together(b: Uint8Array, wide: number) { const n = b.length / wide, out = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) out[i] = b[(i % wide) * n + Math.floor(i / wide)]; return out; }
async function through(b: Uint8Array<ArrayBuffer>, s: CompressionStream | DecompressionStream) { return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(s)).arrayBuffer()); }
function toText(b: Uint8Array) { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); }
function fromText(s: string) { const raw = atob(s), out = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i); return out; }
