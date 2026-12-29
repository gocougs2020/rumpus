import type { MotionConfidence } from './confidence';
import { fit, type Release, type Swing } from './swing';

/** One reading of a hand, in torso lengths from the middle of the shoulders: x right, y up, z towards the screen. */
export interface DeepPoint { t: number; x: number; y: number; z: number; /** The main camera couldn't see it, so x is hardly more than a guess. */ blind?: boolean; /** The direction across the floor that the second camera measures. That much is right even when the main one is blind. */ across?: { x: number; z: number }; /** How high the second camera says it is, when it can see it. */ high?: number | null; /** Where the second camera would have seen it, and not where it did: that picture is still on its way. */ early?: boolean }

/** Torso lengths a second: slower than the first isn't a swing, and one begins and ends around the second. */
const FASTEST = 4.5, MOVING = 1.8;
/** How far the hand has to travel, start to finish. Arms pumping on the spot move less than this. */
const FAR = 1;
/** A hand this low, in torso lengths, is at the bottom of an underarm swing. */
const HANGING = -0.95;
/** Seconds of history to keep, and the shortest time between two swings of one arm. */
const MEMORY = 0.7, REST = 0.4;
/** Faster than anyone's hand in a living room. */
const TOP_SPEED = 20;
/** Speed is taken across this many seconds, so it means the same whatever the camera's frame rate. */
const ACROSS = 0.06;
/** A ball leaves at about the hand's fastest moment. The readings this close to it, in seconds, say which way it went. */
const LET_GO = 0.075;
/** A hand going away from the screen at more than this share of its speed is going backwards, unless it came forward this far first. */
const BACKWARDS = 0.35, CAME = 0.35;
/** How long a stroke that is over waits for the second camera's own pictures of it, in seconds. */
const HOLD = 0.08;
/** What a camera straight out to the side measures. */
const STRAIGHT = { x: 0, z: 1 };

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
  /** When the stroke being waited for was over. */
  private heldFrom = -1;

  /** A stroke is over, and only waiting for the second camera to catch up before it is measured. */
  get holding() { return this.heldFrom >= 0; }

  /** The hand is in the middle of something, so whatever it is hasn't been read yet. */
  get moving() {
    const { path } = this, n = path.length;
    let i = n - 1;
    while (i > 0 && path[n - 1].t - path[i].t < ACROSS) i--;
    return n > 2 && gap(path[n - 1], path[i]) / (path[n - 1].t - path[i].t) > MOVING;
  }

  reset() { this.path = []; this.doneAt = this.usedTo = -99; this.heldFrom = -1; }

  /** Puts right a reading that was `early`, now that the second camera's picture of that moment is here. */
  fix(p: DeepPoint) {
    const i = this.path.findIndex((q) => Math.abs(q.t - p.t) < 1e-4);
    if (i < 0) return;
    this.path[i] = p;
    for (const k of [i - 1, i, i + 1]) if (k > 0 && k < this.path.length - 1) this.mend(k);
  }

  /**
   * How far the hand came towards the screen around time `t`, in torso lengths: less than nothing
   * for one being drawn back. Null when it wasn't followed for long enough to say.
   */
  came(t: number) {
    const near = this.path.filter((q) => Math.abs(q.t - t) <= 0.12);
    return near.length < 3 || near[near.length - 1].t - near[0].t < 0.08 ? null : near[near.length - 1].z - near[0].z;
  }

  /** @param both the hands are together, as on a bat. @returns the swing, once, a moment after its fastest point. */
  push(p: DeepPoint, both: boolean): Omit<Swing, 'both'> | null {
    const { path } = this, last = path[path.length - 1];
    if (last && (p.t - last.t > 0.15 || p.t <= last.t)) { path.length = 0; this.heldFrom = -1; }
    path.push(p);
    while (p.t - path[0].t > MEMORY) path.shift();
    const n = path.length;
    if (n >= 3) this.mend(n - 2);
    const held = this.heldFrom; this.heldFrom = -1;
    if (n < 5 || p.t - this.doneAt < REST) return null;

    // Speed over a few steps, so one shaky reading doesn't make a peak.
    const guessed = new Set<number>(), speed = path.map((_, i) => {
      if (!i || i === n - 1) return 0;
      let a = i - 1, b = i + 1;
      while (path[b].t - path[a].t < ACROSS && a > 0 && b < n - 1) { a--; b++; }
      if (path[a].early || path[b].early) guessed.add(i);
      return gap(path[b], path[a]) / (path[b].t - path[a].t);
    });
    let top = 0;
    speed.forEach((v, i) => { if (path[i].t > this.usedTo && v > speed[top]) top = i; });
    const peak = path[top], ago = p.t - peak.t;
    // Wait for the hand to slow down, or it isn't over yet.
    if (speed[top] < FASTEST || ago > 0.3 || !(speed[n - 2] < speed[top] * 0.75 || ago > 0.12)) return null;
    // It is over. How it is scored can wait a moment for what the second camera really saw, which the toy never does.
    const since = held < 0 ? p.t : held;
    if (p.t - since < HOLD && path.some((q) => q.early && q.t < peak.t + LET_GO)) { this.heldFrom = since; return null; }
    let from = top;
    while (from > 0 && peak.t - path[from].t < 0.4 && (speed[from] > MOVING || speed[from - 1] > MOVING)) from--;
    const stroke = path.slice(from), towards = along(stroke, stroke.indexOf(peak));
    // Whatever kind of stroke it is, an arm or a bat being drawn back isn't one.
    if (towards < -BACKWARDS * speed[top] && risen(stroke, peak) < CAME) return null;
    const found = this.describe(stroke, peak, both);
    if (!found) return null;
    this.doneAt = p.t; this.usedTo = p.t;
    // An arm turns up to thirty degrees between two pictures, so the moment has to be found more finely than that.
    const when = crest(path, speed.map((v, i) => (guessed.has(i) ? 0 : v)), top), fast = Math.min(TOP_SPEED, speed[top]);
    const near = path.filter((q) => Math.abs(q.t - when) <= LET_GO), seen = near.filter((q) => !q.blind);
    const forward = Math.min(TOP_SPEED, Math.max(0, ...stroke.map((_, i) => along(stroke, i))));
    const x = through(seen, (q) => q.x, when), y = through(near, (q) => q.y, when);
    // A bat passes over the plate as high as the hands were, and the second camera sees that best: they can't get nearer to it or further away.
    const tall = near.flatMap((q) => (q.high == null ? [] : [{ ...q, y: q.high }]));
    if (found.style === 'side' && tall.length >= 3) y.at = y.at * 0.35 + through(tall, (q) => q.y, when).at * 0.65;
    // The second camera saw all of it, but only along one line. Taking off how much of that was left or right leaves forward.
    const { across = STRAIGHT } = p, line = through(near, (q) => q.x * across.x + q.z * across.z, when), z = (line.v - x.v * across.x) / across.z;
    // Without a few clear views of it from the front there's no telling left from right.
    const release: Release | undefined = found.style === 'side' || seen.length < 3 ? undefined : { yaw: heading(x.v, z), up: heading(y.v, Math.hypot(x.v, z)), speed: fast };
    const sure = believe(near, seen, when);
    return { ...found, speed: fast, sure, x: seen.length ? x.at : peak.x, y: y.at, ago: p.t - when, forward, ...(release && { release }) };
  }

  /** A hand that leaps away and straight back again was misread. */
  private mend(i: number) {
    const a = this.path[i - 1], b = this.path[i], c = this.path[i + 1], x = (a.x + c.x) / 2, y = (a.y + c.y) / 2, z = (a.z + c.z) / 2;
    const off = Math.hypot(b.x - x, b.y - y, b.z - z);
    if (off > 0.45 && gap(a, c) < off) this.path[i] = { ...b, x, y, z };
  }

  private describe(stroke: DeepPoint[], peak: DeepPoint, both: boolean): Pick<Swing, 'style' | 'angle' | 'bend' | 'to'> | null {
    // A wind-up flows into the stroke. The throw itself starts from furthest back.
    const back = stroke.reduce((best, q, i) => (q.z < stroke[best].z ? i : best), 0), ahead = stroke.slice(back), end = stroke[stroke.length - 1];
    const forward = ahead[ahead.length - 1].z - ahead[0].z;
    // A quick roll is often fastest on its way up. What makes it one is that the hand swung through hanging down on its way there.
    const rolled = !both && end.y > stroke[0].y - 0.3 && ahead.some((q) => q.t <= peak.t && q.y < HANGING) && forward >= FAR, over = peak.y > -0.6 && !rolled;
    if (both || over) {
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
      // One hand going straight back is being drawn back for a throw, however fast.
      if (!both && end.z - stroke[0].z < -0.5 && Math.abs(end.x - stroke[0].x) < Math.abs(end.z - stroke[0].z)) return null;
      // A bat goes round the front of the body, even down at the knees. A throw or a two-handed roll goes straight past it.
      if ((both && (peak.y > -0.6 || wide > 0.25)) || (peak.y > -0.6 && high < 0.4 && (wide > 0.45 || Math.abs(end.x - a.x) > Math.abs(forward)))) {
        if (run[run.length - 1] < FAR) return null;
        const { slope, bow } = fit(run, stroke.map((q) => q.y));
        return { style: 'side', angle: degrees(slope), bend: limit(bow * 4), to: turn > 0 ? -1 : 1 };
      }
    }
    // Swinging the arm back isn't a throw.
    if (ahead.length < 3 || forward < FAR || peak.t < ahead[0].t) return null;
    const { slope, bow } = fit(ahead.map((q) => q.z), ahead.map((q) => q.x));
    return { style: over ? 'over' : 'under', angle: degrees(slope), bend: limit(bow * 4), to: 0 };
  }
}

