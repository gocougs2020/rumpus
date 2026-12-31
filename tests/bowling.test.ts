import { describe, expect, it } from 'vitest';
import { bowl, Rack } from '../src/games/bowling/pins';
import { BowlingArm, wander } from '../src/games/bowling/arm';
import { seeded } from '../src/engine/stage';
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
  /** Many balls at the same place, with pins that are never stood up in quite the same spot: how often all ten fall, and how many do. */
  const often = (x: number, more = {}) => {
    const rand = seeded(5); let strikes = 0, pins = 0;
    for (let i = 0; i < 60; i++) { const r = new Rack(); r.reset(() => rand() * 2 - 1); const n = bowl(r, { x: x + (rand() - 0.5) * 0.1, slope: 0, hook: 0, speed: 14 + rand() * 8, ...more }); pins += n / 60; strikes += n === 10 ? 1 / 60 : 0; }
    return { strikes, pins };
  };
  it('strike some of the time from the pocket, and hardly ever from anywhere else', () => {
    const pocket = often(0.2); expect(pocket.strikes).toBeGreaterThan(0.15); expect(pocket.strikes).toBeLessThan(0.5); expect(pocket.pins).toBeGreaterThan(8);
    // Dead on the head pin leaves a split, and off to the side leaves a few.
    expect(often(0).strikes).toBeLessThan(0.08); expect(often(0).pins).toBeLessThan(8.3);
    for (const x of [0.6, -0.6, 0.9]) { expect(often(x).strikes).toBeLessThan(0.05); expect(often(x).pins).toBeLessThan(7.5); }
  });
  it('fall more easily for children', () => { expect(often(0, { size: 0.44, lively: true }).pins).toBeGreaterThan(often(0).pins); });
  it('are met a little differently by every ball, and more so by a wild one', () => { expect(wander(16, false, false)).toBeLessThan(0.12); expect(wander(24, false, false)).toBeGreaterThan(wander(14, false, false)); expect(wander(16, true, false)).toBeLessThan(wander(16, false, false)); });
  it('are missed by a ball in the gutter, unless the bumpers are up', () => {
    expect(down(0, { slope: 0.14 })).toBe(0);
    expect(down(0, { slope: 0.14, bumpers: true })).toBeGreaterThan(0);
  });
});

describe('the bowling arm', () => {
  /** How far across the lane the ball has gone by the time it gets to the pins. */
  const across = (arm: BowlingArm, angle: number, yaw?: number) => arm.read({ angle, bend: 0, release: yaw === undefined ? undefined : { yaw, up: 0, speed: 9 } }).slope * 22;
  const usual = (kids = false, pro = false, two = false) => { const a = new BowlingArm(kids, pro); for (let i = 0; i < 4; i++) across(a, 0, two ? 0 : undefined); return a; };
  it('steers the ball the way the arm went, more for a bigger angle', () => {
    for (const two of [false, true]) {
      const at = (deg: number) => across(usual(false, false, two), two ? 0 : deg, two ? deg : undefined);
      expect(at(3)).toBeCloseTo(0); expect(at(12)).toBeGreaterThan(0.2); expect(at(-12)).toBeCloseTo(-at(12)); expect(at(18)).toBeGreaterThan(at(12));
      // Enough to turn the pocket into the side of the rack, but not even a wild arm goes from the middle into the gutter.
      expect(at(50)).toBeGreaterThan(0.5); expect(at(50)).toBeLessThan(0.9);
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
