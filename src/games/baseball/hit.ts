/** What happens to a ball that's hit, as plain numbers with no graphics, so tests can bat too. */
import { weight, type MotionConfidence } from '../../motion/confidence';
import { nearest as closest, TIP, type Part } from './bat';
import type { Kind } from './pitch';

/** The strike zone's middle and half sizes at the plate, and how far away the mound is. */
export const ZONE = { y: 2.05, halfW: 0.9, halfH: 0.95, mound: 16 };
/** How far the wall is down the lines and in dead center: 370 feet, and 400. */
export const FENCE = 62, CENTER = 67;
/** How far away the wall is in one direction, in degrees off straight away. It bulges out smoothly towards center. */
export const wallAt = (spray: number) => FENCE + (CENTER - FENCE) * Math.cos((Math.min(45, Math.abs(spray)) * Math.PI) / 90) ** 2;
/** The ball comes off the bat hard and comes down quickly, as a real one does. It leaves from this high. */
export const GRAVITY = 20, OFF = 1.6;
/** How many feet a unit of the field is, and the furthest that anybody can hit a ball, in feet. */
export const FEET = 6, LONGEST = 550;

/** Hands level with the belt, in torso lengths below the shoulders, and how much higher or lower the edges of the strike zone are. */
const BELT = -0.55, REACH = 0.42;
/**
 * How high a bat passes over the plate, from how high the hands were in the swing. A real strike zone runs from
 * the chest to the knees, which hands only go about halfway to, so the toy's bat moves up and down more than they do.
 */
export const batHeight = (hands: number) => ZONE.y + clamp((hands - BELT) / REACH, -1.6, 1.6) * ZONE.halfH;

/** Which of two swings at one pitch was meant. A bat is held in both hands, so a stray move of one hand doesn't beat a swing of both. Otherwise it is the better timed one. */
export const better = (a: { off: number; both: boolean }, than: { off: number; both: boolean }) => (a.both === than.both ? Math.abs(a.off) <= Math.abs(than.off) : a.both);

export interface Contact {
  /** Seconds from perfect. Early is negative. */
  off: number;
  /** How far above the ball's middle the bat passed, in world units. */
  high: number;
  /** Degrees the bat was climbing, and how fast it moved in torso lengths a second. */
  climb: number; speed: number;
  /** Which way the bat went: -1 left, 1 right. */
  to: number;
  kids: boolean;
  /** How far out from the bat's sweet spot the ball crossed, in world units. Missing when nothing measured it. */
  along?: number;
  /** How far to believe the measurements. What the cameras weren't sure of is forgiven more. */
  sure?: MotionConfidence;
  /** What was thrown, how fast, and how high it crossed the plate. */
  pitch?: { kind: Kind; mph: number; y: number };
}
export interface Hit { /** 0 is a nick, 1 is perfect. */ clean: number; /** Which part of the bat it came off. A tip only just touched it. */ part: Part | 'tip'; /** Degrees off straight away: right is positive. */ spray: number; launch: number; pace: number }

/**
 * What each pitch does to the ball off the bat, in degrees up. A sinker gets beaten into the ground and a curve is
 * easy to roll over, but a fastball's backspin carries, and one that floats in is easy to get under.
 */
const LIFTS: Record<Kind, number> = { Fastball: 2, Curveball: -4, Slider: -2, Changeup: -3, Sinker: -9, Eephus: 5 };
/** How far a ball hit this hard and this steeply goes before it lands, with nothing in the way. */
export function carry(h: Pick<Hit, 'pace' | 'launch'>) {
  const up = (h.launch * Math.PI) / 180, rise = h.pace * Math.sin(up);
  return (h.pace * Math.cos(up) * (rise + Math.sqrt(rise * rise + 2 * GRAVITY * OFF))) / GRAVITY;
}
/** Up to here a ball goes as far as it was hit. Past it, each bit further is harder won, and nothing gets past the longest. */
const EASY = 70, MOST = LONGEST / FEET - 0.3;
/** How hard a ball really comes off the bat, so that it never goes past the longest. */
export function capped(pace: number, launch: number) {
  const far = carry({ pace, launch });
  if (far <= EASY) return pace;
  const want = EASY + (MOST - EASY) * (1 - Math.exp((EASY - far) / (MOST - EASY)));
  let low = 0, high = pace;
  for (let i = 0; i < 30; i++) { const mid = (low + high) / 2; if (carry({ pace: mid, launch }) < want) low = mid; else high = mid; }
  return (low + high) / 2;
}

/** Works out the hit from how the bat met the ball. Null is a swing and a miss. */
export function meet(c: Contact): Hit | null {
  const window = c.kids ? 0.27 : 0.17, height = c.kids ? 1.7 : 1.05;
  const met = closest(c.along ?? 0, c.high), vague = (n: number | undefined) => 1 - weight(n);
  const late = Math.max(0, Math.abs(c.off) - 0.025 - 0.05 * vague(c.sure?.timing)) / window, tall = Math.max(0, met.gap - 0.2 - 0.25 * vague(c.sure?.position)) / height;
  if (late >= 1 || tall >= 1) return null;
  const clean = (1 - late ** 1.5) * (1 - tall ** 1.5 * 0.7) * met.solid;
  // Only just touching it sends it straight back, foul.
  if (tall > TIPPED && !c.kids) return { clean, part: 'tip', spray: c.off * c.to > 0 ? -70 : 70, launch: c.high > 0 ? -10 : 60, pace: 16 };
  const { pitch } = c;
  // Under the ball sends it up. Over the top sends it into the ground. A high pitch is easier to lift than a low one.
  const launch = clamp(17 + c.climb * 0.6 - c.high * 26 + (pitch ? LIFTS[pitch.kind] + (pitch.y - ZONE.y) * 5 : 0), -25, 72);
  // Harder always goes further, though less and less so for the hardest swings. A fast pitch comes off faster, and off a
  // slow one the batter has to do all the work.
  // Straight up is wasted.
  const steep = 1 - Math.max(0, launch - 38) * 0.012;
  const pace = steep * (17 + 2.7 * Math.min(10, c.speed) + 0.5 * clamp(c.speed - 10, 0, 10) + (c.kids ? 6 : 0) + (pitch ? clamp((pitch.mph - 72) * 0.05, -1.6, 1.6) : 0)) * (0.37 + 0.63 * clean);
  return {
    clean, part: met.part,
    // Early gets around on the ball and pulls it the way the bat was going. Late pushes it the other way.
    spray: clamp((c.off / window) * -c.to * 58, -75, 75),
    launch, pace: capped(pace, launch),
  };
}

/** Beyond this share of the way to a miss, the bat only clips the ball. */
const TIPPED = 0.85;
/** What went wrong with a swing that missed, in the batter's own terms. */
export function fault(c: Contact) {
  if (Math.abs(c.off) > 0.13) return c.off < 0 ? 'Too early' : 'Too late';
  if ((c.along ?? 0) > TIP && ((c.along ?? 0) - TIP) * 2 > Math.abs(c.high)) return 'Out of reach';
  return c.high > 0 ? 'Swung over it' : 'Swung under it';
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
