import * as THREE from 'three';
import type { Swing } from '../motion/swing';
import type { HandState, MotionEvent, Side } from '../motion/types';

/**
 * Learns one person's habit, such as an arm that always drifts a little to the left, so games
 * can take it out. What is left is what they meant. The first few tries count most, and it
 * keeps following slowly after that.
 */
export class Groove {
  /** How many tries it has learned from. */
  tries = 0;
  middle: number;
  /** @param start a sensible guess, and @param reach how far from it a habit can be. */
  constructor(private start = 0, private reach = 12) { this.middle = start; }
  correct(value: number) { return value - this.middle; }
  /** @param meant what a perfect try would have read. */
  learn(value: number, meant = 0) {
    const off = value - meant - this.middle;
    // A wild one says nothing about the habit.
    if (Math.abs(off) > this.reach * 1.6) return;
    this.tries++;
    this.middle += off * Math.max(0.1, 1 / (this.tries + 1));
    this.middle = Math.min(this.start + this.reach, Math.max(this.start - this.reach, this.middle));
  }
}

/** A hand has to come up to within this far of the shoulders for a throw, in torso lengths, and to have been there this lately, in seconds. */
const NEARLY = -0.1, LATELY = 0.6;
/**
 * Whether a hand has been up where a throw is made from. Folding your arms, pulling up a sleeve or clapping is as quick
 * as a throw to one camera, but the hands stay down in front of the body.
 */
export class Lifted {
  private since: Record<Side, number> = { left: 9, right: 9 };
  /** Call once a frame, before asking. A hand that can't be seen may well be behind the head, so it is given the time it had left. */
  see(hands: Record<Side, Pick<HandState, 'fromY' | 'visible'>>, dt: number) { for (const side of ['left', 'right'] as const) this.since[side] = hands[side].visible && hands[side].fromY > NEARLY ? 0 : this.since[side] + (hands[side].visible ? dt : 0); }
  up(side: Side) { return this.since[side] < LATELY; }
}

export interface Throw { hand: Side; aim: { x: number; y: number }; power: number; /** Seconds since the camera saw the arm go, when this was read. */ ago: number; swing: Swing | null }
/** The two signals for one throw can arrive this far apart, in seconds. */
const TOGETHER = 0.28;

/**
 * Joins the two signals a throw gives. `throw` comes first, the moment the arm shoots out, so
 * the ball can leave at once. `swing` follows a few frames later with exactly how it went, so
 * the game can still bend the ball's path before anyone could notice.
 */
export class ThrowReader {
  private open: { thrown: Throw; age: number }[] = [];
  private early: { hand: Side; swing: Swing; age: number }[] = [];

  /** @param patience how long after the ball leaves the details of the throw are still wanted, in seconds. */
  constructor(private patience = TOGETHER) {}

  read(events: readonly MotionEvent[], dt: number) {
    const started: Throw[] = [], detailed: Throw[] = [];
    this.open = this.open.filter((o) => (o.age += dt) < this.patience);
    this.early = this.early.filter((o) => (o.age += dt) < TOGETHER);
    for (const e of events) {
      if (e.type === 'throw') {
        const thrown: Throw = { hand: e.hand, aim: e.aim, power: e.power, ago: e.ago, swing: null };
        started.push(thrown);
        const i = this.early.findIndex((o) => o.hand === e.hand);
        if (i >= 0) { const { swing, age } = this.early.splice(i, 1)[0]; thrown.swing = { ...swing, ago: swing.ago + age }; detailed.push(thrown); } else this.open.push({ thrown, age: 0 });
      } else if (e.type === 'swing') {
        const i = this.open.findIndex((o) => o.thrown.hand === e.hand);
        if (i >= 0) { const { thrown } = this.open.splice(i, 1)[0]; thrown.swing = e; detailed.push(thrown); } else this.early.push({ hand: e.hand, swing: e, age: 0 });
      }
    }
    return { started, detailed };
  }
}

/** Keeps small wobbles from mattering: nothing inside `slack` counts. */
export const beyond = (value: number, slack: number) => Math.sign(value) * Math.max(0, Math.abs(value) - slack);

/** One throwing arm, and what is usual for it: the line it comes down, how it curls and how fast it goes. */
export class ThrowingArm {
  private line: Groove;
  private curl = new Groove(0, 0.8);
  private pace = new Groove(7, 5);
  // An overarm throw naturally comes down across the body.
  constructor(side: Side) { this.line = new Groove(side === 'right' ? -10 : 10, 40); }

  /**
   * What was different about this throw: `off` in degrees to the right, `curve` from -1 to 1, and
   * `pace` from -1 (soft) to 1 (hard). The first two throws only teach it what is usual.
   * @param slack how many degrees off still count as straight.
   */
  read(w: Swing, slack: number) {
    const known = this.pace.tries >= 2, over = w.style !== 'side', clamp = THREE.MathUtils.clamp;
    const off = known && over ? clamp(beyond(this.line.correct(w.angle), slack), -20, 20) : 0;
    const curve = known && over ? clamp(beyond(this.curl.correct(w.bend), 0.2) * 1.4, -1, 1) : 0;
    const pace = known ? clamp(this.pace.correct(w.speed) / 5, -1, 1) : 0;
    if (over) { this.line.learn(w.angle); this.curl.learn(w.bend); }
    this.pace.learn(w.speed);
    return { off, curve, pace };
  }
}

interface Path { to: THREE.Vector3; arc: number; curve: number }
/** A thrown ball's path. It can be changed on the way without the ball ever jumping. */
export class Flight {
  /** From 0 when it leaves to 1 when it lands. */
  t = 0;
  private old: Path;
  private changed = 0;
  constructor(readonly from: THREE.Vector3, readonly to: THREE.Vector3, public time: number, public arc: number, public curve = 0) { this.old = { to: to.clone(), arc, curve }; }
  /** How far the old path has given way to the new one. It is all the way over just before landing. */
  private get blend() { return Math.min(1, ((this.t - this.changed) / (1 - this.changed)) * 1.25); }
  steer(change: Partial<Path & { time: number }>) {
    if (this.t >= 1) return;
    const k = this.blend, { lerp } = THREE.MathUtils;
    this.old = { to: this.old.to.clone().lerp(this.to, k), arc: lerp(this.old.arc, this.arc, k), curve: lerp(this.old.curve, this.curve, k) };
    this.changed = this.t;
    if (change.to) this.to.copy(change.to);
    this.arc = change.arc ?? this.arc; this.curve = change.curve ?? this.curve; this.time = change.time ?? this.time;
  }
  /** Moves the ball along. Returns true when it lands. */
  step(dt: number, ball: THREE.Vector3) {
    this.t = Math.min(1, this.t + dt / this.time);
    const { t: k } = this, b = this.blend, arch = Math.sin(k * Math.PI), { lerp } = THREE.MathUtils;
    ball.lerpVectors(this.old.to, this.to, b).sub(this.from).multiplyScalar(k).add(this.from);
    ball.y += arch * lerp(this.old.arc, this.arc, b); ball.x -= arch * lerp(this.old.curve, this.curve, b);
    return k >= 1;
  }
}
