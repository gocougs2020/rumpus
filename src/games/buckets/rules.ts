import type { HandState, Side } from '../../motion/types';
import { byLevel } from '../level';

export type Shot = 'swish' | 'good' | 'miss';
/** How many times each side has the ball. */
export const POSSESSIONS = 6;
/** From behind this line a basket is worth three. */
export const ARC = -2.3;
export const other = (s: Side): Side => (s === 'left' ? 'right' : 'left');

/**
 * How well a jump shot was timed.
 * @param off seconds between leaving the floor and the light turning full green; negative is early.
 * @param far from behind the arc, where it has to be closer.
 */
export function judgeShot(off: number, kids: boolean, pro = false, far = false): Shot {
  const by = Math.abs(off) / (far ? 0.75 : 1);
  return by <= byLevel(kids, pro, 0.26, 0.15, 0.1) ? 'swish' : by <= byLevel(kids, pro, 0.55, 0.36, 0.2) ? 'good' : 'miss';
}
/** How long the ring takes to close on the hoop. */
export const sweep = (kids: boolean, pro = false) => byLevel(kids, pro, 2.5, 2, 1.25);
/** Seconds from the nearest green light, for a jump this far into the shooting. Before the green is negative. */
export function offGreen(t: number, kids: boolean, pro = false) {
  const s = sweep(kids, pro), p = t % s;
  // The very start of the first sweep has no green behind it.
  return p > s / 2 || t < s ? p - s : p;
}
/** How many dribbles it takes to get all the way in. */
export const dribbles = (kids: boolean, pro = false) => byLevel(kids, pro, 3, 4, 5);
/** How long a side can keep the ball, in seconds. */
export const shotClock = (kids: boolean, pro = false) => byLevel(kids, pro, 20, 14, 12);

/** Whether a shot goes in. A perfect one goes in over anybody, and a decent one only when nobody has a hand up in front of it. */
export const scores = (shot: Shot, contested: boolean) => shot === 'swish' || (shot === 'good' && !contested);
/** How near the defender has to be, side to side, to get a hand in the way. */
export const CLOSE = 1.05;
/**
 * Whether a jump blocks a shot.
 * @param jumped when the defender left the floor, and @param left when the ball left the shooter's hands, on the same clock.
 */
export function blocks(jumped: number, left: number, kids: boolean, pro = false) {
  const off = jumped - left;
  return off > -byLevel(kids, pro, 0.5, 0.4, 0.3) && off < byLevel(kids, pro, 0.35, 0.22, 0.14);
}

/** How long one team-mate takes to get free, be free, and be covered again. The two of them take turns. */
export const cutting = (kids: boolean, pro = false) => byLevel(kids, pro, 3.6, 3, 2.7);
/** Seconds from the moment this team-mate is most free. Before it is negative. */
export function offOpen(t: number, side: Side, kids: boolean, pro = false) {
  const every = cutting(kids, pro), p = (((t / every - (side === 'left' ? 0.4 : 0.9)) % 1) + 1) % 1;
  return (p > 0.5 ? p - 1 : p) * every;
}
/** Whether a pass thrown now would hit a team-mate in stride. */
export const crisp = (off: number, kids: boolean, pro = false) => Math.abs(off) <= byLevel(kids, pro, 0.62, 0.48, 0.42);
/** From seeing green to an arm being out takes about this long, in seconds, however quick someone is. */
const REACTING = 0.28;
/**
 * Whether a pass goes to someone who is free. It is enough that they were as the arm set off, as nobody can take back an arm on its way.
 * @param t when the arm was seen out, and @param late how old the camera's picture was by then, in seconds.
 */
export const sharp = (t: number, to: Side, late: number, kids: boolean, pro = false) => [0, 0.5, 1].some((k) => crisp(offOpen(t - (Math.min(0.2, late) + REACTING) * k, to, kids, pro), kids, pro));

/** How far a step has to go, across the court, to be a fake, and how far back the other way to leave the defender behind. */
const FAKE = 0.7, CUT = 0.95;
/** The fake and the cut have to come within this long, in seconds, and the cut alone in this. There is this long between one juke and the next. */
const WHOLE = 1.6, QUICK = 0.55, AGAIN = 2.2;
/**
 * Tells when someone with the ball steps one way and then cuts back the other, and the defender went for it. They have
 * to have gone along with the first step: one who stayed where they were, or wasn't near, hasn't been beaten.
 */
export class Juke {
  private past: { t: number; x: number; def: number }[] = [];
  private t = 0;
  private rest = 0;
  /** How fast they are going across the court, to the right. */
  speed = 0;
  reset() { this.past = []; this.rest = this.speed = 0; }
  /** Call once a frame with where both of them are across the court. It returns the way they got past, just once. */
  read(x: number, def: number, dt: number, kids: boolean, pro = false): 1 | -1 | null {
    const { past } = this, last = past.at(-1); this.t += dt; this.rest -= dt;
    if (last) this.speed += ((x - last.x) / Math.max(dt, 1e-3) - this.speed) * (1 - Math.exp(-dt * 20));
    past.push({ t: this.t, x, def }); while (this.t - past[0].t > WHOLE) past.shift();
    if (this.rest > 0) return null;
    for (const cut of [1, -1] as const) {
      // The far end of the fake, at the last moment they were there, as people wait a little before they go.
      const end = Math.max(...past.map((p) => -cut * p.x)), at = past.reduce((n, p, i) => (-cut * p.x > end - 0.12 ? i : n), 0), far = past[at];
      if ((x - far.x) * cut < CUT || this.t - far.t > QUICK) continue;
      const from = past.slice(0, at + 1).reduce((a, b) => (b.x * cut > a.x * cut ? b : a)), after = past.slice(past.indexOf(from));
      if ((from.x - far.x) * cut < FAKE || Math.abs(from.x - from.def) > CLOSE * 1.5) continue;
      if (Math.max(...after.map((p) => (from.def - p.def) * cut)) < byLevel(kids, pro, 0.08, 0.2, 0.3)) continue;
      this.rest = AGAIN; return cut;
    }
    return null;
  }
}
/** How long a defender who fell for it is out of the way, in seconds. That is the time there is to drive in. */
export const beaten = (kids: boolean, pro = false) => byLevel(kids, pro, 2.8, 2.2, 1.8);

