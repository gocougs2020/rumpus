import type { HandState, Side } from '../motion/types';

export type StrokeHand = Pick<HandState, 'fromX' | 'fromY' | 'speed' | 'visible'>;
export interface Stroke {
  hand: Side;
  /** How fast the hand went across the picture at its quickest, in torso lengths a second. */
  speed: number;
  /** How long ago that was, in seconds. */
  ago: number;
  /** Where the hand was when it set off, from the middle of the shoulders in torso lengths. */
  from: { x: number; y: number };
  /** Which way it was going at its quickest: x is to the right and y is up. */
  way: { x: number; y: number };
}
/** Slower than this is not going anywhere, and a stroke this far past its quickest is over the ball. */
const RESTING = 2, PAST = 0.8;
/** One stroke can look like two when the arm swings towards the camera half-way. Nobody makes two this close together. */
const APART = 0.4;

interface One { x: number; y: number; vx: number; vy: number; speed: number; on: boolean; from: { x: number; y: number }; peak: number; way: { x: number; y: number }; far: number; age: number; done: boolean; seen: boolean; still: number }
const fresh = (): One => ({ x: 0, y: 0, vx: 0, vy: 0, speed: 0, on: false, from: { x: 0, y: 0 }, peak: 0, way: { x: 0, y: 0 }, far: 0, age: 0, done: false, seen: false, still: 0 });

/**
 * Finds an arm's strokes with one camera in front, for a racket or a disc. It goes by nothing but how fast the hand
 * crosses the picture, which holds up however far the person has turned. A stroke is told just after its quickest
 * moment, and only once.
 */
export class Strokes {
  private hands: Record<Side, One> = { left: fresh(), right: fresh() };
  private rest = 0;
  /** @param least how fast a stroke has to be, and @param far how far the hand has to have gone, in torso lengths. */
  constructor(public least = 5, private far = 0.7) {}

  /** Waits for hands to come to rest again. */
  reset() { this.hands = { left: fresh(), right: fresh() }; this.rest = 0; }
  /** Where a hand is, how fast it is going, and how long it has been nearly still. */
  hand(side: Side): Readonly<Pick<One, 'x' | 'y' | 'speed' | 'still' | 'seen'>> { return this.hands[side]; }

  /** Call once a frame. */
  update(now: Record<Side, StrokeHand>, dt: number): Stroke | null {
    this.rest -= dt; let best: Stroke | null = null;
    for (const side of ['left', 'right'] as const) {
      const h = this.hands[side], at = now[side], step = Math.max(dt, 1e-3);
      if (!at.visible) { h.seen = false; h.still = 0; h.age += dt; }
      else {
        if (!h.seen) { h.x = at.fromX; h.y = at.fromY; h.vx = h.vy = 0; h.seen = true; }
        const k = 1 - Math.exp(-dt * 45);
        h.vx += ((at.fromX - h.x) / step - h.vx) * k; h.vy += ((at.fromY - h.y) / step - h.vy) * k; h.x = at.fromX; h.y = at.fromY; h.speed = Math.max(Math.hypot(h.vx, h.vy), at.speed); h.age += dt; h.still = h.speed < RESTING ? h.still + dt : 0;
        if (!h.on && h.speed > RESTING) Object.assign(h, { on: true, done: false, peak: 0, far: 0, from: { x: h.x - h.vx * dt, y: h.y - h.vy * dt } });
        if (h.on) h.far += h.speed * dt;
        if (h.on && h.speed > h.peak) { h.peak = h.speed; h.way = { x: h.vx / h.speed, y: h.vy / h.speed }; h.age = 0; }
      }
      const over = h.speed < h.peak * PAST || (!h.seen && h.age > 0.06);
      if (h.on && !h.done && over && h.peak >= this.least && h.far >= this.far) {
        h.done = true; if (this.rest <= 0 && (!best || h.peak > best.speed)) best = { hand: side, speed: h.peak, ago: h.age, from: h.from, way: h.way };
      }
      if (h.on && (h.speed < RESTING || h.age > 0.5)) h.on = false;
    }
    if (best) this.rest = APART;
    return best;
  }
}
