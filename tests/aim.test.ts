import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Swing } from '../src/motion/swing';
import type { MotionEvent, Side } from '../src/motion/types';
import { beyond, Flight, Groove, ThrowingArm, ThrowReader } from '../src/games/aim';

const swing = (angle: number, more: Partial<Swing> = {}): Swing => ({ style: 'over', angle, bend: 0, to: 0, speed: 8, x: 0, y: 0, ago: 0.1, both: false, ...more });
const when = { capturedAt: 0, detectedAt: 0, occurredAt: 0, confidence: 1 };
const thrown: MotionEvent = { ...when, type: 'throw', hand: 'right', aim: { x: 0.2, y: 0.4 }, power: 1, ago: 0.05 };
const swung = (s: Swing, hand: Side = 'right'): MotionEvent => ({ ...when, type: 'swing', hand, ...s });

describe('learning a player\'s habits', () => {
  it('takes out a steady drift and keeps what was meant', () => {
    const g = new Groove(0, 20);
    for (let i = 0; i < 8; i++) g.learn(9 + (i % 2 ? 1 : -1));
    expect(Math.abs(g.correct(9))).toBeLessThanOrEqual(1);
    expect(g.correct(15)).toBeGreaterThan(5);
  });
  it('is not thrown off by one wild try, or by a habit bigger than it allows', () => {
    const g = new Groove(0, 10); g.learn(2); const before = g.middle;
    g.learn(80); expect(g.middle).toBe(before);
    for (let i = 0; i < 60; i++) g.learn(15);
    expect(g.middle).toBeLessThanOrEqual(10);
  });
  it('knows an arm after two throws, then sees a throw off to one side', () => {
    const arm = new ThrowingArm('right');
    expect(arm.read(swing(-22), 4).off).toBe(0); expect(arm.read(swing(-20), 4).off).toBe(0);
    for (let i = 0; i < 4; i++) arm.read(swing(-21), 4);
    expect(arm.read(swing(-21), 4).off).toBeCloseTo(0);
    expect(arm.read(swing(-6), 4).off).toBeGreaterThan(6);
    expect(arm.read(swing(-36), 4).off).toBeLessThan(-6);
    expect(arm.read(swing(-21, { speed: 12 }), 4).pace).toBeGreaterThan(0.4);
  });
  it('ignores small wobbles', () => { expect(beyond(3, 4)).toBeCloseTo(0); expect(beyond(-9, 4)).toBe(-5); });
});

describe('joining a throw to its details', () => {
  it('starts at once and fills in the swing when it comes', () => {
    const r = new ThrowReader(), a = r.read([thrown], 0.016);
    expect(a.started).toHaveLength(1); expect(a.detailed).toHaveLength(0);
    const b = r.read([swung(swing(5))], 0.1);
    expect(b.started).toHaveLength(0); expect(b.detailed[0]).toBe(a.started[0]); expect(b.detailed[0].swing?.angle).toBe(5);
  });
  it('copes with the swing coming first, and never joins two that are far apart or from different hands', () => {
    const r = new ThrowReader(); r.read([swung(swing(5))], 0.016);
    expect(r.read([thrown], 0.016).detailed).toHaveLength(1);
    r.read([thrown], 0.016); expect(r.read([swung(swing(5))], 0.5).detailed).toHaveLength(0);
    const q = new ThrowReader(); q.read([thrown], 0.016);
    expect(q.read([swung(swing(5), 'left')], 0.016).detailed).toHaveLength(0);
  });
});

describe('a ball in flight', () => {
  it('never jumps when it is steered, and lands exactly on the new spot', () => {
    for (const at of [0.05, 0.4, 0.75]) {
      const f = new Flight(new THREE.Vector3(0, 2, 0), new THREE.Vector3(0, 2, -20), 0.5, 2), ball = new THREE.Vector3(), last = new THREE.Vector3(0, 2, 0);
      let turned = false, worst = 0;
      for (let i = 0; i < 400 && !f.step(1 / 240, ball); i++) {
        worst = Math.max(worst, Math.hypot(ball.x - last.x, ball.y - last.y)); last.copy(ball);
        if (!turned && f.t >= at) { turned = true; f.steer({ to: new THREE.Vector3(3, 2, -20), arc: 0.6, curve: 2, time: 0.4 }); }
      }
      expect(turned).toBe(true); expect(worst).toBeLessThan(0.35);
      expect(ball.distanceTo(new THREE.Vector3(3, 2, -20))).toBeLessThan(1e-6);
    }
  });
});
