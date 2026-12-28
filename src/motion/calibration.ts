import { clamp } from './skeleton';
import { LENS } from './swing';
import { LM } from './types';

export interface Point { x: number; y: number; z: number }
/** One joint in one picture, in picture heights from its middle, y up, and how clearly it was seen. */
export interface Spot { x: number; y: number; v: number }

/**
 * Where two cameras stand and how they look, worked out from watching one person with both.
 * Lengths are in that person's own torso lengths. The room's directions are the player's, facing
 * the main camera: x to their right, y straight up and z towards the camera.
 */
export interface Rig {
  /** How far round the second camera looks from, in degrees. Right of the player is positive, and 90 is straight out to the side. */
  yaw: number;
  /** Main camera, then second: degrees each is tilted down and rolled over, and its lens in picture heights. */
  tilt: [number, number]; roll: [number, number]; lens: [number, number];
  /** Where the second camera is from the main one, and how far below the main one the floor is. Null when no feet were seen. */
  at: Point; floor: number | null;
  /** How far away each camera is from where the player usually is. */
  far: [number, number];
  /** From 0 to 1: how well the two pictures agree, and how much they left to guess. */
  quality: number;
  /** The likely error in `yaw`, in degrees. */
  give: number;
}

/** Lengths between joints, in torso lengths: what people usually are, and how much they differ. */
export const LIMBS = {
  shoulders: { of: 0.74, by: 0.1, joins: [[LM.lShoulder, LM.rShoulder]] },
  hips: { of: 0.46, by: 0.1, joins: [[LM.lHip, LM.rHip]] },
  upper: { of: 0.56, by: 0.07, joins: [[LM.lShoulder, LM.lElbow], [LM.rShoulder, LM.rElbow]] },
  fore: { of: 0.5, by: 0.07, joins: [[LM.lElbow, LM.lWrist], [LM.rElbow, LM.rWrist]] },
  thigh: { of: 0.8, by: 0.12, joins: [[LM.lHip, LM.lKnee], [LM.rHip, LM.rKnee]] },
  shin: { of: 0.8, by: 0.12, joins: [[LM.lKnee, LM.lAnkle], [LM.rKnee, LM.rAnkle]] },
} as const satisfies Record<string, { of: number; by: number; joins: readonly (readonly [number, number])[] }>;
export type Limb = keyof typeof LIMBS;
export type Lengths = Partial<Record<Limb, number>>;

const HEEL = [29, 30], TOE = [31, 32];
/** The joints that are compared, and how far apart two cameras usually put each one, against the best of them. */
const JOINTS: readonly (readonly [number, number])[] = [
  [LM.nose, 1.2], [LM.lEar, 1.3], [LM.rEar, 1.3], [LM.lShoulder, 1.3], [LM.rShoulder, 1.3], [LM.lElbow, 1.1], [LM.rElbow, 1.1], [LM.lWrist, 1], [LM.rWrist, 1],
  [LM.lHip, 1.6], [LM.rHip, 1.6], [LM.lKnee, 1.2], [LM.rKnee, 1.2], [LM.lAnkle, 1.1], [LM.rAnkle, 1.1], [29, 1.6], [30, 1.6], [31, 1.6], [32, 1.6],
];
const ARM_PAIRS = [[LM.lElbow, LM.rElbow], [LM.lWrist, LM.rWrist]] as const, LEG_PAIRS = [[LM.lKnee, LM.rKnee], [LM.lAnkle, LM.rAnkle], [29, 30], [31, 32]] as const;

/** A joint both cameras saw better than this is worth comparing. */
const CLEAR = 0.6;
/** Two rays to one joint usually miss each other by about this much, in picture heights. */
const MISS = 0.009;
/** A joint going faster than this, in torso lengths a second, isn't where it was by the time the other camera looks. */
const QUICK = 2.5;
/** Moments to keep, and how many it takes to try. */
const KEEP = 44, ENOUGH = 14;
/** New moments to look at together, and how much worse than the rest they have to fit, twice running, before a camera must have been moved. */
const CHECK = 8, WORSE = 2.2;
/** What is worked out: tilt and roll of the first camera and its lens, then the same for the second with its yaw, then where the second one is. */
const N = 10;
type Params = number[];

