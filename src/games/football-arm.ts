/** A quarterback's arm and feet, and a kicker's foot, as two cameras measure them. Plain numbers with no graphics, so tests can throw and kick too. */
import { weight, type MotionConfidence } from '../motion/confidence';
import type { Swing } from '../motion/swing';
import type { FootState, HandState, MotionEvent, Side } from '../motion/types';
import { beyond, Groove, Lifted, type Throw } from './aim';
import { airTime, EDGE, hang, ideal, landsAt, letsGo, runAt, STEP, throwLine, windows, type Pass, type Route } from './football-plays';
import { byLevel } from './level';

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** One measured throw, next to what is usual for that arm. */
export interface PassRelease {
  /** Where across the field it is going, in thirds: -1, 0 and 1 are their middles. Nothing rounds it to one of them. */
  across: number;
  /** Degrees higher than usual, and how much harder: 0.5 is half as hard again. */
  up: number; pace: number;
  /** How long it hangs next to an ordinary throw, going only by how hard it was. */
  quick: number;
  sure?: MotionConfidence;
}

/**
 * Learns how one player throws. Some arms come over the top and let go downwards, and some push up from the ear, so
 * a lob is a throw that is higher than that player's own, not one above some angle. The first two only teach it.
 */
export class PassingArm {
  private up = new Groove(5, 35);
  private speed = new Groove(11, 8);

  /** @param rough which way one camera would have said it went, for when two aren't sure. */
  read(th: Throw, rough: number): PassRelease | null {
    const s = th.swing;
    if (!s?.release) return null;
    const known = this.up.tries >= 2, forward = s.forward ?? s.release.speed, usual = known ? this.speed.middle : undefined, k = weight(s.sure?.direction);
    const fine = throwLine(th.hand, { x: 0, vx: 0 }, { x: 0 }, 0, s), out = {
      across: landsAt(rough + (fine - rough) * k), up: known ? this.up.correct(s.release.up) * k : 0,
      pace: known ? clamp(forward / this.speed.middle - 1, -0.6, 1) * weight(s.sure?.velocity) : 0, quick: airTime(s, usual), sure: s.sure,
    };
    this.up.learn(s.release.up); this.speed.learn(forward);
    return out;
  }
}

/** The middle of a side third on the scale `throwLine` uses, and how many degrees round an arm goes to throw there, as one camera sees it. */
const SIDE = EDGE * 2, TURN = 15;
/** How much of a pass goes by the arm, and not by where the receiver will be, before the arm is known and when it couldn't be read. */
const HUNCH = 0.35;
/**
 * One passing arm as a single camera sees it. The camera can tell a throw to the left from one to the right, but
 * where straight ahead lies between them depends on the arm and on how that person stands. So this learns it, as
 * pitching does, by taking each pass as meant for the receiver. The first two mostly go to them while it does.
 */
export class SeenArm {
  /** From the front, a throw is an arm going up and then one coming down, and which of them is read first varies. Straight ahead isn't the same angle for both. */
  private lines: Record<'under' | 'over', Groove>;
  constructor(side: Side) { const s = side === 'right' ? 1 : -1; this.lines = { under: new Groove(4 * s, 40), over: new Groove(-20 * s, 40) }; }

  /**
   * Which way a pass goes, on the scale `throwLine` uses.
   * @param rough what `throwLine` made of it with no step, and @param lane the way they stepped, which always counts.
   * @param want how far across the receiver comes open: -1, 0 and 1 are the middles of the thirds.
   */
  aim(swing: Swing | null, rough: number, lane: number, want: number, kids: boolean, pro = false) {
    const line = this.lineOf(swing), own = !line || line.tries < 2 ? HUNCH : byLevel(kids, pro, 0.6, 0.9, 1);
    const arm = line ? (line.correct(swing!.angle) / TURN) * SIDE : rough;
    return want * SIDE * (1 - own) + clamp(arm, -1.5, 1.5) * own + lane * STEP;
  }
  /** Call this once for each pass, after `aim`. */
  learn(swing: Swing | null, lane: number, want: number) {
    // Someone who stepped to the side has aimed already, so there is no telling how far round they meant to throw.
    if (!lane) this.lineOf(swing)?.learn(swing!.angle, want * TURN);
  }
  /** Nothing for a swing that only swept across, which every arm does whichever way it throws. */
  private lineOf(s: Swing | null) { return s && s.style !== 'side' ? this.lines[s.style] : null; }
}

/** What the feet were doing as the ball left. */
export type Feet = 'step' | 'back' | 'run';
/** How much harder or softer that makes a pass. Weight going into it helps, and falling away from it hurts. */
const LEGS: Record<Feet, number> = { step: 0.15, back: -0.2, run: 0 };

