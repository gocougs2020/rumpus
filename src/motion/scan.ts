import { PARTS, type Meter, type Part, type Sizes } from './measure';
import type { Move, Moves } from './motion-id';
import type { HandState, Side } from './types';

/** What a scan looks at, which any tracker has. */
export interface Subject { present: boolean; framing: string; lift: number; crouch: number; offset: number; hands: Record<Side, HandState> }

/** When a move of each kind has started, in the units of `Moves`. Low, so that small ones count: how small they are is what is wanted. */
const STARTS: Record<Move, number> = { jump: 0.09, duck: 0.16, step: 0.3, throw: 2.4 };
/** More than anyone manages, so it was a glitch. */
const MOST: Record<Move, number> = { jump: 1.2, duck: 1.6, step: 4, throw: 30 };
export const TIMES = 3;

/** Watches one kind of move being made a few times, and finds out how big this person's usually is. */
export class Probe {
  peaks: number[] = [];
  private top = 0;
  private since = 0;
  /** The last one isn't quite over, so what is left of it isn't another. */
  private falling = false;
  constructor(readonly move: Move) {}

  get done() { return this.peaks.length >= TIMES; }
  /** The middle one, so that one wild try doesn't count. */
  get size() { return [...this.peaks].sort((a, b) => a - b)[this.peaks.length >> 1] ?? 0; }

  /** @returns true when one more was made. */
  see(s: Subject, dt: number): boolean {
    if (this.done) return false;
    const now = { jump: s.lift, duck: s.lift > 0.09 ? 0 : s.crouch * 0.95, step: Math.abs(s.offset), throw: Math.max(s.hands.left.speed, s.hands.right.speed) }[this.move], start = STARTS[this.move];
    if (now < start) this.falling = false;
    if (this.falling || (!this.top && now < start)) return false;
    this.top = Math.max(this.top, now); this.since += dt;
    // It is over once most of it has gone again.
    if (now > Math.max(start * 0.6, this.top * 0.45)) { if (this.since > 4) this.forget(); return false; }
    const { top } = this; this.forget(); this.falling = now >= start;
    if (top < start * 1.15 || top > MOST[this.move]) return false;
    this.peaks.push(top);
    return true;
  }
  private forget() { this.top = this.since = 0; }
}

export type Step = 'stand' | 'wide' | Move;
/** Seconds a pose is held for. */
const HOLD = 1.6;
/** Seconds in a good pose without having seen the legs, after which it makes do with the rest. */
const PATIENCE = 6;

/**
 * Takes someone through being measured: standing tall, then with both arms out, which shows every
 * length there is. An enhanced one goes on to watch them jump, duck, step and throw.
 */
export class Scan {
  readonly steps: Step[];
  private i = 0;
  private held = 0;
  private waited = 0;
  private probe: Probe | null = null;
  readonly moves: Partial<Moves> = {};

  constructor(private meter: Meter, body: boolean, moves: boolean) {
    this.steps = [...(body ? ['stand', 'wide'] as const : []), ...(moves ? ['jump', 'duck', 'step', 'throw'] as const : [])];
    if (body) meter.reset();
  }

  get step(): Step | null { return this.steps[this.i] ?? null; }
  /** How far through this step they are, from 0 to 1. */
  get progress() { return this.probe ? this.probe.peaks.length / TIMES : Math.min(1, this.held / HOLD); }
  get sizes(): Partial<Sizes> { return this.meter.sizes(); }
  get readings() { return this.meter.count; }
  /** The parts it never got to see. */
  get missing(): Part[] { const got = this.sizes; return PARTS.filter((p) => got[p] === undefined); }

  /** What they should do about how they stand, or '' when it is fine. */
  advice(s: Subject): string {
    if (!s.present) return 'Step into view';
    if (this.step !== 'stand' && this.step !== 'wide') return '';
    if (s.framing !== 'full' && this.waited < PATIENCE) return 'Step back until it can see your feet';
    if (!posed(this.step, s)) return this.step === 'stand' ? 'Stand tall, arms by your sides' : 'Hold both arms straight out to the sides';
    return '';
  }

  /** Once a frame. @returns what just happened, for a sound. */
  update(s: Subject, dt: number): 'count' | 'next' | null {
    const { step } = this;
    if (!step || !s.present) return null;
    if (step === 'stand' || step === 'wide') {
      const good = posed(step, s);
      if (good) this.waited += dt;
      // A wobble costs a little, not everything.
      this.held = good && (s.framing === 'full' || this.waited > PATIENCE) ? this.held + dt : Math.max(0, this.held - dt);
      if (this.held < HOLD) return null;
      this.next(); return 'next';
    }
    this.probe ??= new Probe(step);
    if (!this.probe.see(s, dt)) return null;
    if (!this.probe.done) return 'count';
    this.moves[step] = this.probe.size; this.next();
    return 'next';
  }
  /** Goes on without this one. */
  skip() { this.next(); }
  private next() { this.i++; this.held = this.waited = 0; this.probe = null; }
}

function posed(step: 'stand' | 'wide', { hands: { left: l, right: r } }: Subject) {
  if (!l.visible || !r.visible) return false;
  if (step === 'stand') return Math.max(l.fromY, r.fromY) < -0.55 && Math.max(Math.abs(l.fromX), Math.abs(r.fromX)) < 0.8;
  return Math.max(Math.abs(l.fromY), Math.abs(r.fromY)) < 0.38 && l.fromX < -0.75 && r.fromX > 0.75;
}
