import { describe, expect, it } from 'vitest';
import { PlayerAssigner } from '../src/motion/assign';
import { rename } from '../src/motion/input';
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
    expect(r.log.filter((l) => l.e.type === 'handUp').map((l) => l.e)).toMatchObject([{ type: 'handUp', hand: 'left' }]);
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
  it('prefers a centered kid over an edge bystander in solo mode', () => {
    const kid = new VirtualBody(0.5, 0.12).step(0.03);
    const edgeBystander = new VirtualBody(0.92, 0.135).step(0.03);
    const [p1] = new PlayerAssigner(1).assign([edgeBystander, kid], 0);
    expect(p1![LM.nose].x).toBeCloseTo(0.5, 1);
  });
  it('keeps a player who turns side-on when a second camera can help with them', () => {
    // Every joint at the same place across the picture: shoulders with no width at all.
    const sideOn = at(0.5).map((l) => ({ ...l, x: 0.5 }));
    for (const turned of [true, false]) {
      const a = new PlayerAssigner(1);
      expect(a.assign([at(0.5)], 0, turned)[0]).not.toBeNull();
      expect(a.assign([sideOn], 0.03, turned)[0] !== null).toBe(turned);
    }
  });
});

import { packPoses, unpackPoses } from '../src/motion/pose-pack';

describe('kid-sized tracking, glitch resilience, and seamless recalibration', () => {
  it('calibrates quickly (< 0.8s) and handles a kid-sized body with shorter arms', () => {
    // Small body (unit = 0.095) with slightly shorter arm reach relative to torso.
    const body = new VirtualBody(0.5, 0.095);
    const r = new Rig(body, 30, 0.0012);
    r.tracker.kidsMode = true;
    r.run(0.75);
    expect(r.tracker.status).toBe('ready');
    r.clear();

    r.body.jump(); r.run(1.1);
    expect(r.types().filter((x) => x === 'jump')).toHaveLength(1);

    r.clear();
    r.body.duck = true; r.run(0.6);
    expect(r.tracker.ducking).toBe(true);
    r.body.duck = false; r.run(0.6);
    expect(r.tracker.ducking).toBe(false);

    r.clear();
    r.body.lane = -1; r.run(0.6);
    expect(r.tracker.lane).toBe(-1);
  });

  it('still detects jumps cleanly when ankles are clipped near the bottom edge of the frame', () => {
    const clipAnkles = (l: RawLandmark[]) => {
      // Simulate ankles stuck at the very bottom of the camera picture (y = 0.985).
      l[LM.lAnkle].y = 0.985;
      l[LM.rAnkle].y = 0.985;
    };
    const r = new Rig(new VirtualBody(0.5, 0.16), 30, 0.001, clipAnkles).ready();
    r.body.jump(); r.run(1.1);
    expect(r.types().filter((x) => x === 'jump')).toHaveLength(1);
  });

  it('bridges brief single-shoulder occlusion without dropping tracking, and expires if continuously occluded', () => {
    let hideShoulder = false;
    const r = new Rig(near(), 30, 0.001, (l) => {
      if (hideShoulder) l[LM.lShoulder].visibility = 0.1;
    }).ready();
    hideShoulder = true;
    r.run(0.15);
    expect(r.tracker.present).toBe(true);
    expect(r.types()).toEqual([]);
    // If the shoulder stays gone well past the 0.22s bridge window + 0.7s loss timeout, tracking drops cleanly.
    r.run(1.1);
    expect(r.tracker.present).toBe(false);
    hideShoulder = false;
    r.run(0.2);
    expect(r.tracker.present).toBe(true);
  });

  it('keeps held lane and duck active indefinitely when autoRecenter is false (keyboard mode)', () => {
    const r = new Rig(near(), 30, 0.001).ready();
    r.tracker.autoRecenter = false;
    r.body.lane = 1; r.body.duck = true;
    r.run(5);
    expect(r.tracker.lane).toBe(1);
    expect(r.tracker.ducking).toBe(true);
  });

  it('rejects a single-frame wild hip teleport without causing a false jump', () => {
    let spike = false;
    const r = new Rig(near(), 30, 0.001, (l) => {
      if (!spike) return;
      l[LM.lHip].y = 0.05;
      l[LM.rHip].y = 0.05;
      l[LM.lHip].visibility = 0.45;
      l[LM.rHip].visibility = 0.45;
    }).ready();
    spike = true; r.run(1 / 30);
    spike = false; r.run(0.4);
    expect(r.types()).not.toContain('jump');
  });

  it('automatically recalibrates when the player steps back or swaps from adult to kid', () => {
    const body = new VirtualBody(0.5, 0.22); // Adult closer to camera
    const r = new Rig(body, 30, 0.001).ready();
    // Swap to a smaller kid standing further back (unit drops from 0.22 to 0.11).
    body.unit = 0.11;
    r.run(3.2);
    expect(r.tracker.ducking).toBe(false);
    expect(r.tracker.jumping).toBe(false);
    // Kid should now be able to jump and step cleanly from their adapted baseline!
    r.clear();
    body.jump(); r.run(1.1);
    expect(r.types().filter((x) => x === 'jump')).toHaveLength(1);
  });

  it('automatically re-anchors center when a player drifts to a new standing spot', () => {
    const body = new VirtualBody(0.5, 0.18);
    const r = new Rig(body, 30, 0.001).ready();
    // Player shifts sideways to a new spot on the rug and stands there.
    body.centre = 0.68;
    r.run(0.5);
    expect(r.tracker.lane).toBe(1);
    r.run(4.5);
    // Tracker smoothly adopts the new spot as center (lane 0).
    expect(r.tracker.lane).toBe(0);
    expect(Math.abs(r.tracker.offset)).toBeLessThan(0.3);
  });

  it('supports 1-frame instant recenterNow() without resetting to searching', () => {
    const body = new VirtualBody(0.5, 0.18);
    const r = new Rig(body, 30, 0.001).ready();
    body.centre = 0.7;
    r.run(0.4);
    expect(r.tracker.lane).toBe(1);
    expect(r.tracker.recenterNow()).toBe(true);
    expect(r.tracker.status).toBe('ready');
    expect(r.tracker.lane).toBe(0);
    r.run(0.2);
    expect(r.tracker.lane).toBe(0);
  });

  it('round-trips landmarks cleanly through zero-copy packPoses/unpackPoses', () => {
    const sample = new VirtualBody(0.42, 0.17).step(0.03);
    const packed = packPoses([sample]);
    expect(packed).toBeInstanceOf(Float32Array);
    const [out] = unpackPoses(packed);
    expect(out).toHaveLength(33);
    expect(out[LM.nose].x).toBeCloseTo(sample[LM.nose].x, 5);
    expect(out[LM.rWrist].y).toBeCloseTo(sample[LM.rWrist].y, 5);
    expect(out[LM.lShoulder].visibility).toBeCloseTo(sample[LM.lShoulder].visibility ?? 1, 5);
  });
});

