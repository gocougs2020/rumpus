import { describe, expect, it } from 'vitest';
import { fit, holeAt, SHAPES } from '../src/games/poses';
import { restPose, solvePose, SIZE } from '../src/motion/skeleton';

describe('wall shapes', () => {
  it('lets the right pose through every hole', () => {
    for (const s of SHAPES) expect(fit(solvePose(s.pose), holeAt(s, 0), true), s.name).toBe(1);
  });
  it('stops someone who just stands there', () => {
    for (const s of SHAPES) expect(fit(solvePose(restPose()), holeAt(s, 0), false), s.name).toBeLessThan(0.78);
  });
  it('stops the right pose in the wrong place', () => {
    for (const s of SHAPES) expect(fit(solvePose(s.pose), holeAt(s, 1.7), false), s.name).toBeLessThan(0.6);
  });
});

describe('skeleton', () => {
  it('keeps bone lengths whatever the pose', () => {
    for (const s of SHAPES) {
      const j = solvePose(s.pose), d = (a: typeof j.head, b: typeof j.head) => Math.hypot(a.x - b.x, a.y - b.y, a.f - b.f);
      expect(d(j.lShoulder, j.lElbow)).toBeCloseTo(SIZE.upperArm, 3);
      expect(d(j.neck, j.hips)).toBeCloseTo(SIZE.torso, 3);
      expect(d(j.lHip, j.lKnee)).toBeCloseTo(SIZE.thigh, 1);
    }
  });
});