interface Moment { t: number; a: Spot[]; b: Spot[]; /** How much each joint counts. */ w: Float64Array; upright: number; feet: boolean; arms: boolean; legs: boolean; unit: [number, number] }
interface Lens { f: number; across: Point; up: Point; near: Point; at: Point }

const dot = (p: Point, q: Point) => p.x * q.x + p.y * q.y + p.z * q.z;
const mid = (p: Point, q: Point): Point => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, z: (p.z + q.z) / 2 });
const RAD = Math.PI / 180;

/** A camera's own directions in the room: across its picture, up it, and back towards it. Angles in radians. */
export function directions(yaw: number, tilt: number, roll: number) {
  const ca = Math.cos(yaw), sa = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt), cr = Math.cos(roll), sr = Math.sin(roll);
  const ux = -sa * st, uy = ct, uz = -ca * st;
  return { across: { x: ca * cr + ux * sr, y: uy * sr, z: -sa * cr + uz * sr }, up: { x: ux * cr - ca * sr, y: uy * cr, z: uz * cr + sa * sr }, near: { x: sa * ct, y: st, z: ca * ct } };
}
const ORIGIN: Point = { x: 0, y: 0, z: 0 };
const lenses = (p: Params): [Lens, Lens] => [{ f: Math.exp(p[2]), ...directions(0, p[0], p[1]), at: ORIGIN }, { f: Math.exp(p[6]), ...directions(p[3], p[4], p[5]), at: { x: p[7], y: p[8], z: p[9] } }];

/** Where the rays from two cameras to one joint pass closest, and by how much they miss, in picture heights. */
function meet(A: Lens, B: Lens, a: Spot, b: Spot) {
  const ray = (c: Lens, s: Spot) => ({ x: (c.across.x * s.x + c.up.x * s.y) / c.f - c.near.x, y: (c.across.y * s.x + c.up.y * s.y) / c.f - c.near.y, z: (c.across.z * s.x + c.up.z * s.y) / c.f - c.near.z });
  const u = ray(A, a), v = ray(B, b), w = { x: B.at.x - A.at.x, y: B.at.y - A.at.y, z: B.at.z - A.at.z };
  const uu = dot(u, u), vv = dot(v, v), uv = dot(u, v), uw = dot(u, w), vw = dot(v, w), det = Math.max(1e-6, uu * vv - uv * uv);
  const i = (uw * vv - vw * uv) / det, j = (uw * uv - vw * uu) / det;
  const n = { x: u.y * v.z - u.z * v.y, y: u.z * v.x - u.x * v.z, z: u.x * v.y - u.y * v.x }, gap = dot(n, w) / Math.sqrt(det);
  return { at: { x: (A.at.x + u.x * i + B.at.x + v.x * j) / 2, y: (A.at.y + u.y * i + B.at.y + v.y * j) / 2, z: (A.at.z + u.z * i + B.at.z + v.z * j) / 2 }, miss: gap / Math.hypot(Math.max(0.5, i) / A.f, Math.max(0.5, j) / B.f), i, j };
}

/** The same for a measured arrangement of the cameras. */
export function meetAt(rig: Rig, a: Spot, b: Spot) {
  const [A, B] = lenses([rig.tilt[0] * RAD, rig.roll[0] * RAD, Math.log(rig.lens[0]), rig.yaw * RAD, rig.tilt[1] * RAD, rig.roll[1] * RAD, Math.log(rig.lens[1]), rig.at.x, rig.at.y, rig.at.z]);
  return meet(A, B, a, b);
}

/** Squashes a residual so that one wild reading can't drag everything along with it. */
const soft = (r: number, c = 2) => Math.sign(r) * c * Math.sqrt(Math.log(1 + (r / c) ** 2));

/**
 * Works out where the second camera is, how both are tilted and how strong their lenses are, just
 * from watching someone play. Nothing has to be measured or held up to the cameras.
 *
 * The same joint seen by both cameras at one moment lies on a line from each. Those lines have to
 * cross, for every joint, wherever the player has been. Someone's bones stay as long as they are,
 * people stand upright, feet stand on one flat floor, and noses and toes point forwards. Only one
 * arrangement of the cameras suits all of that at once, and this finds it by least squares.
 */
