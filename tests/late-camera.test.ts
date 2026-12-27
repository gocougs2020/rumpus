import { describe, expect, it } from 'vitest';
import { weight } from '../src/motion/confidence';
import { TwoViews } from '../src/motion/two-views';
import { ThrowReader } from '../src/games/aim';
import { LM } from '../src/motion/types';
import { ease, person, play, TORSO } from './film';
import { behind, gripping, round, STANCES, throwing, truth, under } from './strokes';

const SEEDS = [3, 29, 131], mean = (n: number[]) => n.reduce((a, b) => a + b, 0) / n.length;

describe('a second camera whose pictures arrive late', () => {
  it.each([[30, 1], [30, 2], [60, 4]])('measures a throw as well as one in step, at %i pictures a second and %i behind', (fps, lateFrames) => {
    const yaw: number[] = [], up: number[] = [], speed: number[] = [];
    for (const cam of [90, 45]) for (const stance of Object.values(STANCES)) for (const aim of [{ yaw: -25 }, { yaw: 25 }, { time: 0.26 }]) for (const seed of SEEDS) {
      const real = truth(stance, aim), got = play(stance, throwing(aim), behind, { yaw: cam, angle: cam, seed, fps, lateFrames }).swings.filter((s) => s.at > 0.9 && s.at < 1.7);
      expect(got).toHaveLength(1); expect(got[0].release).toBeDefined();
      yaw.push(Math.abs(got[0].release!.yaw - real.yaw)); up.push(Math.abs(got[0].release!.up - real.up)); speed.push(got[0].release!.speed / real.v);
    }
    expect(mean(yaw)).toBeLessThan(4); expect(Math.max(...yaw)).toBeLessThan(10); expect(mean(up)).toBeLessThan(7); expect(mean(speed)).toBeGreaterThan(0.85); expect(mean(speed)).toBeLessThan(1.05);
  });
  it('is less sure of a stroke it had to guess at, and says nothing with one camera', () => {
    const at = (lateFrames: number, noise = 0.006) => {
      const throws = Array.from({ length: 12 }, (_, i) => play(STANCES.square, throwing(), behind, { seed: 3 + i * 7919, lateFrames, noise }).swings.filter((s) => s.at > 0.9 && s.at < 1.7)), measured = throws.flat().filter((s) => s.sure);
      // With very shaky pictures, now and then only the main camera makes sense of a stroke. That one says it wasn't measured.
      expect(throws.filter((all) => all.some((s) => s.sure)).length).toBeGreaterThanOrEqual(11);
      for (const s of throws.flat()) if (!s.sure) expect(s.release).toBeUndefined();
      return mean(measured.map((s) => s.sure!.direction));
    };
    expect(at(0)).toBeGreaterThan(0.75); expect(at(4)).toBeLessThan(at(0) - 0.2); expect(at(0, 0.06)).toBeLessThan(at(0) - 0.2);
    for (const s of play(STANCES.square, throwing(), behind, { second: false }).swings) expect(s.sure).toBeUndefined();
  });
  it('says how sure it is of an underarm stroke too', () => {
    const s = SEEDS.flatMap((seed) => [0, 2].flatMap((lateFrames) => play(STANCES.square, under(-0.9, 1.3), behind, { seed, lateFrames }).swings.filter((q) => q.at > 0.9 && q.at < 1.7)));
    expect(s).toHaveLength(6); for (const q of s) { expect(q.style).toBe('under'); expect(q.forward).toBeDefined(); expect(q.sure).toBeDefined(); }
  });
  it('counts a measurement for more the surer it is, with no sudden steps', () => {
    expect(weight(undefined)).toBe(1); expect(weight(0.3)).toBe(0); expect(weight(0.95)).toBe(1);
    for (let n = 0; n < 1; n += 0.01) { const step = weight(n + 0.01) - weight(n); expect(step).toBeGreaterThanOrEqual(0); expect(step).toBeLessThan(0.05); }
  });
});

