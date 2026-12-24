import { describe, expect, it } from 'vitest';
import { MotionTracker } from '../src/motion/tracker';
import { TwoViews } from '../src/motion/two-views';
import { LM, type MotionEvent, type RawLandmark } from '../src/motion/types';

type Swing = Extract<MotionEvent, { type: 'swing' }>;
interface P { x: number; y: number; z: number }
const ease = (x: number) => { const k = Math.min(1, Math.max(0, x)); return k * k * k * (10 - 15 * k + 6 * k * k); };
const LENS = 1.25, TORSO = 0.5;

/**
 * A person in metres: x to their right as they face the screen, y up, z towards the screen.
 * `turn` is how far they have turned to their right, and `hand` is where the right hand is from
 * the right shoulder, in torso lengths. `other` is where the left hand is from the left one.
 */
function person(turn: number, hand: P, other?: P): Map<number, P> {
  const c = Math.cos(turn), s = Math.sin(turn), out = new Map<number, P>();
  const put = (id: number, across: number, y: number, ahead = 0) => out.set(id, { x: across * c + ahead * s, y, z: -across * s + ahead * c });
  put(LM.nose, 0, 1.62, 0.12); put(LM.lEar, -0.07, 1.62); put(LM.rEar, 0.07, 1.62);
  for (const [k, left, right] of [[0.19, LM.lShoulder, LM.rShoulder], [0.12, LM.lHip, LM.rHip], [0.13, LM.lKnee, LM.rKnee], [0.14, LM.lAnkle, LM.rAnkle], [0.14, 29, 30]] as const) {
    const y = { [LM.lShoulder]: 1.42, [LM.lHip]: 0.92, [LM.lKnee]: 0.5, [LM.lAnkle]: 0.08, 29: 0.04 }[left]!;
    put(left, -k, y); put(right, k, y);
  }
  put(31, -0.14, 0.02, 0.18); put(32, 0.14, 0.02, 0.18);
  put(LM.lElbow, -0.22, 1.16, 0.05); put(LM.lWrist, -0.22, 0.93, 0.12); put(LM.lIndex, -0.22, 0.86, 0.13);
  const sh = out.get(LM.rShoulder)!, w = { x: sh.x + hand.x * TORSO, y: sh.y + hand.y * TORSO, z: sh.z + hand.z * TORSO };
  const between = (k: number) => ({ x: sh.x + (w.x - sh.x) * k, y: sh.y + (w.y - sh.y) * k, z: sh.z + (w.z - sh.z) * k });
  out.set(LM.rElbow, between(0.53)); out.set(LM.rWrist, w); out.set(LM.rIndex, between(1.12));
  if (other) for (const [id, k] of [[LM.lElbow, 0.53], [LM.lWrist, 1], [LM.lIndex, 1.12]] as const) {
    const from = out.get(LM.lShoulder)!;
    out.set(id, { x: from.x + other.x * TORSO * k, y: from.y + other.y * TORSO * k, z: from.z + other.z * TORSO * k });
  }
  return out;
}

/** What the tracker reports for a camera `yaw` degrees round towards the player's right. Mirrored, like the real pipeline. */
function film(body: Map<number, P>, yaw: number, aspect: number, noise: () => number, hidden: number[] = []): RawLandmark[] {
  const a = (yaw * Math.PI) / 180, far = 2.6, high = 1, out: RawLandmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0 }));
  const flat = LENS * Math.min(1, aspect);
  for (const [id, p] of body) {
    const near = p.x * Math.sin(a) + p.z * Math.cos(a), across = p.x * Math.cos(a) - p.z * Math.sin(a), k = flat / (far - near), lost = hidden.includes(id);
    // Hidden joints are put somewhere plausible but wrong, and the tracker says so.
    out[id] = { x: 0.5 + ((lost ? 0.1 : across) * k) / aspect + noise() / aspect, y: 0.5 - ((lost ? 0.95 : p.y) - high) * k + noise(), z: 0, visibility: lost ? 0.15 : 0.95 };
  }
  return out;
}

