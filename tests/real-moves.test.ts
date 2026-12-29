/** What a recording of a real person showed: moves that aren't shots, and shots that one camera only half sees. */
import { describe, expect, it } from 'vitest';
import { Lifted, ThrowReader, type Throw } from '../src/games/aim';
import { Bow, STRAIN, type BowHand } from '../src/games/archery/bow';
import { better } from '../src/games/baseball/hit';
import { PitchWatch, type LetGo } from '../src/games/baseball/pitch';
import { RollCheck } from '../src/games/bowling/arm';
import { PassWatch, ThrowingHand } from '../src/games/football-arm';
import { KickWatch, PATIENCE } from '../src/games/football-plays';
import { Club, type ClubHand } from '../src/games/golf/club';
import { VirtualBody } from '../src/motion/virtual-body';
import { MotionTracker } from '../src/motion/tracker';
import type { HandState, MotionEvent, Side } from '../src/motion/types';
import { ease, play, type P } from './film';
import { behind, HANG, mix, STANCES, throwing } from './strokes';

const DT = 1 / 30;
/** One hand goes from hanging to somewhere in front of the body and back, as quickly as a throw. */
const fidget = (to: P) => (t: number) => mix(HANG, to, ease((t - 1) / 0.25) - ease((t - 1.7) / 0.25));
/** Folding arms, clapping, pulling up a sleeve, and rubbing hands together. */
const FIDGETS: P[] = [{ x: -0.6, y: -0.45, z: 0.4 }, { x: -0.35, y: -0.5, z: 0.7 }, { x: -0.7, y: -0.65, z: 0.5 }, { x: -0.35, y: -0.6, z: 0.5 }];
const pitches = (stance: (t: number) => number, hand: (t: number) => P, second: boolean, kids = false) => {
  const w = new PitchWatch(), got: LetGo[] = []; play(stance, hand, behind, { second, each: (m, at) => { const p = w.read(m, DT, kids, at > 0.2); if (p) got.push(p); } }); return got;
};
const passes = (stance: (t: number) => number, hand: (t: number) => P, second: boolean) => {
  const w = new PassWatch(new ThrowingHand(() => 'right')), r = new ThrowReader(PATIENCE), got: (Throw | 'fake')[] = [];
  play(stance, hand, behind, { second, each: (m, at) => { const p = w.read(m, r.read(m.events, DT), DT, at > 0.2 && !got.length); if (p) got.push(p); } }); return got;
};

describe('throwing in football and baseball', () => {
  it('drops a quick arm from before a pitch would count, and does not save it for later', () => {
    const up = { fromY: 0.2, visible: true, vy: 0, ahead: null } as HandState, hands = { left: up, right: up }, went = { type: 'throw', hand: 'right', power: 0.7, ago: 0.03 } as MotionEvent;
    const count = (from: number) => { const w = new PitchWatch(); let n = 0; for (let i = 0; i < 60; i++) if (w.read({ events: i === 5 ? [went] : [], hands }, DT, false, i >= from)) n++; return n; };
    expect(count(0)).toBe(1); expect(count(8)).toBe(0);
  });
  it('sees every pitch and pass, however they stand, with one camera or two', { timeout: 30000 }, () => {
    for (const [name, stance] of Object.entries(STANCES)) for (const second of [false, true]) for (const aim of [{}, { yaw: 18 }, { yaw: -18 }, { up: -12 }, { time: 0.5 }]) {
      const who = `${name} ${second ? 2 : 1} ${JSON.stringify(aim)}`, pitch = pitches(stance, throwing(aim), second), [pass] = passes(stance, throwing(aim), second);
      expect(pitch.length, who).toBeGreaterThan(0); expect(pitch[0].hand, who).toBe('right');
      expect(pass, who).toMatchObject({ hand: 'right' });
    }
  });
  it('takes no notice of hands that are busy in front of the body', { timeout: 30000 }, () => {
    for (const to of FIDGETS) for (const second of [false, true]) for (const kids of [false, true]) {
      const who = `${JSON.stringify(to)} ${second ? 2 : 1} ${kids}`; expect(pitches(STANCES.square, fidget(to), second, kids), who).toEqual([]); if (!kids) expect(passes(STANCES.square, fidget(to), second), who).toEqual([]);
    }
  });
  it('gives a hand that went out of sight behind the head the benefit of the doubt', () => {
    const l = new Lifted(), at = (fromY: number, visible = true) => ({ left: { fromY: -1, visible: true }, right: { fromY, visible } });
    expect(l.up('right')).toBe(false); l.see(at(0.2), DT); expect(l.up('right')).toBe(true); expect(l.up('left')).toBe(false);
    for (let i = 0; i < 60; i++) l.see(at(-1, false), DT); expect(l.up('right')).toBe(true);
    for (let i = 0; i < 25; i++) l.see(at(-1), DT); expect(l.up('right')).toBe(false);
  });
  it('would sooner have a swing of both hands on the bat than a better timed twitch of one', () => {
    expect(better({ off: 0.3, both: true }, { off: 0.01, both: false })).toBe(true); expect(better({ off: 0.01, both: false }, { off: 0.3, both: true })).toBe(false);
    for (const both of [true, false]) { expect(better({ off: 0.1, both }, { off: -0.2, both })).toBe(true); expect(better({ off: 0.3, both }, { off: -0.2, both })).toBe(false); }
  });
});

