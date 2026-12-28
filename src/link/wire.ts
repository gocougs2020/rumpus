import { packPoses, unpackPoses } from '../motion/pose-pack';
import type { RawLandmark } from '../motion/types';

/** One reading from the phone. `t` is milliseconds on the phone's own clock, when the picture was taken. */
export interface Reading { t: number; aspect: number; /** Everyone it follows, the biggest first. A computer from before it followed two reads only that one. */ bodies: RawLandmark[][] }
/** Nobody needs more than this many. */
const MOST = 2;

const HEAD = 16;
export function packReading(r: Reading): ArrayBuffer {
  const points = packPoses(r.bodies.slice(0, MOST)), out = new ArrayBuffer(HEAD + points.byteLength), view = new DataView(out);
  view.setFloat64(0, r.t, true); view.setFloat32(8, r.aspect, true);
  new Float32Array(out, HEAD).set(points);
  return out;
}
/** @returns null for anything that isn't a sound reading. */
export function unpackReading(data: ArrayBuffer): Reading | null {
  if (data.byteLength < HEAD || data.byteLength % 4) return null;
  const view = new DataView(data), t = view.getFloat64(0, true), aspect = view.getFloat32(8, true), points = new Float32Array(data, HEAD);
  if (!Number.isFinite(t) || !(aspect > 0.2 && aspect < 5) || !points.every(Number.isFinite)) return null;
  return { t, aspect, bodies: unpackPoses(points).slice(0, MOST) };
}

/**
 * Works out what time it is on the phone. A question and its answer take a moment to cross the
 * room, and the quickest of the last few says most about the difference between the two clocks.
 */
export class Clock {
  private asked: { offset: number; trip: number }[] = [];
  get known() { return this.asked.length > 0; }
  /** @param sent and `now` are on this clock, `theirs` is when the phone answered on its own. */
  answered(sent: number, theirs: number, now: number) {
    const trip = Math.max(0, now - sent), offset = theirs - (sent + now) / 2, best = this.best();
    // A phone that slept comes back with its clock behind, which makes every older answer wrong.
    if (best && Math.abs(offset - best.offset) > (trip + best.trip) / 2 + 5) this.asked = [];
    this.asked.push({ offset, trip });
    if (this.asked.length > 20) this.asked.shift();
  }
  /** A moment on the phone, on this clock. */
  here(theirs: number) { return theirs - (this.best()?.offset ?? 0); }
  private best() { return this.asked.reduce<{ offset: number; trip: number } | null>((a, b) => (a && a.trip <= b.trip ? a : b), null); }
}