interface Setup { yaw?: number; angle?: number; told?: -1 | 1; lateFrames?: number; seed?: number; second?: boolean; swap?: boolean; aspect?: number; other?: (t: number) => P }
/** Films a movement with both cameras and returns every swing, with the tracker as it ended. */
function play(turn: (t: number) => number, hand: (t: number) => P, hides: (turn: number, hand: P) => number[], { yaw = 90, angle = 90, told = yaw > 0 ? 1 : -1, lateFrames = 0, seed = 7, second = true, swap = false, aspect = 9 / 16, other }: Setup = {}) {
  const views = new TwoViews(), tracker = new MotionTracker(), swings: (Swing & { at: number })[] = [], sides: { t: number; lm: RawLandmark[] }[] = [];
  views.side = told; views.angle = angle;
  const noise = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 0.006; };
  for (let i = 0; i < 3.4 * 30; i++) {
    const t = i / 30, at = t - 1.4, body = person(turn(at), hand(at), other?.(at)), front = film(body, 0, 16 / 9, noise, hides(turn(at), hand(at)));
    let beside = film(body, yaw, aspect, noise);
    // From some angles the tracker names a few frames the wrong way round.
    if (swap && i % 9 < 3) beside = beside.map((_, j) => beside[j >= 11 ? (j % 2 ? j + 1 : j - 1) : j]);
    sides.push({ t, lm: beside });
    const late = sides[i - lateFrames];
    if (second && late) views.see(late.lm, aspect, late.t);
    const { lm, depth } = views.join(front, 16 / 9, t);
    tracker.ingest(lm, 16 / 9, t, depth); tracker.tick(t, 1 / 30); tracker.drain();
    for (const e of tracker.events) if (e.type === 'swing') swings.push({ ...e, at: at - e.ago });
  }
  return { swings, tracker, views };
}

const sideways = (t: number) => 1.45 * ease(t / 0.4);
/** Side-on, the body is between the front camera and the throwing arm. */
const hides = (turn: number) => (turn > 0.8 ? [LM.rElbow, LM.rWrist, LM.rIndex] : []);
const rest: P = { x: 0.05, y: -0.95, z: 0.1 };
const mix = (a: P, b: P, k: number): P => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k });
/** Hand back, then over the top towards the screen, drifting `aim` torso lengths to the right for each one forwards. */
const pitch = (aim: number) => (t: number): P => {
  const k = ease((t - 1) / 0.36), round = Math.PI * k, at = (r: number): P => ({ x: -Math.cos(r) * aim * 0.9, y: 0.1 + 0.85 * Math.sin(r), z: -0.9 * Math.cos(r) });
  return t < 1 ? mix(rest, at(0), ease((t - 0.3) / 0.6)) : at(round);
};
const pitches = (r: { swings: (Swing & { at: number })[] }) => r.swings.filter((s) => s.at > 0.95 && s.at < 1.5);

