import { describe, expect, it } from 'vitest';
import { bodyCentre, PlayerAssigner } from '../src/motion/assign';
import { SideBySide } from '../src/motion/side-by-side';
import type { RawLandmark } from '../src/motion/types';
import { VirtualBody } from '../src/motion/virtual-body';

const at = (x: number, unit = 0.16) => new VirtualBody(x, unit).step(0.03);
const middle = (p: RawLandmark[] | null) => (p ? bodyCentre(p).x : NaN);
/** What one half's tracker would report for a person, or nobody if they stand outside it. */
const seenBy = (s: SideBySide, half: 0 | 1, x: number, unit?: number) => {
  const r = s.regions[half];
  return x < r.x || x > r.x + r.w ? null : at(x, unit).map((l) => ({ ...l, x: (l.x - r.x) / r.w }));
};

describe('a tracker for each half of the picture', () => {
  it('puts both people back where they really are', () => {
    const s = new SideBySide(), people = s.merge([seenBy(s, 0, 0.3), seenBy(s, 1, 0.72, 0.09)]);
    expect(people.map(middle)).toEqual([expect.closeTo(0.3, 3), expect.closeTo(0.72, 3)]);
  });

  it('reports someone near the middle once, and points the other half at the empty side', () => {
    const s = new SideBySide(), people = s.merge([seenBy(s, 0, 0.46), seenBy(s, 1, 0.46)]);
    expect(people).toHaveLength(1);
    expect(s.regions[1].x).toBeGreaterThan(0.46);
    // The second player is now found, and the first is no longer in that half's way.
    expect(seenBy(s, 1, 0.46)).toBeNull();
    expect(s.merge([seenBy(s, 0, 0.46), seenBy(s, 1, 0.75)]).map(middle)).toEqual([expect.closeTo(0.46, 3), expect.closeTo(0.75, 3)]);
  });

  it('opens a narrowed half again before its player walks out of it', () => {
    const s = new SideBySide();
    s.merge([seenBy(s, 0, 0.46), null]);
    const narrow = s.regions[1].x;
    s.merge([seenBy(s, 0, 0.3), seenBy(s, 1, narrow + 0.05)]);
    expect(s.regions[1].x).toBeLessThan(narrow);
  });

  it('puts back a picture that was cut before the halves moved', () => {
    const s = new SideBySide(), cut = s.regions.map((r) => ({ ...r }));
    // This one was taken while the one before it was still being read, and reading that narrowed the second half.
    const waiting = [seenBy(s, 0, 0.3), seenBy(s, 1, 0.72)];
    s.merge([seenBy(s, 0, 0.46), null]);
    expect(s.regions[1].x).not.toBe(cut[1].x);
    expect(s.merge(waiting, cut).map(middle)).toEqual([expect.closeTo(0.3, 3), expect.closeTo(0.72, 3)]);
  });
});

describe('keeping two players apart', () => {
  it('does not throw a player across the room when the other one is lost for a moment', () => {
    const a = new PlayerAssigner(2);
    a.assign([at(0.3), at(0.7)], 0);
    // Player 2 vanishes, and a stray copy of player 1 appears a little to the side.
    const [p1, p2] = a.assign([at(0.3), at(0.42)], 0.033);
    expect(middle(p1)).toBeCloseTo(0.3, 2);
    expect(p2).toBeNull();
    expect(middle(a.assign([at(0.3), at(0.69)], 0.066)[1])).toBeCloseTo(0.69, 2);
  });

  it('still follows a quick sidestep', () => {
    const a = new PlayerAssigner(2);
    let x = 0.7;
    a.assign([at(0.3), at(x)], 0);
    for (let i = 1; i <= 8; i++) { x -= 0.018; expect(middle(a.assign([at(0.3), at(x)], i / 30)[1])).toBeCloseTo(x, 2); }
  });
});