describe('small children', () => {
  /** A toddler seen from above: the camera is higher than they are, so walking moves them in the picture. */
  const toddler = (view: { closer: number }) => (l: RawLandmark[]) => {
    for (const p of l) { p.x = 0.5 + (p.x - 0.5) * view.closer; p.y = 0.12 + (p.y - 0.12) * view.closer; }
    // Their legs are only a little longer than their torso.
    for (const i of [LM.lAnkle, LM.rAnkle, LM.lKnee, LM.rKnee]) { const hip = l[i % 2 ? LM.lHip : LM.rHip]; l[i].y = hip.y + (l[i].y - hip.y) * 0.72; }
  };
  const child = (view = { closer: 1 }) => { const r = new Rig(new VirtualBody(0.5, 0.095), 30, 0.0008, toddler(view)); r.tracker.kidsMode = true; return r.ready(); };

  it('keeps a long duck a duck, and does not call standing up a jump', () => {
    const r = child();
    r.body.duck = true; r.run(4);
    expect(r.tracker.ducking).toBe(true);
    r.body.duck = false; r.run(1.5);
    expect(r.types()).toEqual(['duck', 'stand']);
  });

  it('tells walking towards or away from the camera from ducking and jumping', () => {
    for (const to of [1.16, 0.86]) {
      const view = { closer: 1 }, r = child(view);
      for (let i = 1; i <= 15; i++) { view.closer = 1 + ((to - 1) * i) / 15; r.run(1 / 30); }
      r.run(1);
      expect(r.types().filter((x) => x === 'duck' || x === 'jump')).toEqual([]);
      r.body.duck = true; r.run(0.6);
      expect(r.tracker.ducking).toBe(true);
    }
  });

  it('gives a toddler smaller thresholds than the adult beside them, without Kids mode', () => {
    const shallow = (r: Rig) => { r.tracker.kidsMode = false; (r.body as unknown as { drop: number }).drop = 0.42; r.body.duck = false; };
    const least = (r: Rig) => { shallow(r); r.run(1 / 30); return (r.tracker as unknown as { duckDepth(): number }).duckDepth(); };
    expect(least(child())).toBeLessThan(least(new Rig().ready()) * 0.85);
  });

  it('does not take raised shoulders for a new standing height', () => {
    // Holding both arms up lifts the shoulders by a sixth of a torso.
    let up = false;
    const r = new Rig(new VirtualBody(0.5, 0.095), 30, 0.0008, (l) => { if (up) for (const i of [LM.lShoulder, LM.rShoulder]) l[i].y -= 0.095 * 0.17; });
    r.tracker.kidsMode = true; r.ready();
    up = true; r.body.left = { x: -0.5, y: 1.2 }; r.body.right = { x: 0.5, y: 1.2 }; r.run(1.5);
    const before = r.tracker.recenteredAt;
    up = false; r.body.left = r.body.right = null; r.run(1);
    expect(before).toBeLessThan(0);
    expect(r.types()).not.toContain('duck');
  });

  it('recovers when they were crouching while being measured', () => {
    const r = new Rig(new VirtualBody(0.5, 0.095), 30, 0.0008);
    r.tracker.kidsMode = true; r.body.duck = true; r.run(2.5);
    expect(r.tracker.status).toBe('ready');
    r.body.duck = false; r.run(1.2); r.clear();
    expect(r.tracker.jumping).toBe(false);
    r.body.duck = true; r.run(0.6);
    expect(r.types()).toEqual(['duck']);
  });
});

