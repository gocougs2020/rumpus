import { describe, expect, it } from 'vitest';
import type { Point } from '../src/motion/calibration';
import { KINDS, Limb, type LimbLook } from '../src/motion/body';
import { MotionTracker } from '../src/motion/tracker';
import { LM } from '../src/motion/types';
import { person, type P } from './film';
import { ADULT, dice, figure, playing, type Stand } from './room';
import { room, Session } from './session';
import { throwing } from './strokes';

const ALL = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], NONE = [[0.0003, 0, 0], [0, 0.0003, 0], [0, 0, 0.0003]];
const ahead: Point = { x: 0, y: 0, z: 1 }, right: Point = { x: 1, y: 0, z: 0 }, root: Point = { x: 0.38, y: 0, z: 0 };
const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const look = (t: number, middle: Point, end: Point, end2 = ALL, more: Partial<LimbLook> = {}): LimbLook => ({ t, root, middle: { at: middle, known: ALL }, end: { at: end, known: end2 }, ahead, right, ...more });

describe('one limb', () => {
  it('keeps its bones as long as they are, and carries a hidden hand on the way it was going', () => {
    const arm = new Limb(KINDS.arm, [0.58, 0.52]), elbow = { x: 0.38, y: -0.58, z: 0 };
    const hand = (t: number): Point => ({ x: 0.38, y: -0.58 - 0.52 * Math.cos(t * 3), z: 0.52 * Math.sin(t * 3) });
    for (let i = 0; i < 10; i++) arm.see(look(i / 30, elbow, hand(i / 30)), true);
    // The camera guesses that it stopped somewhere else entirely.
    for (let i = 10; i < 15; i++) { const [e, h] = arm.see(look(i / 30, elbow, { x: 0.9, y: -0.4, z: -0.3 }, NONE)); expect(Math.abs(gap(e, h) - 0.52)).toBeLessThan(0.04); expect(gap(h, hand(i / 30))).toBeLessThan(0.2); }
  });

  it('doesn’t fold a hanging arm backwards, or put a hand inside the chest', () => {
    const elbow = { x: 0.38, y: -0.58, z: 0 }, back = new Limb(KINDS.arm, [0.58, 0.52]).see(look(0, elbow, { x: 0.38, y: -0.7, z: -0.5 }, NONE))[1];
    expect(back.z).toBeGreaterThan(-0.3);
    const inside = new Limb(KINDS.arm, [0.58, 0.52]).see(look(0, { x: 0.3, y: -0.5, z: 0.2 }, { x: 0, y: -0.5, z: 0 }, NONE))[1];
    expect(Math.hypot(inside.x / 0.3, inside.z / 0.17)).toBeGreaterThan(0.85);
  });

  it('puts a moment that arrives late where it belongs, and keeps what came after', () => {
    const arm = new Limb(KINDS.arm, [0.58, 0.52]), e = { x: 0.38, y: -0.58, z: 0 }, h = { x: 0.38, y: -1.1, z: 0 };
    for (const i of [0, 1, 3, 4]) arm.see(look(i / 30, e, h), true);
    expect(gap(arm.see(look(2 / 30, e, h, NONE))[1], h)).toBeLessThan(0.05);
    // Much too old to say anything about now.
    const old = { x: 9, y: 9, z: 9 }; expect(arm.see(look(-5, e, old))[1]).toEqual(old);
    expect(gap(arm.see(look(5 / 30, e, h, NONE))[1], h)).toBeLessThan(0.05);
  });
});

