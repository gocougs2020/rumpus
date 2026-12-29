import { clamp } from '../../motion/skeleton';
import type { Stroke } from '../stroke';

/** End 0 is nearest the first player, at z above nothing, and end 1 is across the net. */
export type End = 0 | 1;
export const other = (e: End): End => (e === 0 ? 1 : 0);
/** Half as wide and half as long as the court is, how high the net is, and how far from it people hit the ball. */
export const HALF = 4.6, LONG = 11, NET = 1.05, STAND = 9.8;
/** A bounce takes this much off the ball's speed, and goes this high and lasts this long. */
const KEEPS = 0.72, BOUNCE = 1.9, HOP = 1;
/** Which way is right for someone at an end, looking at the net. */
export const rightOf = (e: End) => (e === 0 ? 1 : -1);
const sideOf = (e: End) => (e === 0 ? 1 : -1);

/** A racket this far to one side of the shoulders as it sets off, in torso lengths, was taken back on that side. */
const ASIDE = 0.3;
/**
 * Which side the ball was hit on, 1 for their right, as the camera in front sees it. That is a forehand for a right hand
 * and a backhand for a left one. A racket sets off from the side it hits on, however far they have turned. Closer to the
 * middle than that, it goes by which way it came across, and by `usual` when it went mostly up or down.
 */
export function swungFrom({ way, from }: Pick<Stroke, 'way' | 'from'>, usual: 1 | -1): 1 | -1 {
  if (Math.abs(from.x) > ASIDE) return from.x > 0 ? 1 : -1;
  return Math.abs(way.x) > 0.5 ? (way.x < 0 ? 1 : -1) : usual;
}

export interface Spot { x: number; y: number; z: number }
/** A ball on its way across the net: to where it lands, and on up to whoever is waiting for it. */
export class Shot {
  t = 0;
  /** When it lands, and when it gets to where they hit it. */
  readonly lands: number; readonly due: number;
  /** Where it will be then, across the court. */
  readonly meets: number;
  private vx: number; private vz: number; private high: number;
  constructor(readonly by: End, readonly from: Spot, readonly to: { x: number; z: number }, time: number, /** It catches the net and never gets over. */ readonly netted = false) {
    this.lands = time; this.vx = (to.x - from.x) / time; this.vz = (to.z - from.z) / time; this.high = 0.7 + time * 1.15;
    const rest = Math.max(0, STAND - Math.abs(to.z)); this.due = time + rest / Math.max(1, Math.abs(this.vz) * KEEPS); this.meets = to.x + this.vx * KEEPS * (this.due - time);
  }
  /** Beyond the lines. */
  get out() { return Math.abs(this.to.x) > HALF + 0.12 || Math.abs(this.to.z) > LONG + 0.12; }
  /** Set once it has bounced twice, so nobody can play it any more. */
  get dead() { return this.t > this.lands + HOP; }
  at(t = this.t): Spot {
    const { from, to, lands } = this;
    if (this.netted) { const stop = lands * (Math.abs(from.z) / (Math.abs(from.z) + Math.abs(to.z))) * 0.97, k = Math.min(1, t / stop), fall = Math.max(0, t - stop); return { x: from.x + this.vx * stop * k, y: Math.max(0.13, from.y + (0.75 - from.y) * k + Math.sin(k * Math.PI) * 0.5 - 6 * fall * fall), z: from.z + this.vz * stop * k + sideOf(this.by) * Math.min(0.5, fall) }; }
    if (t <= lands) { const k = t / lands; return { x: from.x + (to.x - from.x) * k, y: from.y * (1 - k) + 4 * this.high * k * (1 - k), z: from.z + (to.z - from.z) * k }; }
    const s = t - lands, k = s / HOP, hop = k < 1 ? 4 * BOUNCE * k * (1 - k) : Math.max(0, 0.7 * Math.sin(Math.min(1, (k - 1) * 1.6) * Math.PI));
    return { x: to.x + this.vx * KEEPS * s, y: hop, z: to.z + this.vz * KEEPS * s };
  }
}