describe('quick movements', () => {
  /** Flicks the right hand outwards by a third of a torso, with the wrist blurred on the way. */
  const flick = (unit: number, seconds: number) => {
    let go = Infinity, now = 0;
    const r: Rig = new Rig(new VirtualBody(0.5, unit), 30, unit * 0.006, (l) => {
      now += 1 / 30;
      const k = Math.min(1, Math.max(0, (now - go) / seconds)), out = 0.6 + 0.38 * k * k * (3 - 2 * k), s = l[LM.rShoulder];
      [[LM.rElbow, 0.5], [LM.rWrist, 1], [LM.rIndex, 1.15]].forEach(([i, q]) => {
        l[i] = { x: s.x + (0.8 * out * q * unit) / (16 / 9), y: s.y - 0.6 * out * q * unit, z: 0, visibility: i !== LM.rElbow && k > 0 && k < 1 ? 0.3 : 0.95 };
      });
    });
    r.ready(); go = now + 0.2; r.run(0.8);
    return r.types().filter((x) => x === 'throw').length;
  };
  it('registers a short, fast flick at any body size', () => {
    for (const unit of [0.2, 0.095]) for (const seconds of [0.16, 0.1]) expect(flick(unit, seconds)).toBe(1);
  });

  it('responds just as quickly to a small body as to a large one', () => {
    const behind = (unit: number) => {
      const r = new Rig(new VirtualBody(0.5, unit), 30, 0).ready();
      r.body.right = { x: 1.2, y: 0.6 }; r.run(0.1);
      return r.tracker.hands.right.x;
    };
    expect(behind(0.095)).toBeCloseTo(behind(0.2), 1);
  });
});

describe('a camera that mirrors its own picture', () => {
  it('still knows left from right', () => {
    // The tracker names what it sees, so a mirrored right hand is called a left one.
    const names = Array.from({ length: 33 }, (_, i) => ({ x: i / 100, y: i })), seen = rename(names);
    const pairs = [[1, 4], [3, 6], [7, 8], [9, 10], [LM.lWrist, LM.rWrist], [LM.lIndex, LM.rIndex], [LM.lAnkle, LM.rAnkle], [31, 32]];
    expect(seen[0].y).toBe(0);
    for (const [l, r] of pairs) expect([seen[l].y, seen[r].y]).toEqual([r, l]);
  });
});

describe('usability and accuracy improvements', () => {
  it('keeps a held side lane when lateralAutoRecenter is false during active rounds', () => {
    const body = new VirtualBody(0.5, 0.18);
    const r = new Rig(body, 30, 0.001).ready();
    r.tracker.lateralAutoRecenter = false;
    body.centre = 0.68;
    r.run(0.5);
    expect(r.tracker.lane).toBe(1);
    r.run(4.5);
    expect(r.tracker.lane).toBe(1);
  });

  it('does not trigger a false jump when lowering raised hands in shoulders-only framing', () => {
    const hide = (l: RawLandmark[]) => { for (const i of [LM.lHip, LM.rHip, LM.lKnee, LM.rKnee, LM.lAnkle, LM.rAnkle]) l[i].visibility = 0.1; };
    const r = new Rig(near(), 30, 0.001, hide).ready();
    r.body.left = { x: -0.5, y: 1.25 }; r.body.right = { x: 0.5, y: 1.25 };
    r.run(0.8);
    r.clear();
    r.body.left = null; r.body.right = null;
    r.run(0.8);
    expect(r.types()).not.toContain('jump');
  });

  it('measures capture-to-render pipeline lag and includes it in swing.ago', () => {
    const tracker = new MotionTracker(), body = new VirtualBody(0.5, 0.18);
    let t = 0;
    for (let i = 0; i < 60; i++) {
      t += 1 / 30;
      const l = body.step(1 / 30);
      tracker.ingest(l, body.aspect, t);
      // Simulate 50ms of worker/capture pipeline latency between camera frame t and render time t + 0.05.
      tracker.tick(t + 0.05, 1 / 30);
      tracker.drain();
    }
    expect(tracker.lag).toBeGreaterThan(0.03);
    expect(tracker.lag).toBeLessThan(0.06);
  });
});
