/** Touchdown's rules as plain numbers with no graphics, so tests can throw and kick too. */
import type { Swing } from '../motion/swing';
import { LM, type MotionEvent, type Side } from '../motion/types';
import { byLevel } from './level';

/** A third of the field: left, middle or right. */
export type Zone = -1 | 0 | 1;

export interface Route {
  name: string;
  /** Where the receiver is: seconds after the snap, how far across in zones (-1 left to 1 right), and how far downfield. */
  path: readonly (readonly [number, number, number])[];
  /** When the receiver comes open. A ball that arrives then is caught in stride. */
  open: number;
  pts: number;
}

/** Every route, run from one side. `s` is 1 to start on the right. */
export function routes(s: 1 | -1): Route[] {
  return [
    { name: 'Slant', pts: 30, open: 2.3, path: [[0, s, 2], [0.9, s, 7], [2.3, 0, 15], [3.6, -s * 0.5, 20]] },
    { name: 'Out', pts: 30, open: 2.4, path: [[0, 0, 2], [1.1, 0, 10], [2.4, s, 13], [3.4, s * 1.2, 13.5]] },
    { name: 'Go deep', pts: 60, open: 2.8, path: [[0, s, 2], [2.8, s, 27], [4, s, 36]] },
    { name: 'Post', pts: 60, open: 3, path: [[0, s, 2], [1.5, s, 15], [3, 0, 28], [4, -s * 0.4, 33]] },
    { name: 'Corner', pts: 60, open: 3, path: [[0, 0, 2], [1.5, 0, 15], [3, s, 27], [4, s * 1.2, 30]] },
    { name: 'Crossing', pts: 30, open: 2.7, path: [[0, s, 2], [0.7, s, 6], [2.7, -s, 9.5], [3.6, -s * 1.2, 10]] },
    { name: 'Curl', pts: 25, open: 2.4, path: [[0, s, 2], [1.7, s, 17], [2.4, s, 14.5], [3.6, s, 14]] },
    { name: 'Hitch', pts: 20, open: 1.8, path: [[0, s, 2], [1.2, s, 9], [1.8, s, 7.5], [3.2, s, 7.5]] },
  ];
}

/** Where the receiver is `t` seconds after the snap. */
export function runAt(r: Route, t: number) {
  const p = r.path, last = p[p.length - 1];
  if (t <= p[0][0]) return { across: p[0][1], depth: p[0][2] };
  for (let i = 1; i < p.length; i++) {
    if (t > p[i][0]) continue;
    const [t0, a0, d0] = p[i - 1], [t1, a1, d1] = p[i], k = (t - t0) / (t1 - t0);
    return { across: a0 + (a1 - a0) * k, depth: d0 + (d1 - d0) * k };
  }
  return { across: last[1], depth: last[2] };
}

/** How long a pass is in the air. */
export const hang = (depth: number) => 0.5 + depth * 0.022;
/** The best moment to let go, so the ball and the receiver arrive together. */
export const ideal = (r: Route) => r.open - hang(runAt(r, r.open).depth);
/** How far from the best moment still counts: `green` is in stride, `yellow` is a tough catch. */
export const windows = (kids: boolean, pro = false) => byLevel(kids, pro, { green: 0.5, yellow: 0.95 }, { green: 0.32, yellow: 0.62 }, { green: 0.2, yellow: 0.42 });

export type Light = 'red' | 'yellow' | 'green';
/** What the indicator shows `t` seconds after the snap. */
export function light(r: Route, t: number, kids: boolean, pro = false): Light {
  const off = Math.abs(t - ideal(r)), w = windows(kids, pro);
  return off <= w.green ? 'green' : off <= w.yellow ? 'yellow' : 'red';
}

/** What was special about a catch, or what was wrong with a pass that was on time but out of reach. */
export type How = 'lead' | 'back' | 'shoulder' | 'high' | 'low' | 'dive' | 'sideline' | 'over' | 'under' | 'ahead' | 'behind' | 'wide';
export type Call = 'catch' | 'early' | 'late' | 'wide';
export interface Pass {
  call: Call;
  /** Thrown in the green, so caught in stride. */
  stride: boolean;
  /** When the ball comes down, and where. */
  arrive: number; across: number; depth: number;
  /** How high it goes over the line between the two, when it was measured. */
  arc?: number;
  how?: How;
}

