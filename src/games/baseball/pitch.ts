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
  /** How fast it usually is, so that a slower one can be told from a slow arm. */
  speed: Groove;
}
export const pitchingArm = (side: Side): PitchingArm => ({
  line: new Groove(side === 'right' ? -12 : 12, 40), rise: new Groove(0.1, 0.8),
  // A measured arm needs hardly any allowance to the side. How high people let go varies more.
  yaw: new Groove(0, 5), up: new Groove(-4, 14), curl: new Groove(0, 0.8), speed: new Groove(10, 7),
});

/** Where a pitch crosses, as the pitcher sees it: 1 is the edge of the strike zone to their right, or the top of it. */
export interface Placed { x: number; y: number; curve: number; kind: Kind }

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
  const kind = whichPitch(e, arm, curve); arm.speed.learn(e.forward ?? e.speed);
  if (e.release) {
    const { yaw, up } = e.release, edge = kids ? 16 : 10, tall = kids ? 18 : 12;
    // Everyone's arm lets go at its own height, so the first pitch only half counts and teaches it.
    const own = arm.up.tries ? 1 : 0.5;
    const placed = { x: arm.yaw.correct(yaw) / edge, y: mix(want.y, arm.up.correct(up) / tall, own), curve, kind };
    arm.yaw.learn(yaw, want.x * edge); arm.up.learn(up, want.y * tall);
    return placed;
  }
  const edge = kids ? 16 : 9, tall = kids ? 0.75 : 0.45, own = arm.line.tries < 2 ? 0.35 : kids ? 0.6 : 0.9;
  const placed = { x: mix(want.x, arm.line.correct(e.angle) / edge, own), y: mix(want.y, arm.rise.correct(e.y) / tall, own * 0.7), curve, kind };
  arm.line.learn(e.angle, want.x * edge); arm.rise.learn(e.y, want.y * tall);
  return placed;
}

export type Kind = 'Fastball' | 'Curveball' | 'Slider' | 'Changeup' | 'Sinker' | 'Eephus';
/** How each pitch spins, over the top (which makes it dive) or backwards (which holds it up), and how much longer than a fastball it takes. */
export const KINDS: Record<Kind, { top: number; slow: number }> = {
  Fastball: { top: 0, slow: 0 }, Curveball: { top: 0.35, slow: 0.16 }, Slider: { top: 0.1, slow: 0.06 },
  Changeup: { top: 0.3, slow: 0.27 }, Sinker: { top: 0.7, slow: 0.03 }, Eephus: { top: 2.6, slow: 0.4 },
};

/**
 * Names a pitch from the way the arm threw it. No camera can see how a hand turns the ball, so this goes by
 * what it can see: how the arm's path curled, how fast it was next to this arm's others, and how high it let go.
 */
function whichPitch(e: Swing, arm: PitchingArm, curve: number): Kind {
  const share = (e.forward ?? e.speed) / Math.max(2, arm.speed.middle), known = arm.speed.tries >= 2, lift = e.release && arm.up.tries ? arm.up.correct(e.release.up) : 0;
  if (known && share < 0.75 && lift > 12) return 'Eephus';
  if (Math.abs(curve) > 0.6 || (Math.abs(curve) > 0.25 && known && share < 0.95)) return 'Curveball';
  if (Math.abs(curve) > 0.25) return 'Slider';
  if (known && share < 0.78) return 'Changeup';
  return lift < -8 && share > 0.9 ? 'Sinker' : 'Fastball';
}

/** What it takes to draw a pitch: where it crosses, how long that takes, and how it spins. `curve` is sidespin. */
export interface Thrown { x: number; y: number; time: number; curve: number; name: Kind; from: { x: number; y: number; z: number } }
/**
 * Where a pitch is, `k` of the way to the plate. A spinning ball is pushed steadily to one side all the way, by the
 * air it drags round with it, so its path bows most in the middle and a slower pitch has longer to break. It always
 * crosses where it was going to: the spin changes how it gets there, so the ring never lies.
 */
export function ballAt(p: Thrown, k: number) {
  const bow = k * (1 - k), longer = clamp(p.time ** 2, 0.75, 1.3), { top } = KINDS[p.name];
  return {
    x: mix(p.from.x, p.x, k) - p.curve * 3.6 * longer * bow,
    y: mix(p.from.y, p.y, k) + bow * (clamp((p.time - 0.7) * 1.9, 0.25, 1.4) + Math.abs(p.curve) * 0.9 + top * 2 * longer),
    z: mix(p.from.z, 0, k),
  };
}

/** How fast a pitch goes for a hand moving at `speed` torso lengths a second. Harder is always faster, however hard. */
export function pace(speed: number, kids: boolean) {
  const v = clamp(speed, 2, 22), mph = 35 + (90 * v) / (v + 8);
  return { mph: Math.round(mph), time: (kids ? 1.47 : 1.12) - (mph - 65) * 0.0118 };
}

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
