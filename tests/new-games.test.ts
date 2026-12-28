import { describe, expect, it } from 'vitest';
import { ideal, judge, KickReader, kickReach, light, routes, runAt, zoneOf } from '../src/games/football-plays';
import { moving, pace, runSpeed } from '../src/games/freeze';
import { steering } from '../src/games/glider';
import { lean, pop, soft } from '../src/games/ski/index';
import { MotionTracker } from '../src/motion/tracker';
import { LM } from '../src/motion/types';
import { VirtualBody } from '../src/motion/virtual-body';

const hand = (x: number, y: number, speed = 0, visible = true) => ({ x, y, vx: 0, vy: 0, speed, visible });
type Hands = Parameters<typeof steering>[0]['hands'];
const hands = (l = hand(-0.9, 0), r = hand(0.9, 0)) => ({ left: l, right: r }) as unknown as Hands;

describe('Touchdown passing', () => {
  it('gives every route a throw that is caught in its own third', () => {
    for (const side of [1, -1] as const) for (const r of routes(side)) {
      const zone = zoneOf(runAt(r, r.open).across), pass = judge(r, ideal(r), zone, false);
      expect(pass.call, r.name).toBe('catch');
      expect(light(r, ideal(r), false), r.name).toBe('green');
    }
  });
  it('is incomplete when the ball goes where the receiver is not', () => {
    const r = routes(1)[0], zone = zoneOf(runAt(r, r.open).across), other = zone === 1 ? -1 : 1;
    expect(judge(r, ideal(r), other, false).call).toBe('wide');
  });
  it('calls a throw early or late when the timing is far out', () => {
    const r = routes(1)[0], zone = zoneOf(runAt(r, r.open).across);
    expect(judge(r, ideal(r) - 1.4, zone, false).call).toBe('early');
    expect(judge(r, ideal(r) + 1.4, zone, false).call).toBe('late');
    expect(light(r, ideal(r) - 1.4, false)).toBe('red');
  });
  it('sorts a throw line into left, middle and right', () => {
    expect([zoneOf(-0.8), zoneOf(0.1), zoneOf(0.8)]).toEqual([-1, 0, 1]);
  });
});

describe('Touchdown kicking', () => {
  const body = (ankle: number) => {
    const p = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, v: 1 }));
    // The tracker's published landmarks count down from the top of the picture, as the camera sees it.
    p[LM.lShoulder].y = p[LM.rShoulder].y = 0.3; p[LM.lHip].y = p[LM.rHip].y = 0.55;
    p[LM.lKnee].y = p[LM.rKnee].y = 0.72; p[LM.lAnkle].y = p[LM.rAnkle].y = 0.9;
    p[LM.rAnkle].y = ankle;
    return p;
  };
  it('reads a leg swung up as one kick, and standing still as none', () => {
    const k = new KickReader();
    let kicks = 0;
    for (let i = 0; i < 30; i++) kicks += k.read(body(0.9), 1 / 30) > 0 ? 1 : 0;
    expect(kicks).toBe(0);
    for (let i = 1; i <= 6; i++) kicks += k.read(body(0.9 - i * 0.04), 1 / 30) > 0 ? 1 : 0;
    for (let i = 0; i < 10; i++) kicks += k.read(body(0.66), 1 / 30) > 0 ? 1 : 0;
    expect(kicks).toBe(1);
  });
  it('carries further for a harder kick', () => { expect(kickReach(1, false)).toBeGreaterThan(kickReach(0.3, false)); });
});

describe('Sky Rings steering', () => {
  const m = (h: Hands, offset = 0) => ({ hands: h, offset, ducking: false, jumping: false });
  it('flies level with the arms held level', () => {
    const s = steering(m(hands()));
    expect(s.wings).toBe(true); expect(s.x).toBeCloseTo(0);
  });
  it('turns towards the lower wing, and climbs with both arms raised', () => {
    expect(steering(m(hands(hand(-0.9, -0.3), hand(0.9, 0.3)))).x).toBeLessThan(-0.5);
    expect(steering(m(hands(hand(-0.9, 0.3), hand(0.9, -0.3)))).x).toBeGreaterThan(0.5);
    expect(steering(m(hands(hand(-0.9, 0.6), hand(0.9, 0.6)))).y).toBeGreaterThan(0.5);
  });
  it('still steers by leaning when the arms are down', () => {
    const s = steering(m(hands(hand(-0.2, -0.9), hand(0.2, -0.9)), 0.8));
    expect(s.wings).toBe(false); expect(s.x).toBeGreaterThan(0.4);
  });
});

