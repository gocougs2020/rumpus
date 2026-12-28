import { describe, expect, it } from 'vitest';
import { drive, nearest, outFrom, TIP } from '../src/games/baseball/bat';
import { moved, Receiving, stops, stray, isWild, type Cell, type Mitt } from '../src/games/baseball/catch';
import { fault, meet, type Contact } from '../src/games/baseball/hit';
import { ballAt, KINDS, offBeat, pitchingArm, placePitch, rhythm, straying, timed, type Kind, type Thrown } from '../src/games/baseball/pitch';
import { BallTrail } from '../src/games/baseball/trail';
import type { MotionConfidence } from '../src/motion/confidence';
import type { Swing } from '../src/motion/swing';

const sure = (n: number, over: Partial<MotionConfidence> = {}): MotionConfidence => ({ position: n, depth: n, direction: n, velocity: n, timing: n, cameraSync: n, ...over });

describe('letting go in time with the ring', () => {
  it('tells early from late, whichever time round it is', () => {
    const every = rhythm(false);
    expect(offBeat(every, false)).toBeCloseTo(0); expect(offBeat(every - 0.2, false)).toBeCloseTo(-0.2); expect(offBeat(every * 3 + 0.2, false)).toBeCloseTo(0.2);
    // The ring has not closed yet, so nobody can be late.
    expect(offBeat(0.1, false)).toBeLessThan(0);
  });
  it('is fair to a near miss, and harder at each level', () => {
    expect(timed(0.15, false)).toBe(1); expect(timed(-0.15, false)).toBe(1); expect(timed(0.9, false)).toBe(0);
    expect(timed(0.4, true)).toBeGreaterThan(timed(0.4, false)); expect(timed(0.4, false)).toBeGreaterThan(timed(0.4, false, true));
  });
  it('leaves a well timed pitch alone and lets a bad one stray', () => {
    const well = straying(1, () => 0.3, false), badly = straying(0, () => 0.3, false);
    expect(Math.hypot(well.x, well.y)).toBeCloseTo(0); expect(well.slower).toBe(1); expect(Math.hypot(badly.x, badly.y)).toBeGreaterThan(0.5); expect(badly.slower).toBeLessThan(1);
  });
});

describe('when a swing met the ball', () => {
  /** A one second pitch that slows to 30% near the plate, as it does while a bat is coming, drawn at some number of pictures a second. */
  const pitch = (fps: number, slow = true) => {
    const b = new BallTrail(10, 1); let travel = 0, crossed = 0;
    for (let i = 1; i < fps * 1.6; i++) { travel += (slow && travel > 0.9 && travel < 1.12 ? 0.3 : 1) / fps; b.show(10 + i / fps, travel, i / fps); if (!crossed && travel >= 1) crossed = 10 + i / fps; }
    return { b, crossed };
  };
  it('goes by the ball on the screen, which arrives late when it has been slowed down', () => {
    for (const fps of [30, 60, 120]) {
      const { b, crossed } = pitch(fps); expect(crossed).toBeGreaterThan(11.15);
      // Swinging exactly as the ball is seen to cross used to be called about a fifth of a second late.
      expect(Math.abs(b.off(crossed)), `${fps}`).toBeLessThan(0.02);
    }
  });
  it('is just as happy with someone who read the pitch and swung for when it was due', () => { const { b } = pitch(60); expect(b.off(11)).toBeCloseTo(0); expect(b.off(11.1)).toBeCloseTo(0); });
  it('still tells early from late', () => {
    const { b, crossed } = pitch(60); expect(b.off(10.8)).toBeCloseTo(-0.2, 1); expect(b.off(crossed + 0.3)).toBeGreaterThan(0.05);
    for (let t = 10.5, was = -9; t < 11.6; t += 0.02) { const off = b.off(t); expect(off).toBeGreaterThanOrEqual(was - 1e-9); was = off; }
  });
  it('stops counting while the game is paused, so nobody can wait one out', () => {
    const b = new BallTrail(10, 1); for (let i = 1; i <= 30; i++) b.show(10 + i / 60, i / 60, i / 60);
    // Paused for ten seconds half way to the plate, then on again.
    for (let i = 31; i <= 90; i++) b.show(20 + i / 60, i / 60, i / 60);
    expect(b.off(20.6)).toBeCloseTo(-0.4, 1); expect(b.off(21)).toBeCloseTo(0, 1); expect(b.off(21.3)).toBeCloseTo(0.3, 1);
  });
  it('changes nothing for a ball that never slowed down', () => { const { b } = pitch(60, false); for (const at of [10.7, 10.95, 11, 11.1, 11.3]) expect(b.off(at)).toBeCloseTo(at - 11, 2); });
});

