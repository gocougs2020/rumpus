/** What happens to a ball that's hit, as plain numbers with no graphics, so tests can bat too. */
import { weight, type MotionConfidence } from '../../motion/confidence';
import { nearest as closest, TIP, type Part } from './bat';

/** The strike zone's middle and half sizes at the plate, and how far away the mound is. */
export const ZONE = { y: 2.05, halfW: 0.9, halfH: 0.95, mound: 16 };
export const FENCE = 62;
/** The ball comes off the bat hard and comes down quickly, as a real one does. */
const GRAVITY = 20;
/** Where the fielders stand: x to the right of the batter's view, z out into the field. */
export const FIELDERS: readonly (readonly [number, number])[] = [[17, 21], [7.5, 27], [-7.5, 27], [-17, 21], [-25, 43], [0, 49], [25, 43]];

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
}
export interface Hit { /** 0 is a nick, 1 is perfect. */ clean: number; /** Which part of the bat it came off. A tip only just touched it. */ part: Part | 'tip'; /** Degrees off straight away: right is positive. */ spray: number; launch: number; pace: number }

/** Works out the hit from how the bat met the ball. Null is a swing and a miss. */
export function meet(c: Contact): Hit | null {
  const window = c.kids ? 0.27 : 0.17, height = c.kids ? 1.7 : 1.05;
  const met = closest(c.along ?? 0, c.high), vague = (n: number | undefined) => 1 - weight(n);
  const late = Math.max(0, Math.abs(c.off) - 0.025 - 0.05 * vague(c.sure?.timing)) / window, tall = Math.max(0, met.gap - 0.2 - 0.25 * vague(c.sure?.position)) / height;
  if (late >= 1 || tall >= 1) return null;
  const clean = (1 - late ** 1.5) * (1 - tall ** 1.5 * 0.7) * met.solid;
  // Only just touching it sends it straight back, foul.
  if (tall > TIPPED && !c.kids) return { clean, part: 'tip', spray: c.off * c.to > 0 ? -70 : 70, launch: c.high > 0 ? -10 : 60, pace: 16 };
  return {
    clean, part: met.part,
    // Early gets around on the ball and pulls it the way the bat was going. Late pushes it the other way.
    spray: clamp((c.off / window) * -c.to * 58, -75, 75),
    // Under the ball sends it up. Over the top sends it into the ground.
    launch: clamp(17 + c.climb * 0.6 - c.high * 26, -25, 72),
    // Harder always goes further, though less and less so for the hardest swings.
    pace: (17.9 + 2.63 * Math.min(10, c.speed) + 0.5 * clamp(c.speed - 10, 0, 10) + (c.kids ? 6 : 0)) * (0.4 + 0.6 * clean),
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

export type Result = 'foul' | 'out' | 'single' | 'double' | 'triple' | 'homer';
export interface Landing { result: Result; /** Where it first comes down, or where a grounder stops. */ x: number; z: number; /** Seconds in the air. */ hang: number; caught: boolean; fielder: number; ground: boolean }

/** Where a hit comes down and what it is worth. Fielders in Kids mode never quite get there. */
export function land(h: Hit, kids: boolean): Landing {
  const up = (h.launch * Math.PI) / 180, side = (h.spray * Math.PI) / 180, ground = h.launch < 7;
  const hang = ground ? 0 : (h.pace * Math.sin(up) + Math.sqrt((h.pace * Math.sin(up)) ** 2 + 2 * GRAVITY * 1.6)) / GRAVITY;
  const far = ground ? h.pace * 1.13 : h.pace * Math.cos(up) * hang;
  const x = Math.sin(side) * far, z = Math.cos(side) * far;
  const out: Landing = { result: 'single', x, z, hang, caught: false, fielder: nearest(x, z), ground };
  const foul = Math.abs(h.spray) > 45;
  if (foul) return { ...out, result: 'foul' };
  if (!ground && far >= FENCE) return { ...out, result: 'homer' };
  const [fx, fz] = FIELDERS[out.fielder], gap = Math.hypot(fx - x, fz - z);
  if (ground) {
    // A grounder is out if it runs close past an infielder, or never gets out of the infield.
    const near = FIELDERS.slice(0, 4).findIndex(([a, b]) => Math.abs(a * Math.cos(side) - b * Math.sin(side)) < 2.6 && Math.hypot(a, b) < far + 2);
    if (!kids && (near >= 0 || far < 20)) { const k = near >= 0 ? near : out.fielder, reach = Math.min(far, Math.hypot(...FIELDERS[k])); return { ...out, result: 'out', fielder: k, x: Math.sin(side) * reach, z: Math.cos(side) * reach }; }
    return out;
  }
  if (!kids && gap < Math.min(8, hang * 3.8)) return { ...out, result: 'out', caught: true };
  return { ...out, result: far > 52 ? 'triple' : far > 41 ? 'double' : 'single' };
}

/** The ball `t` seconds after it was hit, from bat height. */
export function flight(h: Hit, t: number) {
  const up = (h.launch * Math.PI) / 180, side = (h.spray * Math.PI) / 180, along = h.pace * Math.cos(up) * t;
  return { x: Math.sin(side) * along, z: Math.cos(side) * along, y: 1.6 + h.pace * Math.sin(up) * t - (GRAVITY * t * t) / 2 };
}

const nearest = (x: number, z: number) => FIELDERS.reduce((best, [a, b], i) => (Math.hypot(a - x, b - z) < Math.hypot(FIELDERS[best][0] - x, FIELDERS[best][1] - z) ? i : best), 0);
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
