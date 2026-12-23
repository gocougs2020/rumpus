import { fit, type Swing } from './swing';

/** One reading of a hand, in torso lengths from the middle of the shoulders: x right, y up, z towards the screen. */
export interface DeepPoint { t: number; x: number; y: number; z: number }

/** Torso lengths a second: slower than the first isn't a swing, and one begins and ends around the second. */
const FASTEST = 4.5, MOVING = 1.8;
/** How far the hand has to travel, start to finish. Arms pumping on the spot move less than this. */
const FAR = 1;
/** Seconds of history to keep, and the shortest time between two swings of one arm. */
const MEMORY = 0.7, REST = 0.4;
/** Faster than anyone's hand in a living room. */
const TOP_SPEED = 20;

/**
 * Reads swings from a hand measured in three dimensions by two cameras, so it doesn't matter
 * which way the player is turned: a pitcher or a batter can stand side-on to the screen.
 *
 * A quick throw is only five or six camera frames long and one of them is often wrong, so this
 * looks at the whole stroke around its fastest moment and not at each step along the way.
 */
export class DeepSwingReader {
  private path: DeepPoint[] = [];
  private doneAt = -99;
  private usedTo = -99;

  reset() { this.path = []; this.doneAt = this.usedTo = -99; }

  /** @param both the hands are together, as on a bat. @returns the swing, once, a moment after its fastest point. */
  push(p: DeepPoint, both: boolean): Omit<Swing, 'both'> | null {
    const { path } = this, last = path[path.length - 1];
    if (last && (p.t - last.t > 0.15 || p.t <= last.t)) path.length = 0;
    path.push(p);
    while (p.t - path[0].t > MEMORY) path.shift();
    const n = path.length;
    if (n >= 3) this.mend(n - 2);
    if (n < 5 || p.t - this.doneAt < REST) return null;

    // Speed over two steps, so one shaky reading doesn't make a peak.
    const speed = path.map((_, i) => (i && i < n - 1 ? gap(path[i + 1], path[i - 1]) / (path[i + 1].t - path[i - 1].t) : 0));
    let top = 0;
    speed.forEach((v, i) => { if (path[i].t > this.usedTo && v > speed[top]) top = i; });
    const peak = path[top], ago = p.t - peak.t;
    // Wait for the hand to slow down, or it isn't over yet.
    if (speed[top] < FASTEST || ago > 0.3 || !(speed[n - 2] < speed[top] * 0.75 || ago > 0.12)) return null;
    let from = top;
    while (from > 0 && peak.t - path[from].t < 0.4 && (speed[from] > MOVING || speed[from - 1] > MOVING)) from--;
    const found = this.describe(path.slice(from), peak, both);
    if (!found) return null;
    this.doneAt = p.t; this.usedTo = p.t;
    return { ...found, speed: Math.min(TOP_SPEED, speed[top]), x: peak.x, y: peak.y, ago };
  }

  /** A hand that leaps away and straight back again was misread. */
  private mend(i: number) {
    const a = this.path[i - 1], b = this.path[i], c = this.path[i + 1], x = (a.x + c.x) / 2, y = (a.y + c.y) / 2, z = (a.z + c.z) / 2;
    const off = Math.hypot(b.x - x, b.y - y, b.z - z);
    if (off > 0.45 && gap(a, c) < off) this.path[i] = { t: b.t, x, y, z };
  }

  private describe(stroke: DeepPoint[], peak: DeepPoint, both: boolean): Pick<Swing, 'style' | 'angle' | 'bend' | 'to'> | null {
    // A wind-up flows into the stroke. The throw itself starts from furthest back.
    const back = stroke.reduce((best, q, i) => (q.z < stroke[best].z ? i : best), 0), ahead = stroke.slice(back), end = stroke[stroke.length - 1];
    const forward = ahead[ahead.length - 1].z - ahead[0].z;
    if (peak.y > -0.6) {
      const run = [0];
      let turn = 0, wide = 0;
      const a = stroke[0], chord = Math.hypot(end.x - a.x, end.z - a.z) || 1e-6;
      for (let i = 1; i < stroke.length; i++) {
        const p = stroke[i - 1], q = stroke[i];
        run.push(run[i - 1] + Math.hypot(q.x - p.x, q.z - p.z));
        // Which way round the body it went, seen from above, and how far it bulged out on the way.
        turn += p.x * (q.z - p.z) - p.z * (q.x - p.x);
        wide = Math.max(wide, Math.abs((end.x - a.x) * (q.z - a.z) - (end.z - a.z) * (q.x - a.x)) / chord);
      }
      const high = Math.max(...stroke.map((q) => q.y));
      // A bat goes round the front of the body. A throw goes straight past it.
      if (both || (high < 0.4 && (wide > 0.45 || Math.abs(end.x - a.x) > Math.abs(forward)))) {
        if (run[run.length - 1] < FAR) return null;
        const { slope, bow } = fit(run, stroke.map((q) => q.y));
        return { style: 'side', angle: degrees(slope), bend: limit(bow * 4), to: turn > 0 ? -1 : 1 };
      }
    }
    // Swinging the arm back isn't a throw.
    if (ahead.length < 3 || forward < FAR || peak.t < ahead[0].t) return null;
    const { slope, bow } = fit(ahead.map((q) => q.z), ahead.map((q) => q.x));
    return { style: peak.y > -0.6 ? 'over' : 'under', angle: degrees(slope), bend: limit(bow * 4), to: 0 };
  }
}

const gap = (a: DeepPoint, b: DeepPoint) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const degrees = (slope: number) => (Math.atan(slope) * 180) / Math.PI;
const limit = (bend: number) => Math.max(-1, Math.min(1, bend));
