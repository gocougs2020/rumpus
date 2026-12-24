import { describe, expect, it } from 'vitest';
import { ideal, judge, KickReader, kickReach, light, routes, runAt, zoneOf } from '../src/games/football-plays';
import { moving } from '../src/games/freeze';
import { steering } from '../src/games/glider';
import { lean, pop, soft } from '../src/games/ski';
import { LM } from '../src/motion/types';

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
  const m = (speed: number, running = 0, step = false) => ({ hands: hands(hand(-0.3, 0, speed), hand(0.3, 0, speed)), running, jumping: false, events: step ? [{ type: 'step' }] : [] }) as unknown as Parameters<typeof moving>[0];
  it('allows a moment to stop', () => { expect(moving(m(9, 1, true), 0.2, false)).toBe(false); });
  it('catches steps and fast hands after that, and leaves a statue alone', () => {
    expect(moving(m(0, 0, true), 0.8, false)).toBe(true);
    expect(moving(m(5), 0.8, false)).toBe(true);
    expect(moving(m(0.5), 2, false)).toBe(false);
  });
  it('is gentler in Kids mode', () => { expect(moving(m(3.6), 1, true)).toBe(false); });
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