export class Calibrator {
  private moments: Moment[] = [];
  private last: { t: number; a: Spot[]; b: Spot[] } | null = null;
  private shape: [number, number] = [1, 1];
  private work: Generator<void, Rig | null> | null = null;
  private fresh = 0;
  /** The newest moments, whether or not they were worth keeping, and how well they fit the answer. */
  private newest: Moment[] = [];
  private doubted: Moment[] = [];
  /** A camera has been moved since the last answer, so there isn't one until it is worked out again. */
  onMoved: () => void = () => {};
  private best: { p: Params; cost: number; n: number } | null = null;
  /** The latest answer. */
  rig: Rig | null = null;

  /** How much has been seen of what it needs, from 0 to 1. */
  get progress() { return clamp(this.moments.length / ENOUGH, 0, 1); }

  reset() { this.moments = []; this.newest = []; this.doubted = []; this.last = null; this.work = null; this.fresh = 0; this.best = null; this.rig = null; }

  /** What both cameras saw at one moment. `aspect` is each picture's width over its height. */
  see(a: Spot[], b: Spot[], t: number, aspect: [number, number]) {
    this.shape = [Math.min(1, aspect[0]), Math.min(1, aspect[1])];
    const last = this.last && t - this.last.t < 0.2 && t > this.last.t ? this.last : null;
    this.last = { t, a, b };
    const m = moment(a, b, t, last);
    if (!m) return;
    if (this.rig && this.newest.every((o) => unlike(o, m) > 0.1)) this.newest.push(m);
    // Someone standing still says the same thing over and over. Only something new is worth keeping.
    let nearest = Infinity;
    for (const o of this.moments) nearest = Math.min(nearest, unlike(o, m));
    if (nearest < 0.1) return;
    this.moments.push(m); this.fresh++;
    if (this.moments.length > KEEP) this.thin();
  }

  /** Drops the moment that adds least: the one most like another. Older ones go first. */
  private thin() {
    let worst = 0, least = Infinity;
    this.moments.forEach((m, i) => { let near = Infinity; for (const o of this.moments) if (o !== m) near = Math.min(near, unlike(o, m)); if (near < least) { least = near; worst = i; } });
    this.moments.splice(worst, 1);
  }

  /**
   * Does a little of the work. Call it often: the whole of it takes longer than there is between two frames.
   * @param ms how long it may take.
   * @returns the new answer, on the call that finishes one.
   */
  step(ms: number): Rig | null {
    this.check();
    if (!this.work) {
      // Don't mix what might be two different rooms.
      if (this.doubted.length) return null;
      if (this.moments.length < ENOUGH || this.fresh < (this.rig ? 12 : 4)) return null;
      this.fresh = 0; this.work = this.solve([...this.moments]);
    }
    const until = performance.now() + ms;
    do {
      const next = this.work.next();
      if (!next.done) continue;
      this.work = null;
      if (next.value) this.rig = next.value;
      return next.value;
    } while (performance.now() < until);
    return null;
  }
  /**
   * Someone in the middle of both pictures looks right wherever the cameras are, so a moved one doesn't
   * show by itself. But the whole body, from head to feet, soon stops fitting. Anyone else who walks
   * past can do that too, which is why it has to happen twice.
   */
  private check() {
    const { best, newest } = this;
    if (!best || newest.length < CHECK) return;
    this.newest = []; this.name(best.p, newest);
    const each = (cost: number, n: number) => cost / Math.min(10, n);
    if (each(sum(this.residuals(best.p, newest)), newest.length) < WORSE * each(best.cost, best.n) + 2) { this.doubted = []; return; }
    if (!this.doubted.length) { this.doubted = newest; return; }
    // The first lot may be partly from before, but these are a start on working it out again.
    this.reset(); this.moments = newest; this.fresh = CHECK;
    this.onMoved();
  }
  /** All of the work at once, for tests. */
  finish(): Rig | null { this.fresh = 99; let r: Rig | null = null; while (!r) { r = this.step(1000); if (!this.work && !r) return null; } return r; }