export interface Rules {
  /** How far from the right moment a stroke still meets the ball, in seconds. */ window: number;
  /** How long a usual shot takes to land. */ time: number;
  /** How far from the best place to stand a player can still reach it. */ reach: number;
  /** How much of the running the toy does by itself, from 0 to 1. */ runs: number;
  /** Whether a wild shot can go out. */ strict: boolean;
  /** The rivals: how fast they run, how often they slip up for no reason, and how far from the middle they aim. */ speed: number; slips: number; wide: number;
}
export const RULES: Record<'kids' | 'standard' | 'pro', Rules> = {
  kids: { window: 0.42, time: 1.6, reach: 2.6, runs: 1, strict: false, speed: 2.4, slips: 0.12, wide: 1.9 },
  standard: { window: 0.29, time: 1.2, reach: 1.55, runs: 0.45, strict: false, speed: 3.5, slips: 0.045, wide: 3.7 },
  pro: { window: 0.24, time: 1.08, reach: 1.7, runs: 0.35, strict: true, speed: 4, slips: 0.05, wide: 3.6 },
};

/**
 * Where a stroke sends the ball. Hit it early and it is pulled across the body, and late and it goes the other way, as with
 * a real racket. `off` runs from -1, as early as can be, to 1, and `side` is 1 with the ball to their right.
 */
export function reply(r: Rules, by: End, ball: Spot, side: 1 | -1, off: number, hard: number, shots: number): Shot {
  const right = rightOf(by), across = ball.x * right * 0.45 + side * off * HALF * 1.05, x = r.strict ? across : clamp(across, -HALF + 0.35, HALF - 0.35);
  const deep = 6.7 + (hard - 1) * 4, z = r.strict ? deep : clamp(deep, 5, 9.4);
  // Rallies get a little quicker as they go on.
  const time = (r.time * Math.max(0.8, 1 - shots * 0.012)) / clamp(0.55 + 0.45 * hard, 0.75, 1.25);
  return new Shot(by, ball, { x: x * right, z: -sideOf(by) * Math.max(3.5, z) }, time);
}

/** Someone the computer plays for. */
export class Rival {
  x = 0;
  private go = 0;
  private wait = 0;
  constructor(private rules: Rules, private rand: () => number) {}
  /** They have seen where the ball is going. */
  see(s: Shot) { this.go = s.meets; this.wait = 0.22; }
  rest() { this.go = 0; this.wait = 0.1; }
  step(dt: number) { this.wait -= dt; if (this.wait <= 0) this.x += clamp(this.go - this.x, -this.rules.speed * dt, this.rules.speed * dt); }
  /** Plays the ball as it reaches them, or says null if they are nowhere near it. */
  play(by: End, s: Shot, ball: Spot, them: number, shots: number): Shot | null {
    const { rules: r, rand } = this, gap = Math.abs(s.meets - this.x); if (gap > 1.25) return null;
    const slip = rand() < r.slips + shots * 0.006 + (gap / 1.25) ** 2 * 0.16, time = r.time * Math.max(0.8, 1 - shots * 0.012);
    if (slip && rand() < 0.5) return new Shot(by, ball, { x: ball.x * 0.4, z: -sideOf(by) * 6 }, time, true);
    // Away from the other player, more often than not.
    const away = rand() < 0.62 && Math.abs(them) > 0.4 ? -Math.sign(them) : rand() < 0.5 ? 1 : -1, x = away * rand() ** 0.7 * r.wide;
    return new Shot(by, ball, { x: slip ? away * (HALF + 0.5 + rand()) : x, z: -sideOf(by) * (6 + rand() * 2.6) }, time);
  }
  serve(by: End, from: Spot): Shot { const { rules: r, rand } = this; return new Shot(by, from, { x: (rand() * 2 - 1) * r.wide * 0.7, z: -sideOf(by) * 6.4 }, r.time * 0.98); }
}

/** First to seven, and two ahead, or whoever gets to ten. */
export const TO = 7;
export const isOver = ([a, b]: readonly [number, number]) => (Math.max(a, b) >= TO && Math.abs(a - b) >= 2) || Math.max(a, b) >= 10;
/** Everyone serves twice running, after the very first one. */
export const serverOf = ([a, b]: readonly [number, number]): End => (Math.floor((a + b + 1) / 2) % 2 ? 1 : 0);
