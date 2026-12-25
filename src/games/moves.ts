import type { HandState } from '../motion/types';

/**
 * Reads a hand being pushed down and brought back up: a dribble, or the dip of a paddle.
 * It compares the hand with its own recent high point, measured from the shoulders, so it works
 * the same wherever the hand is held, and jumping or crouching doesn't set it off.
 */
export class Pump {
  private top = -9;
  private low = 9;
  private up = true;
  private unseen = 9;

  /**
   * @param need how far down counts, in torso lengths.
   * @returns true for the one frame when a push has gone far enough.
   */
  read(hand: Pick<HandState, 'fromY' | 'visible'>, dt: number, need: number): boolean {
    if (!hand.visible) { this.unseen += dt; return false; }
    const y = hand.fromY;
    // A hand that was out of sight could have gone anywhere.
    if (this.unseen > 0.4) { this.up = true; this.top = y; }
    this.unseen = 0;
    if (!this.up) {
      this.low = Math.min(this.low, y);
      if (y - this.low > need * 0.55) { this.up = true; this.top = y; }
      return false;
    }
    // The high point sinks slowly, so an arm that is just being lowered never counts.
    this.top = Math.max(y, this.top - dt * 0.3);
    if (this.top - y < need) return false;
    this.up = false; this.low = y;
    return true;
  }
}

/** How far a hand must be pushed down to count, in torso lengths. */
export const pumpDepth = (kids: boolean) => (kids ? 0.17 : 0.24);
