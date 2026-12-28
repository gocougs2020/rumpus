import type { Room } from './tracker';

/** How far to the side counts as having stepped there, in picture heights, and how long to stand still at the edge. */
const LEAST = 0.09, STAY = 0.8, WOBBLE = 0.025;
export type RoomStep = 'middle' | 'left' | 'right';

/**
 * Measures how much room a player has: stand in the middle, step left as far as is comfortable, then right.
 * Both ways are kept apart, since the sofa is usually on one side.
 */
export class RoomFinder {
  step: RoomStep | null = 'middle';
  private held = 0;
  private from = 0;
  private found: Room = { left: 0, right: 0 };
  get progress() { return Math.min(1, this.held / STAY); }
  get room(): Room | null { return this.step ? null : this.found; }

  /** @param aside where they stand from the middle, in picture heights, or null while nobody is seen. Returns true when a step is done. */
  update(aside: number | null, dt: number) {
    if (!this.step) return false;
    const there = aside !== null && (this.step === 'middle' ? Math.abs(aside) < 0.05 : this.step === 'left' ? aside < -LEAST : aside > LEAST);
    // Still going further, or on the way back: wait for them to settle.
    if (!there || Math.abs(aside! - this.from) > WOBBLE) { this.held = 0; this.from = aside ?? 0; return false; }
    this.held += dt;
    if (this.held < STAY) return false;
    if (this.step !== 'middle') this.found[this.step] = Math.abs(aside!);
    this.step = this.step === 'middle' ? 'left' : this.step === 'left' ? 'right' : null;
    this.held = 0;
    return true;
  }
}
