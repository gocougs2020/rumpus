import { describe, expect, it } from 'vitest';
import { arrival, CELLS, cellAt, crouched, Glove, nextCell, pegTime, pocket, runnerIn, beats, steals, stops, tell, worth, type Cell } from '../src/games/baseball/catch';
import { MotionTracker } from '../src/motion/tracker';
import { LM } from '../src/motion/types';
import { VirtualBody } from '../src/motion/virtual-body';

const hand = (fromX: number, fromY: number, visible = true) => ({ fromX, fromY, visible });

type Hand = ReturnType<typeof hand>;
const down = hand(0.5, -1.05), glove = (throws: 'left' | 'right' | null = null) => new Glove(() => throws);

describe('where the mitt is', () => {
  it('is on the one hand that is up, and the other can do what it likes', () => {
    for (const other of [down, hand(0.4, -0.9), hand(0, 0, false)]) { const m = glove().read({ left: hand(0, -0.35), right: other }, 1 / 30)!; expect(cellAt(m)).toEqual({ col: 0, row: 0 }); }
    expect(cellAt(glove().read({ left: down, right: hand(0.55, 0.1) }, 1 / 30)!)).toEqual({ col: 1, row: 1 });
  });
  it('isn’t on a hand that is hanging down, or out of sight', () => {
    expect(glove().read({ left: hand(-0.5, -1.05), right: down }, 1 / 30)).toBeNull(); expect(glove('right').read({ left: hand(-0.5, -1.05), right: hand(0.2, 0) }, 1 / 30)).toBeNull();
    expect(glove().read({ left: hand(0, 0, false), right: hand(0, 0, false) }, 1 / 30)).toBeNull();
  });
  it('is on the hand they don’t throw with, when that is known', () => {
    const hands = { left: hand(-0.55, -0.35), right: hand(0.55, 0.3) };
    expect(cellAt(glove('right').read(hands, 1 / 30)!).col).toBe(-1); expect(cellAt(glove('left').read(hands, 1 / 30)!).col).toBe(1);
  });
  it('copes with the glove hidden behind the other hand', () => { expect(cellAt(glove('right').read({ left: hand(0, 0, false), right: hand(0.55, 0.1) }, 1 / 30)!)).toEqual({ col: 1, row: 1 }); });
  it('stays on that hand through a low catch, and changes over only when it has been dropped for a while', () => {
    const g = glove(), see = (left: Hand, right: Hand, seconds: number) => { let m = null; for (let i = 0; i < seconds * 30; i++) m = g.read({ left, right }, 1 / 30); return m; };
    see(hand(0, -0.35), down, 1); expect(g.side).toBe('left');
    see(hand(0, -0.85), hand(0.4, -0.4), 2); expect(g.side).toBe('left');
    see(hand(-0.5, -1.05), hand(0, -0.3), 0.2); expect(g.side).toBe('left'); see(hand(-0.5, -1.05), hand(0, -0.3), 0.4); expect(g.side).toBe('right');
  });
});

describe('throwing out a runner', () => {
  it('has someone try it every few pitches, more often in Pro, and never on the first two', () => {
    let seed = 7; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647, many = (kids: boolean, pro = false) => { let n = 0; for (let i = 0; i < 50; i++) { const s = steals(rand, 15, kids, pro); expect(s.has(0) || s.has(1)).toBe(false); n += s.size; } return n / 50; };
    expect(many(false)).toBeGreaterThan(2.5); expect(many(false)).toBeLessThan(5); expect(many(true)).toBeLessThan(many(false)); expect(many(false, true)).toBeGreaterThan(many(false));
  });
  it('is out when the ball gets there first, so a quick throw and a hard one both help', () => {
    expect(beats(0.9, 0.9, false)).toBeGreaterThan(0); expect(beats(2.2, 0.9, false)).toBeLessThan(0);
    expect(beats(1.7, 1.2, false)).toBeGreaterThan(beats(1.7, 0.4, false)); expect(pegTime(9)).toBeGreaterThan(0.4);
    expect(runnerIn(true)).toBeGreaterThan(runnerIn(false)); expect(runnerIn(false)).toBeGreaterThan(runnerIn(false, true));
    // Anyone who throws within a second of the catch gets their runner, even in Pro.
    expect(beats(0.95, 0.9, false, true)).toBeGreaterThan(0);
  });
});

describe('catching', () => {
  it('stops a ball only in the square the mitt is in, or just over the line', () => {
    for (const c of CELLS) for (const at of CELLS) expect(stops({ x: at.col, y: at.row }, c, false)).toBe(at === c);
    const middle: Cell = { col: 0, row: 0 };
    expect(stops({ x: 0.65, y: 0 }, middle, false)).toBe(true); expect(stops({ x: 0.85, y: 0 }, middle, false)).toBe(false); expect(stops({ x: 0.85, y: 0 }, middle, true)).toBe(true);
    expect(stops(null, middle, true)).toBe(false);
  });
  it('pays more for the pocket, a crouch and a run', () => {
    expect(pocket({ x: 1, y: 1 }, { col: 1, row: 1 })).toBe(true); expect(pocket({ x: 0.6, y: 1 }, { col: 1, row: 1 })).toBe(false);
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
      const m = hold(c.col, c.row, seconds), mitt = new Glove(() => null).read(m.hands, 1 / 30)!;
      expect(cellAt(mitt), `${seconds} s at ${c.col},${c.row}: ${mitt.x.toFixed(2)},${mitt.y.toFixed(2)}`).toEqual(c); expect(pocket(mitt, c)).toBe(true);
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
      const mitt = new Glove(() => null).read(m.hands, 1 / 30)!;
      expect(cellAt(mitt), `${c.col},${c.row}: ${mitt.x.toFixed(2)},${mitt.y.toFixed(2)}`).toEqual(c);
    }
  });
  it('is known by the knees, and only when they can be seen', () => {
    expect(crouched(hold(0, 0, 2).points)).toBe(true);
    const up = new VirtualBody(), m = new MotionTracker(); for (let i = 0; i < 60; i++) m.ingest(up.step(1 / 30), up.aspect, i / 30);
    expect(crouched(m.points)).toBe(false); expect(crouched(m.points.map((p) => ({ ...p, v: 0.2 })))).toBeNull();
  });
});