describe('the shape of the bat', () => {
  const swing = (c: Partial<Contact> = {}): Contact => ({ off: 0, high: 0, climb: 0, speed: 14, to: -1, kids: false, ...c });
  it('has a sweet spot, a weak handle, a dull end, and nothing past the tip', () => {
    const [sweet, handle, end] = [0, -0.8, 0.45].map((along) => meet(swing({ along }))!);
    expect(sweet.part).toBe('sweet'); expect(handle.part).toBe('handle'); expect(end.part).toBe('end');
    expect(sweet.clean).toBeGreaterThan(end.clean); expect(end.clean).toBeGreaterThan(handle.clean);
    expect(meet(swing({ along: TIP + 0.8 }))).toBeNull(); expect(fault(swing({ along: TIP + 0.8 }))).toBe('Out of reach');
  });
  it('makes no difference when nothing measured where the ball was along it', () => { expect(meet(swing())).toEqual(meet(swing({ along: 0 }))); expect(nearest(0, 0.4).gap).toBeCloseTo(0.4); });
  it('tips a ball it only just touches, back and foul', () => {
    const tip = meet(swing({ high: 1.2 }))!; expect(tip.part).toBe('tip'); expect(Math.abs(tip.spray)).toBeGreaterThan(45); expect(meet(swing({ high: 1.3 }))).toBeNull();
    expect(meet(swing({ high: 1.2, kids: true }))!.part).not.toBe('tip');
  });
  it('forgives more when the cameras were unsure', () => { expect(meet(swing({ high: 1.35, sure: sure(1) }))).toBeNull(); expect(meet(swing({ high: 1.35, sure: sure(0.3) }))).not.toBeNull(); });
  it('is reached further out by longer arms and a step, helped along, and not at all by a guess', () => {
    const out = (reached: number, stepped = 0, kids = false, s = sure(1)) => outFrom(0.8, reached, stepped, kids, s);
    expect(out(0)).toBeGreaterThan(0.3); expect(out(0)).toBeLessThan(0.5); expect(out(0.2)).toBeLessThan(out(0)); expect(out(0, 0.4)).toBeLessThan(out(0)); expect(out(0, 0, true)).toBeLessThan(out(0)); expect(out(0, 0, false, sure(0.2))).toBe(0);
  });
  it('hits harder when it is whipped round than when it is pushed, within reason', () => {
    const bat = (barrel: number) => ({ hands: 12, barrel, reach: 0.8 });
    expect(drive(12, undefined)).toBe(12); expect(drive(12, bat(40), sure(1))).toBeGreaterThan(13); expect(drive(12, bat(15), sure(1))).toBeLessThan(11); expect(drive(12, bat(90), sure(1))).toBeLessThanOrEqual(15); expect(drive(12, bat(90), sure(0.2))).toBe(12);
  });
});

describe('kinds of pitch', () => {
  const thrown = (forward: number, bend = 0, up = 0): Swing => ({ style: 'over', angle: 0, bend, to: 0, speed: forward + 1, x: 0, y: 0, ago: 0.1, both: false, forward, release: { yaw: 0, up, speed: forward + 1 } });
  const practised = () => { const a = pitchingArm('right'); for (let i = 0; i < 4; i++) placePitch(thrown(12), a, { x: 0, y: 0 }, false); return a; };
  const kind = (s: Swing) => placePitch(s, practised(), { x: 0, y: 0 }, false).kind;
  it('are told apart by what the arm did next to what it usually does', () => {
    expect(kind(thrown(12))).toBe('Fastball'); expect(kind(thrown(8))).toBe('Changeup'); expect(kind(thrown(7, 0, 25))).toBe('Eephus'); expect(kind(thrown(12.5, 0, -16))).toBe('Sinker');
    expect(['Slider', 'Curveball']).toContain(kind(thrown(12, 0.5))); expect(kind(thrown(9, 0.7))).toBe('Curveball');
  });
  it('is a fastball until an arm is known', () => { expect(placePitch(thrown(6), pitchingArm('right'), { x: 0, y: 0 }, false).kind).toBe('Fastball'); });
  const p = (name: Kind, curve = 0, time = 1): Thrown => ({ x: 0.4, y: 2, time, curve, name, from: { x: 0, y: 3, z: -15 } });
  it('all cross exactly where the ring is, however they got there', () => { for (const name of Object.keys(KINDS) as Kind[]) for (const curve of [-1, 0, 1]) { const at = ballAt(p(name, curve), 1); expect(at.x).toBeCloseTo(0.4); expect(at.y).toBeCloseTo(2); expect(at.z).toBeCloseTo(0); } });
  it('break to the side with sidespin, more when they are slower, and dive with topspin', () => {
    const mid = (name: Kind, curve: number, time = 1) => ballAt(p(name, curve, time), 0.5);
    expect(mid('Curveball', 1).x).toBeLessThan(mid('Fastball', 0).x); expect(mid('Curveball', 1, 1.1).x).toBeLessThan(mid('Curveball', 1, 0.9).x);
    expect(mid('Sinker', 0).y).toBeGreaterThan(mid('Fastball', 0).y); expect(mid('Eephus', 0).y).toBeGreaterThan(mid('Sinker', 0).y);
  });
});