  private *solve(all: Moment[]): Generator<void, Rig | null> {
    const few = all.filter((_, i) => i % Math.max(1, Math.ceil(all.length / 14)) === 0), tries: { p: Params; cost: number }[] = [];
    if (this.best) { const p = [...this.best.p], cost = yield* this.fit(p, few, 5); tries.push({ p, cost }); }
    // From nothing it could be anywhere round the player, so start from several places and see which works out.
    for (const yaw of [90, -90, 50, -50, 125, -125]) { const p = this.guess(few, yaw * RAD), cost = yield* this.fit(p, few, 9); tries.push({ p, cost }); }
    tries.sort((x, y) => x.cost - y.cost);
    let best: { p: Params; cost: number; n: number } | null = null;
    for (const { p } of tries.slice(0, 2)) { const cost = yield* this.fit(p, all, 14); if (!best || cost < best.cost) best = { p, cost, n: all.length }; }
    if (!best) return null;
    this.best = best;
    return yield* this.describe(best.p, all);
  }

  /** The player is as far from each camera as their size says, and both cameras are level. */
  private guess(moments: Moment[], yaw: number): Params {
    const middle = (k: 0 | 1) => moments.map((m) => m.unit[k]).sort((x, y) => x - y)[moments.length >> 1], fa = LENS * this.shape[0], fb = LENS * this.shape[1];
    const da = fa / middle(0), db = fb / middle(1), avg = (get: (m: Moment) => number) => moments.reduce((s, m) => s + get(m), 0) / moments.length;
    const chest = (s: Spot[], k: 'x' | 'y') => (s[LM.lShoulder][k] + s[LM.rShoulder][k]) / 2, d = directions(yaw, 0, 0);
    const xa = (avg((m) => chest(m.a, 'x')) / fa) * da, ya = (avg((m) => chest(m.a, 'y')) / fa) * da, xb = (avg((m) => chest(m.b, 'x')) / fb) * db, yb = (avg((m) => chest(m.b, 'y')) / fb) * db;
    return [0, 0, Math.log(fa), yaw, 0, 0, Math.log(fb), xa - xb * d.across.x + db * d.near.x, ya - yb, -da - xb * d.across.z + db * d.near.z];
  }

  /** Improves `p` in place and gives back what is left over. */
  private *fit(p: Params, moments: Moment[], rounds: number): Generator<void, number> {
    let damp = 1e-2;
    this.name(p, moments);
    let r = this.residuals(p, moments), cost = sum(r);
    for (let round = 0; round < rounds; round++) {
      const J: Float64Array[] = [];
      // It stops for breath after every sum, or the picture would stutter.
      for (let k = 0; k < N; k++) { const h = 1e-4, q = [...p]; q[k] += h; const up = this.residuals(q, moments), col = new Float64Array(r.length); for (let i = 0; i < r.length; i++) col[i] = (up[i] - r[i]) / h; J.push(col); yield; }
      const { H, g } = normal(J, r);
      yield;
      let better = false;
      for (let tries = 0; tries < 5; tries++) {
        const step = solveLinear(H.map((row, i) => row.map((v, j) => (i === j ? v * (1 + damp) + 1e-9 : v))), g);
        if (step) {
          const q = p.map((v, k) => v - step[k]);
          for (const k of [0, 1, 4, 5]) q[k] = clamp(q[k], -1.1, 1.1);
          const next = this.residuals(q, moments), c = sum(next);
          if (c < cost) { const gain = 1 - c / cost; for (let k = 0; k < N; k++) p[k] = q[k]; r = next; cost = c; damp = Math.max(1e-6, damp * 0.2); better = gain > 1e-4; break; }
        }
        damp *= 6;
        yield;
      }
      yield;
      if (round % 3 === 2 && this.name(p, moments)) { r = this.residuals(p, moments); cost = sum(r); better = true; }
      yield;
      if (!better) break;
    }
    return cost;
  }

