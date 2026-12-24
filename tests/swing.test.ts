import { describe, expect, it } from 'vitest';
import { SwingReader } from '../src/motion/swing';
import { MotionTracker } from '../src/motion/tracker';
import type { MotionEvent, RawLandmark } from '../src/motion/types';
import { LM } from '../src/motion/types';
import { VirtualBody } from '../src/motion/virtual-body';

type Swing = Extract<MotionEvent, { type: 'swing' }>;
type Point = { x: number; y: number; z: number };
const ease = (x: number) => { const k = Math.min(1, Math.max(0, x)); return k * k * k * (10 - 15 * k + 6 * k * k); };
const rad = (d: number) => (d * Math.PI) / 180;
const ARM = 1.1, ASPECT = 16 / 9, LENS = 1.25;

interface Setup { unit?: number; fps?: number; stand?: number; seed?: number; noise?: number; still?: number }
/**
 * Swings the right hand along `path` in three dimensions, in torso lengths from the shoulder
 * (x right, y up, z towards the camera), and films it with a real perspective camera.
 */
function film(path: (t: number) => Point, { unit = 0.18, fps = 30, stand = 0, seed = 7, noise = 0.012, still = 1.5 }: Setup = {}, seconds = 1.6, left?: (t: number) => Point) {
  const tracker = new MotionTracker(), body = new VirtualBody(0.5 + (stand * unit) / ASPECT, unit), found: Swing[] = [];
  const rand = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 2; };
  const place = (l: RawLandmark[], id: number, shoulder: number, p: Point, k: number) => {
    // Everything closer to the camera is bigger and further from the middle of the picture.
    const near = 1 / (1 - (p.z * k * unit) / LENS), s = l[shoulder];
    l[id] = { x: 0.5 + (s.x + (p.x * k * unit) / ASPECT - 0.5) * near, y: 0.5 + (s.y - p.y * k * unit - 0.5) * near, z: 0, visibility: 0.9 };
  };
  for (let i = 0; i < (still + seconds) * fps; i++) {
    const t = i / fps, l = body.step(1 / fps), at = path(t - still);
    const other = left?.(t - still);
    [[LM.rElbow, 0.5], [LM.rWrist, 1], [LM.rIndex, 1.15]].forEach(([id, k]) => place(l, id, LM.rShoulder, at, k));
    if (other) [[LM.lElbow, 0.5], [LM.lWrist, 1], [LM.lIndex, 1.15]].forEach(([id, k]) => place(l, id, LM.lShoulder, other, k));
    for (const p of l) { p.x += (rand() * noise * unit) / ASPECT; p.y += rand() * noise * unit; }
    tracker.ingest(l, ASPECT, t); tracker.tick(t, 1 / fps); tracker.drain();
    for (const e of tracker.events) if (e.type === 'swing') found.push(e);
  }
  return found;
}

/** An underarm roll: back a little, then down and up in front, aimed `aim` degrees to the right. */
const roll = (aim: number, time = 0.42) => (t: number): Point => {
  const turn = -0.75 * ease(t / 0.45) + 2.3 * ease((t - 0.45) / time);
  return { x: Math.sin(turn) * Math.sin(rad(aim)) * ARM, y: -Math.cos(turn) * ARM, z: Math.sin(turn) * Math.cos(rad(aim)) * ARM };
};
/** A level bat swing from right to left that climbs by `climb` degrees. */
const bat = (climb: number, x0 = 0) => (t: number): Point => {
  const k = ease(t / 0.3), x = 0.5 - 1.6 * k;
  return { x: x + x0, y: -0.45 + (0.5 - x) * Math.tan(rad(climb)), z: 0.35 };
};
const mean = (n: number[]) => n.reduce((s, q) => s + q, 0) / n.length;
const spread = (n: number[]) => Math.sqrt(mean(n.map((q) => (q - mean(n)) ** 2)));
const seeds = [3, 11, 29, 47, 83, 131, 211, 307, 401, 503];

