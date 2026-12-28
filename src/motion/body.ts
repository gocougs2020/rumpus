import type { Point } from './calibration';
import { clamp } from './skeleton';

/** What was seen of one joint: where it seemed to be, and how much is known about that in each direction (a 3 by 3 table, 1 along what a camera saw clearly). */
export interface Look { at: Point; known: number[][] }
/** One moment of a limb. Everything is from the middle of the shoulders, in the room's directions and in torso lengths. */
export interface LimbLook { t: number; /** The shoulder or hip it hangs from. */ root: Point; middle: Look; end: Look; /** Straight ahead and to the right of the player, level with the floor. */ ahead: Point; right: Point; /** Where the end stays put because it stands on the floor. */ pin?: Point | null }

/** Joints of a limb: what a limb of this kind can and can't do, and how suddenly it can change speed, in torso lengths a second each second. */
interface Kind { /** How far back each part can point, by how high it is raised. */ back: (up: number) => number; /** Which way the second part can't fold: -1 back, 1 ahead. */ never: -1 | 1; sudden: [number, number] }
const ARM: Kind = { back: (up) => (up < 0 ? -0.6 + 0.3 * up : -0.6 + 0.35 * up), never: -1, sudden: [45, 80] };
const LEG: Kind = { back: () => -0.55, never: 1, sudden: [40, 70] };
export const KINDS = { arm: ARM, leg: LEG };

/** Moments that are worked out together. */
const WINDOW = 7;
/** A gap longer than this starts again: nothing before it says anything about now. */
const GAP = 0.3;
/** How well things are known, in torso lengths: a joint both cameras see, a bone's length, and a foot on the floor. */
const SEEN = 0.03, BONE = 0.03, STANDS = 0.03;
/** The second part of a limb folds back on the first at most this far (the cosine). */
const FOLD = -0.88;
/** A trunk is about this wide and deep, from its middle. No hand or elbow is inside it. */
const WIDE = 0.3, DEEP = 0.17;

interface Moment extends LimbLook { /** Middle, then end. */ x: number[] }
const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y + a.z * b.z;
const len = (a: Point) => Math.hypot(a.x, a.y, a.z) || 1e-6;

/**
 * One arm or leg, followed from moment to moment as the one thing it is.
 *
 * Each camera's view of a joint is only a hint. What makes it a limb is everything else that has to
 * be true at the same time: its bones keep their length, an elbow doesn't fold backwards or a knee
 * forwards, no hand passes through the chest, nothing changes speed in an instant, and a foot that
 * stands on the floor stays there. The last few moments are worked out together, so what is seen
 * now also puts right what was guessed just before. A hidden wrist could be in front of the elbow
 * or behind it as far as its length goes. Where it came from and how joints bend say which.
 */
export class Limb {
  private moments: Moment[] = [];
  /** Lengths of the first and second bone, in torso lengths. */
  bones: [number, number];
  constructor(private kind: Kind, bones: [number, number]) { this.bones = [...bones]; }

  reset() { this.moments = []; }

  /**
   * Adds a moment, or looks again at one it already has. A moment that arrives late goes where it belongs.
   * @param clear both joints were seen so well that there is nothing to work out.
   * @returns where the middle and end joint were at that moment.
   */
  see(look: LimbLook, clear = false): [Point, Point] {
    const { moments } = this, last = moments[moments.length - 1];
    let i = moments.findIndex((m) => Math.abs(m.t - look.t) < 1e-4);
    if (i >= 0) Object.assign(moments[i], look);
    else {
      if (last && look.t - last.t > GAP) moments.length = 0;
      i = moments.length;
      while (i > 0 && moments[i - 1].t > look.t) i--;
      // Older than everything it still has. That moment has only itself to go by.
      if (!i && moments.length) return [look.middle.at, look.end.at];
      moments.splice(i, 0, { ...look, x: this.start(look, i) });
      if (moments.length > WINDOW) { moments.shift(); i--; }
    }
    const m = moments[i], { x } = m;
    if (clear) [look.middle.at, look.end.at].forEach((p, k) => { x[k * 3] = p.x; x[k * 3 + 1] = p.y; x[k * 3 + 2] = p.z; }); else this.settle();
    return [{ x: x[0], y: x[1], z: x[2] }, { x: x[3], y: x[4], z: x[5] }];
  }

  /** A first guess: what was seen, filled in with where it was going in the directions nobody saw. */
  private start(look: LimbLook, n: number): number[] {
    const a = this.moments[n - 1], b = this.moments[n - 2];
    const seen = [look.middle.at.x, look.middle.at.y, look.middle.at.z, look.end.at.x, look.end.at.y, look.end.at.z];
    if (!a) return seen;
    const k = b ? Math.min(1, (look.t - a.t) / Math.max(1e-3, a.t - b.t)) * 0.8 : 0;
    return seen.map((v, i) => { const on = a.x[i] + (b ? (a.x[i] - b.x[i]) * k : 0), w = clamp((i < 3 ? look.middle : look.end).known[i % 3][i % 3], 0, 1); return on + (v - on) * w; });
  }