describe('a whole skeleton', () => {
  const quick = (t: number): Stand => { const w = (hz: number, p: number) => Math.sin(2 * Math.PI * hz * t + p); return { ...playing(t), right: { up: 1.2 + 0.9 * w(0.9, 0), ahead: 0.8 + 0.8 * w(0.7, 1), bend: 0.9 + 0.7 * w(0.8, 2) } }; };
  /** How far a joint is from where it really is, on average, for the first 0.3 seconds that these cameras lose it. Cameras guess wrong in the same way for as long as that lasts. */
  const lost = (ids: number[], limbs: boolean, main: boolean, second: boolean, how: (t: number) => Stand) => {
    let sum = 0, n = 0;
    for (const seed of [1, 2, 3]) {
      const s = new Session(room(seed), { stray: 0.08 }); s.views.limbs = limbs; s.play(7);
      for (let i = 0; i < 170; i++) {
        const gone = i % 34 >= 25, b = figure(ADULT, how(s.t + 1 / 30)), at = (id: number) => b.get(id)!; s.film(b, gone && main ? ids : [], gone && second ? ids : []);
        if (!gone) continue;
        const [l, r, j] = [at(LM.lShoulder), at(LM.rShoulder), at(ids[0])], T = ADULT.torso;
        sum += gap(s.views.skeleton.get(ids[0])!, { x: (j.x - (l.x + r.x) / 2) / T, y: (j.y - (l.y + r.y) / 2) / T, z: (j.z - (l.z + r.z) / 2) / T }); n++;
      }
    }
    return sum / n;
  };
  const WRIST = [LM.rWrist, LM.rIndex], FOOT = [LM.rAnkle, 30, 32];

  it('finds a hand that neither camera sees much better than the cameras’ guesses do', () => {
    const now = lost(WRIST, true, true, true, quick); expect(now).toBeLessThan(0.36); expect(now).toBeLessThan(lost(WRIST, false, true, true, quick) * 0.7);
  }, 20_000);
  it.each([['neither camera sees', true, true, 0.35], ['only the second camera sees', true, false, 0.18], ['only the main camera sees', false, true, 0.18]])('finds a foot that %s', (_, main, second, most) => {
    const now = lost(FOOT, true, main, second, playing); expect(now).toBeLessThan(most); expect(now).toBeLessThan(lost(FOOT, false, main, second, playing) * 0.75);
  }, 20_000);
  it('leaves what both cameras see exactly as they see it', () => {
    const [a, b] = [true, false].map((limbs) => { const s = new Session(room(4)); s.views.limbs = limbs; s.play(6); return [...s.views.skeleton]; });
    expect(a).toEqual(b);
  });

  /** Throws with the hand lost to both cameras for a while. */
  const throws = (from: number, to: number, limbs = true) => {
    let read = 0, shown = true;
    for (const seed of [1, 2, 3, 4]) {
      const s = new Session(room(seed), { stray: 0.05 }), hand = throwing({ up: 5 }) as (t: number) => P; s.views.limbs = limbs; s.play(7); s.tracker.recenterNow(); let got = false;
      for (let i = 0; i < 96; i++) { const at = i / 30 - 1.2, gone = at >= from && at < to ? WRIST : []; s.film(person(0, hand(at)), gone, gone); if (gone.length) shown &&= s.tracker.hands.right.visible; got ||= s.tracker.events.some((e) => e.type === 'swing' && e.style === 'over' && at - e.ago > 0.9); }
      if (got) read++;
    }
    return { read, shown };
  };
  it('still reads throws when the hand is lost in the middle, and keeps showing the hand', () => {
    expect(throws(1.13, 1.23)).toEqual({ read: 4, shown: true });
    const long = throws(1.05, 1.25); expect(long.shown).toBe(true); expect(long.read).toBeGreaterThanOrEqual(2);
    expect(throws(1.05, 1.25, false)).toEqual({ read: 0, shown: false });
  }, 20_000);

  it('starts nothing with a guess', () => {
    const counts = [false, true].map((limbs) => {
      let n = 0;
      for (const seed of [1, 2, 3]) {
        const s = new Session(room(seed), { stray: 0.08 }), r = dice(seed * 3 + 1); s.views.limbs = limbs; s.play(7); let until = 0, next = 0;
        for (let i = 0; i < 30 * 25; i++) { if (s.t > next) { until = s.t + 0.35 + 0.25 * r(); next = until + 0.9; } const gone = s.t < until ? WRIST : []; s.film(figure(ADULT, playing(s.t)), gone, gone); n += s.tracker.events.filter((e) => e.type === 'throw' || e.type === 'swing').length; }
      }
      return n;
    });
    expect(counts[1]).toBeLessThan(counts[0]);
  }, 20_000);

  it('lets go of a hand that stays away', () => {
    const s = new Session(room(2)); s.play(6); let gone = 0;
    for (let i = 0; i < 40; i++) { s.film(figure(ADULT, playing(s.t)), WRIST, WRIST); if (!s.tracker.hands.right.visible) gone ||= i / 30; }
    expect(gone).toBeGreaterThan(0.25); expect(gone).toBeLessThan(0.7); expect(new MotionTracker().hands.right.visible).toBe(false);
  });
});
