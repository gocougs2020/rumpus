import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Avatar, KITS } from '../src/engine/avatar';
import { Footing, ownFeet } from '../src/engine/footing';
import { inTime } from '../src/games/kayak';
import { hits } from '../src/games/slice';
import { nearest, still, sweepBodyAgainstTarget, sweepHandAgainstSphere, wasAt } from '../src/games/sweep';
import { PlayerAssigner } from '../src/motion/assign';
import { BEAT, BeatTest } from '../src/motion/beat';
import { Ground } from '../src/motion/ground';
import { History } from '../src/motion/history';
import { OneEuro } from '../src/motion/one-euro';
import { RoomFinder } from '../src/motion/room';
import { BONES, restPose, solvePose } from '../src/motion/skeleton';
import { MotionTracker } from '../src/motion/tracker';
import { LM, type MotionEvent, type RawLandmark } from '../src/motion/types';
import { VirtualBody } from '../src/motion/virtual-body';
import { seeded } from '../src/engine/stage';

const FPS = 30, DRAW = 60;
/** Someone in front of a camera whose pictures arrive `lag` seconds late, and a game drawing 60 frames a second. */
function live(seconds: number, act: (b: VirtualBody, t: number) => void, watch: (m: MotionTracker, now: number, events: MotionEvent[]) => void, { lag = 0.1, set = (() => {}) as (m: MotionTracker) => void, unit = 0.2 } = {}) {
  const b = new VirtualBody(0.5, unit), m = new MotionTracker(), due: { t: number; lm: RawLandmark[] }[] = []; set(m);
  let shot = 0;
  for (let i = 0; i < seconds * DRAW; i++) {
    const now = i / DRAW;
    for (; shot / FPS <= now; shot++) { act(b, shot / FPS); due.push({ t: shot / FPS, lm: b.step(1 / FPS) }); }
    while (due.length && due[0].t + lag <= now) { const q = due.shift()!; m.ingest(q.lm, b.aspect, q.t); }
    m.tick(now, 1 / DRAW); m.drain(); watch(m, now, m.events);
  }
  return m;
}

describe('when a move really happened', () => {
  it('dates a jump by when the feet left the floor, however late the camera is', () => {
    for (const lag of [0.03, 0.1, 0.18]) {
      const seen: { e: MotionEvent; now: number }[] = [];
      live(4, (b, t) => { if (Math.abs(t - 3) < 0.01) b.jump(); }, (_, now, events) => { for (const e of events) if (e.type === 'jump') seen.push({ e, now }); }, { lag });
      expect(seen).toHaveLength(1);
      const { e, now } = seen[0];
      expect(Math.abs(e.occurredAt - 3)).toBeLessThan(0.05);
      expect(e.capturedAt).toBeGreaterThanOrEqual(e.occurredAt); expect(e.detectedAt).toBeGreaterThanOrEqual(e.capturedAt + lag - 0.001); expect(Math.abs(e.detectedAt - now)).toBeLessThan(0.02);
      expect(e.confidence).toBeGreaterThan(0.8); expect(e.confidence).toBeLessThanOrEqual(1);
    }
  });
  it('knows afterwards whether they were in the air or down low at a moment', () => {
    const m = live(4, (b, t) => { if (Math.abs(t - 3.4) < 0.01) b.jump(); }, () => {});
    expect(m.wasJumpingAt(3.6)).toBe(true); expect(m.wasJumpingAt(3.3)).toBe(false); expect(m.wasDuckingAt(3.6)).toBe(false);
    expect(m.bodyPositionAt(3.65)!.lift).toBeGreaterThan(0.25); expect(m.bodyPositionAt(3.3)!.lift).toBeLessThan(0.05);
    expect(m.velocityAt(3.5).lift).toBeGreaterThan(0.5); expect(m.handPositionAt('left', 3.6)).not.toBeNull(); expect(m.bodyPositionAt(1)).toBeNull();
  });
  it('counts the camera and the screen in how late things are', () => {
    const m = live(3, () => {}, () => {}, { set: (t) => { t.screenLag = 0.08; } });
    expect(m.late).toBeGreaterThan(0.17); expect(m.late).toBeLessThan(0.24); expect(m.then(0.5)).toBeCloseTo(m.now - 0.42, 5);
  });
  it('answers for a stretch of time, and takes a move back', () => {
    const h = new History();
    h.start('duck', 1); expect(h.during('duck', 1.5)).toBe(true); h.undo('duck'); expect(h.during('duck', 1.5)).toBe(false);
    h.start('jump', 2); h.end('jump', 2.4);
    expect(h.during('jump', 1.5, 2.1)).toBe(true); expect(h.during('jump', 2.5, 3)).toBe(false); expect(h.at(2)).toBeNull();
  });
});