  private settle() {
    const { moments } = this, n = moments.length * 6;
    for (let round = 0; round < 4; round++) {
      const H = Array.from({ length: n }, () => new Float64Array(n)), g = new Float64Array(n);
      /** One thing that should be nothing: how far off it is, and how that changes with each number it depends on. */
      const want = (off: number, by: [number, number][]) => { for (const [i, p] of by) { g[i] += p * off; for (const [j, q] of by) H[i][j] += p * q; } };
      moments.forEach((m, f) => {
        const o = f * 6;
        [m.middle, m.end].forEach((look, k) => {
          const base = o + k * 3, at = [look.at.x, look.at.y, look.at.z];
          for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { const w = look.known[i][j] / (SEEN * SEEN); H[base + i][base + j] += w; g[base + i] += w * (m.x[k * 3 + j] - at[j]); }
        });
        if (m.pin) [m.pin.x, m.pin.y, m.pin.z].forEach((p, i) => want((m.x[3 + i] - p) / STANDS, [[o + 3 + i, 1 / STANDS]]));
        const now = this.shape(m), then = m.x.map((v, i) => { m.x[i] = v + 1e-4; const s = this.shape(m); m.x[i] = v; return s; });
        now.forEach((off, r) => { if (off || r < 2) want(off, then.map((s, i): [number, number] => [o + i, (s[r] - off) / 1e-4])); });
      });
      // Nothing changes speed in an instant. A hard throw does change it fast, so more than usual costs less and less.
      for (let f = 1; f < moments.length - 1; f++) {
        const [a, b, c] = [moments[f - 1], moments[f], moments[f + 1]], d1 = Math.max(1e-3, b.t - a.t), d2 = Math.max(1e-3, c.t - b.t), h = (d1 + d2) / 2;
        for (const k of [0, 1]) {
          const s = this.kind.sudden[k], off = [0, 1, 2].map((i) => ((c.x[k * 3 + i] - b.x[k * 3 + i]) / d2 - (b.x[k * 3 + i] - a.x[k * 3 + i]) / d1) / h / s), calm = 1 / Math.sqrt(1 + (off[0] ** 2 + off[1] ** 2 + off[2] ** 2) / 4);
          for (let i = 0; i < 3; i++) { const j = k * 3 + i, w = calm / h / s; want(off[i] * calm, [[(f - 1) * 6 + j, w / d1], [f * 6 + j, -w / d1 - w / d2], [(f + 1) * 6 + j, w / d2]]); }
        }
      }
      for (let i = 0; i < n; i++) H[i][i] += 1;
      const step = cholesky(H, g);
      if (!step) return;
      let most = 0;
      moments.forEach((m, f) => { for (let i = 0; i < 6; i++) { const d = clamp(step[f * 6 + i], -0.4, 0.4); m.x[i] -= d; most = Math.max(most, Math.abs(d)); } });
      if (most < 2e-3) return;
    }
  }

  /** How far a limb is from being one: bones first, then everything it can't do. Those are 0 while it isn't doing them. */
  private shape(m: Moment): number[] {
    const { x, root, ahead, right } = m, mid: Point = { x: x[0], y: x[1], z: x[2] }, end: Point = { x: x[3], y: x[4], z: x[5] }, a = sub(mid, root), b = sub(end, mid), la = len(a), lb = len(b), u = { x: a.x / la, y: a.y / la, z: a.z / la }, v = { x: b.x / lb, y: b.y / lb, z: b.z / lb };
    const front = dot(u, ahead), fold = dot(u, v), { never } = this.kind;
    // The way the second part leaves the line of the first. When that line points ahead, this says nothing.
    const turned = dot(v, ahead) - fold * front, out = [(la - this.bones[0]) / BONE, (lb - this.bones[1]) / BONE];
    out.push(Math.min(0, front - this.kind.back(u.y)) / 0.08, Math.min(0, fold - FOLD) / 0.08, (never < 0 ? Math.min(0, turned + 0.15) : Math.max(0, turned - 0.1)) * (1 - Math.abs(front)) / 0.12);
    // The trunk, as seen from above: below the shoulders and above the hips.
    for (const p of never < 0 ? [mid, end] : []) {
      const near = Math.hypot(dot(p, right) / WIDE, dot(p, ahead) / DEEP), level = clamp(-p.y / 0.1, 0, 1) * clamp((1.05 + p.y) / 0.1, 0, 1);
      out.push(near < 1 ? ((near - 1) * level) / 0.25 : 0);
    }
    return out;
  }
}

/** Solves for the step. Null when nothing holds the limb in place. */
function cholesky(H: Float64Array[], g: Float64Array): Float64Array | null {
  const n = g.length, x = Float64Array.from(g);
  for (let j = 0; j < n; j++) {
    // Only neighbouring moments pull on each other, so everything further apart than that is nothing.
    const from = Math.max(0, j - 17);
    for (let i = j; i < Math.min(n, j + 18); i++) {
      let s = H[i][j];
      for (let k = Math.max(from, i - 17); k < j; k++) s -= H[i][k] * H[j][k];
      if (i === j) { if (!(s > 0)) return null; H[j][j] = Math.sqrt(s); } else H[i][j] = s / H[j][j];
    }
  }
  for (let i = 0; i < n; i++) { for (let k = Math.max(0, i - 17); k < i; k++) x[i] -= H[i][k] * x[k]; x[i] /= H[i][i]; }
  for (let i = n - 1; i >= 0; i--) { for (let k = i + 1; k < Math.min(n, i + 18); k++) x[i] -= H[k][i] * x[k]; x[i] /= H[i][i]; }
  return x;
}
