import type { Swing } from '../../motion/swing';
import type { HandState, MotionEvent, Side } from '../../motion/types';
import { beyond, Groove } from '../aim';
import { byLevel } from '../level';
import { LANE } from './pins';

/** What the arm did to the ball: how far it drifts for each unit down the lane, and how much it curls. */
export interface Sent { slope: number; hook: number; /** Degrees to the right the arm went, once what is usual for it is taken out. */ off: number }

/** How fast the arm came. A second camera sees it come forward, so that is the speed. One camera only sees it rise, which looks slower. */
export const armSpeed = (e: Pick<Swing, 'forward' | 'speed'>) => e.forward ?? e.speed * 1.35;

/** One camera takes an arm going back, or a hand going to a face, for a roll. Those go off at more than this many degrees, or don't come this high, in torso lengths from the shoulders, this soon, in seconds. */
const STEEP = 24, SLOW = 4.5, HIGH = -0.1, SOON = 0.3;
/** A small child's arm wraps round them at the end of a roll, so it reads as a stroke to the side. Two cameras can still say that it came at the pins: this fast, in torso lengths a second, and with this much of its speed. */
const ROLLED = 12, AHEAD = 0.8;
/** Decides whether a stroke that looked like a roll was one. A roll that two cameras measured already is. */
export class RollCheck {
  private waiting: { e: Swing & { hand: Side }; left: number } | null = null;
  /** Call once a frame. @param young whether a small child is rolling. @returns the roll, once it is sure. */
  update(events: readonly MotionEvent[], hands: Record<Side, Pick<HandState, 'fromY' | 'visible'>>, dt: number, young = false): (Swing & { hand: Side }) | null {
    for (const e of events) if (e.type === 'swing' && (e.style === 'under' || (young && e.style === 'side' && e.forward !== undefined && e.forward > ROLLED && e.forward > e.speed * AHEAD))) {
      if (e.forward !== undefined) { this.waiting = null; return e; }
      if (Math.abs(e.angle) <= STEEP && e.speed >= SLOW) this.waiting = { e, left: SOON };
    }
    const w = this.waiting;
    if (!w) return null;
    if (hands[w.e.hand].visible && hands[w.e.hand].fromY > HIGH) { this.waiting = null; return w.e; }
    if ((w.left -= dt) < 0) this.waiting = null;
    return null;
  }
}

/**
 * One bowling arm. Where someone steps to before they swing is the aim. The way the arm went is hard to see and easy to
 * get wrong, so it only nudges the ball: an ordinary swing goes straight, and even a wild one stays close to the line.
 *
 * One camera sees the arm come at it, so the angle is an estimate. A second one measures it, so it
 * needs less room for error.
 */
export class BowlingArm {
  private seen = new Groove(0, 7);
  private measured = new Groove(0, 5);
  constructor(private kids: boolean, private pro = false) {}

  read(e: Pick<Swing, 'angle' | 'bend' | 'release'>): Sent {
    const { kids, pro } = this, sure = !!e.release, arm = sure ? this.measured : this.seen, angle = e.release?.yaw ?? e.angle;
    const off = beyond(arm.correct(angle), byLevel(kids, pro, 9, 6, 5) - (sure ? 1 : 0));
    arm.learn(angle);
    // How far across the lane it ends up: for each degree, and at most. The gutter is 1.6 from the middle.
    const each = byLevel(kids, pro, 0.01, 0.02, 0.026), most = byLevel(kids, pro, 0.12, 0.25, 0.35), across = Math.max(-most, Math.min(most, off * each));
    // Only Pro bothers with the curl of the arm.
    return { slope: across / -LANE.head, hook: pro ? Math.max(-0.3, Math.min(0.3, beyond(e.bend, 0.3) * 0.5)) : 0, off };
  }
}
