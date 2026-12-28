import { clamp } from '../../motion/skeleton';
import type { Side } from '../../motion/types';
import { Groove } from '../aim';
import { Strokes, type StrokeHand } from '../stroke';

/** A disc is ready to throw once the hand is up from their side by this much, from the shoulders in torso lengths, and has all but stopped for a moment. */
const UP = -0.84, HELD = 0.1;
/** No slower than this is a throw. Once their arm is known, a throw is at least this share of their usual one. */
const LEAST = 3.6, SHARE = 0.45;
/** A guess at anyone's throw, until they have made one. */
const USUAL = 9;

export type Grip = 'backhand' | 'forehand';
export interface Fling { hand: Side; grip: Grip; /** How hard it was beside this person's usual throw, where 1 is the same. */ hard: number; /** Seconds since the hand was at its quickest. */ ago: number }

/**
 * Reads a disc being thrown, with one camera in front. The hand comes up and back first, and which side of the body
 * it goes back to is how the disc is held: across the body for a backhand, and out to the side for a forehand.
 * How fast an arm looks depends on how they stand, so it is measured against their own throws.
 */
export class Flinger {
  state: 'down' | 'back' = 'down';
  hand: Side = 'right';
  grip: Grip = 'backhand';
  private strokes = new Strokes(LEAST, 0.6);
  private pace = { backhand: new Groove(USUAL, 12), forehand: new Groove(USUAL, 12) };
  private lowered = 0;

  reset() { this.state = 'down'; this.lowered = 0; this.strokes.reset(); }

  /** Call once a frame. It returns the throw just after the hand was at its quickest. */
  update(hands: Record<Side, StrokeHand>, dt: number): Fling | null {
    const s = this.strokes.update(hands, dt);
    if (this.state === 'back') {
      const h = this.strokes.hand(this.hand);
      // A hand that is only being let down is not a throw, however quick.
      if (s && s.hand === this.hand && s.from.y > UP && s.way.y > -0.8) return this.thrown(s.speed, s.ago);
      this.lowered = h.seen && h.y < UP - 0.06 && h.speed < 2 ? this.lowered + dt : 0;
      if (this.lowered > 0.25) this.reset();
      else if (h.still > HELD) this.hold(this.hand);
      return null;
    }
    for (const side of ['right', 'left'] as const) { const h = this.strokes.hand(side); if (h.seen && h.y > UP && h.still > HELD) { this.state = 'back'; this.hand = side; this.hold(side); break; } }
    return null;
  }
  private hold(side: Side) {
    const { x } = this.strokes.hand(side), out = side === 'right' ? x : -x;
    // Straight in front says neither, so it stays as it was.
    if (out < 0.05) this.grip = 'backhand'; else if (out > 0.3) this.grip = 'forehand';
  }
  private thrown(speed: number, ago: number): Fling {
    const pace = this.pace[this.grip], known = pace.tries > 0, hard = known ? clamp(speed / pace.middle, 0.4, 1.7) : 1;
    // The first one says the most, whatever the guess was.
    if (known) pace.learn(speed); else { pace.middle = speed; pace.tries = 1; }
    this.strokes.least = Math.max(LEAST, Math.min(this.pace.backhand.tries ? this.pace.backhand.middle : 99, this.pace.forehand.tries ? this.pace.forehand.middle : 99, USUAL) * SHARE);
    const { hand, grip } = this; this.reset();
    return { hand, grip, hard, ago };
  }
}