describe('two hands on a bat', () => {
  const turn = (time: number) => (t: number) => 1.9 - 3.1 * ease((t - 1) / time);
  it('is one swing, on time and at the right height, however late the second camera is', () => {
    for (const lateFrames of [0, 2, 3]) for (const angle of [90, 45]) for (const stance of Object.values(STANCES)) for (const h of [-0.1, -0.9]) {
      const g = gripping(stance, round(1.9, -1.2, h, h)), s = play(stance, g.hand, behind, { angle, yaw: angle, other: g.other, lateFrames, seed: 29 }).swings.filter((q) => q.at > 0.95 && q.at < 1.7);
      expect(s, `${lateFrames} ${angle} ${h}`).toHaveLength(1); expect(s[0]).toMatchObject({ style: 'side', both: true }); expect(Math.abs(s[0].at - 1.15)).toBeLessThan(0.05); expect(Math.abs(s[0].y - h)).toBeLessThan(0.1);
    }
  });
  /** One hand above the other on the handle, as they really are. */
  const held = (stance: (t: number) => number, time: number) => (s: 1 | -1) => (t: number) => {
    const a = turn(time)(t), r = 0.8 + s * 0.08, st = stance(t), k = (s * 0.19) / TORSO;
    return { x: Math.sin(a) * r - k * Math.cos(st), y: -0.4, z: Math.cos(a) * r + k * Math.sin(st) };
  };
  it('carries on with one hand while the other can’t be seen', () => {
    for (const lost of [[LM.rWrist, LM.rElbow, LM.rIndex], [LM.lWrist, LM.lElbow, LM.lIndex]]) for (const angle of [90, 45]) for (const stance of Object.values(STANCES)) for (const seed of SEEDS) {
      const h = held(stance, 0.34); let now = 0;
      const s = play(stance, (t) => { now = t; return h(1)(t); }, () => (now > 1.02 && now < 1.22 ? lost : []), { angle, yaw: angle, other: h(-1), seed }).swings.filter((q) => q.at > 0.95 && q.at < 1.7);
      expect(s).toHaveLength(1); expect(s[0]).toMatchObject({ style: 'side', both: true }); expect(Math.abs(s[0].at - 1.17)).toBeLessThan(0.08);
    }
  });
  it('knows the thick end goes faster than the hands, by about as much as the bat turns', () => {
    for (const time of [0.34, 0.5]) for (const angle of [90, 45]) {
      const real = (3.1 / time) * 1.875 * 2, got: number[] = [];
      for (const stance of Object.values(STANCES)) for (const seed of SEEDS) { const h = held(stance, time), s = play(stance, h(1), () => [], { angle, yaw: angle, other: h(-1), seed }).swings.find((q) => q.bat)!; got.push(s.bat!.barrel / real); expect(s.bat!.barrel).toBeGreaterThan(s.bat!.hands * 1.3); expect(Math.abs(s.bat!.reach - 0.8)).toBeLessThan(0.2); }
      expect(mean(got)).toBeGreaterThan(0.75); expect(mean(got)).toBeLessThan(1.3);
    }
  });
});

describe('how long a player’s arms are', () => {
  it.each([[0.42, 0.37, 0], [0.68, 0.62, 0], [0.42, 0.37, 1], [0.68, 0.62, 1], [0.42, 0.37, 3], [0.68, 0.62, 3]] as const)('is learned just from watching: %f and %f, with the second camera %i pictures behind', (upper, lower, lateFrames) => {
    const hand = (t: number) => ({ x: 0.1 + 0.2 * Math.sin(t * 3), y: 0.1 * Math.cos(t * 2), z: 0.5 }), { views } = play(() => 0.1, hand, () => [], { arms: [upper, lower], other: hand, lateFrames });
    const got = (views as unknown as { bones: number[] }).bones;
    expect(Math.abs(got[0] - upper)).toBeLessThan(0.06); expect(Math.abs(got[1] - lower)).toBeLessThan(0.06);
    views.reset(); expect((views as unknown as { bones: number[] }).bones).toEqual((new TwoViews() as unknown as { bones: number[] }).bones); expect(person(0, { x: 0, y: 0, z: 0.5 }).size).toBeGreaterThan(10);
  });
});

describe('the quick reading of a throw', () => {
  it('says how long ago the arm went, and carries that on to a swing that came first', () => {
    const agos: number[] = []; play(STANCES.square, throwing(), behind, { each: (m) => { for (const e of m.events) if (e.type === 'throw') agos.push(e.ago); } });
    expect(agos.length).toBeGreaterThan(0); for (const a of agos) { expect(a).toBeGreaterThanOrEqual(0); expect(a).toBeLessThan(0.2); }
    const reader = new ThrowReader(), swing = { type: 'swing', hand: 'right', ago: 0.1 } as never, thrown = { type: 'throw', hand: 'right', aim: { x: 0, y: 0 }, power: 1, ago: 0.05 } as never;
    reader.read([swing], 0.05); reader.read([], 0.05); expect(reader.read([thrown], 0.05).started[0].swing!.ago).toBeCloseTo(0.2);
  });
});