describe('Paddle Rush', () => {
  it('lets someone duck a little early, or be seen doing it a little late, but not much too early', () => { expect(inTime(10, 9.6, false)).toBe(true); expect(inTime(10, 10.1, false)).toBe(true); expect(inTime(10, 9.5, false)).toBe(false); expect(inTime(10, 9.3, true)).toBe(true); });
});

describe('telling moves apart', () => {
  const count = (act: (b: VirtualBody, t: number) => void, due = false) => { const n: Record<string, number> = {}; live(6, act, (m, now, events) => { for (const e of events) n[e.type] = (n[e.type] ?? 0) + 1; if (due) m.expect('jump', Math.max(0, 3.3 - now)); }); return n; };
  it('takes bent knees before a jump that is due as part of the jump', () => {
    const spring = (b: VirtualBody, t: number) => { b.duck = t > 3 && t < 3.16; if (Math.abs(t - 3.2) < 0.01) b.jump(); };
    const n = count(spring, true); expect(n.jump).toBe(1); expect(n.duck ?? 0).toBe(0);
  });
  it('takes back a duck that turned out to be the start of a jump, when nothing was due', () => {
    const n: Record<string, number> = {}, m = live(3.7, (b, t) => { b.duck = t > 3 && t < 3.25; if (Math.abs(t - 3.3) < 0.01) b.jump(); }, (_m, _n, ev) => { for (const e of ev) n[e.type] = (n[e.type] ?? 0) + 1; });
    expect(n.jump).toBe(1); expect(m.stats).toMatchObject({ jumps: 1, ducks: 0 }); expect(m.wasDuckingAt(3.1, 3.3)).toBe(false); expect(m.wasJumpingAt(3.45)).toBe(true); expect(n.stand ?? 0).toBe(n.duck ?? 0);
  });
  it('keeps a real duck that is followed by a jump later', () => {
    const m = live(5, (b, t) => { b.duck = t > 3 && t < 3.8; if (Math.abs(t - 4.2) < 0.01) b.jump(); }, () => {}); expect(m.stats).toMatchObject({ jumps: 1, ducks: 1 });
  });
  it('still sees a duck when a jump was due', () => { expect(count((b, t) => { b.duck = t > 3 && t < 4; }, true)).toMatchObject({ duck: 1, stand: 1 }); });
  it('counts a smaller move of one kind without touching the others', () => {
    const small = (moves: Partial<MotionTracker['moves']>) => { let jumps = 0, ducks = 0; live(6, (b, t) => { b.depth = 0.42; b.duck = t > 4.6 && t < 5.4; if (Math.abs(t - 3) < 0.01) b.jump(0.13); }, (_m, _n, ev) => { for (const e of ev) { if (e.type === 'jump') jumps++; if (e.type === 'duck') ducks++; } }, { set: (m) => { m.moves = { ...m.moves, ...moves }; } }); return { jumps, ducks }; };
    const usual = small({}), keen = small({ duck: 1.6 }), dull = small({ duck: 0.6 });
    expect(keen.ducks).toBeGreaterThan(dull.ducks); expect(keen.jumps).toBe(usual.jumps); expect(dull.jumps).toBe(usual.jumps);
  });
});

describe('the floor', () => {
  it('is learned from where feet stand near and far, and then a step nearer isn’t a jump or a duck', () => {
    const g = new Ground(), horizon = 0.45, feet = (size: number) => horizon - 2.4 * size;
    for (let i = 0; i < 40; i++) g.stand(0.18 + (i % 10) * 0.006, feet(0.18 + (i % 10) * 0.006));
    expect(g.horizon!).toBeCloseTo(horizon, 2);
    expect(g.rise(feet(0.24), feet(0.2), 1.2, 0.2)).toBeCloseTo(0, 2); expect(g.rise(feet(0.24) + 0.24 * 0.3, feet(0.2), 1.2, 0.2)).toBeCloseTo(0.3, 2);
    g.reset(); expect(g.horizon).toBeNull();
  });
  it('isn’t guessed at by someone who hasn’t moved nearer or further', () => { const g = new Ground(); for (let i = 0; i < 60; i++) g.stand(0.2 + (i % 2) * 0.001, 0.1); expect(g.horizon).toBeNull(); });
});

