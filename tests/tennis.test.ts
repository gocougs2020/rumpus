import { afterEach, describe, expect, it, vi } from 'vitest';
import { seeded } from '../src/engine/stage';
import { Strokes, type Stroke } from '../src/games/stroke';
import { tennis } from '../src/games/tennis';
import { HALF, isOver, LONG, NET, other, reply, Rival, RULES, serverOf, Shot, STAND, swungFrom, type End } from '../src/games/tennis/rally';
import { arcade, type Played } from './arcade';
import { filmed, shaky, stroke, watch, type Moment } from './one-camera';

/** A forehand is brought back out to the side and swung across, and a backhand the other way. */
const swing = (kind: 'forehand' | 'backhand', { turn = 0, time = 0.4, at = 1.6, hand = 'right' as 'left' | 'right' } = {}) => { const s = hand === 'right' ? 1 : -1; return kind === 'forehand' ? stroke(1.9 * s, -0.8 * s, { low: 0.95, high: 1.4, turn: turn * s, time, at, hand }) : stroke(-1.6 * s, 1.2 * s, { low: 0.95, high: 1.4, turn: turn * s, time, at, hand }); };
function strokes(act: (t: number) => Moment, seconds: number, noise = 0.012, seed = 7) { const s = new Strokes(4.5), got: (Stroke & { at: number })[] = []; watch(seconds, act, (m, t, dt) => { const k = s.update(m.hands, dt); if (k) got.push({ ...k, at: t - k.ago }); }, { noise, seed }); return got; }

describe('a tennis stroke in front of one camera', () => {
  it('is seen at the right moment, either side and either hand, however they stand', () => {
    for (const kind of ['forehand', 'backhand'] as const) for (const hand of ['right', 'left'] as const) for (const turn of kind === 'forehand' ? [0, 0.4, 0.75, 1.1] : [0, -0.4, -0.75, -1.1]) for (const time of [0.25, 0.4, 0.6]) for (const noise of [0.006, 0.02]) {
      const said = `${kind} ${hand} ${turn} ${time} ${noise}`, got = strokes(swing(kind, { turn, time, hand }), 1.75 + time, noise).filter((k) => k.at > 1.55);
      expect(got, said).toHaveLength(1); expect(got[0].hand, said).toBe(hand); expect(Math.abs(got[0].at - 1.6 - time / 2), said).toBeLessThan(0.17);
    }
  });
  it('tells a forehand from a backhand, either hand, and even for someone turned the wrong way', () => {
    for (const kind of ['forehand', 'backhand'] as const) for (const hand of ['right', 'left'] as const) for (const turn of kind === 'forehand' ? [0, 0.4, 0.75, 1.1] : [0, -0.4, -0.75, -1.1, 0.4, 0.7]) for (const time of [0.25, 0.4, 0.6]) {
      const k = strokes(swing(kind, { turn, time, hand }), 1.75 + time).find((g) => g.at > 1.55)!, side = (kind === 'forehand') === (hand === 'right') ? 1 : -1;
      for (const usual of [1, -1] as const) expect(swungFrom(k, usual), `${kind} ${hand} ${turn} ${time}`).toBe(side);
    }
    for (const usual of [1, -1] as const) expect(swungFrom({ way: { x: 0.1, y: 0.99 }, from: { x: 0.1, y: 0 } }, usual)).toBe(usual);
  });
  it('is not seen in someone who is standing about', () => { for (const seed of [3, 41, 977]) expect(strokes(() => ({}), 12, 0.02, seed)).toEqual([]); });
});

describe('the ball', () => {
  it('goes over the net, lands where it was sent, and comes up to be hit', () => {
    for (const r of Object.values(RULES)) for (const by of [0, 1] as End[]) for (const off of [-1, -0.4, 0, 0.6]) for (const side of [1, -1] as const) for (const hard of [0.6, 1, 1.3]) {
      const d = by ? -1 : 1, s = reply(r, by, { x: 1, y: 1.2, z: d * STAND }, side, off, hard, 0); let net = Infinity;
      for (let t = 0; t < s.lands; t += 0.01) { const p = s.at(t); if (Math.abs(p.z) < 0.25) net = Math.min(net, p.y); } expect(net).toBeGreaterThan(NET);
      const at = s.at(s.lands); expect(at.y).toBeCloseTo(0, 5); expect(at.z * d).toBeLessThan(-3); expect(s.due).toBeGreaterThan(s.lands); expect(s.at(s.due).x).toBeCloseTo(s.meets, 5);
      if (!r.strict) expect(s.out).toBe(false);
    }
  });
  it('is pulled across by an early swing and goes the other way with a late one', () => {
    const x = (by: End, side: 1 | -1, off: number) => reply(RULES.standard, by, { x: 0, y: 1, z: by ? -STAND : STAND }, side, off, 1, 0).to.x;
    expect(x(0, 1, -0.7)).toBeLessThan(-1); expect(x(0, 1, 0.7)).toBeGreaterThan(1); expect(x(0, -1, -0.7)).toBeGreaterThan(1); expect(x(0, 1, 0)).toBeCloseTo(0);
    // From the other end, their left is the other way.
    expect(x(1, 1, -0.7)).toBeGreaterThan(1);
  });
  it('only goes out for Pro, and only when it is wild', () => { const from = { x: 3.5, y: 1, z: STAND }; expect(reply(RULES.pro, 0, from, 1, 1, 1, 0).out).toBe(true); expect(reply(RULES.pro, 0, from, 1, 0.1, 1, 0).out).toBe(false); expect(new Shot(0, from, { x: 0, z: -LONG - 1 }, 1).out).toBe(true); expect(new Shot(0, from, { x: HALF + 1, z: -6 }, 1).out).toBe(true); });
  it('stays on its own side when it hits the net', () => { for (const by of [0, 1] as End[]) { const d = by ? -1 : 1, s = new Shot(by, { x: 0, y: 1, z: d * STAND }, { x: 0, z: -d * 6 }, 1.2, true); for (let t = 0; t < 3; t += 0.05) { expect(s.at(t).z * d).toBeGreaterThan(-0.01); expect(s.at(t).y).toBeGreaterThan(0.1); } } });
});

