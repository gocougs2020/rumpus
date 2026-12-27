import { describe, expect, it } from 'vitest';
import { MotionTracker, type Due } from '../src/motion/tracker';
import { VirtualBody } from '../src/motion/virtual-body';

const FPS = 30;
/** Someone who stands still, then does what `act` says while the game gives the same hint every frame. */
function play(act: (b: VirtualBody, frame: number) => void, hint?: [Due | null, number?], o: { seconds?: number; kids?: boolean; feet?: boolean } = {}) {
  const b = new VirtualBody(), m = new MotionTracker(), seen: string[] = [];
  m.kidsMode = !!o.kids;
  let seed = 7;
  const noise = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 0.003; };
  for (let i = -FPS * 4; i < FPS * (o.seconds ?? 1.5); i++) {
    if (i >= 0) act(b, i);
    const lm = b.step(1 / FPS), t = (i + FPS * 4) / FPS;
    for (const p of lm) { p.x += noise(); p.y += noise(); }
    if (o.feet === false) for (const k of [25, 26, 27, 28]) lm[k].visibility = 0;
    m.ingest(lm, b.aspect, t); m.tick(t, 1 / FPS); m.drain();
    if (i >= 0) { seen.push(...m.events.map((e) => e.type)); if (hint) m.expect(...hint); }
  }
  return { seen, m, count: (type: string) => seen.filter((s) => s === type).length };
}
const hop = (height: number) => (b: VirtualBody, i: number) => { if (i === 10) b.jump(height); };
const dip = (depth: number) => (b: VirtualBody, i: number) => { b.depth = depth; b.duck = i >= 10 && i < 30; };
/** The smallest move that counts, searched in steps of a hundredth. */
const smallest = (act: (n: number) => (b: VirtualBody, i: number) => void, type: string, hint?: [Due | null, number?], kids = false, feet = true) => {
  for (let n = 0.05; n < 1.2; n += 0.01) if (play(act(n), hint, { kids, feet }).count(type)) return n;
  return 9;
};

describe('a move the game is waiting for', () => {
  for (const [move, act] of [['jump', hop], ['duck', dip]] as const) {
    it(`counts a smaller ${move} when one is due, and wants a bigger one when it isn't`, () => {
      const plain = smallest(act, move), due = smallest(act, move, [move, 0]), other = smallest(act, move, [null]);
      expect(due).toBeLessThan(plain - 0.02);
      expect(other).toBeGreaterThan(plain);
      expect(other).toBeLessThan(plain * 1.25);
    });
    it(`still reads an ordinary ${move} at a moment when none is due`, () => {
      expect(play(act(move === 'jump' ? 0.55 : 1), [null]).count(move)).toBe(1);
    });
    it(`never asks more of a child for a ${move}`, () => {
      expect(smallest(act, move, [null], true)).toBeCloseTo(smallest(act, move, undefined, true), 5);
    });
    it(`helps only as a ${move} gets near`, () => {
      expect(smallest(act, move, [move, 3])).toBeCloseTo(smallest(act, move, [null]), 5);
      expect(smallest(act, move, [move, 0.8])).toBeGreaterThan(smallest(act, move, [move, 0]) - 1e-9);
    });
  }
  it('helps with a jump when the camera can\'t see the feet', () => {
    expect(smallest(hop, 'jump', ['jump', 0], false, false)).toBeLessThan(smallest(hop, 'jump', undefined, false, false));
  });
  it('forgets a hint the game stops repeating', () => {
    const m = play(() => {}, ['jump', 0]).m as unknown as { hinted(move: Due): number; clock: number };
    expect(m.hinted('jump')).toBeCloseTo(0.8);
    m.clock += 0.3;
    expect(m.hinted('jump')).toBe(1);
  });
});

describe('the game does not play itself', () => {
  for (const kids of [false, true]) for (const feet of [false, true]) for (const move of ['jump', 'duck', 'throw'] as const) {
    it(`${move} due the whole time (${kids ? 'kids' : 'standard'}, ${feet ? 'feet seen' : 'no feet'}): standing, stepping and running are not one`, () => {
      expect(play(() => {}, [move, 0], { seconds: 8, kids, feet }).count(move)).toBe(0);
      expect(play((b, i) => { b.lane = ([0, 1, 0, -1] as const)[Math.floor(i / 25) % 4]; }, [move, 0], { seconds: 8, kids, feet }).count(move)).toBe(0);
      const running = (b: VirtualBody) => { b.run = true; };
      expect(play(running, [move, 0], { seconds: 8, kids, feet }).count(move)).toBeLessThanOrEqual(play(running, undefined, { seconds: 8, kids, feet }).count(move));
    });
  }
  it('does not end a duck because the hint moved on', () => {
    const b = new VirtualBody(), m = new MotionTracker(), seen: string[] = [];
    b.depth = 0.62;
    for (let i = 0; i < 220; i++) {
      b.duck = i > 150;
      m.ingest(b.step(1 / FPS), b.aspect, i / FPS); m.tick(i / FPS, 1 / FPS); m.drain();
      seen.push(...m.events.map((e) => e.type));
      if (i < 175) m.expect('duck', 0); else m.expect(null);
    }
    expect(seen.filter((s) => s === 'duck' || s === 'stand')).toEqual(['duck']);
  });
});
