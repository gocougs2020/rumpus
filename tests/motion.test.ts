import { describe, expect, it } from 'vitest';
import { PlayerAssigner } from '../src/motion/assign';
import { MotionTracker } from '../src/motion/tracker';
import type { MotionEvent, RawLandmark } from '../src/motion/types';
import { LM } from '../src/motion/types';
import { VirtualBody } from '../src/motion/virtual-body';

/** Runs a pretend player at camera speed with camera-like jitter. */
class Rig {
  t = 0; tracker = new MotionTracker(); log: { t: number; e: MotionEvent }[] = [];
  private seed = 7;
  constructor(public body = new VirtualBody(), private fps = 30, private noise = 0.0015, private edit?: (l: RawLandmark[]) => void) {}
  private rand() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647 - 0.5; }
  run(seconds: number) {
    for (let i = 0; i < Math.round(seconds * this.fps); i++) {
      this.t += 1 / this.fps;
      const l = this.body.step(1 / this.fps);
      for (const p of l) { p.x += this.rand() * this.noise * 2; p.y += this.rand() * this.noise * 2; }
      this.edit?.(l);
      this.tracker.ingest(l, this.body.aspect, this.t);
      this.tracker.tick(this.t, 1 / this.fps);
      this.tracker.drain();
      for (const e of this.tracker.events) this.log.push({ t: this.t, e });
    }
    return this;
  }
  types() { return this.log.map((l) => l.e.type); }
  clear() { this.log = []; return this; }
  ready() { this.run(6); expect(this.tracker.status).toBe('ready'); return this.clear(); }
}

const near = () => new VirtualBody(0.5, 0.2);
const far = () => new VirtualBody(0.5, 0.11);