describe('detailed swings', () => {
  const setups: [string, Setup][] = [['adult', {}], ['small child', { unit: 0.095 }], ['20 readings a second', { fps: 20 }], ['60 readings a second', { fps: 60 }], ['standing left of the middle', { stand: -1.2 }]];
  for (const [name, setup] of setups) {
    it(`tells small differences in aim apart (${name})`, () => {
      const read = [-12, -6, 0, 6, 12].map((aim) => seeds.map((seed) => {
        const swings = film(roll(aim), { ...setup, seed }).filter((s) => s.style === 'under');
        expect(swings).toHaveLength(1);
        return swings[0].angle;
      }));
      // Straight reads as straight, each step of aim reads as a clear step, and repeats agree.
      expect(Math.abs(mean(read[2]))).toBeLessThan(2);
      for (let i = 1; i < read.length; i++) expect(mean(read[i]) - mean(read[i - 1])).toBeGreaterThan(3.5);
      for (const r of read) expect(spread(r)).toBeLessThan(1.5);
    });
  }
  it('does not mistake aiming to one side for spin', () => {
    for (const aim of [-12, 0, 12]) expect(Math.abs(film(roll(aim))[0].bend)).toBeLessThan(0.2);
  });

  it('reads the climb of a bat, held in both hands, as one swing', () => {
    for (const climb of [-15, 0, 15]) {
      const swings = film(bat(climb), {}, 1, bat(climb, 0.76));
      expect(swings).toHaveLength(1);
      expect(swings[0]).toMatchObject({ style: 'side', to: -1, both: true });
      expect(Math.abs(swings[0].angle - climb)).toBeLessThan(3);
      expect(swings[0].ago).toBeLessThan(0.15);
    }
  });

  it('ignores hanging arms, walking about and slow reaches', () => {
    expect(film((t) => ({ x: 0.1 * Math.sin(t * 6), y: -ARM * 0.95, z: 0.1 }), {}, 4)).toEqual([]);
    expect(film((t) => ({ x: 0.2 + 0.5 * ease(t / 1.5), y: -1 + 0.9 * ease(t / 1.5), z: 0 }), {}, 3)).toEqual([]);
  });
});

describe('a roll with no depth to work from', () => {
  /** An underarm rise straight up the picture, by an arm that looks longer than `arm`. */
  const rise = (arm: number, wobble = 0) => {
    const reader = new SwingReader();
    for (let i = 0; i <= 30; i++) {
      const t = i / 30, y = -1.2 + 2.2 * ease(t / 0.4), x = 0.5 + wobble * Math.sin(i * 2);
      const swing = reader.push({ t, x, y }, { shoulderX: 0.5, shoulderY: -0.1, arm, axisX: 0.5, axisY: 0, distance: 7 });
      if (swing) return swing;
    }
    return null;
  };
  it('still gives real numbers, with no spin made up', () => {
    for (const arm of [0, 0.01, 0.05]) {
      const swing = rise(arm, 0.01);
      expect(swing?.style).toBe('under');
      for (const key of ['angle', 'bend', 'speed', 'x', 'y', 'ago'] as const) expect(Number.isFinite(swing![key]), `${key} with arm ${arm}`).toBe(true);
      expect(Math.abs(swing!.bend)).toBeLessThan(0.15);
    }
  });

  it('rejects single-frame 60fps wrist glitches without firing a false swing', () => {
    const reader = new SwingReader();
    const view = { shoulderX: 0.4, shoulderY: 0, arm: 1.1, axisX: 0, axisY: 0, distance: 7 };
    const fired = [];
    for (let i = 0; i < 60; i++) {
      const t = i / 60;
      const glitch = i === 20 ? 0.55 : 0;
      const s = reader.push({ t, x: 0.4 + glitch, y: -0.9 + glitch }, view);
      if (s) fired.push(s);
    }
    expect(fired).toEqual([]);
  });
});