  /** Seen from the side, the tracker often calls one arm or leg by the other's name. The right names make bones of a sensible length. */
  private name(p: Params, moments: Moment[]) {
    const [A, B] = lenses(p);
    let changed = false;
    for (const m of moments) for (const [what, pairs, from] of [['arms', ARM_PAIRS, [LM.lShoulder, LM.rShoulder]], ['legs', LEG_PAIRS.slice(0, 2), [LM.lHip, LM.rHip]]] as const) {
      const sizes = what === 'arms' ? [LIMBS.upper.of, LIMBS.fore.of] : [LIMBS.thigh.of, LIMBS.shin.of];
      const cost = (swap: boolean) => {
        let total = 0;
        for (const s of [0, 1]) {
          let before = meet(A, B, m.a[from[s]], m.b[from[s]]).at;
          pairs.forEach((pair, i) => {
            const id = pair[s], w = m.w[id]; if (!w) return;
            const { at, miss } = meet(A, B, m.a[id], m.b[swap ? pair[1 - s] : id]);
            total += Math.min(9, (miss / MISS) ** 2) + Math.min(9, ((Math.hypot(at.x - before.x, at.y - before.y, at.z - before.z) - sizes[i]) / 0.12) ** 2);
            before = at;
          });
        }
        return total;
      };
      const swapped = cost(true) + 1 < cost(false) || (m[what] && cost(true) < cost(false) + 1);
      if (swapped !== m[what]) { m[what] = swapped; changed = true; }
    }
    return changed;
  }

  private residuals(p: Params, moments: Moment[]): Float64Array {
    const [A, B] = lenses(p), r: number[] = [], share = Math.sqrt(Math.min(1, 10 / moments.length));
    const lengths: number[][] = [], torso: { l: number; w: number }[] = [], floor: { y: number; w: number }[] = [], noses: number[] = [], toes: number[] = [], names = Object.keys(LIMBS) as Limb[];
    names.forEach(() => lengths.push([]));
    const at: (Point | null)[] = [];
    for (const m of moments) {
      for (const [id, loose] of JOINTS) {
        if (!m.w[id]) { at[id] = null; r.push(0); continue; }
        const { at: q, miss, i, j } = meet(A, B, m.a[id], m.b[other(m, id)]);
        at[id] = q;
        // Behind a camera is no place for a player.
        r.push(share * m.w[id] * (soft(miss / (MISS * loose)) + (i < 1 ? (1 - i) * 5 : 0) + (j < 1 ? (1 - j) * 5 : 0)));
      }
      names.forEach((n, k) => { for (const [f, to] of LIMBS[n].joins) { const u = at[f], v = at[to]; if (u && v) lengths[k].push(Math.hypot(u.x - v.x, u.y - v.y, u.z - v.z)); } });
      const s = mid(at[LM.lShoulder]!, at[LM.rShoulder]!), h = mid(at[LM.lHip]!, at[LM.rHip]!);
      torso.push({ l: Math.hypot(s.x - h.x, s.y - h.y, s.z - h.z), w: 1 });
      const ls = at[LM.lShoulder]!, rs = at[LM.rShoulder]!, wide = Math.hypot(rs.x - ls.x, rs.z - ls.z) || 1e-6;
      // Ahead of them is a quarter turn from the line between their shoulders.
      const ahead = { x: -(rs.z - ls.z) / wide, y: 0, z: (rs.x - ls.x) / wide }, forward = (from: Point, to: Point) => (to.x - from.x) * ahead.x + (to.z - from.z) * ahead.z;
      if (at[LM.nose] && at[LM.lEar] && at[LM.rEar]) noses.push(forward(mid(at[LM.lEar]!, at[LM.rEar]!), at[LM.nose]!));
      for (const k of [0, 1]) if (at[HEEL[k]] && at[TOE[k]]) toes.push(forward(at[HEEL[k]]!, at[TOE[k]]!));
      // Standing straight, a line from the feet to the shoulders points up, and the shoulders are level.
      const base = m.feet && at[LM.lAnkle] && at[LM.rAnkle] ? mid(at[LM.lAnkle]!, at[LM.rAnkle]!) : h, tall = Math.max(0.3, s.y - base.y), off = base === h ? 0.13 : 0.05;
      r.push((share * m.upright * (s.x - base.x)) / tall / off, (share * m.upright * (s.z - base.z)) / tall / off, (share * m.upright * (rs.y - ls.y)) / 0.09);
      if (base !== h && m.upright) floor.push({ y: Math.min(at[LM.lAnkle]!.y, at[LM.rAnkle]!.y), w: m.upright });
    }
    const flat = floor.reduce((n, f) => n + f.y, 0) / Math.max(1, floor.length);
    for (let i = 0; i < moments.length; i++) r.push(i < floor.length ? share * soft((floor[i].y - flat) / 0.06) : 0);
    // Bones don't change. How long they are isn't known exactly, but nobody is far from usual.
    names.forEach((n, k) => {
      const l = lengths[k], mean = l.reduce((x, y) => x + y, 0) / Math.max(1, l.length), room = moments.length * LIMBS[n].joins.length;
      for (let i = 0; i < room; i++) r.push(i < l.length ? share * 0.7 * soft((l[i] - mean) / 0.07) : 0);
      r.push(l.length ? (mean - LIMBS[n].of) / LIMBS[n].by : 0);
    });
    // A nose and toes stick out in front. How far varies, but seeing them behind means the room is the wrong way round.
    for (const [list, usual, by] of [[noses, 0.25, 0.12], [toes, 0.48, 0.2]] as const) r.push(list.length ? (list.reduce((x, y) => x + y, 0) / list.length - usual) / by : 0);
    const trunk = torso.reduce((n, q) => n + q.l, 0) / torso.length;
    for (const q of torso) r.push(share * 0.7 * soft((q.l - trunk) / 0.07));
    r.push((trunk - 1) / 0.01);
    // Most cameras are roughly level, and most lenses roughly the usual strength.
    r.push(p[0] / 0.3, p[1] / 0.07, (p[2] - Math.log(LENS * this.shape[0])) / 0.16, p[4] / 0.3, p[5] / 0.12, (p[6] - Math.log(LENS * this.shape[1])) / 0.16);
    return Float64Array.from(r);
  }