describe('motion tracker', () => {
  it('stays silent while the player stands still', () => {
    expect(new Rig().ready().run(10).types()).toEqual([]);
  });

  for (const [name, make] of [['near', near], ['far', far]] as const) {
    it(`reads one jump as one jump, quickly (${name})`, () => {
      const r = new Rig(make()).ready();
      const start = r.t; r.body.jump(); r.run(1.2);
      expect(r.types().filter((x) => x === 'jump')).toHaveLength(1);
      expect(r.types()).toContain('land');
      expect(r.log[0].t - start).toBeLessThan(0.17);
    });
    it(`reads a duck and standing back up (${name})`, () => {
      const r = new Rig(make()).ready();
      r.body.duck = true; r.run(0.8); expect(r.tracker.ducking).toBe(true);
      r.body.duck = false; r.run(0.8); expect(r.tracker.ducking).toBe(false);
      expect(r.types()).toEqual(['duck', 'stand']);
    });
    it(`follows steps to the left and right (${name})`, () => {
      const r = new Rig(make()).ready();
      r.body.lane = -1; r.run(0.6); expect(r.tracker.lane).toBe(-1);
      r.body.lane = 1; r.run(0.6); expect(r.tracker.lane).toBe(1);
      r.body.lane = 0; r.run(0.6); expect(r.tracker.lane).toBe(0);
      expect(r.types()).not.toContain('jump');
    });
  }

  it('gives a sideways jump its direction', () => {
    const r = new Rig().ready();
    r.body.lane = -1; r.body.jump(); r.run(1);
    expect(r.log.find((l) => l.e.type === 'jump')?.e).toMatchObject({ direction: -1 });
    r.clear(); r.body.lane = 0; r.body.jump(); r.run(1);
    expect(r.log.find((l) => l.e.type === 'jump')?.e).toMatchObject({ direction: 1 });
  });

  it('sees running in place without calling it jumping', () => {
    const r = new Rig().ready();
    r.body.run = true; r.run(3);
    expect(r.tracker.running).toBeGreaterThan(0.5);
    expect(r.types()).not.toContain('jump');
    r.body.run = false; r.run(1.5);
    expect(r.tracker.running).toBe(0);
  });

  it('can still jump while running', () => {
    const r = new Rig().ready();
    r.body.run = true; r.run(2); r.clear(); r.body.jump(); r.run(1);
    expect(r.types().filter((x) => x === 'jump')).toHaveLength(1);
  });

  it('reads both hands up, and does not mistake it for a jump', () => {
    const r = new Rig().ready();
    r.body.left = { x: -0.5, y: 1.2 }; r.body.right = { x: 0.5, y: 1.2 }; r.run(0.8);
    expect(r.tracker.handsUp).toBe(true);
    expect(r.types()).not.toContain('jump');
  });

  it('tells left from right', () => {
    const r = new Rig().ready();
    r.body.left = { x: -0.5, y: 1.2 }; r.run(0.8);
    expect(r.log.filter((l) => l.e.type === 'handUp').map((l) => l.e)).toEqual([{ type: 'handUp', hand: 'left' }]);
    expect(r.tracker.hands.left.y).toBeGreaterThan(0.9);
    expect(r.tracker.hands.right.y).toBeLessThan(-0.6);
  });

  it('reads arms out wide', () => {
    const r = new Rig().ready();
    r.body.left = { x: -1.5, y: 0 }; r.body.right = { x: 1.5, y: 0 }; r.run(0.8);
    expect(r.tracker.armsOut).toBe(true);
  });

  it('reads a throw once, aimed where the hand was pointing', () => {
    const r = new Rig().ready();
    r.body.right = { x: 0.7, y: 0.5 }; r.run(1); r.clear();
    r.body.throw('right'); r.run(0.8);
    const throws = r.log.filter((l) => l.e.type === 'throw').map((l) => l.e);
    expect(throws).toHaveLength(1);
    const t = throws[0] as Extract<MotionEvent, { type: 'throw' }>;
    expect(t.hand).toBe('right');
    expect(t.aim.x).toBeCloseTo(0.7, 0);
    expect(t.aim.y).toBeCloseTo(0.5, 0);
  });

  it('works when a laptop camera only sees head and shoulders', () => {
    const hide = (l: RawLandmark[]) => { for (const i of [LM.lHip, LM.rHip, LM.lKnee, LM.rKnee, LM.lAnkle, LM.rAnkle]) l[i].visibility = 0.1; };
    const r = new Rig(near(), 30, 0.0015, hide).ready();
    r.body.jump(); r.run(1.2); expect(r.types().filter((x) => x === 'jump')).toHaveLength(1);
    r.body.duck = true; r.run(0.6); expect(r.tracker.ducking).toBe(true);
    r.body.duck = false; r.body.lane = 1; r.run(0.8); expect(r.tracker.lane).toBe(1);
  });

  it('keeps up at 15 frames a second in a dim room', () => {
    const r = new Rig(near(), 15).ready();
    r.body.jump(); r.run(1.2);
    expect(r.types().filter((x) => x === 'jump')).toHaveLength(1);
  });

  it('notices the player leaving', () => {
    const r = new Rig().ready();
    for (let i = 0; i < 30; i++) r.tracker.ingest(null, 16 / 9, (r.t += 1 / 30));
    expect(r.tracker.present).toBe(false);
  });
});

import { solvePose, SIZE } from '../src/motion/skeleton';

