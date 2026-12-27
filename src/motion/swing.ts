import type { BatSwing } from './bat-tracker';
import type { MotionConfidence } from './confidence';

/** Where a hand was heading as it let go, measured by two cameras. Degrees and torso lengths a second. */
export interface Release {
  /** To the right of straight at the screen. */
  yaw: number;
  /** Above level. */
  up: number;
  speed: number;
}

export interface Swing {
  /** Under: a bowling roll. Over: a pitch or a chop. Side: a bat, a racket or a frisbee. */
  style: 'under' | 'over' | 'side';
  /** Degrees off straight. Under and over: right is positive. Side: rising is positive. */
  angle: number;
  /** How much the path bends, for spin: 0 is straight, right (or up, for a side swing) is positive. */
  bend: number;
  /** Which way a side swing travels. 0 for the others. */
  to: -1 | 0 | 1;
  /** Torso lengths a second at the fastest point. */
  speed: number;
  /** Where the hand was at the fastest point, in torso lengths from the middle of the shoulders. */
  x: number; y: number;
  /** Seconds ago that happened, for judging the timing of a hit. */
  ago: number;
  /** Both hands swung together, as on a bat. */
  both: boolean;
  /** The true direction of a throw. Only two cameras can measure it, so it is missing with one. */
  release?: Release;
  /**
   * How fast the hand went towards the screen at its best, in torso lengths a second, as the second
   * camera measured it. This is the speed of a throw or a roll. Missing with one camera.
   */
  forward?: number;
  /** How far to believe all this. Missing when only one camera made sense of it, which has nothing to compare itself with. */
  sure?: MotionConfidence;
  /** What the bat itself did, for a swing with both hands that two cameras measured. */
  bat?: BatSwing;
}

/** How far away something as tall as the picture is, in its own heights. Typical of laptop and USB cameras. */
export const LENS = 1.25;

/** One camera reading of a hand, in torso lengths from the middle of the shoulders, y up. z is a rough guess at depth: forwards is positive. */
export interface SwingPoint { t: number; x: number; y: number; z?: number }
/** What is needed to undo perspective: see `straighten`. */
export interface SwingView {
  /** The same side's shoulder, and the arm's length. */
  shoulderX: number; shoulderY: number; arm: number;
  /** Where the camera points, and how far away it is, in torso lengths. */
  axisX: number; axisY: number; distance: number;
}

/** Slower than this isn't a swing, and a swing begins and ends around here. Torso lengths a second. */
const FASTEST = 3.2, MOVING = 1.3;
const MIN_LENGTH = 0.55;
/** Below this, an arm is hanging down at the start of a swing. */
const HANGING = -0.7;
/** A hand rising this far behind the shoulder is winding up. Depth is rough, so only a clear case counts. */
const BEHIND = -0.4;

/**
 * Reads one hand's swings in detail. A `throw` answers "did they?"; this answers "exactly how?".
 *
 * A single camera reading is only good to about a hundredth of a torso length, and smoothing
 * as it goes would flatten small sideways movements. So this keeps the raw readings and, just
 * after the fastest point, fits a line and a curve through the whole stroke at once.
 */
export class SwingReader {
  private path: SwingPoint[] = [];
  private peak = 0;
  private peakAt = 0;
  private peakV = { x: 0, y: 0 };
  private done = false;

  reset() { this.path = []; this.peak = 0; this.done = false; }

  /** @returns the swing, once, about one or two camera frames after its fastest point. */
  push(p: SwingPoint, view: SwingView): Omit<Swing, 'both'> | null {
    const last = this.path[this.path.length - 1];
    if (!last || p.t - last.t > 0.15 || p.t <= last.t) { this.reset(); this.path = [p]; return null; }
    // Measure speed across at least ~24ms (2 frames at 60fps, 1 frame at 30fps) so high-FPS jitter doesn't inflate velocity.
    let ref = last;
    for (let i = this.path.length - 1; i >= 0; i--) {
      ref = this.path[i];
      if (p.t - ref.t >= 0.024) break;
    }
    const span = p.t - ref.t, vx = (p.x - ref.x) / span, vy = (p.y - ref.y) / span, speed = Math.hypot(vx, vy);
    // Too slow, or turning back (the end of a wind-up): the next stroke starts here.
    if (speed < MOVING || (this.peak > 0 && vx * this.peakV.x + vy * this.peakV.y < 0)) {
      const swing = this.finish(view, p.t);
      this.reset(); this.path = speed < MOVING ? [p] : [last, p];
      if (speed >= MOVING && span >= 0.024) this.top(speed, vx, vy, p.t - span / 2);
      return swing;
    }
    this.path.push(p);
    if (this.path.length >= 3) this.mend(this.path.length - 2);
    // Only count a peak once the span covers a real motion interval (avoids 1-frame 60fps glitches).
    if (span >= 0.024 && speed > this.peak) { this.top(speed, vx, vy, p.t - span / 2); return null; }
    return speed < this.peak * 0.8 || p.t - this.peakAt > 0.1 ? this.finish(view, p.t) : null;
  }

