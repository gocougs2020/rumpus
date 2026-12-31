import { describe, expect, it } from 'vitest';
import { ideal, judge, KickReader, kickReach, light, routes, runAt, zoneOf } from '../src/games/football-plays';
import { moving, strideOf, Strider } from '../src/games/freeze';
import { seeded } from '../src/engine/stage';
import { Sky, steering } from '../src/games/glider';
import { lean, pop, soft } from '../src/games/ski/index';
import { MotionTracker } from '../src/motion/tracker';
import { LM } from '../src/motion/types';
import { VirtualBody } from '../src/motion/virtual-body';

const hand = (x: number, y: number, speed = 0, visible = true) => ({ x, y, fromX: x, fromY: y, vx: 0, vy: 0, speed, visible });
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
  /** Arms straight out and tipped to the right by this many degrees, both raised or lowered by `up`. */
  const wings = (deg: number, up = 0) => { const a = (deg * Math.PI) / 180; return hands(hand(-1.2 * Math.cos(a), 1.2 * Math.sin(a) + up), hand(1.2 * Math.cos(a), -1.2 * Math.sin(a) + up)); };
  it('turns towards the lower wing, all the way for a comfortable tilt, and climbs with both arms raised', () => {
    expect(steering(m(wings(28))).x).toBe(1); expect(steering(m(wings(-28))).x).toBe(-1);
    const half = steering(m(wings(15))).x; expect(half).toBeGreaterThan(0.35); expect(half).toBeLessThan(0.65);
    expect(steering(m(wings(0, 0.6))).y).toBeGreaterThan(0.5); expect(steering(m(wings(0, -0.5))).y).toBeLessThan(-0.5);
  });
  it('takes no notice of arms that are nearly level', () => { for (const deg of [-3, 3]) expect(steering(m(wings(deg))).x).toBeCloseTo(0); });
  it('still turns fully in a dive or a climb', () => { for (const up of [-0.5, 0.5]) expect(Math.abs(steering(m(wings(28, up))).x)).toBeGreaterThan(0.9); });
  it('lets a step help with the arms out, but never beat a real tilt', () => {
    const step = steering(m(wings(0), 0.8)).x; expect(step).toBeGreaterThan(0.1); expect(step).toBeLessThan(0.4);
    expect(steering(m(wings(15), 0.8)).x).toBeGreaterThan(steering(m(wings(15))).x); expect(steering(m(wings(-20), 0.8)).x).toBeLessThan(-0.3);
    // Standing a little off the middle is not a step.
    expect(steering(m(wings(0), 0.2)).x).toBeCloseTo(0);
  });
  it('never jumps as the arms just start or stop counting as wings', () => {
    let last = steering(m(hands(hand(-0.2, -1.1), hand(0.2, -0.9))));
    for (let i = 1; i <= 60; i++) { const k = i / 60, s = steering(m(hands(hand(-0.2 - k * 0.8, -1.1 + k * 1.4), hand(0.2 + k * 0.8, -0.9 + k * 1.6)))); expect(Math.abs(s.x - last.x)).toBeLessThan(0.12); expect(Math.abs(s.y - last.y)).toBeLessThan(0.2); last = s; }
  });
  it('still steers by leaning when the arms are down', () => {
    const s = steering(m(hands(hand(-0.2, -0.9), hand(0.2, -0.9)), 0.8));
    expect(s.wings).toBe(false); expect(s.x).toBeGreaterThan(0.4);
  });
  /** Both hands a little way apart, `up` from the shoulders and gone over to one side by `over`. */
  const close = (up: number, over: number) => hands(hand(-0.25 + over, up), hand(0.25 + over, up));
  it('gets to every corner of the sky with the arms up or down, without holding them out', () => {
    for (const side of [-1, 1]) {
      const top = steering(m(close(1.1, side * 0.5))), bottom = steering(m(close(-0.9, side * 0.5)));
      expect(top.x * side).toBeGreaterThan(0.95); expect(top.y).toBe(1); expect(bottom.x * side).toBeGreaterThan(0.95); expect(bottom.y).toBe(-1);
    }
    expect(steering(m(close(1.1, 0))).x).toBeCloseTo(0); expect(steering(m(close(0.05, 0))).y).toBeCloseTo(0);
  });
  it('turns for a lean of the whole body, however the arms are held', () => {
    const lean = (h: Hands, by: number) => steering({ ...m(h), pose: { lean: by, roll: by * 0.4 } });
    for (const h of [wings(0), close(1.1, 0), close(-0.9, 0)]) { expect(lean(h, 0.32).x).toBeGreaterThan(0.95); expect(lean(h, -0.32).x).toBeLessThan(-0.95); expect(lean(h, 0.04).x).toBeCloseTo(0); }
    // Leaning with the wings is the same turn, and not a sharper one.
    expect(lean(wings(15), 0.1).x).toBeCloseTo(steering(m(wings(15))).x);
  });
});