describe('Red Light, Green Light', () => {
  const m = (left: number, right = left, seen = true, running = 0, step = false) => ({ legSpeed: { left, right }, legsSeen: seen, running, events: step ? [{ type: 'step' }] : [] }) as unknown as Parameters<typeof moving>[0];
  it('allows a second to stop', () => {
    expect(moving(m(3), 0.9, false)).toBe(false);
    expect(moving(m(3), 1.05, false)).toBe(true);
    expect(moving(m(3), 1.05, true)).toBe(false);
  });
  it('catches legs that keep going, and leaves a statue alone', () => {
    expect(moving(m(0, 1.2), 1.5, false)).toBe(true);
    expect(moving(m(0.2), 1.5, false)).toBe(false);
  });
  it('is gentler in Kids mode', () => { expect(moving(m(0.8), 2, true)).toBe(false); });
  it('goes by steps when the legs are out of the picture', () => {
    expect(moving(m(0, 0, false, 0, true), 1.5, false)).toBe(true);
    expect(moving(m(0, 0, false), 1.5, false)).toBe(false);
  });
  it('runs faster with both legs than with one, and faster the quicker they go', () => {
    const seen = { legsSeen: true, running: 0 };
    expect(pace(seen, 0.1, 0.1, false)).toBe(0);
    expect(pace(seen, 2, 0, false)).toBe(0.5);
    expect(pace(seen, 2, 2, false)).toBe(1);
    expect(pace(seen, 0.5, 0.5, false)).toBeGreaterThan(pace(seen, 0.3, 0.3, false));
    expect(pace(seen, 0.4, 0.4, true)).toBeGreaterThan(pace(seen, 0.4, 0.4, false));
    expect(pace({ legsSeen: false, running: 0.6 }, 0, 0, false)).toBe(0.6);
  });
  it('runs as fast as the steps they take, up to a top speed', () => {
    expect(runSpeed(0, 1, false)).toBe(0);
    expect(runSpeed(3, 1, false)).toBeCloseTo(runSpeed(1.5, 1, false) * 2);
    expect(runSpeed(2.5, 1, false)).toBeGreaterThan(runSpeed(2, 1, false));
    expect(runSpeed(9, 1, false)).toBe(runSpeed(6, 1, false));
    // Pumping the arms alone gets nobody anywhere.
    expect(runSpeed(3, 0, false)).toBe(0);
    expect(runSpeed(3, 1, true)).toBeGreaterThan(runSpeed(3, 1, false)); expect(runSpeed(3, 1, false, true)).toBeLessThan(runSpeed(3, 1, false));
  });
  it('reads the legs of someone running, and not their arms', () => {
    const run = (set: (b: VirtualBody, t: number) => void) => {
      const b = new VirtualBody(), t = new MotionTracker(), mean = [0, 0];
      let caught = false;
      for (let i = 0, now = 0; i < 180; i++, now += 1 / 30) {
        set(b, now); t.ingest(b.step(1 / 30), b.aspect, now);
        if (now > 3) { mean[0] += t.legSpeed.left / 90; mean[1] += t.legSpeed.right / 90; caught ||= moving(t, 2, false); }
      }
      return { t, mean, caught };
    };
    const runner = run((b, t) => { b.run = t > 2; });
    expect(runner.t.legsSeen).toBe(true);
    expect(pace(runner.t, runner.mean[0], runner.mean[1], false)).toBeGreaterThan(0.6);
    // The pretend runner takes three steps a second.
    expect(runner.t.cadence).toBeGreaterThan(2.5); expect(runner.t.cadence).toBeLessThan(3.5);
    expect(runner.caught).toBe(true);
    const waver = run((b, t) => { if (t > 2) { b.left = { x: -1.2, y: Math.sin(t * 9) }; b.right = { x: 1.2, y: Math.cos(t * 9) }; } });
    expect(pace(waver.t, waver.mean[0], waver.mean[1], false)).toBe(0);
    expect(waver.caught).toBe(false);
  });
});

describe('Powder Run', () => {
  it('scores a spring at the lip highest, and nothing for one far too early', () => {
    expect(pop(0, false)).toBe(1);
    expect(pop(-0.2, false)).toBeGreaterThan(0.4);
    expect(pop(-0.6, false)).toBe(0);
    expect(pop(-0.5, true)).toBeGreaterThan(0);
  });
  it('wants knees bent around touchdown', () => {
    expect(soft(9.8, 10, false)).toBe(true);
    expect(soft(8, 10, false)).toBe(false);
    expect(soft(-9, 10, true)).toBe(false);
  });
  it('steers by a step or by tipping the shoulders', () => {
    const p = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, v: 1 }));
    p[LM.lShoulder].x = 0.4; p[LM.rShoulder].x = 0.6;
    type P = Parameters<typeof lean>[0];
    expect(lean({ offset: 0, points: p } as unknown as P)).toBeCloseTo(0);
    expect(lean({ offset: 0.7, points: p } as unknown as P)).toBeGreaterThan(0.5);
    p[LM.lShoulder].x = 0.46; p[LM.rShoulder].x = 0.66;
    expect(lean({ offset: 0, points: p } as unknown as P)).toBeGreaterThan(0.5);
  });
});