  private *describe(p: Params, moments: Moment[]): Generator<void, Rig> {
    const [A, B] = lenses(p), r = this.residuals(p, moments), J: Float64Array[] = [], misses: number[] = [], farA: number[] = [], farB: number[] = [], feet: number[] = [];
    for (let k = 0; k < N; k++) { const q = [...p]; q[k] += 1e-4; const up = this.residuals(q, moments); J.push(up.map((v, i) => (v - r[i]) / 1e-4)); yield; }
    for (const m of moments) {
      for (const [id] of JOINTS) if (m.w[id]) misses.push(Math.abs(meet(A, B, m.a[id], m.b[other(m, id)]).miss));
      const s = mid(meet(A, B, m.a[LM.lShoulder], m.b[LM.lShoulder]).at, meet(A, B, m.a[LM.rShoulder], m.b[LM.rShoulder]).at);
      farA.push(Math.hypot(s.x, s.z)); farB.push(Math.hypot(s.x - p[7], s.z - p[9]));
      if (m.feet && m.upright) for (const id of [LM.lAnkle, LM.rAnkle]) feet.push(meet(A, B, m.a[id], m.b[other(m, id)]).at.y);
    }
    const give = Math.sqrt(solveLinear(normal(J, r).H, Array.from({ length: N }, (_, k) => (k === 3 ? 1 : 0)))?.[3] ?? 1) / RAD, miss = median(misses);
    // Ankles are a little above the floor they stand on.
    const agree = 1 / (1 + (miss / 0.012) ** 2), sure = 1 / (1 + (give / 6) ** 2), quality = clamp(Math.sqrt(agree * sure) * (0.6 + 0.4 * Math.min(1, moments.length / 28)), 0, 1);
    return {
      yaw: p[3] / RAD, tilt: [p[0] / RAD, p[4] / RAD], roll: [p[1] / RAD, p[5] / RAD], lens: [A.f, B.f], at: { x: p[7], y: p[8], z: p[9] },
      floor: feet.length > 5 ? median(feet) - 0.12 : null, far: [median(farA), median(farB)], quality, give,
    };
  }
}

const other = (m: Moment, id: number) => (id < 13 ? id : id < 17 ? (m.arms ? (id % 2 ? id + 1 : id - 1) : id) : id >= 25 && m.legs ? (id % 2 ? id + 1 : id - 1) : id);
const sum = (r: Float64Array) => { let s = 0; for (const v of r) s += v * v; return s; };
const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1] ?? 0;