describe('cross-body smoothness and kids grace', () => {
  it('keeps a hand crossing over the torso smoothly in front of the chest with exact limb length', () => {
    const r = new Rig().ready();
    r.body.right = { x: 0.9, y: -0.2 }; r.run(0.4);
    let maxStep = 0;
    let prev = solvePose(r.tracker.pose).rHand;
    for (let i = 1; i <= 18; i++) {
      const k = Math.min(1, i / 12);
      r.body.right = { x: 0.9 - k * 1.55, y: -0.2 };
      r.run(1 / 30);
      const j = solvePose(r.tracker.pose);
      const step = Math.hypot(j.rHand.x - prev.x, j.rHand.y - prev.y, j.rHand.f - prev.f);
      maxStep = Math.max(maxStep, step);
      prev = j.rHand;
      const upperLen = Math.hypot(j.rElbow.x - j.rShoulder.x, j.rElbow.y - j.rShoulder.y, j.rElbow.f - j.rShoulder.f);
      const lowerLen = Math.hypot(j.rHand.x - j.rElbow.x, j.rHand.y - j.rElbow.y, j.rHand.f - j.rElbow.f);
      expect(upperLen).toBeCloseTo(SIZE.upperArm, 3);
      expect(lowerLen).toBeCloseTo(SIZE.lowerArm, 3);
    }
    const end = solvePose(r.tracker.pose);
    expect(end.rHand.f).toBeGreaterThan(0.15);
    expect(maxStep).toBeLessThan(0.32);
  });

  it('ignores wild coordinates during brief wrist occlusion while crossing the body', () => {
    let occlude = false;
    const r = new Rig(near(), 30, 0.001, (l) => {
      if (!occlude) return;
      l[LM.rWrist].visibility = 0.08;
      l[LM.rWrist].x = 0.05;
      l[LM.rWrist].y = 0.05;
    }).ready();
    r.body.right = { x: -0.2, y: -0.1 }; r.run(0.5);
    const before = { ...r.tracker.hands.right };
    occlude = true; r.run(0.1);
    expect(Math.hypot(r.tracker.hands.right.x - before.x, r.tracker.hands.right.y - before.y)).toBeLessThan(0.25);
  });

  it('rejects a momentary left/right wrist swap during crossover', () => {
    let swap = false;
    const r = new Rig(near(), 30, 0.001, (l) => {
      if (!swap) return;
      const tmp = { ...l[LM.lWrist] };
      l[LM.lWrist] = { ...l[LM.rWrist] };
      l[LM.rWrist] = tmp;
    }).ready();
    r.body.left = { x: 0.15, y: -0.1 }; r.body.right = { x: -0.15, y: -0.1 }; r.run(0.5);
    const beforeL = r.tracker.hands.left.x, beforeR = r.tracker.hands.right.x;
    swap = true; r.run(0.07);
    expect(Math.abs(r.tracker.hands.left.x - beforeL)).toBeLessThan(0.25);
    expect(Math.abs(r.tracker.hands.right.x - beforeR)).toBeLessThan(0.25);
  });

  it('tracks recent jumps and ducks for Kids mode grace windows', () => {
    const r = new Rig().ready();
    r.tracker.kidsMode = true;
    r.body.jump(); r.run(0.35);
    expect(r.tracker.jumpedWithin(0.5)).toBe(true);
    r.run(0.9);
    expect(r.tracker.jumpedWithin(0.2)).toBe(false);
    r.body.duck = true; r.run(0.3);
    expect(r.tracker.duckedWithin(0.5)).toBe(true);
  });
});

describe('player assignment', () => {
  const at = (x: number) => new VirtualBody(x, 0.15).step(0.03);
  it('keeps players in place when detections swap order', () => {
    const a = new PlayerAssigner(2);
    a.assign([at(0.7), at(0.3)], 0);
    const [p1, p2] = a.assign([at(0.69), at(0.31)], 0.03);
    expect(p1![LM.nose].x).toBeCloseTo(0.31, 1);
    expect(p2![LM.nose].x).toBeCloseTo(0.69, 1);
  });
  it('ignores a person reported twice', () => {
    const [p1, p2] = new PlayerAssigner(2).assign([at(0.3), at(0.305)], 0);
    expect(p1).not.toBeNull();
    expect(p2).toBeNull();
  });
  it('gives a lone person in a two-player game the side they stand on', () => {
    const [p1, p2] = new PlayerAssigner(2).assign([at(0.75)], 0);
    expect(p1).toBeNull();
    expect(p2).not.toBeNull();
  });
});