describe('big league catching', () => {
  const mitt = (x: number, y: number): Mitt => ({ x, y }), here = { side: 0, down: 0 };
  let seed = 9; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  it('sends some pitches wild, one square out, and never the first two or the one down the middle', () => {
    const corner: Cell = { col: 1, row: -1 }, some = Array.from({ length: 400 }, () => stray(rand, corner, 5)), wild = some.filter(isWild);
    expect(wild.length).toBeGreaterThan(50); expect(wild.length).toBeLessThan(130); for (const w of wild) expect(Math.abs(w.col) + Math.abs(w.row)).toBe(3);
    for (let i = 0; i < 100; i++) { expect(isWild(stray(rand, corner, 1))).toBe(false); expect(isWild(stray(rand, { col: 0, row: 0 }, 9))).toBe(false); }
  });
  it('stops a wild one with a step, a drop or a stretch, and not by standing still', () => {
    const wide = { col: 2, row: 0 }, dirt = { col: 0, row: -2 };
    expect(stops(mitt(1, 0), wide, false)).toBe(false); expect(stops(moved(mitt(1, 0), { side: 0.4, down: 0 }, here), wide, false)).toBe(true); expect(stops(mitt(1.5, 0), wide, false)).toBe(true);
    expect(stops(mitt(0, -1), dirt, false)).toBe(false); expect(stops(moved(mitt(0, -1), { side: 0, down: 0.4 }, here), dirt, false)).toBe(true);
  });
  const follow = (r: Receiving, m: (t: number) => Mitt, out: (t: number) => number | null) => { const said: string[] = []; for (let t = 0; t < 0.9; t += 1 / 60) { const s = r.follow(m(t), out(t), 1 / 60); if (s) said.push(s); } return said; };
  it('notices hands that give with the ball, once, and only when depth was measured', () => {
    const still = () => mitt(1, 0), give = (t: number) => 0.8 - Math.min(0.2, t);
    expect(follow(new Receiving(mitt(1, 0), 0.8, false), still, give)).toEqual(['soft']); expect(follow(new Receiving(mitt(1, 0), 0.8, false), still, () => 0.8)).toEqual([]); expect(follow(new Receiving(mitt(1, 0), null, false), still, () => null)).toEqual([]);
    expect(new Receiving(mitt(0, 0), 0.8, false).reached).toBe(true); expect(new Receiving(mitt(0, 0), 0.4, false).reached).toBe(false); expect(new Receiving(mitt(0, 0), null, false).reached).toBe(false);
  });
  it('gives a frame for easing an edge pitch back, not for yanking it or for one down the middle', () => {
    const ease = (t: number) => mitt(1 - Math.min(0.4, t), 0), wayBack = (t: number) => mitt(1.4 - Math.min(1.4, t * 6), 0);
    expect(follow(new Receiving(mitt(1, 0), null, true), ease, () => null)).toEqual(['framed']); expect(follow(new Receiving(mitt(1, 0), null, false), ease, () => null)).toEqual([]);
    expect(follow(new Receiving(mitt(1.4, 0), null, true), wayBack, () => null)).toEqual([]); expect(follow(new Receiving(mitt(1, 0), null, true), () => mitt(1, 0), () => null)).toEqual([]);
  });
});
