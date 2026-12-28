import { afterEach, describe, expect, it, vi } from 'vitest';
import { disc } from '../src/games/disc';
import { advise, basket, Disc, DISCS, GIVEN, type Plan } from '../src/games/disc/flight';
import { Flinger, type Fling } from '../src/games/disc/fling';
import { HOLES } from '../src/games/disc/holes';
import { grow, pinOf } from '../src/games/links/hole';
import { arcade } from './arcade';
import { filmed, shaky, stroke, watch, type Moment } from './one-camera';

const CALM = { x: 0, z: 0, power: 0 };
/** A throw: across the body and round for a backhand, or from out at the side for a forehand. Left hands do the same the other way round. */
function motion(grip: 'backhand' | 'forehand', { hand = 'right' as 'left' | 'right', turn = 0, time = 0.4, at = 1.6 } = {}) {
  const s = hand === 'right' ? 1 : -1; return grip === 'backhand' ? stroke(-1.9 * s, 0.9 * s, { low: 1.22, high: 1.32, hand, turn: turn * s, time, at }) : stroke(1.9 * s, -0.6 * s, { low: 1.1, high: 1.2, hand, turn: turn * s, time, at });
}
/** Reads what the camera saw, for as long as the game would: until the disc has gone. */
function flings(act: (t: number) => Moment, seconds = 3.2, noise = 0.012, seed = 7, f = new Flinger()) {
  const got: (Fling & { at: number })[] = []; watch(seconds, act, (m, t, dt) => { if (got.length) return; const k = f.update(m.hands, dt); if (k) got.push({ ...k, at: t - k.ago }); }, { noise, seed }); return got;
}

describe('a disc thrown in front of one camera', () => {
  it('is read once, on time, with the right hand and grip, however they stand', () => {
    for (const grip of ['backhand', 'forehand'] as const) for (const hand of ['right', 'left'] as const) for (const turn of grip === 'backhand' ? [0.5, 0, -0.4, -0.75, -1.1] : [-0.4, 0, 0.4, 0.75, 1.1]) for (const time of [0.25, 0.4, 0.6]) for (const noise of [0.006, 0.02]) {
      const said = `${grip} ${hand} ${turn} ${time} ${noise}`, got = flings(motion(grip, { hand, turn, time }), 3.2, noise);
      expect(got, said).toHaveLength(1); expect(got[0].grip, said).toBe(grip); expect(got[0].hand, said).toBe(hand); expect(Math.abs(got[0].at - 1.6 - time / 2), said).toBeLessThan(0.17); expect(got[0].hard).toBe(1);
    }
  });
  it('does not go when the arm is only lifted, held, or put down again', () => {
    for (const seed of [3, 41, 977]) {
      expect(flings(() => ({}), 6, 0.02, seed)).toEqual([]);
      // Up and back, held for two seconds, and down by their side again.
      expect(flings((t) => motion('backhand', { at: 1.6 })(Math.min(t, 1.55)), 5, 0.02, seed)).toEqual([]);
    }
  });
  it('knows a hard throw from a soft one, once it has seen a few', () => {
    for (const turn of [0, -0.75]) { const f = new Flinger(), throwIt = (time: number) => flings(motion('backhand', { turn, time }), 3.2, 0.008, 7, f)[0].hard; for (let i = 0; i < 3; i++) throwIt(0.4); const usual = throwIt(0.4); expect(Math.abs(usual - 1)).toBeLessThan(0.1); expect(throwIt(0.28), `${turn}`).toBeGreaterThan(1.12); expect(throwIt(0.6), `${turn}`).toBeLessThan(0.9); }
  });
});

/** Plays one hole as the game suggests, always bending the same way, and says how many throws it took. */
function round(i: number, curl: number, off = () => ({ aim: 0, hard: 1 })) {
  const h = HOLES[i], d = new Disc(h, grow(h, 90 + i), CALM, basket(false, false)); let n = 0;
  while (n < 12) {
    const from = { x: d.x, z: d.z }, p = advise(h, d.x, d.z, curl), o = off(); d.throw(p.disc, p.far, p.aim + o.aim, curl, o.hard); n++;
    for (let k = 0; k < 60 * 20 && !['still', 'in', 'wet'].includes(d.phase); k++) d.step(1 / 60);
    if (d.phase === 'in') return n; expect(['still', 'wet']).toContain(d.phase);
    if (d.phase === 'wet') { n++; Object.assign(d, from, { phase: 'still' }); }
    const [x, z] = pinOf(h); if (Math.hypot(x - d.x, z - d.z) < GIVEN) return n + 1;
  }
  return n;
}

