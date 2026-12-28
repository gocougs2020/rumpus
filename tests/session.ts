import { MotionTracker } from '../src/motion/tracker';
import { TwoViews } from '../src/motion/two-views';
import { person, type P, type Swing } from './film';
import { ADULT, camera, dice, figure, habits, playing, shoot, type Build, type Cam, type V } from './room';

export interface Room { main: Cam; second: Cam; bias: [Map<number, V>, Map<number, V>]; rand: () => number }
/** A room set up the way people do it: roughly. `yaw` is how far round the second camera is, at most and at least. */
export function room(seed: number, { yaw = [33, 117], bias = 0.012, right = true, aim = 0.95 }: { yaw?: [number, number]; bias?: number; right?: boolean; aim?: number } = {}): Room {
  const r = dice(seed * 31), side = right ? 1 : -1, [lo, hi] = yaw;
  const main = camera({ far: 2.6 + r() * 0.4, high: 1.25 + r() * 0.55, aim: aim + r() * 0.1, roll: r() * 2, lens: 1.25 * Math.exp(r() * 0.18) });
  const second = camera({ yaw: side * ((lo + hi) / 2 + (r() * (hi - lo)) / 2), far: 2.6 + r() * 0.5, high: 0.95 + r() * 0.45, aim: aim - 0.05 + r() * 0.1, roll: r() * 4, off: r() * 3, aspect: 9 / 16, lens: 0.72 * Math.exp(r() * 0.18) });
  return { main, second, bias: [habits(r, bias), habits(r, bias)], rand: r };
}
/** Someone who has been playing for a while in front of both cameras, and then makes the movements asked for. */
export class Session {
  readonly views = new TwoViews(); readonly tracker = new MotionTracker(); t = 0;
  private strays = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
  private sent: { t: number; lm: ReturnType<typeof shoot> }[] = [];
  constructor(readonly room: Room, readonly o: { fps?: number; late?: number; build?: Build; shake?: number; /** How far off a camera keeps guessing what it can't see, in picture heights. */ stray?: number } = {}) { this.views.tell(0); }
  /** One picture from each camera. */
  film(body: Map<number, V>, hidden: number[] = [], lost: number[] = []) {
    const { main, second, bias, rand } = this.room, { fps = 30, late = 0, shake = 0.004, stray = 0 } = this.o;
    // Each time it loses sight of something it makes the same mistake for as long as that lasts.
    if (stray) [hidden, lost].forEach((h, i) => { const was = this.strays[i]; if (!h.length) this.strays[i] = { x: 0, y: 0 }; else if (!was.x) { const a = Math.PI * rand(); this.strays[i] = { x: stray * Math.cos(a), y: stray * Math.sin(a) }; } });
    this.t += 1 / fps;
    const front = shoot(body, main, { rand, shake, bias: bias[0], hidden, stray: this.strays[0] });
    this.sent.push({ t: this.t, lm: shoot(body, second, { rand, shake, bias: bias[1], hidden: lost, stray: this.strays[1] }) });
    const now = this.sent[this.sent.length - 1 - late];
    if (now) this.views.see(now.lm, second.aspect, now.t);
    if (this.sent.length > 12) this.sent.shift();
    // As long as it takes, or how busy the computer is would decide which picture it is ready by.
    this.views.settleRig(Infinity);
    const { lm, depth } = this.views.join(front, main.aspect, this.t);
    this.tracker.ingest(lm, main.aspect, this.t, depth); this.tracker.tick(this.t, 1 / fps); this.tracker.drain();
    return { lm, depth };
  }
  play(seconds: number, how: Parameters<typeof playing>[1] = {}) { const from = this.t; while (this.t - from < seconds) this.film(figure(this.o.build ?? ADULT, playing(this.t, how))); return this; }
  /** One stroke, timed as in `strokes.ts`. Gives back every swing that was read. */
  stroke(turn: (t: number) => number, hand: (t: number) => P, hides: (turn: number, hand: P) => number[], other?: (t: number) => P) {
    const fps = this.o.fps ?? 30, swings: (Swing & { at: number })[] = [];
    this.tracker.recenterNow();
    for (let i = 0; i < 3.2 * fps; i++) {
      const at = i / fps - 1.2; this.film(person(turn(at), hand(at), other?.(at)), hides(turn(at), hand(at)));
      for (const e of this.tracker.events) if (e.type === 'swing') swings.push({ ...e, at: at - e.ago });
    }
    return swings;
  }
}