/** One moment, if both cameras saw enough of it to be of use. */
function moment(a: Spot[], b: Spot[], t: number, last: { t: number; a: Spot[]; b: Spot[] } | null): Moment | null {
  const seen = (id: number) => Math.min(a[id].v, b[id].v);
  if (Math.min(seen(LM.lShoulder), seen(LM.rShoulder), seen(LM.lHip), seen(LM.rHip)) < CLEAR) return null;
  const at = (s: Spot[], i: number, j: number) => ({ x: (s[i].x + s[j].x) / 2, y: (s[i].y + s[j].y) / 2 });
  const size = (s: Spot[]) => { const c = at(s, LM.lShoulder, LM.rShoulder), h = at(s, LM.lHip, LM.rHip); return Math.hypot(c.x - h.x, c.y - h.y); }, unit: [number, number] = [size(a), size(b)];
  // Too small to compare, or folded up.
  if (unit[0] < 0.06 || unit[1] < 0.06) return null;
  // The main camera has to have the right names for left and right, which it does when it sees a face with the right hand on the right.
  if (Math.min(a[LM.nose].v, Math.max(a[LM.lEar].v, a[LM.rEar].v)) < CLEAR || (a[LM.rShoulder].x - a[LM.lShoulder].x) / unit[0] < 0.2) return null;
  const w = new Float64Array(33);
  for (const [id] of JOINTS) {
    if (seen(id) < CLEAR) continue;
    const quick = last ? Math.max(Math.hypot(a[id].x - last.a[id].x, a[id].y - last.a[id].y) / unit[0], Math.hypot(b[id].x - last.b[id].x, b[id].y - last.b[id].y) / unit[1]) / (t - last.t) : 0;
    w[id] = clamp((seen(id) - 0.4) / 0.4, 0, 1) / (1 + (quick / QUICK) ** 2);
    if (w[id] < 0.15 && id !== LM.lShoulder && id !== LM.rShoulder && id !== LM.lHip && id !== LM.rHip) w[id] = 0;
  }
  const feet = w[LM.lAnkle] > 0.4 && w[LM.rAnkle] > 0.4;
  // Someone standing straight is one straight line in both pictures: feet, knees, hips and shoulders.
  const bent = Math.max(...[a, b].map((s, k) => {
    const c = at(s, LM.lShoulder, LM.rShoulder), h = at(s, LM.lHip, LM.rHip);
    if (!feet) return 0.3 * Math.abs(c.x - h.x) / unit[k];
    const f = at(s, LM.lAnkle, LM.rAnkle), n = at(s, LM.lKnee, LM.rKnee), l = Math.hypot(c.x - f.x, c.y - f.y) || 1, away = (q: { x: number; y: number }) => Math.abs((c.x - f.x) * (q.y - f.y) - (c.y - f.y) * (q.x - f.x)) / l / unit[k];
    return Math.max(away(h), away(n));
  }));
  return { t, a, b, w, upright: clamp(1.6 - bent / 0.1, 0, 1), feet, arms: false, legs: false, unit };
}

/** How different two moments are: the joints that moved most, in torso lengths. */
function unlike(p: Moment, q: Moment) {
  let total = 0, n = 0;
  for (const id of [LM.lShoulder, LM.rShoulder, LM.lWrist, LM.rWrist, LM.lElbow, LM.rElbow, LM.lHip, LM.rHip]) {
    if (!p.w[id] || !q.w[id]) continue;
    total += Math.hypot(p.a[id].x - q.a[id].x, p.a[id].y - q.a[id].y) / q.unit[0] + Math.hypot(p.b[id].x - q.b[id].x, p.b[id].y - q.b[id].y) / q.unit[1]; n += 2;
  }
  return n ? total / n : 0;
}

function normal(J: Float64Array[], r: Float64Array) {
  const n = J.length, H = Array.from({ length: n }, () => new Array<number>(n).fill(0)), g = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) { let s = 0; for (let k = 0; k < r.length; k++) s += J[i][k] * J[j][k]; H[i][j] = H[j][i] = s; }
    let s = 0; for (let k = 0; k < r.length; k++) s += J[i][k] * r[k]; g[i] = s;
  }
  return { H, g };
}

/** Gaussian elimination. Null when there is no one answer. */
export function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k;
    if (Math.abs(M[p][i]) < 1e-12) return null;
    [M[i], M[p]] = [M[p], M[i]];
    for (let k = i + 1; k < n; k++) { const f = M[k][i] / M[i][i]; if (f) for (let j = i; j <= n; j++) M[k][j] -= f * M[i][j]; }
  }
  for (let i = n - 1; i >= 0; i--) { for (let j = i + 1; j < n; j++) M[i][n] -= M[i][j] * M[j][n]; M[i][n] /= M[i][i]; }
  return M.map((row) => row[n]);
}