describe('Chain Reaction', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('has holes that can be played in par with one grip or the other', () => { HOLES.forEach((h, i) => { const best = Math.min(round(i, -1), round(i, 1)); expect(best, h.name).toBeLessThanOrEqual(h.par); expect(best, h.name).toBeGreaterThan(1); }); });
  it('costs throws to be wild', () => { let k = 0; const wild = () => ({ aim: k++ % 2 ? 0.2 : -0.2, hard: k % 3 ? 0.8 : 1.2 }), sum = (w?: typeof wild) => HOLES.reduce((n, _, i) => n + round(i, -1, w), 0); expect(sum(wild)).toBeGreaterThan(sum() + 4); });
  it('bends the way it is thrown, and lands in the same place either way when aimed for it', () => {
    const open = { ...HOLES[0], path: [[0, 0], [0, -200]] as [number, number][] }, land = (aim: number, curl: number) => { const d = new Disc(open, [], CALM, 1); d.throw(DISCS[2], 60, aim, curl); for (let i = 0; i < 600; i++) d.step(1 / 60); return d; };
    expect(land(0, 1).x).toBeGreaterThan(9); expect(land(0, -1).x).toBeLessThan(-9);
    const p = [1, -1].map((c) => { const a = advise({ ...open, path: [[0, 0], [0, -60]] }, 0, 0, c), d = new Disc(open, [], CALM, 1); d.throw(a.disc, a.far, a.aim, c); for (let i = 0; i < 600; i++) d.step(1 / 60); return d; }); for (const d of p) { expect(Math.abs(d.x)).toBeLessThan(2.2); expect(Math.abs(d.z + 60)).toBeLessThan(2.5); }
  });
  it('catches a putt in the chains, but not one that is far too hard, too soft or wide', () => {
    const h = HOLES[0], [x, z] = pinOf(h), putt = (far: number, hard = 1, off = 0) => { const d = new Disc(h, [], CALM, basket(false, false)); d.x = x; d.z = z + far; const p = advise(h, d.x, d.z, 1); expect(p.putt).toBe(true); d.throw(p.disc, p.far, p.aim + off, 1, hard); for (let i = 0; i < 900; i++) d.step(1 / 60); return d.phase; };
    for (const far of [3, 6, 9, 12.5]) { expect(putt(far), `${far}`).toBe('in'); expect(putt(far, 0.9), `${far}`).toBe('in'); expect(putt(far, 1.15), `${far}`).toBe('in'); expect(putt(far, 1.6), `${far}`).toBe('still'); } expect(putt(10, 0.6)).toBe('still'); expect(putt(10, 1, 0.25)).toBe('still');
  });

  interface Inside { shot: Plan; state: string; who: { curl: number }; }
  const seatsOf = (game: unknown) => (game as { seats: Inside[] }).seats;
  it('has two play the same hole at once, each with their own grip', () => {
    const p = arcade(disc, { players: 2 }), last = [0, 0];
    p.go(900, ({ bodies, t, game }) => seatsOf(game).forEach((s, i) => { if (s.state === 'ready' && t - last[i] > 4 + i) { last[i] = t; bodies[i].throw(i ? 'left' : 'right'); } }));
    expect(p.ctx.stage.views).toHaveLength(2); expect(seatsOf(p.game).map((s) => s.who.curl)).toEqual([-1, 1]); expect(p.scores).toHaveLength(2); for (const s of p.scores!) expect(s).toBeGreaterThan(200); p.close();
  });
  it('can be played from the keyboard by one, or by three in turn', () => {
    for (const players of [1, 3]) for (const hand of ['right', 'left'] as const) {
      const p = arcade(disc, { players, turns: players > 1 }); let last = 0;
      p.go(700, ({ bodies, t, game }) => { if (seatsOf(game)[0].state === 'ready' && t - last > 4) { last = t; bodies[0].throw(hand); } });
      expect(p.scores, `${players} ${hand}`).toHaveLength(players); for (const s of p.scores!) expect(s).toBeGreaterThan(200); expect(seatsOf(p.game)[0].who.curl).toBe(hand === 'right' ? -1 : 1); expect(p.calls).toEqual(players > 1 ? [1, 2, 0, 1, 2, 0, 1, 2] : []); p.close();
    }
  });
  it('can be played in front of one camera, whichever way they face', () => {
    for (const [grip, turn] of [['backhand', 0], ['backhand', -0.75], ['forehand', 0.5]] as const) {
      const shake = shaky(77, 0.012); let from = -9; const act = motion(grip, { turn, at: 1.2 });
      const p: ReturnType<typeof arcade> = arcade(disc, { film: (t) => { if (t < 0) return filmed({}, shake); if (seatsOf(p.game)[0].state === 'ready' && t - from > 3.6) from = t; return filmed(act(Math.min(3.6, t - from)), shake); } });
      p.go(400); expect(p.scores, `${grip} ${turn}`).not.toBeNull(); expect(p.scores![0], `${grip} ${turn}: ${p.note}`).toBeGreaterThan(200); p.close();
    }
  });
});
