import { describe, expect, it } from 'vitest';
import { ThrowReader, type Throw } from '../src/games/aim';
import { Footwork, KickingFoot, PassingArm, PumpFake, ThrowingHand, throwTo, type PassRelease } from '../src/games/football-arm';
import { hang, ideal, letsGo, PATIENCE, releaseAt, routes, runAt } from '../src/games/football-plays';
import type { FootState } from '../src/motion/types';
import { ease, play, type P, type Swing } from './film';
import { behind, HANG, mix, STANCES, throwing, truth, type Aim } from './strokes';

const SEEDS = [3, 29, 131];
const arm = (p: Partial<PassRelease> = {}): PassRelease => ({ across: 0, up: 0, pace: 0, quick: 1, ...p });
const named = (name: string, s: 1 | -1 = 1) => routes(s).find((r) => r.name === name)!;
const all = [...routes(1), ...routes(-1)];

describe('a pass thrown where the arm sent it', () => {
  it('is caught in stride when it goes to the right place at the right time, however hard', () => {
    for (const r of all) for (const quick of [0.78, 0.9, 1, 1.1, 1.22]) for (const pace of [-0.6, 0, 0.8]) {
      const p = throwTo(r, ideal(r), arm({ across: runAt(r, r.open).across, quick, pace }), false);
      expect(p.call, `${r.name} ${quick} ${pace}`).toBe('catch'); expect(p.stride, `${r.name} ${quick} ${pace}`).toBe(true);
    }
  });
  it('lands exactly where it was aimed, and not in the middle of a third', () => {
    const r = named('Curl'); for (const across of [0.7, 0.85, 1.1]) expect(throwTo(r, ideal(r), arm({ across }), false).across).toBe(across);
  });
  it('can lead a receiver, or make them reach back', () => {
    // A slant from the right runs left, so further left is in front.
    const r = named('Slant'), there = runAt(r, r.open).across, at = (off: number) => throwTo(r, ideal(r), arm({ across: there + off }), false);
    expect(at(-0.3)).toMatchObject({ call: 'catch', how: 'lead' }); expect(at(0.35)).toMatchObject({ call: 'catch', how: 'back' });
    expect(at(1)).toMatchObject({ call: 'wide', how: 'behind' }); expect(at(0.55)).toMatchObject({ call: 'catch', how: 'dive' }); expect(at(-1.1)).toMatchObject({ call: 'wide', how: 'ahead' });
    const out = named('Corner'); expect(throwTo(out, ideal(out), arm({ across: 1.25 }), false)).toMatchObject({ call: 'catch', how: 'sideline' });
  });
  it('carries further, hangs longer and goes higher as a lob, and dies short when it is thrown down', () => {
    const r = named('Go deep'), at = (up: number, pace = 0, quick = 1) => throwTo(r, ideal(r), arm({ across: 1, up, pace, quick }), false), flat = at(0), lob = at(15), low = at(-15);
    expect(lob.depth).toBeGreaterThan(flat.depth); expect(lob.arrive).toBeGreaterThan(flat.arrive); expect(lob.arc!).toBeGreaterThan(flat.arc!); expect(lob).toMatchObject({ call: 'catch', how: 'high' });
    expect(low.depth).toBeLessThan(flat.depth); expect(low.call).toBe('catch');
    expect(at(38)).toMatchObject({ call: 'wide', how: 'over' }); expect(at(-38)).toMatchObject({ call: 'wide', how: 'under' });
    expect(at(0, 0.8, 0.8).arc!).toBeLessThan(flat.arc!);
  });
  it('still has to be thrown in time', () => {
    for (const r of all) { const a = arm({ across: runAt(r, r.open).across }); expect(throwTo(r, ideal(r) - 1.4, a, false).call).toBe('early'); expect(throwTo(r, ideal(r) + 1.4, a, false).call).toBe('late'); }
  });
  it('forgives more in Kids mode, and more when the cameras were less sure', () => {
    const r = named('Curl'), off = { across: 0.3 }, vague = { position: 0.3, depth: 0.3, direction: 0.3, velocity: 0.3, timing: 0.3, cameraSync: 0.3 };
    expect(throwTo(r, ideal(r), arm(off), false).call).toBe('wide'); expect(throwTo(r, ideal(r), arm(off), true).call).toBe('catch'); expect(throwTo(r, ideal(r), arm({ ...off, sure: vague }), false).call).toBe('catch');
  });
});