describe('a grainy picture', () => {
  it('leaves a still hand steadier once it has been watched, and a fast one as quick', () => {
    const run = (still: boolean) => {
      const f = new OneEuro(1.1, 6, 6.5), rand = seeded(5); let path = 0, last = 0;
      for (let i = 0; i < 300; i++) { const [x] = f.next([(rand() - 0.5) * 0.06], 1 / 30, 1, still); if (i > 150) path += Math.abs(x - last); last = x; }
      let x = 0; for (let i = 1; i <= 4; i++) [x] = f.next([i * 0.25], 1 / 30, 1, false);
      return { path, x };
    };
    const plain = run(false), taught = run(true);
    expect(taught.path).toBeLessThan(plain.path * 0.8); expect(taught.x).toBeGreaterThan(plain.x - 0.05);
  });
});

describe('the room there is', () => {
  const at = (aside: number, room: { left: number; right: number } | null) => { let x = 0; live(3.5, (b, t) => { if (t > 2) b.centre = 0.5 + (aside * 0.2) / b.aspect; }, (m) => { x = m.across(2.4, 3.4); }, { set: (m) => { m.lateralAutoRecenter = false; m.room = room; } }); return x; };
  it('makes the edge of a small room and of a large one the edge of the game', () => {
    // A torso is a fifth of the picture's height here, so these are about 0.6 and 1.6 torsos of room.
    expect(at(0.6, { left: 0.12, right: 0.12 })).toBeGreaterThan(3.3); expect(at(1.6, { left: 0.32, right: 0.32 })).toBeGreaterThan(3.3);
    expect(at(0.6, { left: 0.32, right: 0.32 })).toBeLessThan(1.7); expect(at(-0.6, { left: 0.12, right: 0.4 })).toBeLessThan(-3.3);
  });
  it('is as it always was until it has been measured', () => { const m = live(3, () => {}, () => {}); m.pose.x = 0.5; expect(m.across(2.4, 3.4)).toBeCloseTo(1.2); m.pose.x = 3; expect(m.across(2.4, 3.4)).toBe(3.4); });
  it('steers finely in the middle and never backwards', () => {
    const m = live(3, () => {}, () => {}); m.room = { left: 0.2, right: 0.2 };
    let last = -1; const step: number[] = []; for (let x = 0; x < 1.5; x += 0.05) { m.pose.x = x; const y = m.across(2, 3); expect(y).toBeGreaterThanOrEqual(last); step.push(y - Math.max(0, last)); last = y; }
    expect(last).toBeCloseTo(3); expect(step[2]).toBeLessThan(Math.max(...step));
  });
  it('is measured one side at a time, once they stop', () => {
    const f = new RoomFinder(), go = (to: number, s: number) => { for (let i = 0; i < s * 60; i++) f.update(to, 1 / 60); };
    go(0, 1); expect(f.step).toBe('left'); go(0.3, 1); expect(f.step).toBe('left');
    for (let i = 0; i < 60; i++) f.update(-i * 0.004, 1 / 60); expect(f.step).toBe('left');
    go(-0.24, 1); expect(f.step).toBe('right'); go(0.4, 1); expect(f.step).toBeNull();
    expect(f.room!.left).toBeCloseTo(0.24); expect(f.room!.right).toBeCloseTo(0.4);
  });
});

describe('matching the screen', () => {
  const claps = (lag: number, loose: number, n = 12) => { const b = new BeatTest(), rand = seeded(9); for (let i = 0; i < n; i++) b.clap((i + 1) * BEAT + lag + (rand() - 0.5) * loose); return b; };
  it('finds the delay from claps that agree, and ignores the first few', () => {
    expect(claps(0.12, 0.08).lag).toBeCloseTo(0.12, 1); expect(claps(0, 0.05).lag!).toBeLessThan(0.02); expect(claps(-0.04, 0.05).lag).toBe(0); expect(claps(0.12, 0, 5).lag).toBeNull();
  });
  it('says nothing when they don’t agree', () => { expect(claps(0.1, 0.9).lag).toBeNull(); });
  it('reads a clap in front of a late camera at the moment the hands met', () => {
    const off: number[] = []; let met = 0;
    live(12, (b, t) => {
      // Hands come together over 0.15 seconds and part again, once a second.
      const k = (t % 1) / 0.15, wide = t < 2 ? 0.5 : k < 1 ? 0.5 * (1 - k) + 0.04 : Math.min(0.5, 0.04 + (k - 1) * 0.3);
      if (t % 1 < 0.02) met = Math.round(t) + 0.15;
      b.left = { x: -wide, y: 0 }; b.right = { x: wide, y: 0 };
    }, (_m, _n, ev) => { for (const e of ev) if (e.type === 'clap') off.push(e.occurredAt - met); }, { lag: 0.12 });
    expect(off.length).toBeGreaterThan(6); for (const o of off) expect(Math.abs(o)).toBeLessThan(0.09);
  });
});

