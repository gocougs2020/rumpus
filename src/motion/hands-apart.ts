import type { Point } from './calibration';
import type { Depth } from './two-views';
import { LM, type Side } from './types';

/** Where a hand is in the room, from the middle of the shoulders in torso lengths: x right, y up, z towards the screen. `vz` is how fast it goes towards the screen, per second. */
export interface RoomHand extends Point { vz: number }

/** Longer than this between two readings and the first says nothing about how fast the second one goes, in seconds. */
const GAP = 0.2;

/**
 * The hands alone, as both cameras together place them, for a game that plays from the main camera and wants one
 * measurement from the second. Nothing here moves the body, the aim or the toy, so when the second camera loses
 * sight of a hand the game only goes without that measurement for a moment.
 */
export class RoomHands {
  private hands: Record<Side, (RoomHand & { t: number }) | null> = { left: null, right: null };

  /** @param depth null when the second camera had nothing to add to this reading. */
  see(skeleton: ReadonlyMap<number, Point>, depth: Depth | null, t: number): Record<Side, RoomHand | null> | null {
    for (const side of ['left', 'right'] as const) {
      const p = skeleton.get(side === 'left' ? LM.lWrist : LM.rWrist), was = this.hands[side];
      // A hand that camera can't see was only worked out from the rest, which is no measurement.
      if (!depth || !p || depth.guessed?.[side] || depth.high[side] === null) { this.hands[side] = null; continue; }
      const dt = was ? t - was.t : 99;
      if (!was || dt <= 0 || dt > GAP) { this.hands[side] = { ...p, vz: 0, t }; continue; }
      const k = 1 - Math.exp(-dt * 26), to = (a: number, b: number) => a + (b - a) * k, z = to(was.z, p.z);
      this.hands[side] = { x: to(was.x, p.x), y: to(was.y, p.y), z, vz: (z - was.z) / dt, t };
    }
    const { left, right } = this.hands;
    return left || right ? { left, right } : null;
  }
  reset() { this.hands = { left: null, right: null }; }
}
