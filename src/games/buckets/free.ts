import type { HandState, Side } from '../../motion/types';
import { byLevel } from '../level';

/** Free throws as plain numbers, with no graphics, so tests can shoot too. Lengths are in the court's units. */

/** How many free throws make a round. */
export const SHOTS = 10;
/** How long the ring takes to close on the hoop. Letting go as it does is perfect timing. */
export const closing = (kids: boolean, pro = false) => byLevel(kids, pro, 2.4, 1.9, 1.3);
/** Seconds from the nearest time the ring closed. Letting go early is negative. */
export function offBeat(t: number, kids: boolean, pro = false) { const every = closing(kids, pro), p = t % every; return p > every / 2 || t < every ? p - every : p; }

/** How a shot was made, each from 0 to 1. */
export interface Form {
  /** The knees bent before the ball went up, which is where the power comes from. */ legs: number;
  /** The arms went up in one smooth push. */ push: number;
  /** Both hands were on the ball, close together. */ hands: number;
  /** The hand stayed up after the ball left it. */ finish: number;
}
/** The whole of someone's form, from 0 to 1. The legs and the finish count most, as any coach will say. */
export const whole = (f: Form) => f.legs * 0.3 + f.push * 0.2 + f.hands * 0.2 + f.finish * 0.3;
/** The one thing to work on, or nothing if it was all good. */
export function tip(f: Form) {
  const list = [['legs', 'Bend your knees first'], ['finish', 'Keep your hand up after'], ['hands', 'Both hands on the ball'], ['push', 'Push up in one go']] as const;
  const worst = list.reduce((a, b) => (f[b[0]] < f[a[0]] - 0.05 ? b : a));
  return f[worst[0]] < 0.65 ? worst[1] : '';
}

/** Which way a shot was off at the hoop: `x` to the right and `z` too long, both from the middle of it. */
export interface Miss { x: number; z: number }
/**
 * Where a shot comes down. Aim decides left and right. Timing decides short or long: let go early and it falls short.
 * Weak legs leave it short too. And with poor form the ball doesn't quite go where it was meant to.
 * @param off seconds from perfect timing, and @param aim how far to the right of the hoop it was pointed.
 * @param luck two random numbers from -1 to 1, for where poor form sends it.
 */
export function lands(off: number, aim: number, f: Form, luck: [number, number], kids: boolean, pro = false): Miss {
  // Nobody lets go on the very moment, so close enough is perfect.
  const slack = byLevel(kids, pro, 0.12, 0.07, 0.04), late = Math.sign(off) * Math.max(0, Math.abs(off) - slack), loose = (1 - whole(f)) * byLevel(kids, pro, 0.35, 0.85, 1.1);
  return { x: aim * byLevel(kids, pro, 0.6, 1, 1) + luck[0] * loose, z: Math.max(-2.4, Math.min(2.4, late * byLevel(kids, pro, 1.1, 2.4, 3.4))) - (1 - f.legs) * byLevel(kids, pro, 0.05, 0.22, 0.3) + luck[1] * loose * 0.7 };
}

export type Result = 'swish' | 'in' | 'rim' | 'miss';
/** What becomes of a ball that comes down this far from the middle of the hoop. */
export function ruling({ x, z }: Miss, kids: boolean, pro = false): Result {
  const d = Math.hypot(x, z);
  return d < byLevel(kids, pro, 0.34, 0.25, 0.2) ? 'swish' : d < byLevel(kids, pro, 0.75, 0.52, 0.42) ? 'in' : d < 1.25 ? 'rim' : 'miss';
}
/** Why it missed, in as few words as will do. */
export const why = ({ x, z }: Miss) => (Math.abs(x) > Math.abs(z) ? (x > 0 ? 'Too far right' : 'Too far left') : z > 0 ? 'Too long: let go sooner' : 'Too short: let go later');
/** A basket is worth one, and one that touches nothing is worth two. */
export const worth = (r: Result) => (r === 'swish' ? 2 : r === 'in' ? 1 : 0);

