import { describe, expect, it } from 'vitest';
import { bowl, Rack } from '../src/games/bowling/pins';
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