/** How fast the hand was going towards the screen at one point of a stroke, over the same few steps as its speed. */
function along(stroke: DeepPoint[], i: number) {
  let a = Math.max(0, i - 1), b = Math.min(stroke.length - 1, i + 1);
  while (stroke[b].t - stroke[a].t < ACROSS && (a > 0 || b < stroke.length - 1)) { a = Math.max(0, a - 1); b = Math.min(stroke.length - 1, b + 1); }
  return b > a ? (stroke[b].z - stroke[a].z) / Math.max(ACROSS * 0.5, stroke[b].t - stroke[a].t) : 0;
}
/** How far forward the hand had come by its fastest moment, from as far back as it had been. */
function risen(stroke: DeepPoint[], peak: DeepPoint) {
  let low = Infinity, most = 0;
  for (const q of stroke) { low = Math.min(low, q.z); most = Math.max(most, q.z - low); if (q === peak) break; }
  return most;
}

/** How far to believe a stroke: who saw it, how many readings there were at the moment that matters, and how well they agree with one another. */
function believe(near: DeepPoint[], seen: DeepPoint[], when: number): MotionConfidence {
  const n = Math.max(1, near.length), clear = seen.length / n, beside = near.filter((q) => q.high !== null).length / n, cameraSync = 1 - near.filter((q) => q.early).length / n;
  const rough = (list: DeepPoint[], k: (q: DeepPoint) => number) => {
    if (list.length < 4) return 0;
    const { a, b, c } = parabola(list.map((q) => q.t - when), list.map(k));
    return Math.sqrt(list.reduce((s, q) => { const t = q.t - when; return s + (k(q) - a - b * t - c * t * t) ** 2; }, 0) / (list.length - 3));
  };
  // Around its fastest moment a real hand follows a smooth curve. Readings that don't are the cameras' doing.
  const even = 1 / (1 + (Math.max(rough(seen, (q) => q.x), rough(near, (q) => q.y), rough(near, (q) => q.z)) / 0.12) ** 2), enough = Math.min(1, near.length / 4);
  const position = even * (0.3 + 0.7 * clear), depth = even * beside * (0.4 + 0.6 * cameraSync), whole = even * enough * (0.3 + 0.7 * cameraSync);
  return { position, depth, direction: whole * (0.25 + 0.75 * Math.min(1, clear * 1.25)), velocity: whole * (0.4 + 0.6 * beside), timing: whole, cameraSync };
}