/** Nobody throws to within a few degrees every time, so this much higher or lower, and harder or softer, is still an ordinary throw. */
const SLACK = { up: 8, pace: 0.4 };
/** How far a receiver can go for a ball: across in thirds, and up or down the field in yards. */
const REACH = { across: 0.62, depth: 4.5 }, KIDS = { across: 0.85, depth: 7 };

/**
 * Throws a measured pass for real, and works out whether the receiver can get to it. Direction says where across it
 * comes down. Height and strength together say how far it carries, how long it hangs and how high it goes, so a lob
 * floats long and a tired throw dies short. The game still picks the right distance for an ordinary throw, because
 * nobody can see how far away a receiver on a television is.
 */
export function throwTo(r: Route, release: number, p: PassRelease, kids: boolean, feet: Feet | null = null, pro = false): Pass {
  const w = windows(kids, pro), meant = runAt(r, r.open), pace = p.pace + (feet ? LEGS[feet] : 0), high = beyond(p.up, SLACK.up);
  const carry = clamp(1 + high * 0.014 + beyond(pace, SLACK.pace) * 0.15, 0.5, 1.6), air = hang(meant.depth) * clamp(p.quick * (1 + high * 0.012) - (feet ? LEGS[feet] * 0.4 : 0), 0.7, 1.5);
  const arrive = release + air, there = runAt(r, arrive), before = runAt(r, arrive - 0.1), run = { across: there.across - before.across, depth: there.depth - before.depth };
  const across = p.across, arc = 3.5 * air * air;
  // A hard throw makes up for a late one, and a soft throw for an early one. Neither spoils a pass that was on time.
  const plain = release - ideal(r), helped = arrive - r.open, off = Math.abs(helped) < Math.abs(plain) ? helped : plain;
  const reach = kids ? KIDS : REACH, vague = 1 + 0.4 * (1 - weight(Math.min(p.sure?.direction ?? 1, p.sure?.position ?? 1)));
  const wide = across - there.across, long = there.depth * (carry - 1), depth = there.depth + long;
  // Ahead of the way they are running is easier to get to than behind.
  const sideways = Math.sign(run.across) * wide, ahead = Math.abs(run.across) > 0.02 && sideways > 0, room = reach.across * vague * (ahead ? 1.2 : 1);
  const far = Math.hypot(wide / room, long / (reach.depth * vague)), base = { arrive, across, depth, arc };
  if (Math.abs(off) > w.yellow) return { ...base, call: off < 0 ? 'early' : 'late', stride: false };
  if (far > 1) {
    const how = Math.abs(long) / reach.depth > Math.abs(wide) / room ? (long > 0 ? 'over' : 'under') : Math.abs(run.across) < 0.02 ? 'wide' : ahead ? 'ahead' : 'behind';
    return { ...base, call: 'wide', stride: false, how };
  }
  const stride = Math.abs(off) <= w.green && far < 0.7;
  const how = far > 0.8 ? 'dive' : Math.abs(across) > 1.18 ? 'sideline' : high > 6 ? 'high' : high < -6 ? 'low'
    : long < -1.2 && run.depth > 0.4 && Math.abs(run.across) < 0.02 ? 'shoulder' : Math.abs(wide) > 0.2 && Math.abs(run.across) >= 0.02 ? (ahead ? 'lead' : 'back') : undefined;
  return { ...base, call: 'catch', stride, how };
}

type Thrower = Pick<HandState, 'fromX' | 'fromY' | 'speed' | 'visible'>;
/** How many more throws one arm needs than the other before it is taken to be the throwing arm. */
const SURE = 2;
/**
 * Works out which arm a quarterback throws with, so that the other one can be ignored. People hold a pretend ball in
 * both hands and point with the free arm as they step into a throw, and neither of those is a pass.
 *
 * A Motion ID says which hand it is. Without one, the arm that comes over the top beats the arm that only points, and
 * after two throws with the same one that is their throwing arm. It can still change its mind if the other arm
 * throws while that one hangs idle.
 */
export class ThrowingHand {
  /** Throws seen with the right arm, less those with the left. */
  private lean = 0;
  constructor(private known: () => Side | null) {}
  /** Null until it is clear. */
  get hand(): Side | null { return this.known() ?? (this.lean >= SURE ? 'right' : this.lean <= -SURE ? 'left' : null); }
  /** The arm to go by meanwhile. Most people throw with their right. */
  get likely(): Side { return this.hand ?? (this.lean < 0 ? 'left' : 'right'); }