  /** A single reading that leaps away from its neighbors and snaps right back was a landmark glitch. */
  private mend(i: number) {
    const a = this.path[i - 1], b = this.path[i], c = this.path[i + 1];
    const mx = (a.x + c.x) / 2, my = (a.y + c.y) / 2;
    const off = Math.hypot(b.x - mx, b.y - my);
    if (off > 0.32 && Math.hypot(a.x - c.x, a.y - c.y) < off) {
      this.path[i] = { ...b, x: mx, y: my };
    }
  }

  private top(speed: number, x: number, y: number, t: number) { this.peak = speed; this.peakV = { x, y }; this.peakAt = t; }

  private finish(view: SwingView, now: number): Omit<Swing, 'both'> | null {
    if (this.done || this.peak < FASTEST || this.path.length < 3) return null;
    const end = this.path[this.path.length - 1];
    let path = this.path, dx = end.x - path[0].x, dy = end.y - path[0].y;
    let style: Swing['style'] = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'side' : dy > 0 ? 'under' : 'over';
    if (style === 'side' && dy > 0 && path[0].y < HANGING) {
      // From near the edge of the picture, perspective drags a roll out sideways. See it straight first.
      const from = straighten(path[0], view), to = straighten(end, view);
      if (Math.abs(to.x - from.x) < Math.abs(to.y - from.y) * 1.2) style = 'under';
    }
    if (style !== 'side') {
      // On a diagonal swing the wind-up flows into the stroke without turning back. A roll
      // starts from the lowest point of the arm, and a pitch from the highest.
      const turn = path.reduce((best, q, i) => ((q.y - path[best].y) * Math.sign(dy) < 0 ? i : best), 0);
      path = path.slice(turn); dx = end.x - path[0].x; dy = end.y - path[0].y;
    }
    if (path.length < 3 || Math.hypot(dx, dy) < MIN_LENGTH) return null;
    if (style === 'under' && path.slice(-3).every((q) => (q.z ?? 0) < BEHIND)) return null;
    this.done = true;
    let slope: number, bow: number;
    if (style === 'under') {
      // An underarm roll swings a straight arm at the camera, so its depth can be worked out.
      const pts = path.map((q) => straighten(q, view)), across = pts.map((q) => q.x);
      slope = fit(pts.map((q) => q.y), across).slope;
      bow = fit(pts.map((q) => q.depth), across).bow;
    } else if (style === 'over') ({ slope, bow } = fit(path.map((q) => -q.y), path.map((q) => q.x)));
    else ({ slope, bow } = fit(path.map((q) => q.x * Math.sign(dx)), path.map((q) => q.y)));
    const at = this.path.reduce((a, b) => (Math.abs(b.t - this.peakAt) < Math.abs(a.t - this.peakAt) ? b : a));
    return {
      style, angle: (Math.atan(slope) * 180) / Math.PI, bend: Math.max(-1, Math.min(1, bow * 4)),
      to: style === 'side' ? (dx > 0 ? 1 : -1) : 0, speed: this.peak, x: at.x, y: at.y, ago: now - this.peakAt,
    };
  }
}

/**
 * Undoes perspective. A hand swung straight at the camera gets bigger and slides away from the
 * middle of the picture, which would make every straight roll look as if it drifted outwards.
 * The arm's length is known, so what the picture doesn't show of it is depth.
 */
function straighten(p: SwingPoint, v: SwingView) {
  let { x, y } = p, depth = 0;
  for (let i = 0; i < 4; i++) {
    const seen = Math.hypot(x - v.shoulderX, y - v.shoulderY);
    depth = Math.sqrt(Math.max(0, v.arm ** 2 - seen ** 2));
    const nearer = 1 - depth / v.distance;
    x = v.axisX + (p.x - v.axisX) * nearer; y = v.axisY + (p.y - v.axisY) * nearer;
  }
  return { x, y, depth };
}

/** Least squares: the slope of a straight line, and how far the middle bows away from it, over its length. */
export function fit(a: number[], b: number[]) {
  const n = a.length, ma = a.reduce((s, q) => s + q, 0) / n, mb = b.reduce((s, q) => s + q, 0) / n;
  let saa = 0, sab = 0;
  a.forEach((q, i) => { saa += (q - ma) ** 2; sab += (q - ma) * (b[i] - mb); });
  const slope = sab / Math.max(1e-6, saa), lo = Math.min(...a), length = Math.max(...a) - lo;
  // Too few readings, or too short a stretch, to tell a curve from a wobble. An arm that looks longer than expected shows no depth at all.
  if (n < 5 || length < 0.2) return { slope, bow: 0 };
  // Project what is left over onto an arch that is highest halfway along.
  const arch = a.map((q) => { const k = (q - lo) / length; return 4 * k * (1 - k); }), mean = arch.reduce((s, q) => s + q, 0) / n;
  let top = 0, size = 0;
  arch.forEach((h, i) => { top += (h - mean) * (b[i] - mb - slope * (a[i] - ma)); size += (h - mean) ** 2; });
  return { slope, bow: top / Math.max(1e-6, size) / length };
}