describe('things that touch between two frames', () => {
  const p = (x: number, y = 0) => ({ x, y });
  it('catches a hand that goes right through a ball, and a ball that goes right through a hand', () => {
    expect(sweepHandAgainstSphere({ from: p(-2), to: p(2) }, still(p(0)), 0.3)).toBeCloseTo(0.5); expect(sweepHandAgainstSphere(still(p(0)), { from: p(-2), to: p(2) }, 0.3)).toBeCloseTo(0.5);
    // Side by side at the same speed they never meet.
    expect(sweepHandAgainstSphere({ from: p(-2), to: p(2) }, { from: p(-1), to: p(3) }, 0.3)).toBeNull(); expect(sweepHandAgainstSphere({ from: p(-2, 1), to: p(2, 1) }, still(p(0)), 0.3)).toBeNull();
    expect(nearest(p(0), p(3, 4), p(3, 4)).gap).toBe(5);
  });
  it('blocks with any part of the body, and with where a hand came from', () => {
    const j = solvePose(restPose()), parts = BONES.map(([a, b]) => ({ a, b, thick: 0.3 }));
    expect(sweepBodyAgainstTarget(j, parts, p(j.hips.x, 2), 0.1)).toBe(true); expect(sweepBodyAgainstTarget(j, parts, p(3, 2), 0.1)).toBe(false);
    expect(sweepBodyAgainstTarget(j, parts, p(3, 2), 0.1, [{ path: { from: p(2, 2), to: p(4, 2) }, thick: 0.2 }])).toBe(true);
  });
  it('slices fruit where it was when the hand went for it, but a bomb only where it is as well', () => {
    const g = 9, v = { vx: 6, vy: 0 }, now = p(1.2), was = p(1.1), then = wasAt(now, v.vx, v.vy, g, 0.12), swipe = { last: { ...then, y: then.y - 1 }, tip: { ...then, y: then.y + 1 } }, thing = (fruit: unknown) => ({ o: { position: now }, was, ...v, r: 0.4, fruit });
    expect(hits(swipe, thing({}), false, g, 0.12)).toBe(true); expect(hits(swipe, thing(null), false, g, 0.12)).toBe(false);
    expect(hits({ last: p(1.2, -1), tip: p(1.2, 1) }, thing(null), false, g, 0)).toBe(true); expect(hits({ last: p(-3, -1), tip: p(-3, 1) }, thing({}), false, g, 0.12)).toBe(false);
  });
});

describe('two players who hide each other', () => {
  const ASPECT = 16 / 9;
  const adult = { unit: 0.2, legs: 1 }, child = { unit: 0.13, legs: 0.82 };
  const body = (x: number, { unit, legs }: typeof adult) => {
    const lm = new VirtualBody(x, unit, ASPECT).step(1 / 30), hip = lm[LM.lHip].y;
    for (const i of [LM.lKnee, LM.rKnee, LM.lAnkle, LM.rAnkle]) lm[i] = { ...lm[i], y: hip + (lm[i].y - hip) * legs };
    return lm;
  };
  const size = (p: RawLandmark[] | null) => (p ? p[LM.lHip].y - p[LM.lShoulder].y : 0);
  const meet = (a: typeof adult, b: typeof adult, crossed: boolean) => {
    const w = new PlayerAssigner(2); let now = 0, out: (RawLandmark[] | null)[] = [];
    const see = (bodies: RawLandmark[][], s: number) => { for (let i = 0; i < s * 30; i++) out = w.assign(bodies, (now += 1 / 30)); };
    see([body(0.28, a), body(0.72, b)], 2);
    for (let i = 0; i < 20; i++) out = w.assign([body(0.28 + i * 0.009, a), body(0.72 - i * 0.009, b)], (now += 1 / 30));
    see([], 1.5);
    see(crossed ? [body(0.28, b), body(0.72, a)] : [body(0.28, a), body(0.72, b)], 1.5);
    return out;
  };
  it('keeps an adult and a child apart whether they come back or go past each other', () => {
    for (const crossed of [false, true]) { const out = meet(adult, child, crossed); expect(size(out[0]), `${crossed}`).toBeCloseTo(0.2, 1); expect(size(out[0])).toBeGreaterThan(size(out[1])); }
  });
  it('doesn’t swap two people who look alike on a guess', () => { const out = meet(adult, adult, false); expect(out[0]![LM.nose].x).toBeLessThan(out[1]![LM.nose].x); });
});