describe('a passing arm', () => {
  const thrown = (s: Partial<Swing>): Throw => ({ hand: 'right', aim: { x: 0.4, y: 0.4 }, power: 1, ago: 0.05, swing: { style: 'over', angle: 0, bend: 0, to: 0, speed: 11, x: 0, y: 0, ago: 0.1, both: false, forward: 11, release: { yaw: 0, up: 0, speed: 11 }, ...s } as Swing });
  it('learns its own height and strength, so an arm that always lets go upwards isn’t lobbing', () => {
    const a = new PassingArm(), usual = { forward: 6, release: { yaw: 0, up: 25, speed: 6.5 } };
    for (let i = 0; i < 4; i++) a.read(thrown(usual), 0);
    const p = a.read(thrown(usual), 0)!; expect(Math.abs(p.up)).toBeLessThan(6); expect(Math.abs(p.pace)).toBeLessThan(0.2); expect(p.quick).toBeCloseTo(1, 1);
    expect(a.read(thrown({ forward: 6, release: { yaw: 0, up: 45, speed: 6.5 } }), 0)!.up).toBeGreaterThan(12);
  });
  it('leans on what one camera saw when two aren’t sure, and takes no part without them', () => {
    const sure = (n: number) => ({ position: n, depth: n, direction: n, velocity: n, timing: n, cameraSync: n }), right = { yaw: 20, up: 0, speed: 11 };
    const at = (n: number) => new PassingArm().read(thrown({ release: right, sure: sure(n) }), -0.9)!.across;
    expect(at(1)).toBeCloseTo(1); expect(at(0.1)).toBeCloseTo(-1); expect(at(0.6)).toBeGreaterThan(-1); expect(at(0.6)).toBeLessThan(1);
    expect(new PassingArm().read(thrown({ release: undefined }), 0)).toBeNull();
  });
  it('sends filmed throws to receivers who are open', () => {
    let caught = 0, n = 0;
    for (const cam of [90, 45]) for (const stance of Object.values(STANCES)) {
      const a = new PassingArm(), film = (aim: Aim, seed: number) => play(stance, throwing(aim), behind, { yaw: cam, angle: cam, seed, lateFrames: 2 }).swings.find((s) => s.at > 0.9 && s.at < 1.7 && s.release)!;
      for (const seed of SEEDS) a.read(thrown(film({}, seed)), 0);
      for (const yaw of [-18, 0, 18]) for (const seed of SEEDS) {
        const swing = film({ yaw }, seed), sent = a.read(thrown(swing), 0)!, really = truth(stance, { yaw }).yaw / 20;
        expect(Math.abs(sent.across - Math.max(-1.35, Math.min(1.35, really)))).toBeLessThan(0.45);
        // Whichever route comes open nearest to where that arm really threw it.
        const r = all.reduce((x, y) => (Math.abs(runAt(y, y.open).across - really) < Math.abs(runAt(x, x.open).across - really) ? y : x));
        n++; if (throwTo(r, ideal(r), sent, false).call === 'catch') caught++;
      }
    }
    expect(caught / n).toBeGreaterThan(0.95);
  });
});

describe('when a pass left the hand', () => {
  it('goes by the measured swing once it is there, and by the camera’s own delay until then', () => {
    expect(releaseAt(2, { ago: 0.06, swing: { ago: 0.16 } }, false)).toBeCloseTo(1.84);
    expect(releaseAt(2, { ago: 0.12, swing: null }, false)).toBeLessThan(releaseAt(2, { ago: 0.02, swing: null }, false));
    expect(releaseAt(2, { ago: 3, swing: null }, false)).toBeCloseTo(1.65);
  });
  it('is within a few hundredths of a second of the truth on film, whatever the delay', () => {
    for (const lateFrames of [0, 2]) for (const seed of SEEDS) {
      const reader = new ThrowReader(PATIENCE); let first: Throw | null = null; const said: number[] = [];
      play(STANCES.square, throwing(), behind, { seed, lateFrames, each: (m, at) => {
        const { started, detailed } = reader.read(m.events, 1 / 30);
        if (at > 0.9) first ??= started.find((s) => letsGo(s.aim, m.hands[s.hand])) ?? null;
        if (first && detailed.includes(first)) said.push(releaseAt(at, first, false));
      } });
      expect(said).toHaveLength(1); expect(Math.abs(said[0] - 1.18)).toBeLessThan(0.06);
    }
  });
});