/**
 * Settles one pass: let go `release` seconds after the snap, towards one third of the field.
 * It is caught if the receiver is in that third when it gets there and the timing was near enough.
 * @param quick how long the ball is in the air compared with an ordinary throw: see `airTime`.
 */
export function judge(r: Route, release: number, zone: Zone, kids: boolean, quick = 1, pro = false): Pass {
  const w = windows(kids, pro);
  // The ball is thrown to the spot where the route comes open, so it is in the air for as long as that is deep.
  const meant = runAt(r, r.open), air = hang(meant.depth), arrive = release + air * quick, there = runAt(r, arrive);
  // A hard throw makes up for a late one, and a soft throw for an early one. Neither spoils a pass that was on time.
  const plain = release - ideal(r), helped = arrive - r.open, off = Math.abs(helped) < Math.abs(plain) ? helped : plain;
  // The thirds overlap a little, so a receiver on a line between two counts for both.
  const near = Math.abs(there.across - zone) < 0.62, timed = Math.abs(off) <= w.yellow;
  if (near && timed) return { call: 'catch', stride: Math.abs(off) <= w.green, arrive, across: there.across, depth: there.depth };
  // The right place at the wrong time is a timing mistake. Anywhere else is the wrong place.
  const rightPlace = Math.abs(meant.across - zone) < 0.62;
  const call: Call = rightPlace || near ? (off < 0 ? 'early' : 'late') : 'wide';
  return { call, stride: false, arrive, across: zone, depth: rightPlace ? meant.depth : there.depth };
}

/**
 * Whether a quick arm is throwing, and not winding up. A low hand on its way up is only being lifted.
 * A second camera can see for itself whether the hand is going towards the screen or being drawn back.
 */
export const letsGo = (aim: { y: number }, hand: { vy: number; ahead: number | null }) => (hand.ahead === null ? aim.y > -0.8 || hand.vy < 2.5 : hand.ahead > 2 && hand.ahead > Math.abs(hand.vy));

/**
 * How long after the ball leaves a slow arm's measured direction can still arrive, in seconds.
 * The shortest pass is in the air for longer, so there is time to send it the right way.
 */
export const PATIENCE = 0.45;

/** Where the middle third ends, on the scale `throwLine` uses, and how many degrees to one side a throw there goes. */
export const EDGE = 0.45;
const THIRD = 10;
/** What a step to the side adds to the line, on the same scale. */
export const STEP = 0.9;
/**
 * Which way a throw went, from how the arm moved: about -1 is left, 0 straight and 1 right.
 * With a second camera the swing has the arm's true direction, and that alone decides. Without one this is only a
 * first impression, from where the hand was held, where it ended up and which way it was travelling. `SeenArm` does better.
 */
export function throwLine(hand: Side, at: { x: number; vx: number }, held: { x: number }, lane: number, swing: Swing | null = null) {
  // Two cameras measured where the arm really threw it, so there is nothing to guess.
  if (swing?.release) return Math.max(-1.5, Math.min(1.5, (swing.release.yaw / THIRD) * EDGE));
  const shoulder = hand === 'right' ? 0.4 : -0.4, clamp = (n: number) => Math.max(-1.5, Math.min(1.5, n));
  // A step towards the target counts too, which also lets the keyboard aim.
  return 0.35 * clamp((at.x - shoulder) / 0.7) + 0.6 * clamp(at.vx / 5) + 0.25 * clamp((held.x - shoulder) / 0.8) + lane * STEP;
}
export const zoneOf = (line: number): Zone => (line > EDGE ? 1 : line < -EDGE ? -1 : 0);
/** Where a throw comes down, from how far across it was thrown: -1, 0 and 1 are the middles of the thirds. */
export const landsAt = (line: number) => Math.max(-1.35, Math.min(1.35, (line / EDGE) * 0.5));

/**
 * When the ball left the hand, in seconds after the snap. The arm is always seen a moment late: by exactly how much
 * comes with the measured swing, and until that arrives, the quick reading says most of it.
 * @param t the time after the snap when `thrown` was read.
 */