describe('feet on the floor', () => {
  /** A toy in a game that moves the whole of it by `gain` times a step, as nearly every game does, while the player sways. */
  const played = (gain: number, sway: number, riding = false) => {
    // Its number and its shadow are painted on a canvas, which there isn't one of here.
    const g: object = new Proxy({}, { get: () => () => g, set: () => true });
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => g }) });
    const a = new Avatar(new THREE.Scene(), KITS[0], -1), pose = restPose(); vi.unstubAllGlobals(); a.riding = riding;
    let last = 0, slide = 0, most = 0, off = 0;
    for (let i = 0; i < 480; i++) {
      const t = i / 60, x = sway * Math.sin(t * 2.2), late = sway * Math.sin(t * 2.2 - 0.25);
      pose.x = x; pose.leftFoot = { x: -0.26 - late, y: 0, f: 0, down: true }; pose.rightFoot = { x: 0.26 - late, y: 0, f: 0, down: true };
      a.group.position.x = x * gain; a.update(pose, 1 / 60, { x: 0 });
      const at = a.at('lFoot').x; if (i > 60) { slide += Math.abs(at - last); most = Math.max(most, Math.abs(at - last)); off = Math.max(off, Math.abs(at - (x * gain - 0.26 - late))); } last = at;
    }
    return { slide, most, off };
  };
  it('are planted in the games themselves, which place the toy with x: 0', () => {
    expect(played(1, 0.12).slide).toBeLessThan(played(1, 0.12, true).slide * 0.4); expect(played(2, 0.06).slide).toBeLessThan(played(2, 0.06, true).slide * 0.5);
  });
  it('are dragged and never jerked when a game makes a step much longer', () => {
    for (const sway of [0.12, 0.2, 0.35]) { const held = played(3, sway), loose = played(3, sway, true); expect(held.most).toBeLessThan(loose.most * 1.15); expect(held.off).toBeLessThan(0.18); }
  });
  it('start from where they are, also after the game has moved the toy somewhere else', () => {
    const f = new Footing(), pose = restPose(); pose.leftFoot.down = pose.rightFoot.down = true;
    for (const x of [0, 4]) { f.reset(); const j = solvePose(pose), was = j.lFoot.x; f.apply(j, pose, 1 / 60, x); expect(j.lFoot.x).toBeCloseTo(was, 6); }
  });
  it('go with the toy when it rides on something, and are left to games that run or jump it themselves', () => {
    expect(played(2, 0.1, true).off).toBeLessThan(1e-6);
    expect(ownFeet({ x: 0 })).toBe(true); expect(ownFeet({ x: 0, lift: 0 })).toBe(true); expect(ownFeet({ lift: 0.4 })).toBe(false); expect(ownFeet({ crouch: 0.8 })).toBe(false); expect(ownFeet({ run: { phase: 0, amount: 1 } })).toBe(false);
  });
  it('stay put while the body sways, and go along with a real step', () => {
    const slide = (lock: boolean) => {
      const f = new Footing(), pose = restPose(); let last = 0, total = 0, x = 0;
      for (let i = 0; i < 300; i++) {
        const t = i / 60, sway = 0.12 * Math.sin(t * 2.2);
        pose.x = sway; // The feet lag a little behind the body, as they do when both are smoothed.
        pose.leftFoot = { x: -0.26 - 0.12 * Math.sin(t * 2.2 - 0.25), y: 0, f: 0, down: true }; pose.rightFoot = { ...pose.leftFoot, x: pose.leftFoot.x + 0.52 };
        const j = solvePose(pose); if (lock) f.apply(j, pose, 1 / 60, 0);
        if (i > 60) total += Math.abs(j.lFoot.x - last); last = x = j.lFoot.x;
      }
      return { total, x };
    };
    expect(slide(true).total).toBeLessThan(slide(false).total * 0.4);
    const f = new Footing(), pose = restPose(); pose.leftFoot.down = pose.rightFoot.down = true; let most = 0, last = -0.26;
    for (let i = 0; i < 90; i++) { pose.x = Math.min(1, i / 30); const j = solvePose(pose); f.apply(j, pose, 1 / 60, 0); most = Math.max(most, Math.abs(j.lFoot.x - last)); last = j.lFoot.x; for (const [hip, knee, foot] of [[j.lHip, j.lKnee, j.lFoot], [j.rHip, j.rKnee, j.rFoot]]) for (const v of [hip, knee, foot]) expect(Number.isFinite(v.x + v.y + v.f)).toBe(true); }
    expect(Math.abs(last - 0.74)).toBeLessThan(0.1); expect(most).toBeLessThan(0.12);
  });
});
