import { describe, expect, it } from 'vitest';
import { arrival, CELLS, cellAt, crouched, mittAt, nextCell, onGrid, pocket, stops, tell, worth, type Cell } from '../src/games/baseball/catch';
import { MotionTracker } from '../src/motion/tracker';
import { LM } from '../src/motion/types';
import { VirtualBody } from '../src/motion/virtual-body';

const hand = (fromX: number, fromY: number, visible = true) => ({ fromX, fromY, visible });
const hanging = [hand(-0.5, -1.05), hand(0.5, -1.05)] as const;

describe('where the mitt is', () => {
  it('is half way between the hands', () => {
    const m = mittAt(hand(-0.15, -0.35), hand(0.15, -0.35))!;
    expect(m.x).toBeCloseTo(0); expect(m.y).toBeCloseTo(0); expect(m.together).toBe(true); expect(cellAt(m)).toEqual({ col: 0, row: 0 });
  });
  it('needs both hands, and arms hanging down aren’t holding one', () => {
    expect(mittAt(...hanging)!.together).toBe(false); expect(mittAt(hand(-0.6, 0), hand(0.6, 0))!.together).toBe(false);
    expect(mittAt(hand(0, 0, false), hand(0, 0, false))).toBeNull();
  });
  it('copes with one hand hidden behind the other', () => { expect(mittAt(hand(0, 0, false), hand(0.55, 0.1))).toMatchObject({ together: true }); expect(cellAt(onGrid(hand(0.55, 0.1)))).toEqual({ col: 1, row: 1 }); });
});

describe('catching', () => {
  it('stops a ball only in the square the mitt is in, or just over the line', () => {
    for (const c of CELLS) for (const at of CELLS) expect(stops({ x: at.col, y: at.row, together: true }, c, false)).toBe(at === c);
    const middle: Cell = { col: 0, row: 0 };
    expect(stops({ x: 0.65, y: 0, together: true }, middle, false)).toBe(true); expect(stops({ x: 0.85, y: 0, together: true }, middle, false)).toBe(false); expect(stops({ x: 0.85, y: 0, together: true }, middle, true)).toBe(true);
    expect(stops({ x: 0, y: 0, together: false }, middle, true)).toBe(false); expect(stops(null, middle, true)).toBe(false);
  });
  it('pays more for the pocket, a crouch and a run', () => {
    expect(pocket({ x: 1, y: 1, together: true }, { col: 1, row: 1 })).toBe(true); expect(pocket({ x: 0.6, y: 1, together: true }, { col: 1, row: 1 })).toBe(false);
    expect(worth(true, false, 1)).toBeGreaterThan(worth(false, false, 1)); expect(worth(false, true, 1)).toBeGreaterThan(worth(false, false, 1)); expect(worth(false, false, 3)).toBeGreaterThan(worth(false, false, 1)); expect(worth(false, false, 30)).toBe(20);
  });
  it('moves to a new square every time, and uses all nine', () => {
    let seed = 5, last: Cell | null = null; const seen = new Set<string>(), rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 200; i++) { const c: Cell = nextCell(rand, last); expect(c).not.toEqual(last); seen.add(`${c.col},${c.row}`); last = c; }
    expect(seen.size).toBe(9);
  });
  it('always leaves time to get there', () => {
    for (const kids of [false, true]) for (let n = 0; n < 15; n++) expect(arrival(n, 15, kids) * (1 - tell(n, 15, kids))).toBeGreaterThan(kids ? 1.8 : 0.95);
  });
});

describe('a crouching player', () => {
  /** Crouches with the hands on one square and gives the tracker a moment to settle. */
  const hold = (x: number, y: number, seconds: number) => {
    const body = new VirtualBody(), m = new MotionTracker(); body.style = 'catch'; m.autoRecenter = false;
    for (let i = 0; i < (1.5 + seconds) * 30; i++) { const t = i / 30; if (t > 1.5) body.crouchWith(x, y); m.ingest(body.step(1 / 30), body.aspect, t); m.tick(t, 1 / 30); m.drain(); }
    return m;
  };
  it('reaches all nine squares, straight after crouching and long after', () => {
    for (const seconds of [1.5, 25]) for (const c of CELLS) {
      const m = hold(c.col, c.row, seconds), mitt = mittAt(m.hands.left, m.hands.right)!;
      expect(mitt.together).toBe(true); expect(cellAt(mitt), `${seconds} s at ${c.col},${c.row}: ${mitt.x.toFixed(2)},${mitt.y.toFixed(2)}`).toEqual(c); expect(pocket(mitt, c)).toBe(true);
    }
  });
  it('reaches the same squares after re-centring while crouched, however far the trunk folds up', () => {
    for (const c of CELLS) {
      const body = new VirtualBody(), m = new MotionTracker(); body.style = 'catch'; m.autoRecenter = false;
      for (let i = 0; i < 150; i++) {
        const t = i / 30; if (t > 1.5) body.crouchWith(c.col, c.row);
        const lm = body.step(1 / 30), fold = t > 1.5 ? 0.45 : 0, neck = (lm[LM.lShoulder].y + lm[LM.rShoulder].y) / 2;
        // Leaning forward brings the hips up towards the shoulders in the picture.
        for (const id of [LM.lHip, LM.rHip]) lm[id] = { ...lm[id], y: lm[id].y + (neck - lm[id].y) * fold };
        m.ingest(lm, body.aspect, t); if (i === 100) m.recenterNow(); m.tick(t, 1 / 30); m.drain();
      }
      const mitt = mittAt(m.hands.left, m.hands.right)!;
      expect(cellAt(mitt), `${c.col},${c.row}: ${mitt.x.toFixed(2)},${mitt.y.toFixed(2)}`).toEqual(c); expect(mitt.together).toBe(true);
    }
  });
  it('is known by the knees, and only when they can be seen', () => {
    expect(crouched(hold(0, 0, 2).points)).toBe(true);
    const up = new VirtualBody(), m = new MotionTracker(); for (let i = 0; i < 60; i++) m.ingest(up.step(1 / 30), up.aspect, i / 30);
    expect(crouched(m.points)).toBe(false); expect(crouched(m.points.map((p) => ({ ...p, v: 0.2 })))).toBeNull();
  });
});