export const releaseAt = (t: number, thrown: { ago: number; swing: { ago: number } | null }, kids: boolean) => t - Math.min(0.35, thrown.swing ? thrown.swing.ago : thrown.ago + (kids ? 0.08 : 0.05));

/** An ordinary throwing arm, in torso lengths a second towards the screen. */
const USUAL = 11;
/**
 * How long a pass hangs in the air compared with an ordinary one, from how fast the second camera saw
 * the arm come forward, next to what is `usual` for it. A bullet gets there sooner. One camera can't tell, so every pass is ordinary.
 */
export const airTime = (swing: Swing | null, usual = USUAL) => (swing?.forward === undefined ? 1 : Math.max(0.78, Math.min(1.22, 1 - ((swing.forward / usual - 1) * USUAL) / 40)));
/** The same speed as a number to be proud of. */
export const passMph = (forward: number) => Math.round(16 + forward * 2.7);

/** One landmark as the tracker keeps it: where it is in the picture, and how sure. */
interface Seen { x: number; y: number; v: number }

/**
 * Notices a kick: one foot or knee coming up fast. It measures each leg against the hips in torso
 * lengths, so it reads the same near the camera or far from it.
 */
export class KickReader {
  private legs = [LM.lKnee, LM.rKnee, LM.lAnkle, LM.rAnkle].map((id) => ({ id, rest: 0, past: [] as { t: number; rise: number }[] }));
  private clock = 0;
  private last = -9;

  /** @returns how hard the kick was, from about 0.3 to 1, or 0 for no kick. */
  read(points: readonly Seen[], dt: number): number {
    this.clock += dt;
    const mid = (a: number, b: number) => (points[a].y + points[b].y) / 2;
    const hips = mid(LM.lHip, LM.rHip), unit = Math.abs(hips - mid(LM.lShoulder, LM.rShoulder));
    if (unit < 0.02 || Math.min(points[LM.lHip].v, points[LM.rHip].v) < 0.4) return 0;
    let best = 0;
    for (const leg of this.legs) {
      const p = points[leg.id];
      if (p.v < 0.5) { leg.past = []; continue; }
      // These landmarks count down the picture, so this is how far under the hips the knee or foot hangs.
      const below = (p.y - hips) / unit;
      // Standing is as low as the leg goes. Learn that quickly, and forget it slowly.
      leg.rest += (below - leg.rest) * Math.min(1, dt * (below > leg.rest ? 12 : 0.4));
      const rise = leg.rest - below;
      leg.past.push({ t: this.clock, rise });
      while (leg.past.length > 1 && this.clock - leg.past[0].t > 0.18) leg.past.shift();
      const from = leg.past[0], speed = (rise - from.rise) / Math.max(0.05, this.clock - from.t);
      const knee = leg.id === LM.lKnee || leg.id === LM.rKnee;
      if (rise > (knee ? 0.2 : 0.3) && speed > 1.3) best = Math.max(best, Math.min(1, Math.max(0.3, speed / 5)));
    }
    if (!best || this.clock - this.last < 0.9) return 0;
    this.last = this.clock;
    return best;
  }
}

/**
 * Everything that counts as a kick. A swing of the leg is one, and so is a hop. An arm swung instead stands in for a leg
 * that the camera can't see, and only then, or nobody could scratch their nose before a field goal.
 */
export class KickWatch {
  private legs = new KickReader();
  /** @returns how hard the kick was, from about 0.3 to 1, or 0 for no kick. */
  read({ points, events, legsSeen }: { points: readonly Seen[]; events: readonly MotionEvent[]; legsSeen: boolean }, dt: number): number {
    let power = this.legs.read(points, dt);
    for (const e of events) { if (e.type === 'swing' && !legsSeen) power = Math.max(power, Math.min(1, Math.max(0.3, e.speed / 10))); if (e.type === 'jump') power = Math.max(power, 0.7); }
    return power;
  }
}

/** How far across the goal a kick ends up, for a needle swinging between -1 and 1. Wider from further back. */
export const kickSpread = (yards: number) => 5.5 + yards * 0.06;
/** How far a kick carries, in yards. Only the long ones need a big swing of the leg. */
export const kickReach = (power: number, kids: boolean) => (kids ? 46 : 38) + power * 34;
