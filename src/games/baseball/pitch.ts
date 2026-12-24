/** Where a person's pitch goes and how fast, as plain numbers with no graphics, so tests can pitch too. */
import type { Swing } from '../../motion/swing';
import type { Side } from '../../motion/types';
import { beyond, Groove } from '../aim';

/** One pitching arm, and what is usual for it. */
export interface PitchingArm {
  /** With one camera: the line it comes down, and how high the hand is, in the picture. */
  line: Groove; rise: Groove;
  /** With two: degrees to the right of the plate, and above level, as it lets go. */
  yaw: Groove; up: Groove;
  curl: Groove;
}
export const pitchingArm = (side: Side): PitchingArm => ({
  line: new Groove(side === 'right' ? -12 : 12, 40), rise: new Groove(0.1, 0.8),
  // A measured arm needs hardly any allowance to the side. How high people let go varies more.
  yaw: new Groove(0, 5), up: new Groove(-4, 14), curl: new Groove(0, 0.8),
});

/** Where a pitch crosses, as the pitcher sees it: 1 is the edge of the strike zone to their right, or the top of it. */
export interface Placed { x: number; y: number; curve: number }

/**
 * Turns the way an arm threw into where the ball crosses the plate.
 *
 * With two cameras that is the arm's own direction: left of straight goes left, and higher goes higher.
 * One camera can only compare a throw with the ones before it, so until it knows the arm it
 * mostly trusts that they meant to hit the mitt.
 * @param want where the mitt is, on the same scale.
 */
export function placePitch(e: Swing, arm: PitchingArm, want: { x: number; y: number }, kids: boolean): Placed {
  const curve = clamp(beyond(arm.curl.correct(e.bend), 0.2) * 1.6, -1, 1);
  arm.curl.learn(e.bend);
  if (e.release) {
    const { yaw, up } = e.release, edge = kids ? 16 : 10, tall = kids ? 18 : 12;
    // Everyone's arm lets go at its own height, so the first pitch only half counts and teaches it.
    const own = arm.up.tries ? 1 : 0.5;
    const placed = { x: arm.yaw.correct(yaw) / edge, y: mix(want.y, arm.up.correct(up) / tall, own), curve };
    arm.yaw.learn(yaw, want.x * edge); arm.up.learn(up, want.y * tall);
    return placed;
  }
  const edge = kids ? 16 : 9, tall = kids ? 0.75 : 0.45, own = arm.line.tries < 2 ? 0.35 : kids ? 0.6 : 0.9;
  const placed = { x: mix(want.x, arm.line.correct(e.angle) / edge, own), y: mix(want.y, arm.rise.correct(e.y) / tall, own * 0.7), curve };
  arm.line.learn(e.angle, want.x * edge); arm.rise.learn(e.y, want.y * tall);
  return placed;
}

/** How fast a pitch goes for a hand moving at `speed` torso lengths a second. Harder is always faster, however hard. */
export function pace(speed: number, kids: boolean) {
  const v = clamp(speed, 2, 22), mph = 35 + (90 * v) / (v + 8);
  return { mph: Math.round(mph), time: (kids ? 1.47 : 1.12) - (mph - 65) * 0.0118 };
}

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