describe('the rules', () => {
  it('ends at seven with two to spare, or at ten', () => { expect(isOver([7, 5])).toBe(true); expect(isOver([7, 6])).toBe(false); expect(isOver([6, 0])).toBe(false); expect(isOver([8, 6])).toBe(true); expect(isOver([9, 10])).toBe(true); });
  it('gives everyone two serves running after the first', () => { expect([0, 1, 2, 3, 4, 5, 6, 7].map((n) => serverOf([n, 0]))).toEqual([0, 1, 1, 0, 0, 1, 1, 0]); expect(other(0)).toBe(1); });
  it('has rivals who reach what is near, are caught out on the wrong side, and slip up now and then', () => {
    const r = RULES.standard, tries = (meets: number, x = 0) => { const rand = seeded(9); let back = 0, bad = 0; for (let i = 0; i < 300; i++) { const v = new Rival(r, rand), s = Object.assign(v, { x }) && new Shot(0, { x: 0, y: 1, z: STAND }, { x: meets, z: -8 }, r.time); v.see(s); while (s.t < s.due) { s.t += 1 / 30; v.step(1 / 30); } const k = v.play(1, s, s.at(), 0, 3); if (k) { back++; if (k.netted || k.out) bad++; } } return { back, bad }; };
    const near = tries(0.5), far = tries(HALF - 0.1, -3); expect(near.back).toBe(300); expect(near.bad).toBeGreaterThan(5); expect(near.bad).toBeLessThan(60); expect(far.back).toBe(0);
  });
});

interface Inside { state: string; turn: End; due: number; shot: Shot | null; points: [number, number]; seats: { side: 1 | -1; x: number }[] }
/** Someone at the keyboard who swings about when they should, give or take `spread` seconds, and steps across to the wide ones. */
function keen(spread: number, seed: number, who: (e: End) => number = () => 0) {
  const rand = seeded(seed); let done: unknown = null, off = 0;
  return ({ game, bodies }: Played) => {
    const g = game as unknown as Inside; if (g.state !== 'serve' && g.state !== 'rally') return;
    const key = g.shot ?? `${g.points}`, b = bodies[who(g.turn)]; if (!b || (g.turn === 1 && bodies.length < 2)) return;
    if (g.shot) { const side = g.turn ? -1 : 1, want = (g.shot.meets - side * g.seats[g.turn].side * 1.1) * side; b.lane = want > 1.2 ? 1 : want < -1.2 ? -1 : 0; }
    if (key === done) return; if (!off) off = 0.16 + (rand() * 2 - 1) * spread; if (g.due <= off) { done = key; off = 0; b.throw(g.seats[g.turn].side > 0 ? 'right' : 'left'); }
  };
}

describe('Match Point', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('is won by good timing on every level, and lost by none at all', () => {
    for (const level of ['kids', 'standard', 'pro']) { const o = { kids: level === 'kids', pro: level === 'pro' }, p = arcade(tennis, o); p.go(600, keen(0.05, 3)); expect(p.note, level).toMatch(/^You won/); expect(p.scores![0]).toBeGreaterThan(900); p.close(); }
    // Nobody there at all: it still comes to an end.
    for (const level of ['kids', 'standard']) { const p = arcade(tennis, { kids: level === 'kids' }); p.go(400); expect(p.note, level).toMatch(/^The rivals won/); expect(p.scores![0]).toBeLessThan(400); p.close(); }
  });
  it('can be played by two against each other', () => { const p = arcade(tennis, { players: 2 }); p.go(1500, keen(0.24, 11, (e) => e)); expect(p.scores).toHaveLength(2); const [a, b] = p.scores!; expect(isOver([a, b])).toBe(true); p.close(); });
  it('can be played in front of one camera, whichever way they stand', () => {
    for (const [turn, seed] of [[0, 7], [0.7, 13]]) {
      const shake = shaky(77, 0.012); let from = -9, done: unknown = null, act = swing('forehand', { turn, at: 0.75 });
      const p: ReturnType<typeof arcade> = arcade(tennis, { seed, film: (t) => {
        if (t < 0) return filmed({}, shake); const g = p.game as unknown as Inside, key = g.shot ?? `${g.points}`;
        if (g.turn === 0 && (g.state === 'serve' || g.state === 'rally') && key !== done && t - from > 1.6 && g.due < 0.95) { done = key; from = t; act = swing(g.seats[0].side > 0 ? 'forehand' : 'backhand', { turn: g.seats[0].side > 0 ? turn : 0, at: g.due - 0.2 }); }
        return filmed(act(Math.min(3, t - from)), shake);
      } });
      p.go(700); expect(p.scores, `${turn}`).not.toBeNull(); expect(p.scores![0], `${turn}: ${p.note}`).toBeGreaterThan(450); p.close();
    }
  });
});