/**
 * What an arm shot out into the path of a pass does. It has to be out before the ball goes by, but nobody can
 * guess: going before it is thrown gives the game away.
 * @param at when the arm went out, in seconds after the ball was thrown, and @param fly how long the ball is in the air.
 */
export function pick(at: number, fly: number, kids: boolean): 'steal' | 'early' | 'late' {
  return at < (kids ? -0.15 : 0) ? 'early' : at <= fly * (kids ? 0.85 : 0.72) ? 'steal' : 'late';
}

/** Tells when an arm goes out to the side: to pass that way, or to pick a pass off. An arm that is already out has to come back first. */
export class Reach {
  private armed: Record<Side, boolean> = { left: false, right: false };
  reset() { this.armed = { left: false, right: false }; }
  read(hands: Record<Side, Pick<HandState, 'fromX' | 'fromY' | 'visible'>>, kids: boolean): Side | null {
    let went: Side | null = null;
    for (const side of ['left', 'right'] as const) {
      const h = hands[side]; if (!h.visible) continue;
      const out = side === 'left' ? -h.fromX : h.fromX, level = h.fromY > -0.72 && h.fromY < 0.75;
      if (out < 0.8) this.armed[side] = true;
      else if (this.armed[side] && level && out > (kids ? 0.98 : 1.08)) { this.armed[side] = false; went ??= side; }
    }
    return went;
  }
}

/** How far down a hand has to go to push the ball, in torso lengths. */
export const push = (kids: boolean) => (kids ? 0.1 : 0.13);
interface Palm { top: number; low: number; down: boolean; at: number; busy: number; unseen: number }
const palm = (): Palm => ({ top: -9, low: 9, down: false, at: 0, busy: 0, unseen: 9 });

/**
 * A ball being dribbled, tied to the hand that is doing it. While the ball is in the hand it goes where the hand
 * goes. A push sends it down, and it comes back up to meet the hand in time with how fast that person dribbles.
 * Every push is a bounce, and there is never a bounce without one.
 */
export class Dribble {
  hand: Side = 'right';
  /** Pushes so far. */
  count = 0;
  /** Where the ball is between leaving the hand, at 0, and being back in it, at 1. It is on the floor half-way. -1 is in the hand. */
  k = -1;
  /** How long the ball is out of the hand, in seconds. */
  air = 0.42;
  private palms: Record<Side, Palm> = { left: palm(), right: palm() };
  private since = 9;

  /** @param hand the one that has the ball. */
  start(hand: Side) { this.hand = hand; this.k = -1; this.since = 9; this.air = 0.42; this.palms = { left: palm(), right: palm() }; }
  /** The ball is out of the hand and near the floor, where someone else can get at it. */
  get loose() { return this.k > 0.2 && this.k < 0.8; }

  /** Call once a frame. It returns the hand that has just pushed the ball, if one has. */
  read(hands: Record<Side, Pick<HandState, 'fromY' | 'visible'>>, dt: number, kids: boolean): Side | null {
    const pushed: Side[] = [];
    for (const side of ['left', 'right'] as const) {
      const p = this.palms[side], h = hands[side];
      if (!h.visible) { p.unseen += dt; continue; }
      // A hand that was out of sight could have gone anywhere.
      if (p.unseen > 0.4) { p.down = false; p.top = p.at = h.fromY; p.busy = 0; }
      p.unseen = 0;
      // How much each hand has been going up and down lately, in torso lengths a second. The other one swings a little too.
      p.busy += (Math.abs(h.fromY - p.at) / Math.max(dt, 1e-3) - p.busy) * (1 - Math.exp(-dt * 5)); p.at = h.fromY;
      if (p.down) { p.low = Math.min(p.low, h.fromY); if (h.fromY - p.low > push(kids) * 0.6) { p.down = false; p.top = h.fromY; } continue; }
      // The high point sinks slowly, so an arm that is only being lowered never counts. Hands overhead are shooting.
      p.top = Math.max(h.fromY, p.top - dt * 0.35);
      if (p.top - h.fromY < push(kids) || h.fromY > 0.25) continue;
      p.down = true; p.low = h.fromY; pushed.push(side);
    }
    const { hand, palms } = this, off = other(hand);
    // The ball only changes hands for one that is really working, and not for an arm that swings in time with the other.
    const by = pushed.includes(hand) && palms[hand].busy >= palms[off].busy * 0.6 ? hand : pushed.includes(off) && palms[off].busy > palms[hand].busy * 1.15 ? off : null;
    this.since += dt;
    if (by && this.since > 0.14) { this.bounce(by); return by; }
    if (this.k >= 0) { this.k += dt / this.air; if (this.k >= 1) this.k = -1; }
    return null;
  }
  /** Sends the ball down from this hand. */
  bounce(by: Side) {
    // It is back in the hand for the last third of each go, ready to be pushed again.
    this.air = Math.min(0.62, Math.max(0.24, this.since > 1.3 ? 0.42 : this.since * 0.66)); this.since = 0; this.hand = by; this.k = 0; this.count++;
  }
  /** How high the ball is, from 0 on the floor to 1 in the hand. */
  get high() { return this.k < 0 ? 1 : Math.abs(1 - 2 * this.k) ** 1.4; }
}