describe('kicking', () => {
  const kicks = (act: (b: VirtualBody, i: number) => void, legs = true) => {
    const b = new VirtualBody(), m = new MotionTracker(), k = new KickWatch(); let n = 0;
    for (let i = 0; i < 150; i++) { act(b, i); const lm = b.step(DT); if (!legs) for (let j = 25; j < 33; j++) lm[j].visibility = 0; m.ingest(lm, b.aspect, i * DT); m.tick(i * DT, DT); m.drain(); if (k.read(m, DT) && i > 45) n++; }
    return n;
  };
  it('goes by the leg when the camera can see it, and by an arm only when it can’t', () => {
    const boot = (b: VirtualBody, i: number) => { b.style = 'kick'; if (i === 70) b.throw('right'); }, arm = (b: VirtualBody, i: number) => { b.style = 'under'; if (i === 70) b.throw('right'); };
    expect(kicks(boot)).toBe(1); expect(kicks(arm)).toBe(0); expect(kicks(arm, false)).toBeGreaterThan(0); expect(kicks(() => {})).toBe(0);
  });
});

describe('a bowling arm seen by one camera', () => {
  const roll = (angle: number, speed: number, forward?: number): MotionEvent => ({ type: 'swing', hand: 'right', style: 'under', angle, bend: 0, to: 0, speed, x: 0, y: 0, ago: 0.05, both: false, ...(forward && { forward }) }) as MotionEvent;
  const run = (e: MotionEvent, fromY: number) => { const c = new RollCheck(), hands = { left: { fromY: -1, visible: true }, right: { fromY, visible: true } }; let n = 0; for (let i = 0; i < 20; i++) if (c.update(i ? [] : [e], hands, DT)) n++; return n; };
  it('waits for the hand to come up in front, and not off to one side or slowly', () => {
    expect(run(roll(5, 9), 0.3)).toBe(1); expect(run(roll(5, 9), -0.7)).toBe(0); expect(run(roll(50, 9), 0.3)).toBe(0); expect(run(roll(5, 3), 0.3)).toBe(0);
  });
  it('believes two cameras straight away', () => { expect(run(roll(50, 3, 6), -0.9)).toBe(1); });
});

const bow = (x: number, y: number, over: Partial<BowHand> = {}): BowHand => ({ fromX: x, fromY: y, visible: true, sure: 0.95, ...over });
const hold = (b: Bow, n: number, left: BowHand, right: BowHand, time = 1) => { let gone = 0; for (let i = 0; i < n; i++) if (b.update({ left, right }, DT, time)) gone++; return gone; };

describe('a bow whose string hand can’t be seen', () => {
  it('is drawn once that hand has gone behind the head, wherever the camera guesses it is', () => {
    for (const guess of [bow(0.2, -0.9, { sure: 0.1 }), bow(0.1, 0.2, { sure: 0.3 }), bow(0, 0, { visible: false })]) {
      const b = new Bow(); hold(b, 15, bow(-0.3, 0.3), bow(-0.25, 0.3)); expect(hold(b, 45, bow(-0.3, 0.3), guess)).toBe(1);
    }
  });
  it('isn’t drawn when that hand was really dropped, or both were', () => {
    const b = new Bow(); hold(b, 15, bow(-0.3, 0.3), bow(-0.25, 0.3)); expect(hold(b, 45, bow(-0.3, 0.3), bow(0.3, -0.9))).toBe(0);
    const c = new Bow(); hold(c, 15, bow(-0.3, 0.3), bow(-0.25, 0.3)); expect(hold(c, 45, bow(-0.3, -0.9, { sure: 0.1 }), bow(0.3, -0.9, { sure: 0.1 }))).toBe(0);
  });
});

