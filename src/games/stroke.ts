import type { HandState, Side } from '../motion/types';

export type StrokeHand = Pick<HandState, 'fromX' | 'fromY' | 'speed' | 'visible' | 'room'>;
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
/** Going towards or away from the screen at this rate, in torso lengths a second, is on purpose. */
const ONWARD = 2;
/** The hand is at its quickest across the picture and towards the screen within this long of each other, in seconds. */
const NEAR = 0.16;
/** Cameras are slower than screens, so a hand still speeding up may not have been measured again for this long. */
const FRAME = 0.04;

interface One { x: number; y: number; vx: number; vy: number; speed: number; on: boolean; from: { x: number; y: number }; peak: number; way: { x: number; y: number }; far: number; age: number; /** How fast it went towards the screen, at most, and how long ago. */ push: number; pushed: number; /** That rate when it was quickest across the picture. */ onward: number | null; done: boolean; seen: boolean; still: number }
const fresh = (): One => ({ x: 0, y: 0, vx: 0, vy: 0, speed: 0, on: false, from: { x: 0, y: 0 }, peak: 0, way: { x: 0, y: 0 }, far: 0, age: 0, push: 0, pushed: 0, onward: null, done: false, seen: false, still: 0 });

/**
 * Finds an arm's strokes with one camera in front, for a racket or a disc. It goes by nothing but how fast the hand
 * crosses the picture, which holds up however far the person has turned. A stroke is told just after its quickest
 * moment, and only once.
 *
 * One camera can't tell an arm being taken back from one coming through. When a second one measures the hand it says
 * which it is, and when the arm really came forward. Where the hand is stays with the camera in front.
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
      if (!at.visible) { h.seen = false; h.still = 0; h.age += dt; h.pushed += dt; }
      else {
        if (!h.seen) { h.x = at.fromX; h.y = at.fromY; h.vx = h.vy = 0; h.seen = true; }
        const k = 1 - Math.exp(-dt * 45);
        h.vx += ((at.fromX - h.x) / step - h.vx) * k; h.vy += ((at.fromY - h.y) / step - h.vy) * k; h.x = at.fromX; h.y = at.fromY; h.speed = Math.max(Math.hypot(h.vx, h.vy), at.speed); h.age += dt; h.pushed += dt; h.still = h.speed < RESTING ? h.still + dt : 0;
        if (!h.on && h.speed > RESTING) Object.assign(h, { on: true, done: false, peak: 0, far: 0, push: 0, pushed: 0, onward: null, from: { x: h.x - h.vx * dt, y: h.y - h.vy * dt } });
        if (h.on) h.far += h.speed * dt;
        if (h.on && h.speed > h.peak) { h.peak = h.speed; h.way = { x: h.vx / h.speed, y: h.vy / h.speed }; h.age = 0; h.onward = at.room?.vz ?? null; }
        if (h.on && at.room && at.room.vz > h.push) { h.push = at.room.vz; h.pushed = 0; }
      }
      const over = h.speed < h.peak * PAST || (!h.seen && h.age > 0.06);
      // Taking the arm back is quick too, and the stroke is still to come. Start again from here.
      if (h.on && !h.done && over && h.onward !== null && h.onward < -Math.max(ONWARD, h.peak * 0.5, h.push)) { h.on = false; h.done = true; continue; }
      // It is past its quickest across the picture and still speeding up towards the screen, so wait and see.
      if (h.on && !h.done && over && h.push > ONWARD && h.pushed < FRAME && h.age < NEAR) continue;
      if (h.on && !h.done && over && h.peak >= this.least && h.far >= this.far) {
        h.done = true; if (this.rest <= 0 && (!best || h.peak > best.speed)) best = { hand: side, speed: h.peak, ago: h.push > ONWARD && Math.abs(h.pushed - h.age) < NEAR ? h.pushed : h.age, from: h.from, way: h.way };
      }
      if (h.on && (h.speed < RESTING || h.age > 0.5)) h.on = false;
    }
    if (best) this.rest = APART;
    return best;
  }
}