  /** Whether this arm is the one throwing, and not the one that was only holding or pointing. */
  counts(side: Side, hands: Record<Side, Thrower>): boolean {
    const { hand } = this;
    if (hand === side) return true;
    if (this.known()) return false;
    const me = hands[side], other = hands[side === 'left' ? 'right' : 'left'], idle = !other.visible || (other.fromY < -0.55 && other.speed < 2);
    // An arm that has never thrown has to do it alone.
    if (hand) return idle;
    if (idle) return true;
    // A throw comes over the top, so the arm that only points is the lower of the two. When they are level, more people are right-handed.
    return side === 'right' ? me.fromY > other.fromY - 0.12 : me.fromY > other.fromY + 0.12;
  }
  /** Call this for each pass that is thrown. */
  threw(side: Side) { this.lean = Math.max(-3, Math.min(3, this.lean + (side === 'right' ? 1 : -1))); }
}

/** How long to look at a throw before letting the ball go, and at most. An arm this far out meant it, and one that slows down short of `BENT` didn't. */
const LOOK = 0.13, LONGEST = 0.2, OUT = 0.65, BENT = 0.42;
/**
 * Tells a pump fake from a pass. Both start alike, so the ball is held for a moment. A real throw keeps coming until the
 * arm is out straight, and a fake stops with the elbow still bent. Only two cameras can see that.
 */
export class PumpFake {
  private age = 0;
  private best = 0;
  private slow = 0;
  constructor(readonly thrown: Throw) {}
  watch(h: Pick<HandState, 'ahead' | 'out'>, dt: number): 'wait' | 'throw' | 'fake' {
    this.age += dt;
    if (h.ahead === null || h.out === null) return 'throw';
    this.best = Math.max(this.best, h.ahead);
    if (h.out > OUT) return 'throw';
    const slowing = h.ahead < this.best * 0.5;
    // One reading can wobble. A ball that stays in the hand by mistake is worse than a fake that gets away.
    this.slow = slowing && h.out < BENT ? this.slow + dt : 0;
    if (this.slow > 0.05) return 'fake';
    return this.age > (slowing ? LONGEST : LOOK) ? 'throw' : 'wait';
  }
}

/** A swing this quick is a throw even when the quick reading missed it, as long as it came forward this fast too, in torso lengths a second. */
const QUICK = 5.5, FORWARD = 4;
/** Notices a pass leaving the hand, or only pretending to. */
export class PassWatch {
  private pump: PumpFake | null = null;
  private lifted = new Lifted();
  /** Seconds since the last fake. */
  private faked = 99;
  constructor(private throws: ThrowingHand) {}
  reset() { this.pump = null; this.faked = 99; }

  /**
   * Call once a frame, even while nobody can pass, so that it knows where the hands have been.
   * @param read what a `ThrowReader` made of this frame, and @param can whether a pass would count.
   */
  read({ events, hands }: { events: readonly MotionEvent[]; hands: Record<Side, HandState> }, { started, detailed }: { started: Throw[]; detailed: Throw[] }, dt: number, can = true): Throw | 'fake' | null {
    this.lifted.see(hands, dt); this.faked += dt;
    if (!can) { this.pump = null; return null; }
    const arm = (side: Side) => this.lifted.up(side) && this.throws.counts(side, hands);
    const go = this.pump ? null : started.find((s) => arm(s.hand) && letsGo(s.aim, hands[s.hand]));
    if (go) this.pump = new PumpFake(go);
    if (this.pump) {
      const { thrown } = this.pump, seen = this.pump.watch(hands[thrown.hand], go ? 0 : dt);
      // The arm went that much longer ago by now.
      if (!go) { thrown.ago += dt; if (thrown.swing && !detailed.includes(thrown)) thrown.swing = { ...thrown.swing, ago: thrown.swing.ago + dt }; }
      if (seen === 'wait') return null;
      this.pump = null;
      if (seen === 'throw') return thrown;
      this.faked = 0; return 'fake';
    }
    // A full swing of the arm that the quick reading missed is a throw too, if it came forward. A fake's own swing isn't.
    for (const e of events) if (e.type === 'swing' && arm(e.hand) && e.style !== 'under' && e.speed > QUICK && (e.forward ?? 9) > FORWARD && this.faked - e.ago > 0.05) return { hand: e.hand, aim: { x: e.x, y: e.y }, power: e.speed / 9, ago: e.ago, swing: e };
    return null;
  }
}