describe('where a bow points', () => {
  it('waits for the bow to be raised before it says where straight ahead is', () => {
    const b = new Bow(); hold(b, 15, bow(-0.5, -0.2), bow(-0.45, -0.2)); hold(b, 20, bow(-0.3, 0.3), bow(-0.25, 0.3)); hold(b, 10, bow(-0.3, 0.3), bow(0.4, 0.3));
    expect(b.state).toBe('drawn'); expect(Math.hypot(b.aim.x, b.aim.y)).toBeLessThan(0.03);
  });
  it('starts again from the middle after a first draw that came to nothing', () => {
    const b = new Bow(); hold(b, 15, bow(-0.3, 0.3), bow(-0.25, 0.3)); hold(b, 10, bow(-0.1, 0.3), bow(0.6, 0.3), 3); expect(b.aim.x).toBeGreaterThan(0.1);
    hold(b, 5, bow(-0.3, -0.9), bow(0.3, -0.9), 3); expect(b.state).toBe('down'); expect(b.aim).toEqual({ x: 0, y: 0 });
  });
  /** How far the aim goes when the front wrist moves the same distance, some way into holding a drawn bow. */
  const moved = (strain: number, wait: number) => { const b = new Bow('left', strain); hold(b, 15, bow(-0.3, 0.3), bow(-0.25, 0.3), 3); hold(b, 5 + wait, bow(-0.3, 0.3), bow(0.4, 0.3), 3); const from = b.aim.x; hold(b, 12, bow(-0.2, 0.3), bow(0.4, 0.3), 3); expect(b.state).toBe('drawn'); return b.aim.x - from; };
  it('moves further for the same wrist the longer a bow is held, and least of all for Kids', () => {
    const [kids, usual, pro] = STRAIN; expect(kids).toBeLessThan(usual); expect(usual).toBeLessThan(pro);
    for (const s of STRAIN) { expect(moved(s, 5)).toBeGreaterThan(moved(0, 5) * (1 + s * 0.35)); expect(moved(s, 60)).toBeGreaterThan(moved(s, 5) * (1 + s * 0.25)); expect(moved(s, 60)).toBeLessThan(moved(0, 60) * (1 + s)); }
  });
  it('doesn’t wander off from a hand that keeps still', () => {
    const b = new Bow('left', STRAIN[2]); hold(b, 15, bow(-0.3, 0.3), bow(-0.25, 0.3), 3); hold(b, 5, bow(-0.1, 0.3), bow(0.6, 0.3), 3); hold(b, 15, bow(-0.1, 0.3), bow(0.6, 0.3), 3);
    const { x } = b.aim; hold(b, 50, bow(-0.1, 0.3), bow(0.6, 0.3), 3); expect(b.state).toBe('drawn'); expect(b.aim.x).toBeCloseTo(x, 2);
  });
});

describe('a golf club that was never swung', () => {
  const at = (round: number, z?: number, up = 0): Record<Side, ClubHand> => { const h = { fromX: 0.5 + Math.sin(round) * 0.9, fromY: -1.1 + up + (1 - Math.cos(round)) * 1.24, visible: true, ...(z !== undefined && { room: { x: 0, y: 0, z } as HandState['room'] }) }; return { left: h, right: h }; };
  const run = (c: Club, seconds: number, f: (t: number) => Record<Side, ClubHand>) => { let n = 0; for (let t = 0; t < seconds; t += 1 / 60) if (c.update(f(t), 1 / 60)) n++; return n; };
  it('doesn’t hit when it comes back down and stops at the ball', () => {
    const c = new Club(); run(c, 0.6, () => at(0)); expect(run(c, 3, (t) => at(1.4 * (ease(t / 0.8) - ease((t - 1) / 0.7))))).toBe(0);
  });
  it('hits when it goes on through', () => {
    const c = new Club(); run(c, 0.6, () => at(0)); expect(run(c, 2, (t) => at(1.4 * ease(t / 0.8) - 2.8 * ease((t - 1) / 0.6)))).toBe(1); expect(c.power).toBeGreaterThan(0.6);
  });
  it('doesn’t take hands on their way down to a putt for one', () => {
    const c = new Club(0.55); run(c, 0.6, () => at(0, 0.7, 0.4)); expect(run(c, 2, (t) => at(0, 0.7 - 0.2 * ease(t / 0.8), 0.4 * (1 - ease(t / 0.8))))).toBe(0);
  });
});