/** When the hand was fastest, between readings: the top of a curve through the speeds around the fastest one. */
function crest(path: DeepPoint[], speed: number[], top: number) {
  const { t } = path[top], near = path.flatMap((q, i) => (speed[i] && Math.abs(q.t - t) <= 0.07 ? [{ t: q.t - t, v: speed[i] }] : []));
  if (near.length < 3) return t;
  const { b, c } = parabola(near.map((q) => q.t), near.map((q) => q.v));
  return c < 0 ? t + Math.max(-0.04, Math.min(0.04, -b / (2 * c))) : t;
}
/** Where a hand was along one direction at time `t`, and how fast it was going, from a curve through the readings around it. */
function through(near: DeepPoint[], k: (q: DeepPoint) => number, t: number) {
  if (near.length < 3) return { at: near.reduce((s, q) => s + k(q), 0) / Math.max(1, near.length), v: 0 };
  const { a, b } = parabola(near.map((q) => q.t - t), near.map(k));
  return { at: a, v: b };
}
/** Least squares: the a, b and c of a + bt + ct². */
function parabola(t: number[], v: number[]) {
  const s = [0, 0, 0, 0, 0], r = [0, 0, 0];
  t.forEach((q, i) => { let p = 1; for (let k = 0; k < 5; k++) { s[k] += p; if (k < 3) r[k] += p * v[i]; p *= q; } });
  const det = (m: number[][]) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const m = [[s[0], s[1], s[2]], [s[1], s[2], s[3]], [s[2], s[3], s[4]]], d = det(m) || 1e-12;
  const [a, b, c] = [0, 1, 2].map((k) => det(m.map((row, i) => row.map((q, j) => (j === k ? r[i] : q)))) / d);
  return { a, b, c };
}
/** A hand coming out from behind the body seems to leap to where it really is, and that isn't speed. So only count what the second camera measured. */
const gap = (a: DeepPoint, b: DeepPoint) => {
  const x = a.x - b.x, z = a.z - b.z, { across = STRAIGHT } = b;
  return a.blind || b.blind ? Math.hypot(x * across.x + z * across.z, a.y - b.y) : Math.hypot(x, a.y - b.y, z);
};
const degrees = (slope: number) => (Math.atan(slope) * 180) / Math.PI;
const heading = (a: number, b: number) => (Math.atan2(a, b) * 180) / Math.PI;
const limit = (bend: number) => Math.max(-1, Math.min(1, bend));