describe('a pump fake', () => {
  /** Drawn back like a throw, then forward, then stopped with the elbow still bent and drawn back again. */
  const fake = (t: number): P => {
    const back = throwing()(1), front: P = { x: 0.1, y: 0.5, z: 0.05 };
    return t < 1 ? throwing()(t) : t < 1.18 ? mix(back, front, ease((t - 1) / 0.18)) : mix(front, back, ease((t - 1.22) / 0.4));
  };
  /** What a quarterback's hand is taken to have done, and when. */
  const watch = (hand: (t: number) => P, cam: number, seed: number, stance: (t: number) => number = STANCES.square) => {
    const said: { what: string; at: number }[] = []; let pump: PumpFake | null = null;
    const reader = new ThrowReader(PATIENCE);
    play(stance, hand, behind, { yaw: cam, angle: cam, seed, lateFrames: 1, each: (m, at) => {
      const { started } = reader.read(m.events, 1 / 30), go = pump ? null : started.find((s) => s.hand === 'right' && at > 0.9 && at < 1.5 && letsGo(s.aim, m.hands.right));
      if (go) pump = new PumpFake(go);
      if (!pump) return;
      const seen = pump.watch(m.hands.right, go ? 0 : 1 / 30);
      if (seen !== 'wait') { said.push({ what: seen, at }); pump = null; }
    } });
    return said;
  };
  it('is never seen in a real throw', () => {
    for (const cam of [90, 45]) for (const stance of Object.values(STANCES)) for (const aim of [{}, { yaw: 25 }, { yaw: -25 }, { up: 25 }, { up: -20 }, { time: 0.28 }, { time: 0.5 }] as Aim[]) for (const seed of [...SEEDS, 7, 77]) {
      for (const s of watch(throwing(aim), cam, seed, stance)) expect(s.what, JSON.stringify({ cam, aim, seed })).toBe('throw');
    }
  });
  it('keeps the ball when the arm stops short', () => {
    let faked = 0, n = 0;
    for (const cam of [90, 45]) for (const seed of [3, 29, 131, 7, 77]) { const s = watch(fake, cam, seed); n++; if (s.length && s[0].what === 'fake') faked++; }
    expect(faked / n).toBeGreaterThan(0.8);
  });
  it('is not looked for with one camera', () => { expect(new PumpFake({} as Throw).watch({ ahead: null, out: null }, 0)).toBe('throw'); });
});

describe('a quarterback’s feet', () => {
  const go = (near: (t: number) => number, x: (t: number) => number = (t) => t * 0) => { const f = new Footwork(); f.snap(near(0)); for (let t = 0; t < 1.2; t += 1 / 60) f.step(near(t), x(t), 1 / 60); return f; };
  it('step into a throw, fall away from it, or run with it', () => {
    expect(go(() => 0).now.feet).toBeNull(); expect(go((t) => Math.max(0, t - 0.8) * 1.2).now.feet).toBe('step'); expect(go((t) => -Math.max(0, t - 0.8) * 1.2).now.feet).toBe('back');
    expect(go(() => 0, (t) => -t * 1.5).now).toEqual({ feet: 'run', way: -1 });
  });
  it('count as a drop back only after a good step', () => { expect(go((t) => -t * 0.6).dropped).toBe(true); expect(go((t) => -t * 0.1).dropped).toBe(false); });
  it('change how hard the ball goes', () => {
    const r = named('Go deep'), at = (feet: 'step' | 'back' | null) => throwTo(r, ideal(r), arm({ across: 1 }), false, feet).arrive;
    expect(at('step')).toBeLessThan(at(null)); expect(at('back')).toBeGreaterThan(at(null));
  });
});