describe('two cameras', () => {
  it('reads a pitch thrown side-on with the arm hidden from the main camera', () => {
    for (const setup of [{ yaw: 90 }, { yaw: 65 }, { yaw: 112 }, { lateFrames: 1 }, { aspect: 16 / 9 }, { swap: true }] satisfies Setup[]) {
      for (const seed of [3, 29, 131]) {
        const found = pitches(play(sideways, pitch(0), hides, { ...setup, seed }));
        expect(found.map((s) => [s.hand, s.style]), JSON.stringify(setup)).toEqual([['right', 'over']]);
      }
    }
    // The reason for having a second one.
    expect(pitches(play(sideways, pitch(0), hides, { second: false })).filter((s) => s.style === 'over')).toEqual([]);
  });

  it('reads the same pitch from halfway to the screen', () => {
    for (const setup of [{ yaw: 45 }, { yaw: 35 }, { yaw: 58 }, { yaw: 45, lateFrames: 1 }, { yaw: 45, aspect: 16 / 9 }, { yaw: 45, swap: true }] satisfies Setup[]) {
      for (const seed of [3, 29, 131]) {
        const found = pitches(play(sideways, pitch(0), hides, { angle: 45, ...setup, seed }));
        expect(found.map((s) => [s.hand, s.style]), JSON.stringify(setup)).toEqual([['right', 'over']]);
      }
    }
    const left = pitches(play((t) => -sideways(t), pitch(0), () => [], { yaw: -45, angle: 45 }));
    expect(left.map((s) => s.style)).toEqual(['over']);
  });

  it('keeps the arms apart when one points at the screen and the other is drawn back', () => {
    // In the main picture they lie on top of each other. Only the measured depth tells them apart.
    const point = (t: number) => mix(rest, { x: 0, y: 0.05, z: 1 }, ease((t - 0.3) / 0.6));
    for (const angle of [90, 45]) for (const seed of [3, 29, 131]) {
      const found = pitches(play(sideways, pitch(0), hides, { yaw: angle, angle, seed, other: point }));
      expect(found.map((s) => [s.hand, s.style]), `${angle} ${seed}`).toEqual([['right', 'over']]);
    }
  });

  it('knows both hands are on the bat when the batter stands side-on', () => {
    // From the middle of the shoulders: round the front of the chest, from the far side to the screen.
    const hands = (t: number): P => { const a = -0.9 + 2.3 * ease((t - 1) / 0.36); return { x: Math.cos(a) * 0.8, y: -0.3, z: Math.sin(a) * 0.8 }; };
    const from = (sign: number) => (t: number): P => { const turn = sideways(t), h = mix({ x: 0, y: -0.95, z: 0.1 }, hands(t), ease((t - 0.3) / 0.5)), w = 0.38 * sign; return { x: h.x - w * Math.cos(turn), y: h.y, z: h.z + w * Math.sin(turn) }; };
    const found = pitches(play(sideways, from(1), () => [], { other: from(-1) }));
    expect(found.map((s) => [s.style, s.both])).toEqual([['side', true]]);
  });

  it('can tell where a side-on pitch was aimed', () => {
    // Only the main camera can see left from right, so this comes from when the hand is up and past the body.
    const until = (turn: number, hand: P) => (hand.y > 0.35 || hand.z > 0 ? [] : hides(turn));
    const angle = (aim: number) => { const n = [3, 29, 131].map((seed) => pitches(play(sideways, pitch(aim), until, { seed }))[0].angle); return n.reduce((a, b) => a + b) / n.length; };
    const [left, middle, right] = [-0.25, 0, 0.25].map(angle);
    expect(middle - left).toBeGreaterThan(7); expect(right - middle).toBeGreaterThan(7);
    expect(Math.abs(middle)).toBeLessThan(8);
  });

  it('works from the player’s left as well', () => {
    const found = pitches(play((t) => -sideways(t), pitch(0), () => [], { yaw: -90 }));
    expect(found.map((s) => s.style)).toEqual(['over']);
  });

  it('turns the toy when the player turns, and only then', () => {
    const still = () => rest, turned = play(sideways, still, hides).tracker, square = play(() => 0, still, () => []).tracker;
    expect(Math.abs(turned.pose.turn)).toBeGreaterThan(0.9);
    expect(Math.abs(square.pose.turn)).toBeLessThan(0.05);
    expect(turned.present && square.present).toBe(true);
  });

  it('puts a hidden hand within a hand’s breadth of where it is', () => {
    for (const angle of [90, 45]) {
    const at: P = { x: 0.1, y: 0.2, z: -0.8 }, { views } = play(() => 1.45, () => at, hides, { yaw: angle, angle }), body = person(1.45, at), quiet = () => 0;
    views.see(film(body, angle, 9 / 16, quiet), 9 / 16, 3.5);
    const { lm, depth } = views.join(film(body, 0, 16 / 9, quiet, hides(1.45)), 16 / 9, 3.5);
    expect(depth?.hidden).toEqual({ left: false, right: true });
    const real = film(body, 0, 16 / 9, quiet), unit = (0.5 * LENS) / 2.6;
    expect(Math.hypot((lm![LM.rWrist].x - real[LM.rWrist].x) * (16 / 9), lm![LM.rWrist].y - real[LM.rWrist].y) / unit).toBeLessThan(0.2);
    expect(Math.abs((-lm![LM.rWrist].z! * (16 / 9)) / unit - (at.z - Math.sin(1.45) * 0.38))).toBeLessThan(0.2);
    }
  });

  it('starts afresh when the phone’s clock is compared again and its times step back', () => {
    const body = person(0, rest), quiet = () => 0, front = film(body, 0, 16 / 9, quiet), beside = film(body, 90, 9 / 16, quiet);
    // The phone was moved nearer meanwhile, so the player is bigger in its picture.
    const nearer = beside.map((l) => ({ ...l, x: 0.5 + (l.x - 0.5) * 1.4, y: 0.5 + (l.y - 0.5) * 1.4 }));
    const views = new TwoViews(), fresh = new TwoViews();
    views.side = fresh.side = 1;
    for (let i = 0; i < 6; i++) views.see(beside, 9 / 16, 5 + i / 30);
    views.join(front, 16 / 9, 5.17);
    for (const v of [views, fresh]) for (let i = 0; i < 6; i++) v.see(nearer, 9 / 16, 3 + i / 30);
    const after = views.join(front, 16 / 9, 3.17), wanted = fresh.join(front, 16 / 9, 3.17);
    expect(after.depth).not.toBeNull();
    for (const id of [LM.lShoulder, LM.rWrist, LM.lHip]) for (const k of ['x', 'y', 'z'] as const) expect(after.lm![id][k]).toBeCloseTo(wanted.lm![id][k]!, 4);
  });

  it('is one camera again when the second stops, and before its side is known', () => {
    const views = new TwoViews(), body = person(0, rest), quiet = () => 0, front = film(body, 0, 16 / 9, quiet), beside = film(body, 90, 9 / 16, quiet);
    views.see(beside, 9 / 16, 1);
    expect(views.join(front, 16 / 9, 1)).toEqual({ lm: front, depth: null });
    views.side = 1;
    expect(views.join(front, 16 / 9, 1.03).depth).not.toBeNull();
    expect(views.join(front, 16 / 9, 1.5)).toEqual({ lm: front, depth: null });
    expect(views.joined).toBe(false);
  });
});
