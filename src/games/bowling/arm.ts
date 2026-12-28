import type { Swing } from '../../motion/swing';
import { beyond, Groove } from '../aim';
import { byLevel } from '../level';
import { LANE } from './pins';

/** What the arm did to the ball: how far it drifts for each unit down the lane, and how much it curls. */
export interface Sent { slope: number; hook: number; /** Degrees to the right the arm went, once what is usual for it is taken out. */ off: number }

/**
 * One bowling arm. Where someone stands is still most of the aim, and swinging off to one side
 * sends the ball that way. A small wobble does nothing, and a wild swing only goes so far.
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
    const off = beyond(arm.correct(angle), byLevel(kids, pro, 7, 4, 2.5) - (sure ? 1 : 0));
    arm.learn(angle);
    // How far across the lane it ends up: for each degree, and at most. The gutter is 1.6 from the middle.
    const each = byLevel(kids, pro, 0.045, 0.07, 0.085), most = byLevel(kids, pro, 0.6, 1.2, 1.6), across = Math.max(-most, Math.min(most, off * each));
    // Only Pro bothers with the curl of the arm.
    return { slope: across / -LANE.head, hook: pro ? Math.max(-0.6, Math.min(0.6, beyond(e.bend, 0.25))) : 0, off };
  }
}
