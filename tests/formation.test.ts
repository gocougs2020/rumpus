import { describe, expect, it } from 'vitest';
import { formation } from '../src/games/glider';

describe('two planes in Sky Rings', () => {
  const apart = (dx: number, dy: number, side: 1 | -1) => dx + 2 * formation(dx, dy, side).push;
  it('fly wing to wing when they are after the same ring, so both can be seen', () => {
    expect(apart(0, 0, 1)).toBeCloseTo(3.4); expect(apart(0, 0, -1)).toBeCloseTo(-3.4); expect(apart(0.4, 0, 1)).toBeCloseTo(3.4);
  });
  it('are left where they are when there is room', () => {
    expect(formation(5, 0, 1).push).toBe(0); expect(Math.abs(formation(0, 4, 1).push)).toBe(0);
  });
  it('change sides once they have clearly crossed, and not for a wobble', () => {
    expect(formation(-0.5, 0, 1).side).toBe(1); expect(formation(-2, 0, 1).side).toBe(-1); expect(formation(0.5, 0, -1).side).toBe(-1);
  });
});
