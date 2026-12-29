import { describe, expect, it } from 'vitest';
import { bowl, Rack } from '../src/games/bowling/pins';
import { BowlingArm } from '../src/games/bowling/arm';
import { scoreCard } from '../src/games/bowling/score';

const repeat = (n: number, ...rolls: number[]) => Array.from({ length: n }, () => rolls).flat();

describe('ten-pin scoring', () => {
  it('scores the well-known games', () => {
    expect(scoreCard(repeat(12, 10))).toMatchObject({ score: 300, done: true });
    expect(scoreCard([...repeat(10, 5, 5), 5])).toMatchObject({ score: 150, done: true });
    expect(scoreCard(repeat(10, 9, 0))).toMatchObject({ score: 90, done: true });
    expect(scoreCard([10, 7, 3, 9, 0, 10, 0, 8, 8, 2, 0, 6, 10, 10, 10, 8, 1])).toMatchObject({ score: 167, done: true });
  });
  it('waits for bonus balls, and knows which ball is next', () => {
    const c = scoreCard([10, 3]);
    expect(c.frames[0].total).toBeNull(); expect(c).toMatchObject({ frame: 1, ball: 1, up: 7, done: false });
    expect(scoreCard([10, 3, 4]).frames[0].total).toBe(17);
    expect(scoreCard([])).toMatchObject({ frame: 0, ball: 0, up: 10, score: 0 });
  });
  it('gives a third ball in the last frame only for a strike or a spare', () => {
    expect(scoreCard([...repeat(9, 0, 0), 4, 5]).done).toBe(true);
    expect(scoreCard([...repeat(9, 0, 0), 4, 6])).toMatchObject({ done: false, frame: 9, ball: 2, up: 10 });
    expect(scoreCard([...repeat(9, 0, 0), 10, 4])).toMatchObject({ done: false, up: 6 });
  });
  it('marks strikes, spares and misses', () => { expect(scoreCard([10, 0, 10, 4, 6]).frames.slice(0, 3).map((f) => f.marks)).toEqual([['X'], ['–', '/'], ['4', '/']]); });
});

describe('the pins', () => {
  const down = (x: number, more = {}) => { const r = new Rack(); r.reset(); bowl(r, { x, slope: 0, hook: 0, speed: 16, bumpers: false, ...more } as Parameters<typeof bowl>[1]); return 10 - r.standing; };
  it('fall well from the pocket, and only a few from the edge', () => {
    expect(down(0.25)).toBeGreaterThanOrEqual(7); expect(down(-0.25)).toBeGreaterThanOrEqual(7);
    for (const x of [1.2, 1.4, 1.5]) expect(down(x)).toBeLessThanOrEqual(6); expect(down(1.4)).toBeGreaterThan(0);
  });
  it('are missed by a ball in the gutter, unless the bumpers are up', () => {
    expect(down(0, { slope: 0.14 })).toBe(0);
    expect(down(0, { slope: 0.14, bumpers: true })).toBeGreaterThan(0);
  });
});

describe('the bowling arm', () => {
  /** How far across the lane the ball has gone by the time it gets to the pins. */
  const across = (arm: BowlingArm, angle: number, yaw?: number) => arm.read({ angle, bend: 0, release: yaw === undefined ? undefined : { yaw, up: 0, speed: 9 } }).slope * 22;
  const usual = (kids = false, pro = false, two = false) => { const a = new BowlingArm(kids, pro); for (let i = 0; i < 4; i++) across(a, 0, two ? 0 : undefined); return a; };
  it('only nudges the ball the way the arm went, a little more for a bigger angle', () => {
    for (const two of [false, true]) {
      const at = (deg: number) => across(usual(false, false, two), two ? 0 : deg, two ? deg : undefined);
      expect(at(3)).toBeCloseTo(0); expect(at(12)).toBeGreaterThan(0.05); expect(at(-12)).toBeCloseTo(-at(12)); expect(at(18)).toBeGreaterThan(at(12));
      // Where they stand is the aim, so not even a wild arm moves it by more than a pin or so, let alone into the gutter.
      expect(at(50)).toBeLessThan(0.3);
    }
  });
  it('goes by what a second camera measured when there is one', () => { expect(across(usual(false, false, true), -15, 15)).toBeGreaterThan(0.1); });
  it('takes a habit out without taking out what was meant', () => {
    const a = new BowlingArm(false); for (let i = 0; i < 8; i++) across(a, 6);
    expect(across(a, 6)).toBeCloseTo(0); expect(across(a, 18)).toBeGreaterThan(0.05); expect(across(a, -8)).toBeLessThan(-0.05);
  });
  it('is kinder to children, and stricter in Pro', () => {
    expect(across(usual(true), 14)).toBeLessThan(across(usual(), 14)); expect(across(usual(false, true), 14)).toBeGreaterThan(across(usual(), 14));
    expect(new BowlingArm(false).read({ angle: 0, bend: 0.9 }).hook).toBe(0); expect(new BowlingArm(false, true).read({ angle: 0, bend: 0.9 }).hook).toBeGreaterThan(0.2);
  });
});