describe('where the rings go', () => {
  it('covers the whole sky, never twice in a row in the same place, and always within reach', () => {
    for (const reach of [5, 6.5, 11]) for (let seed = 1; seed < 20; seed++) {
      const sky = new Sky(seeded(seed)), seen = new Set<string>(); let last = { x: 0, y: 5.5 };
      for (let i = 0; i < 36; i++) {
        const at = sky.next(reach), far = Math.hypot(at.x - last.x, at.y - last.y);
        expect(far).toBeLessThanOrEqual(reach + 1e-6); expect(far).toBeGreaterThan(1.5);
        expect(Math.abs(at.x)).toBeLessThanOrEqual(6.2); expect(at.y).toBeGreaterThan(2.4); expect(at.y).toBeLessThan(8.6);
        seen.add(`${at.x < -2 ? 'left' : at.x > 2 ? 'right' : 'middle'} ${at.y < 4.5 ? 'low' : at.y > 6.5 ? 'high' : 'level'}`); last = at;
      }
      expect(seen.size, `${reach} ${seed}`).toBe(9);
    }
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
  /** Runs in front of the camera at so many steps a second, and says how the toy kept up with them. */
  const race = (quick: (t: number) => number, seconds = 8, go: (t: number) => boolean = () => true, seen = true) => {
    const b = new VirtualBody(), t = new MotionTracker(), toy = new Strider(), feet: number[] = [];
    let real = 0, was = 0, now = 0, worst = 0;
    // The game draws twice for each picture the camera takes.
    for (let i = 0; i < (seconds + 2) * 60; i++, now += 1 / 60) {
      const q = now > 2 ? quick(now - 2) : 0;
      b.run = q > 0; b.quick = q || 3;
      if (i % 2 === 0) {
        const lm = b.step(1 / 30);
        if (!seen) for (const id of [25, 26, 27, 28]) lm[id].visibility = 0;
        t.ingest(lm, b.aspect, now);
        const lift = lm[26].y - lm[25].y, up = lift > 0.03 ? 1 : lift < -0.03 ? -1 : 0;
        if (up && up !== was) { real++; was = up; } else if (!up && !b.run) was = 0;
      }
      const s = toy.update(t.treads, 1 / 60, go(now - 2));
      if (s.stepped && toy.taken > 3) { const off = toy.phase - (t.treads.side === 'left' ? 0 : Math.PI); feet.push(Math.abs(off - Math.PI * 2 * Math.round(off / (Math.PI * 2)))); }
      if (now > 4 && b.run) worst = Math.max(worst, Math.abs(toy.rate - q));
    }
    return { toy, real, feet, worst };
  };
  it('stays put for someone who stands still, however often the light turns green', () => {
    const toy = new Strider(), still = { count: 0, side: 'left' as const, t: -9 }; let ran = 0;
    for (let i = 0; i < 60 * 40; i++) ran += toy.update(still, 1 / 60, i % 300 < 180).ran;
    expect(ran).toBe(0);
    // One step glides on a little, and the next green light adds nothing to it.
    const one = { count: 1, side: 'left' as const, t: 0.1 }, wait = () => { let n = 0; for (let i = 0; i < 180; i++) n += toy.update(one, 1 / 60, true).ran; for (let i = 0; i < 60; i++) n += toy.update(one, 1 / 60, false).ran; return n; };
    const first = wait(); expect(first).toBeGreaterThan(0.9); expect(first).toBeLessThan(2.1); expect(wait()).toBe(0);
  });
  it('takes one step for every step they take, however fast they go', () => {
    for (const quick of [1, 2, 3, 4, 5]) {
      const { toy, real } = race(() => quick);
      expect(real, `${quick} a second`).toBeGreaterThan(quick * 8 - 2);
      expect(Math.abs(toy.taken - real), `${quick} a second`).toBeLessThanOrEqual(1);
      expect(Math.abs(toy.at - real), `${quick} a second`).toBeLessThan(1.7);
    }
  });
  it('counts the very first step, and keeps up as they speed up and slow down', () => {
    expect(race((t) => (t < 0.3 ? 3 : 0), 3).toy.taken).toBe(1);
    const { toy, real } = race((t) => 2.5 + 1.5 * Math.sin(t * 1.5), 10);
    expect(Math.abs(toy.at - real)).toBeLessThan(1.7);
  });
  it('lifts the same foot as they do, near enough as they lift it', () => {
    for (const quick of [2, 3, 4]) { const { feet } = race(() => quick); expect(feet.length).toBeGreaterThan(10); expect(Math.max(...feet), `${quick} a second`).toBeLessThan(Math.PI * 0.55); }
  });
  it('runs smoothly between steps, and stops soon after they do', () => {
    expect(race(() => 3).worst).toBeLessThan(1.6);
    const b = race((t) => (t < 4 ? 3 : 0), 4.7);
    expect(b.toy.rate).toBeLessThan(0.3);
  });
  it('loses any steps taken on red', () => {
    const { toy } = race(() => 3, 6, (t) => t < 2 || t > 4);
    expect(toy.at).toBeGreaterThan(10); expect(toy.at).toBeLessThan(14);
  });
  it('still goes by the body bobbing when the legs are out of the picture', () => { expect(Math.abs(race(() => 3, 8, undefined, false).toy.at - 24)).toBeLessThan(4); });
  it('goes further for each step in Kids mode, and less far in Pro', () => { expect(strideOf(true)).toBeGreaterThan(strideOf(false)); expect(strideOf(false, true)).toBeLessThan(strideOf(false)); });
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
    expect(Math.min(...runner.mean)).toBeGreaterThan(0.5); expect(runner.t.treads.count).toBeGreaterThan(8);
    // The pretend runner takes three steps a second.
    expect(runner.t.cadence).toBeGreaterThan(2.5); expect(runner.t.cadence).toBeLessThan(3.5);
    expect(runner.caught).toBe(true);
    const waver = run((b, t) => { if (t > 2) { b.left = { x: -1.2, y: Math.sin(t * 9) }; b.right = { x: 1.2, y: Math.cos(t * 9) }; } });
    expect(waver.t.treads.count).toBe(0);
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
  it('is only a bit less sensitive than leaning used to be', () => {
    const p = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, v: 1 }));
    const tipped = (by: number) => { p[LM.lShoulder].x = 0.4 + by; p[LM.rShoulder].x = 0.6 + by; return lean({ offset: 0, points: p } as unknown as Parameters<typeof lean>[0]); };
    expect(tipped(0.004)).toBeLessThan(0.02); // It used to turn by 12 for each unit of this, and to be all the way over by 0.083.
    for (const by of [0.03, 0.04, 0.05, 0.07]) { const was = by * 12, now = tipped(by); expect(now / was, `${by}`).toBeGreaterThan(0.78); expect(now / was, `${by}`).toBeLessThan(0.92); }
    expect(tipped(-0.04)).toBeCloseTo(-tipped(0.04));
    expect(tipped(0.085)).toBeLessThan(1); expect(tipped(0.097)).toBe(1);
  });
});