/** Follows a quarterback's feet between the snap and the throw. One or two cameras can both do this, from how near they are. */
export class Footwork {
  private trail: { t: number; near: number; x: number }[] = [];
  private t = 0;
  private start: number | null = null;
  private deepest = 0;
  snap(near: number) { this.trail = []; this.start = near; this.deepest = 0; }
  /** @param near how far nearer the screen they are than usual, and @param x how far to the side, in torso lengths. */
  step(near: number, x: number, dt: number) {
    this.t += dt; this.trail.push({ t: this.t, near, x });
    while (this.t - this.trail[0].t > 0.4) this.trail.shift();
    if (this.start !== null) this.deepest = Math.max(this.deepest, this.start - near);
  }
  /** They went back at least a good step after the snap. */
  get dropped() { return this.deepest > 0.45; }
  /** What they are doing now, and which way they are running if they are. */
  get now(): { feet: Feet | null; way: number } {
    const a = this.trail[0], b = this.trail[this.trail.length - 1];
    if (!a || b.t - a.t < 0.2) return { feet: null, way: 0 };
    const near = b.near - a.near, x = b.x - a.x;
    if (Math.abs(x) > 0.4 && Math.abs(x) > Math.abs(near)) return { feet: 'run', way: Math.sign(x) };
    return { feet: near > 0.3 ? 'step' : near < -0.3 ? 'back' : null, way: 0 };
  }
}

/** How a kicking foot went through the ball. */
export interface Boot {
  /** How far off this foot's usual line it was sent, from -1 (left) to 1, and how much it bends on the way, the same. */
  push: number; hook: number;
  /** How hard, from the foot's speed towards the screen, on the scale `KickReader` uses. */
  power: number;
  /** The other foot was still, so the kick had something to stand on. */
  planted: boolean;
}
/** How long after a kick its follow-through can be read, in seconds. */
export const FOLLOW = 0.2;
/**
 * Watches both feet in three dimensions. A leg can only be timed by one camera. Two can see which way the foot went
 * through the ball, whether it wrapped round it on the way up, and whether the other foot was planted.
 */
export class KickingFoot {
  private trail: Record<Side, { t: number; x: number; y: number; z: number }[]> = { left: [], right: [] };
  private line: Record<Side, Groove> = { left: new Groove(0, 25), right: new Groove(0, 25) };
  private wrap: Record<Side, Groove> = { left: new Groove(0, 35), right: new Groove(0, 35) };

  see(feet: Record<Side, FootState> | null) {
    for (const side of ['left', 'right'] as const) {
      const f = feet?.[side], path = this.trail[side];
      if (!f || f.z === null || (path.length && f.t <= path[path.length - 1].t)) continue;
      path.push({ t: f.t, x: f.x, y: f.y, z: f.z });
      while (f.t - path[0].t > 0.8) path.shift();
    }
  }

  /** @returns null when only one camera was watching. */
  read(now: number): Boot | null {
    const fast = (['left', 'right'] as const).map((side) => ({ side, ...this.strike(side, now) })).sort((a, b) => b.vz - a.vz), [kick, plant] = fast;
    if (!(kick.vz > 2)) return null;
    const { side, i } = kick, path = this.trail[side], yaw = deg(Math.atan2(kick.vx, kick.vz)), end = path[path.length - 1];
    // What the foot does once the ball has gone says how it was struck: across the body wraps round it, and out to the side slices it.
    const later = end.t - path[i].t > 0.06 ? deg(Math.atan2(end.x - path[i].x, Math.max(0.15, end.z - path[i].z))) - yaw : 0;
    const line = this.line[side], wrap = this.wrap[side], known = line.tries >= 2;
    const push = known ? clamp(beyond(line.correct(yaw), 8) / 25, -1, 1) : 0, hook = known ? clamp(beyond(wrap.correct(later), 12) / 40, -1, 1) : 0;
    line.learn(yaw); wrap.learn(later);
    return { push, hook, power: clamp(kick.vz / 9, 0.3, 1), planted: Math.hypot(plant.vx, plant.vz) < 1.5 };
  }

  /** The moment a foot was going forward fastest, and how it was going. */
  private strike(side: Side, now: number) {
    const path = this.trail[side]; let best = { i: 0, vx: 0, vz: -9 };
    for (let i = 1; i < path.length - 1; i++) {
      const a = path[i - 1], b = path[i + 1], dt = b.t - a.t;
      if (now - path[i].t > 0.6 || dt > 0.2) continue;
      const vz = (b.z - a.z) / dt;
      if (vz > best.vz) best = { i, vx: (b.x - a.x) / dt, vz };
    }
    return best;
  }
}
const deg = (r: number) => (r * 180) / Math.PI;