describe('a kicking foot', () => {
  /** A right foot swung through the ball, sent `yaw` degrees to the right and then turning by `wrap` once the ball has gone. */
  const kick = (k: KickingFoot, start: number, yaw: number, wrap = 0, step = 0, z = true) => {
    const rad = Math.PI / 180; let x = 0.2, away = -0.8, now = start;
    for (let i = 0; i < 24; i++) {
      now = start + i / 30;
      const s = i / 30, v = 9 * Math.exp(-(((s - 0.4) / 0.12) ** 2)), a = (yaw + (s > 0.42 ? wrap : 0)) * rad;
      x += (Math.sin(a) * v) / 30; away += (Math.cos(a) * v) / 30;
      const foot = (px: number, pz: number): FootState => ({ x: px, y: -1.8, z: z ? pz : null, t: now, down: false });
      k.see({ right: foot(x, away), left: foot(-0.2 + step * s, 0) });
    }
    return k.read(now);
  };
  const practised = () => { const k = new KickingFoot(); for (let i = 0; i < 3; i++) kick(k, i * 5, -10); return k; };
  it('goes straight when it goes the way it usually does', () => { const b = kick(practised(), 20, -10)!; expect(b.push).toBeCloseTo(0); expect(b.hook).toBeCloseTo(0); expect(b.planted).toBe(true); expect(b.power).toBeGreaterThan(0.5); });
  it('pushes, pulls, hooks and slices', () => {
    expect(kick(practised(), 20, 15)!.push).toBeGreaterThan(0.3); expect(kick(practised(), 20, -35)!.push).toBeLessThan(-0.3);
    expect(kick(practised(), 20, -10, -70)!.hook).toBeLessThan(-0.2); expect(kick(practised(), 20, -10, 70)!.hook).toBeGreaterThan(0.2);
  });
  it('knows when there was nothing to stand on, and says nothing with one camera', () => {
    expect(kick(practised(), 20, -10, 0, 3)!.planted).toBe(false); expect(kick(new KickingFoot(), 0, 0, 0, 0, false)).toBeNull();
  });
});

it('no pass is in the air for less time than it takes to measure', () => { expect(hang(7.5) * 0.7).toBeGreaterThan(0.45); expect(HANG.y).toBeLessThan(0); });

describe('which arm a quarterback throws with', () => {
  const at = (fromY: number, speed = 8, visible = true) => ({ fromX: 0.4, fromY, speed, visible }), hanging = at(-1, 0.3);
  it('is the one their Motion ID says, whatever the other one does', () => {
    const h = new ThrowingHand(() => 'left');
    expect(h.counts('left', { left: at(0.3), right: at(0.4) })).toBe(true);
    expect(h.counts('right', { left: hanging, right: at(0.6) })).toBe(false); expect(h.likely).toBe('left');
  });
  it('is the one that comes over the top, not the one that points or only held the ball', () => {
    const h = new ThrowingHand(() => null);
    expect(h.counts('left', { left: at(-0.2), right: at(0.4, 2) })).toBe(false); expect(h.counts('right', { left: at(-0.2), right: at(0.4) })).toBe(true);
    // And the other way round, for someone left-handed.
    expect(h.counts('right', { left: at(0.4, 2), right: at(-0.2) })).toBe(false); expect(h.counts('left', { left: at(0.4), right: at(-0.2) })).toBe(true);
    // An arm on its own is always the one.
    for (const side of ['left', 'right'] as const) expect(h.counts(side, { left: hanging, right: hanging, [side]: at(-0.3) })).toBe(true);
  });
  it('sticks to one arm once it has thrown twice, until the other one takes over by itself', () => {
    const h = new ThrowingHand(() => null); expect(h.hand).toBeNull();
    h.threw('left'); h.threw('left'); expect(h.hand).toBe('left');
    expect(h.counts('right', { left: at(-0.2, 3), right: at(0.6) })).toBe(false); expect(h.counts('right', { left: hanging, right: at(0.2) })).toBe(true);
    for (let i = 0; i < 5; i++) h.threw('right'); expect(h.hand).toBe('right');
  });
  it('never misses a filmed right-hander who drops the ball hand from both hands together', () => {
    for (const cam of [90, 45]) for (const [name, stance] of Object.entries(STANCES)) for (const seed of SEEDS) {
      const h = new ThrowingHand(() => null), reader = new ThrowReader(PATIENCE); let right = 0, left = 0;
      // The free hand holds the ball too, then comes away and down as the throw goes.
      const free = (t: number): P => mix({ x: -0.05, y: -0.1, z: 0.3 }, { x: -0.7, y: -0.6, z: 0.1 }, ease((t - 0.95) / 0.3));
      play(stance, throwing(), behind, { yaw: cam, angle: cam, seed, other: free, each: (m, at) => {
        for (const s of reader.read(m.events, 1 / 30).started) if (at > 0.9 && at < 1.6 && letsGo(s.aim, m.hands[s.hand]) && h.counts(s.hand, m.hands)) { if (s.hand === 'right') right++; else left++; }
      } });
      expect(right, `${name} ${cam} ${seed}`).toBeGreaterThan(0); expect(left, `${name} ${cam} ${seed}`).toBe(0);
    }
  });
});