/** How far to one side a shot starts out pointed, so that every one of them has to be lined up. */
export const nudge = (rand: () => number, kids: boolean, pro = false) => (rand() < 0.5 ? -1 : 1) * (byLevel(kids, pro, 0.15, 0.55, 0.8) + rand() * byLevel(kids, pro, 0.35, 0.75, 0.9));

type Hands = Record<Side, Pick<HandState, 'fromX' | 'fromY' | 'raised' | 'visible'>>;
/** Below this a hand is holding the ball ready, in torso lengths above the shoulders, and at this speed, in torso lengths a second, it is on its way up. */
const READY = 0.4, RISING = 0.5;
/** A bend of the knees counts for this long, in seconds, and this much of one is a good one. */
const SPRING = 1.3, BEND = 0.2;
/** A smooth push takes no longer than this, in seconds, and this long after it the hand should still be up. */
const SMOOTH = 0.45, HOLD = 0.4;

/**
 * Watches somebody shoot. The ball goes the moment a hand gets above their head, after it was down at their chest or
 * face. What their knees and arms did on the way there is known by then, and whether the hand stayed up soon after.
 */
export class Shooter {
  private clock = 0;
  private bends: { t: number; deep: number }[] = [];
  /** When the hands were last still, down where a shot starts from, where they were a moment ago, and how long they have been there. */
  private low = -9;
  private was = -9;
  private set = 0;
  private left = -9;
  private hand: Side = 'right';
  private up = 0;
  /** How it went, filled in as it happens. */
  form: Form = { legs: 0, push: 0, hands: 0, finish: 0 };
  /** Forgets the last shot. The hands have to come down again before the next. */
  reset() { this.low = -9; this.set = 0; this.left = -9; this.form = { legs: 0, push: 0, hands: 0, finish: 0 }; }
  /** How far the knees are bent now or were just now, from 0 to 1. */
  get loaded() { return Math.min(1, Math.max(0, ...this.bends.map((b) => b.deep)) / BEND); }

  /** Call once a frame while they have the ball. @param crouch how far down they are. @returns whether they have just let go. */
  read(hands: Hands, crouch: number, dt: number, kids: boolean): boolean {
    this.clock += dt; this.bends.push({ t: this.clock, deep: crouch }); while (this.clock - this.bends[0].t > SPRING) this.bends.shift();
    const seen = (['left', 'right'] as const).filter((s) => hands[s].visible), high = seen.length ? Math.max(...seen.map((s) => hands[s].fromY)) : -9;
    if (seen.length && !seen.some((s) => hands[s].raised) && high < READY) { this.set += dt; if ((high - this.was) / Math.max(dt, 1e-3) < RISING) this.low = this.clock; }
    this.was = high;
    const shot = seen.find((s) => hands[s].raised);
    if (!shot || this.set < 0.15) return false;
    const { left, right } = hands, both = left.visible && right.visible, apart = both ? Math.hypot(left.fromX - right.fromX, (left.fromY - right.fromY) * 0.7) : 0.8;
    this.hand = shot; this.left = this.clock; this.up = 0; this.set = 0;
    // One hand is enough for a child.
    this.form = { legs: this.loaded, push: 1 - Math.min(1, Math.max(0, this.clock - this.low - SMOOTH) / 0.6), hands: kids ? Math.max(0.7, 1.6 - apart) : Math.max(0, Math.min(1, 1.75 - apart * 1.1)), finish: 0 };
    this.form.hands = Math.min(1, this.form.hands);
    return true;
  }
  /** Call once a frame after they let go. @returns true once it is known how they finished. */
  after(hands: Hands, dt: number): boolean {
    this.clock += dt; const h = hands[this.hand], gone = this.clock - this.left;
    // A hand that can't be seen is most likely still up, over the top of the picture.
    if (gone <= HOLD) { if (!h.visible || h.raised || h.fromY > 0.45) this.up += dt; this.form.finish = Math.min(1, (this.up / Math.max(gone, dt)) * 1.05); return false; }
    return true;
  }
}
