import { restPose, type Limb, type Pose } from '../../motion/skeleton';
import type { Side } from '../../motion/types';
import { byLevel } from '../level';
import { dribbles } from './rules';

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const set = (l: Limb, s: number, upper: [number, number, number], lower: [number, number, number]) => { l.upper = { x: upper[0] * s, y: upper[1], f: upper[2] }; l.lower = { x: lower[0] * s, y: lower[1], f: lower[2] }; };
const each = (p: Pose, fn: (l: Limb, s: 1 | -1, side: Side) => void) => { fn(p.left, -1, 'left'); fn(p.right, 1, 'right'); return p; };

/** Holding the ball out in front, and then pushing it away. `push` runs from 0 to 1. */
export const passing = (push: number) => { const p = each(restPose(), (l, s) => set(l, s, [0.2, -0.55 + push * 0.45, 0.7], [-0.18, 0.15, 0.95])); p.crouch = 0.12; return p; };
/** Hands ready for a ball. */
export const waiting = () => { const p = each(restPose(), (l, s) => set(l, s, [0.2, -0.9, 0.35], [-0.18, 0.1, 0.95])); p.crouch = 0.05; return p; };
/** Dribbling with one hand. `high` is where that hand is, from 0 at the bottom of a push to 1. */
export const dribbling = (hand: Side, high: number) => { const p = each(restPose(), (l, s, side) => (side === hand ? set(l, s, [0.45, -0.85, 0.4], [0.15, mix(-0.75, 0.05, high), 0.8]) : set(l, s, [0.75, -0.6, 0.3], [0.3, -0.1, 0.9]))); p.crouch = 0.16; return p; };
/** Going up for a shot. `k` is 0 with the ball at the chest and knees bent, and 1 at full stretch. */
export const shooting = (k: number) => { const p = each(restPose(), (l, s) => set(l, s, [0.3, mix(-0.5, 0.85, k), mix(0.6, 0.35, k)], [-0.28, mix(0.45, 1, k), mix(0.8, 0.15, k)])); p.crouch = 0.34 * (1 - k); return p; };
/** Guarding someone: arms wide, or up in front of a shot, or shot out to one side for a pass. */
export const guarding = (t: number, up: number, reach: Side | null) => {
  const p = each(restPose(), (l, s, side) => (side === reach ? set(l, s, [1, 0.05, 0.25], [1, 0.1, 0.15]) : set(l, s, [mix(0.85, 0.2, up), mix(-0.25, 0.95, up), 0.35], [mix(0.55, 0.05, up), mix(0.7, 1, up), mix(0.45, 0.2, up)])));
  p.crouch = 0.2 * (1 - up); p.lean = Math.sin(t * 5) * 0.05; return p;
};

/** What the computer does when it has nobody to play it. */
export class Rival {
  /** Where it is heading, side to side. */
  goal = 0;
  /** Guarding: it is going to pick off this pass, or jump at this shot. */
  picks = false;
  jumps = false;
  /** With the ball: seconds until it next pushes the ball, throws a pass, and goes up for a shot. */
  private beat = 0;
  private turn = 0;
  private pushes = 0;
  private planned = 2;
  private passed = false;
  private seen = 0;
  private drift = 0;
  /** Seconds into gathering for a shot, or -1. */
  gather = -1;

  constructor(private rand: () => number, private kids: boolean, private pro: boolean) {}
  /** How long it bends its knees before a shot, which is all the warning there is. */
  get warning() { return byLevel(this.kids, this.pro, 0.95, 0.7, 0.48); }
  private get quick() { return byLevel(this.kids, this.pro, 2, 3.1, 4.6); }

  /** It has just got the ball. */
  attack(count: number) {
    this.gather = -1; this.pushes = 0; this.beat = 0.35; this.turn = 0;
    this.planned = Math.max(1, dribbles(this.kids, this.pro) - count - (this.rand() < 0.35 ? 2 : 0)) + Math.floor(this.rand() * 2);
  }
  fresh() { this.passed = false; this.goal = this.seen = this.drift = 0; }

  /** Runs with the ball for a moment, and says what it did. */
  run(dt: number, left: number): { push?: boolean; pass?: Side; shoot?: boolean } {
    if (this.gather >= 0) { this.gather += dt; return { shoot: this.gather >= this.warning }; }
    this.turn -= dt; this.beat -= dt;
    // Steps from side to side, to get away from whoever is guarding it.
    if (this.turn <= 0) { this.goal = (this.goal > 0 ? -1 : 1) * (0.5 + this.rand() * 1.3); this.turn = byLevel(this.kids, this.pro, 1.5, 1.05, 0.7) * (0.7 + this.rand() * 0.6); }
    if (this.pushes >= this.planned || left < 2.4) {
      if (!this.passed && left > 6 && this.rand() < 0.4) { this.passed = true; return { pass: this.rand() < 0.5 ? 'left' : 'right' }; }
      if (this.beat <= 0) this.gather = 0; return {};
    }
    if (this.beat > 0) return {};
    this.beat = byLevel(this.kids, this.pro, 0.62, 0.5, 0.4); this.pushes++; return { push: true };
  }

  /** Follows the one with the ball, a moment behind them, and never quite perfectly. */
  guard(dt: number, x: number) {
    this.turn -= dt; if (this.turn <= 0) { this.turn = 0.9 + this.rand(); this.drift = (this.rand() * 2 - 1) * byLevel(this.kids, this.pro, 1.1, 0.7, 0.35); }
    this.seen += (x - this.seen) * (1 - Math.exp(-dt / byLevel(this.kids, this.pro, 0.4, 0.24, 0.12))); this.goal = this.seen + this.drift;
  }
  /** Moves towards where it is heading. */
  step(x: number, dt: number, slowed: boolean) { const most = this.quick * (slowed ? 0.3 : 1) * dt; return x + Math.max(-most, Math.min(most, this.goal - x)); }

  /** Whether it falls for someone faking one way and going the other. Only in Pro does it sometimes see it coming. */
  fooled() { return this.rand() >= byLevel(this.kids, this.pro, 0, 0.1, 0.25); }

  /** Makes up its mind about a pass as it is thrown. */
  judge(clean: boolean, out: boolean) { this.picks = this.rand() < (out ? (clean ? byLevel(this.kids, this.pro, 0, 0.04, 0.08) : byLevel(this.kids, this.pro, 0.12, 0.38, 0.6)) : byLevel(this.kids, this.pro, 0, 0.03, 0.08)); return this.picks; }
  /** Makes up its mind about a shot. */
  contest() { this.jumps = this.rand() < byLevel(this.kids, this.pro, 0.35, 0.7, 0.92); return this.jumps && this.rand() < byLevel(this.kids, this.pro, 0, 0.1, 0.25); }
  /** Whether its own shot was a good one, before anyone gets in the way. */
  aim(far: boolean): 'swish' | 'good' | 'miss' { const r = this.rand() + (far ? 0.08 : 0); return r < byLevel(this.kids, this.pro, 0.05, 0.15, 0.28) ? 'swish' : r < byLevel(this.kids, this.pro, 0.55, 0.78, 0.92) ? 'good' : 'miss'; }
}
