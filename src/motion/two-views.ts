import { Calibrator, directions, meetAt, type Point, type Rig } from './calibration';
import { clamp } from './skeleton';
import { LENS } from './swing';
import { LM, type RawLandmark, type Side } from './types';

/** Heels and toes say which way someone faces, though no game uses them. */
const HEELS = [29, 30], TOES = [31, 32];
const SOLVED = [...Object.values(LM), ...HEELS, ...TOES];
const PAIRS: [number, number][] = [[7, 8], [11, 12], [13, 14], [15, 16], [19, 20], [23, 24], [25, 26], [27, 28], [29, 30], [31, 32]];

/** A side reading older than this says nothing about now, and it is carried forward at most this far. */
const STALE = 0.25, AHEAD = 0.07;
/** How long the second camera can keep a player going by itself, in seconds. Small errors add up, so not for ever. */
const ALONE = 20;
/** Size says roughly how near someone is, so moving less than this towards or away from a camera, in torso lengths, doesn't count. */
const ROUGH = 0.15;
/** Left and right can swap for a few frames. A change that lasts longer than this is real. */
const FLIP = 0.8;
/** A camera's own guess at depth is worth about this much of what the other one measures. */
const GUESS = 0.02;
/** Even for a hidden joint, a camera's idea of where it is across the picture beats the other one's guess at depth. */
const HUNCH = 0.15;
/** Upper and lower arm of an ordinary adult, in torso lengths, and how far from that anyone's can be. */
const BONES = [0.56, 0.5], ODD = 0.3;
/** A measured arrangement of the cameras has to be this good before it is used. */
const TRUSTED = 0.45;
/** Clear readings of an arm it takes to know how long it is. */
const KNOWN = 40;
/** Shoulder, elbow, wrist and fingertip of each arm. */
const ARMS = [[LM.lShoulder, LM.lElbow, LM.lWrist, LM.lIndex], [LM.rShoulder, LM.rElbow, LM.rWrist, LM.rIndex]] as const;

interface Flat { x: number; y: number; z: number; v: number }
interface View { t: number; points: Flat[]; /** Middle of the shoulders, and one torso length, in picture heights. */ cx: number; cy: number; unit: number; lens: number; /** Its picture's width over its height. */ wide: number }
/** Comes with a reading whose depths were measured. */
export interface Depth { /** Arms the first camera can't see properly. */ hidden: Record<Side, boolean>; /** The direction across the floor that the second camera measures, which is all there is to go by for a hidden arm. */ across: { x: number; z: number }; /** How high each wrist is above the shoulders, in torso lengths, as the second camera sees it. Null when it can't. */ high: Record<Side, number | null>; /** The second camera's picture of this moment hasn't arrived yet, so where it would be was carried forward from the last ones. */ early: boolean; /** Moments that were `early` before, worked out again now that their pictures have come. */ late: Recheck[]; /** How the first camera really stands, once that has been measured. */ view: Stance | null }
/** The first camera's own directions in the room, its lens in picture heights, and how big one of the player's torso lengths is in its picture where they stand. */
export interface Stance { across: Point; up: Point; near: Point; lens: number; unit: number }
/** Where the wrists really were at a moment already reported. In the first camera's picture, like the reading it corrects. */
export interface Recheck { t: number; wrist: Record<Side, RawLandmark>; high: Record<Side, number | null> }
/** What is needed to work a moment out again: the first camera's reading with its sides put right, and what was put right in the other one. */
interface Open { t: number; aspect: number; front: View; back: boolean; crossed: boolean }

/**
 * Joins what two cameras see of one person into one body in three dimensions.
 *
 * One camera measures left, right, up and down well, but only guesses at depth, and it can't
 * see an arm hidden behind the body. A second camera out to the side measures exactly that
 * missing direction. So each joint takes every direction from the camera that saw it best.
 *
 * Everything is relative to the shoulders and in torso lengths, so nudging the second camera does
 * little harm. Where the cameras stand, how they are tilted and what lenses they have comes from
 * `Calibrator`, which works it out while someone plays. Until it knows, there is only one camera,
 * unless the player has said which side the second one is on and roughly how far round.
 */
export class TwoViews {
  /** Where the second camera stands as the player sees it: 1 right, -1 left, 0 until they say. */
  side: -1 | 0 | 1 = 0;
  /** How far round it stands from the first camera, in degrees: 90 is straight out to the side. */
  angle = 90;
  /** Work out where the cameras are by itself. Off when the player would rather say. */
  auto = false;
  /** Where the cameras were measured to be, or null while that isn't known. */
  rig: Rig | null = null;
  readonly calibrator = new Calibrator();
  /** A measured arrangement was found, improved or lost. */
  onRig: (rig: Rig | null) => void = () => {};
  /** This player's trunk against that of whoever the cameras were measured with. */
  private build = 1;
  /** True while both cameras are being used. */
  joined = false;
  private near: View[] = [];
  private unitFront = 0;
  private unitSide = 0;
  /** The first camera's previous reading, with left and right put right. */
  private before: View | null = null;
  private flips = { front: -1, side: -1 };
  /** The arms are the wrong way round in the view that sees the player from the side. */
  private crossed = false;
  private crossedIn: 'front' | 'side' = 'side';
  /** Which views name the whole body the wrong way round, as they do for someone seen from behind. */
  private back = { front: false, side: false };
  /** Where the body was when both cameras last saw it, for when only the second one does. */
  private anchor: { t: number; front: View; sideX: number; sideY: number; sideUnit: number } | null = null;
  /** How big the player looks to the second camera while only it can see them, following them faster than usual. */
  private alone = 0;
  private lastT = 0;
  /** This player's own upper and lower arm, and how many clear readings that comes from. */
  private bones = [...BONES];
  /** What to start from: this player's, once it is known who they are. */
  private usual = [...BONES];
  private measured = [0, 0];
  /** Moments still waiting for the second camera's picture of them, and those it has caught up with. */
  private open: Open[] = [];
  private late: Recheck[] = [];

  constructor() { this.calibrator.onMoved = () => this.lose(); }

  /** Forgets the player and what was seen, but not where the cameras are. */
  reset() { this.build = 1; this.bones = [...this.usual]; this.measured = [0, 0]; this.near = []; this.open = []; this.late = []; this.before = this.anchor = null; this.unitFront = this.unitSide = this.alone = 0; this.joined = this.crossed = false; this.flips = { front: -1, side: -1 }; this.back = { front: false, side: false }; }

  /** How long the player's upper and lower arm are, from their Motion ID, or null for a stranger. */
  know(arm: [number, number] | null) {
    this.usual = arm ? arm.map((l, i) => clamp(l, BONES[i] * (1 - ODD), BONES[i] * (1 + ODD))) : [...BONES];
    this.bones = [...this.usual]; this.measured = arm ? [KNOWN, KNOWN] : [0, 0];
  }

  /** Forgets where the cameras are too. */
  forgetRig() { this.calibrator.reset(); this.lose(); }
  private lose() { if (this.auto) this.side = 0; if (this.rig) { this.rig = null; this.onRig(null); } this.reset(); }
  /** Says where the second camera stands, in place of measuring it, or goes back to measuring with 0. */
  tell(side: -1 | 0 | 1, angle = 90) { this.auto = !side; this.forgetRig(); this.side = side; this.angle = angle; }

  /**
   * Gets on with working out where the cameras are, for up to `ms` milliseconds.
   * Call it once a frame. It does nothing when there is nothing new to go on.
   */
  settleRig(ms: number) {
    if (!this.auto) return;
    const found = this.calibrator.step(ms);
    // One that is hardly better than a guess is worse than one camera.
    if (!found || found.quality < TRUSTED) return;
    this.rig = found; this.side = found.yaw < 0 ? -1 : 1; this.angle = Math.abs(found.yaw);
    this.onRig(found);
  }

  /** A moment both cameras really saw. It says where they are, and how big the player is. */
  private compare(front: View, beside: View) {
    if (!this.auto) return;
    this.calibrator.see(front.points, beside.points, front.t, [front.wide, beside.wide]);
    const { rig } = this;
    if (!rig) return;
    const middle = (v: View, a: number, b: number) => ({ x: (v.points[a].x + v.points[b].x) / 2, y: (v.points[a].y + v.points[b].y) / 2, v: 1 });
    const seen = (a: number, b: number) => Math.min(front.points[a].v, front.points[b].v, beside.points[a].v, beside.points[b].v) > 0.6;
    if (!seen(LM.lShoulder, LM.rShoulder) || !seen(LM.lHip, LM.rHip)) return;
    // The middles of the shoulders and hips are the same whichever side has been called left.
    const chest = meetAt(rig, middle(front, LM.lShoulder, LM.rShoulder), middle(beside, LM.lShoulder, LM.rShoulder)), hips = meetAt(rig, middle(front, LM.lHip, LM.rHip), middle(beside, LM.lHip, LM.rHip));
    const trunk = Math.hypot(chest.at.x - hips.at.x, chest.at.y - hips.at.y, chest.at.z - hips.at.z);
    if (trunk > 0.4 && trunk < 1.8) this.build += (trunk - this.build) * 0.03;
  }

  /** A reading from the second camera, mirrored like the first one's. `t` is when its picture was taken. */
  see(lm: RawLandmark[] | null, aspect: number, t: number) {
    if (!lm || lm.length < 33) return;
    const v = flatten(lm, aspect, t);
    let before: View | undefined = this.near[this.near.length - 1];
    // The clocks were compared again and the new times start further back, or it has been away:
    // either way what came before says nothing about this reading.
    if (before && (t < before.t - 0.5 || t - before.t > STALE)) { this.near = []; this.open = []; this.unitSide = 0; before = undefined; }
    else if (before && t <= before.t) return;
    if (this.rig) v.lens = this.rig.lens[1]; else this.unitSide = settle(this.unitSide, v.unit, before ? t - before.t : 1);
    if (!this.unitSide) this.unitSide = v.unit;
    this.keepSides(v, before, 'side');
    this.near.push(v);
    if (this.near.length > 12) this.near.shift();
    this.catchUp(v.t);
  }

  /**
   * The second camera is usually a little behind, and more so over the wifi. The toy can't wait, so
   * `join` guesses where that camera would see the arms by now. In a fast throw the guess is well out,
   * so once the real pictures arrive the same moments are worked out again for anything that is scored.
   */
  private catchUp(to: number) {
    const ready = this.open.filter((o) => o.t <= to);
    if (!ready.length) return;
    this.open = this.open.filter((o) => o.t > to);
    for (const o of ready) {
      const i = this.near.findIndex((v) => v.t >= o.t), a = this.near[i - 1];
      // Too few pictures around that moment to say any better.
      if (!a || this.near[i].t - a.t > 0.15) continue;
      const beside = this.sideAt(o.t)!;
      this.compare(o.front, beside);
      if (!this.side) continue;
      if (o.back) swapSides(beside);
      if (o.crossed) swapArms(beside);
      this.learnArms(o.front, beside);
      const points = this.solveAll(o.front, o.front, beside), wrist = (id: number) => this.place(id, points, o.front, o.front, beside, o.aspect);
      this.late.push({ t: o.t, wrist: { left: wrist(LM.lWrist), right: wrist(LM.rWrist) }, high: { left: this.high(LM.lWrist, points, beside), right: this.high(LM.rWrist, points, beside) } });
    }
    if (this.late.length > 12) this.late.splice(0, this.late.length - 12);
  }

  /**
   * Improves one reading from the first camera. The result is still in that camera's picture,
   * so everything that works with one camera works the same with two.
   * @returns `depth` when z was measured and not guessed.
   */
  join(lm: RawLandmark[] | null, aspect: number, t: number): { lm: RawLandmark[] | null; depth: Depth | null } {
    const dt = clamp(t - this.lastT, 0, 0.2); this.lastT = t;
    this.joined = false;
    const seen = lm && lm.length >= 33 ? flatten(lm, aspect, t) : null, beside = this.sideAt(t);
    if (!beside) return { lm, depth: null };
    if (seen && this.rig) this.size(seen, beside, dt);
    else if (seen) this.unitFront = settle(this.unitFront, seen.unit, this.unitFront ? dt : 1);
    const front = seen ?? this.carryOn(beside, t, dt);
    if (!front) return { lm, depth: null };
    if (seen) {
      this.keepSides(seen, this.before, 'front'); this.before = copy(seen);
      this.anchor = { t, front: seen, sideX: beside.cx, sideY: beside.cy, sideUnit: this.unitSide }; this.alone = this.unitSide;
    }
    const early = t > this.near[this.near.length - 1].t + 1e-3;
    if (seen && !early) this.compare(seen, copy(beside));
    if (!this.side) { if (seen && early && this.auto) this.wait({ t, aspect, front: copy(seen), back: false, crossed: false }); return { lm, depth: null }; }
    if (seen) { this.checkBack(seen, beside); this.matchArms(seen, beside); }
    // Nothing new says which way round they are, so what was true when both cameras saw them still is.
    else if (this.back.side) swapSides(beside);

    const out: RawLandmark[] = lm && seen ? lm.map((l) => ({ ...l })) : Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0 }));
    const points = this.solveAll(seen, front, beside);
    for (const id of SOLVED) out[id] = this.place(id, points, seen, front, beside, aspect);
    this.joined = true;
    if (seen && !early) this.learnArms(seen, beside);
    if (seen && early) {
      // A swap in the first camera's reading is already in it. One in the second's has to be made again.
      this.wait({ t, aspect, front: copy(seen), back: this.back.side, crossed: this.crossed && this.crossedIn === 'side' });
    }
    const hidden = ([, el, wr]: readonly number[]) => !seen || trust(Math.min(seen.points[el].v, seen.points[wr].v)) < 0.6, late = this.late;
    this.late = [];
    return { lm: out, depth: { hidden: { left: hidden(ARMS[0]), right: hidden(ARMS[1]) }, across: this.axes().across, high: { left: this.high(LM.lWrist, points, beside), right: this.high(LM.rWrist, points, beside) }, early, late, view: this.rig && { ...this.stand().first, lens: this.rig.lens[0], unit: this.unitFront } } };
  }

  private wait(o: Open) { this.open.push(o); if (this.open.length > 12) this.open.shift(); }

  /** How far the player is from each camera says how big a torso length is in its picture, however they bend or turn. */
  private size(front: View, beside: View, dt: number) {
    const rig = this.rig!, { first, second } = this.stand(), { at } = meetAt(rig, { x: front.cx, y: front.cy, v: 1 }, { x: beside.cx, y: beside.cy, v: 1 });
    front.lens = rig.lens[0]; beside.lens = rig.lens[1];
    const away = (c: Axes, from: Point) => -((at.x - from.x) * c.near.x + (at.y - from.y) * c.near.y + (at.z - from.z) * c.near.z), k = 1 - Math.exp(-dt / 0.25);
    const one = (rig.lens[0] / clamp(away(first, HERE), 1, 20)) * this.build, two = (rig.lens[1] / clamp(away(second, rig.at), 1, 20)) * this.build;
    this.unitFront += (one - this.unitFront) * (this.unitFront ? k : 1); this.unitSide += (two - this.unitSide) * (this.unitSide ? k : 1);
  }

  /** Every joint, with arms no longer than arms are. `seen` is null when only the second camera has the player. */
  private solveAll(seen: View | null, front: View, beside: View) {
    const points = new Map<number, Point>();
    for (const id of SOLVED) points.set(id, this.solve(seen?.points[id] ?? NOWHERE, beside.points[id], front, beside));
    for (const arm of ARMS) this.fitArm(arm, points, seen, beside);
    return points;
  }

  /** Puts a joint back in the picture, as the lens would show it. What the first camera saw clearly stays as it was. */
  private place(id: number, points: Map<number, Point>, seen: View | null, front: View, beside: View, aspect: number): RawLandmark {
    const uf = this.unitFront, a = seen?.points[id] ?? NOWHERE, p = points.get(id)!, nearer = 1 / Math.max(0.4, 1 - (p.z * uf) / front.lens), keep = trust(a.v);
    const x = (front.cx + p.x * uf) * nearer, y = (front.cy + p.y * uf) * nearer;
    return { x: 0.5 + (x + (a.x - x) * keep) / aspect, y: 0.5 - (y + (a.y - y) * keep), z: (-p.z * uf) / aspect, visibility: Math.max(a.v, beside.points[id].v * 0.97) };
  }

  /** How high a joint is above the shoulders, as the second camera sees it. Null when it can't. */
  private high(id: number, points: Map<number, Point>, beside: View) {
    const b = beside.points[id], p = points.get(id)!, us = this.unitSide, { turned, second, first } = this.stand();
    if (trust(b.v) < 0.4) return null;
    const seen = (b.y * (1 - (dot(turned.near, p) * us) / beside.lens) - beside.cy) / us;
    // Tilted, it sees a little of near and far as up and down as well. That much is known, so take it off.
    const x = first.across.x * p.x + first.up.x * p.y + first.near.x * p.z, z = first.across.z * p.x + first.up.z * p.y + first.near.z * p.z;
    return (seen - second.up.x * x - second.up.z * z) / second.up.y;
  }

  /** The second camera's own directions, seen from above: `across` its picture, and `near` towards it. */
  private axes() {
    const a = (this.angle * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a) * this.side;
    return { across: { x: c, z: -s }, near: { x: s, z: c } };
  }

  /** Both cameras' own directions in the room, and the second one's as the first one would describe them. */
  private stand() {
    const { rig } = this, key = rig ?? this.side * this.angle;
    if (this.stood?.key === key) return this.stood;
    const r = Math.PI / 180, first = directions(0, (rig?.tilt[0] ?? 0) * r, (rig?.roll[0] ?? 0) * r), second = directions((rig?.yaw ?? this.side * this.angle) * r, (rig?.tilt[1] ?? 0) * r, (rig?.roll[1] ?? 0) * r);
    const seen = (q: Point) => ({ x: dot(q, first.across), y: dot(q, first.up), z: dot(q, first.near) });
    return (this.stood = { key, first, second, turned: { across: seen(second.across), up: seen(second.up), near: seen(second.near) } });
  }
  private stood: { key: Rig | number; first: Axes; second: Axes; turned: Axes } | null = null;

  /**
   * One joint, from both pictures. Each camera measures two directions well, across its picture and
   * up it, and guesses at the third, so this finds the point that suits all six best. Straight out
   * to the side, that is x from the front camera and depth from the second.
   */
  private solve(a: Flat, b: Flat, front: View, beside: View): Point {
    const uf = this.unitFront, us = this.unitSide, wa = a.v ? Math.max(1e-3, trust(a.v)) : 0, wb = Math.max(1e-3, trust(b.v)), { across, up, near } = this.stand().turned;
    const ax = a.v ? Math.max(HUNCH, wa) : 0, bx = Math.max(HUNCH, wb), by = wb * (this.rig ? 0.8 : 0.4), ga = clamp(a.z / uf, -1, 1), gb = clamp(b.z / us, -1, 1), wga = GUESS * wa;
    // How much is known in each direction, whatever was seen there.
    const known = (i: 'x' | 'y' | 'z', j: 'x' | 'y' | 'z') => across[i] * across[j] * bx + up[i] * up[j] * by + near[i] * near[j] * GUESS;
    const xx = ax + known('x', 'x'), yy = wa + known('y', 'y'), zz = wga + known('z', 'z'), xy = known('x', 'y'), xz = known('x', 'z'), yz = known('y', 'z');
    const cxx = yy * zz - yz * yz, cxy = xz * yz - xy * zz, cxz = xy * yz - xz * yy, cyy = xx * zz - xz * xz, cyz = xy * xz - xx * yz, czz = xx * yy - xy * xy, det = xx * cxx + xy * cxy + xz * cxz;
    let x = 0, y = 0, z = 0;
    // A hand held out towards a camera looks bigger and further from the middle of its picture.
    // Each camera measures how near the other one's view of it is, so a few rounds settle it.
    for (let i = 0; i < 3; i++) {
      const na = 1 - (z * uf) / front.lens, nb = 1 - ((near.x * x + near.y * y + near.z * z) * us) / beside.lens;
      const xa = (a.x * na - front.cx) / uf, ya = (a.y * na - front.cy) / uf, ub = (b.x * nb - beside.cx) / us, vb = (b.y * nb - beside.cy) / us;
      const px = xa * ax + across.x * ub * bx + up.x * vb * by + near.x * gb * GUESS, py = ya * wa + across.y * ub * bx + up.y * vb * by + near.y * gb * GUESS, pz = ga * wga + across.z * ub * bx + up.z * vb * by + near.z * gb * GUESS;
      x = clamp((cxx * px + cxy * py + cxz * pz) / det, -2, 2);
      z = clamp((cxz * px + cyz * py + czz * pz) / det, -2, 2);
      y = clamp((cxy * px + cyy * py + cyz * pz) / det, -4, 3);
    }
    return { x, y, z };
  }

  /**
   * The tracker takes a back for a chest, which puts every left on the right. The other camera
   * sees that person in profile, and which way the nose points settles it.
   */
  private checkBack(front: View, beside: View) {
    const nose = (v: View, u: number) => (Math.min(v.points[LM.nose].v, Math.max(v.points[LM.lEar].v, v.points[LM.rEar].v)) < 0.5 ? 0 : (v.points[LM.nose].x - (v.points[LM.lEar].x + v.points[LM.rEar].x) / 2) / u);
    const check = (which: 'front' | 'side', view: View, unit: number, facing: number) => {
      const order = (view.points[LM.rShoulder].x - view.points[LM.lShoulder].x) / unit;
      if (Math.abs(order) < 0.35) { this.back[which] = false; return; }
      if (Math.abs(facing) > 0.045) this.back[which] = facing * order < 0;
      if (this.back[which]) swapSides(view);
    };
    // Which way the nose points across each picture says how far it points towards the other camera.
    const { across, near } = this.axes(), c = Math.abs(across.x) < 1e-6 ? 0 : across.x, f = nose(front, this.unitFront), b = nose(beside, this.unitSide), both = !c || (f && b);
    check('side', beside, this.unitSide, both ? (f - c * b) / near.x : 0);
    check('front', front, this.unitFront, both ? (c * f - b) / near.x : 0);
  }

  /**
   * Seen from the side, one arm is in front of the other and the tracker often calls the near one
   * by the far one's name. Only the right pairing gives arms of the right length in both views at
   * once, and hands at the same height, so go by that. The view that sees the player more from
   * the side is the one to correct.
   */
  private matchArms(front: View, beside: View) {
    const wide = (v: View, u: number) => Math.abs(v.points[LM.rShoulder].x - v.points[LM.lShoulder].x) / u;
    const wf = wide(front, this.unitFront), ws = wide(beside, this.unitSide), sure = wf > ws ? front : beside, other = wf > ws ? beside : front;
    // An arm that can't be seen has no name worth correcting.
    const seen = ([, el, wr]: readonly number[], v: View) => trust(Math.min(v.points[el].v, v.points[wr].v)) > 0.5;
    if (!ARMS.some((arm) => seen(arm, other)) || !ARMS.some((arm) => seen(arm, sure))) { this.crossed = false; return; }
    const cost = (cross: boolean) => {
      let sum = 0;
      ARMS.forEach(([sh, el, wr], i) => {
        const [, el2, wr2] = ARMS[cross ? 1 - i : i], clear = trust(Math.min(sure.points[el].v, sure.points[wr].v));
        if (clear < 0.1) return;
        // Where a camera puts an arm it can't see is a guess, and says nothing about its name.
        const w = clear * Math.max(0.05, trust(Math.min(other.points[el2].v, other.points[wr2].v)));
        const at = (a: number, b: number) => (sure === front ? this.solve(front.points[a], beside.points[b], front, beside) : this.solve(front.points[b], beside.points[a], front, beside));
        const S = at(sh, sh), E = at(el, el2), W = at(wr, wr2);
        const height = (id: number, v: View) => (v.points[id].y - v.cy) / (v === front ? this.unitFront : this.unitSide);
        sum += w * (Math.abs(gap(S, E) - this.bones[0]) + Math.abs(gap(E, W) - this.bones[1]) + 0.5 * Math.abs(height(el, sure) - height(el2, other)) + 0.5 * Math.abs(height(wr, sure) - height(wr2, other)));
      });
      return sum;
    };
    const as = cost(false), swapped = cost(true);
    if (this.crossed ? as < swapped * 0.75 - 0.06 : swapped < as * 0.75 - 0.06) this.crossed = !this.crossed;
    this.crossedIn = other === beside ? 'side' : 'front';
    if (this.crossed) swapArms(other);
  }

  /**
   * Learns how long this player's arms are from readings both cameras are sure of, so nobody has to
   * hold a pose for it. Small children's are shorter for their trunk, and some adults' are longer.
   * A second camera that runs late is never in step, so its pictures count once they arrive.
   */
  private learnArms(front: View, beside: View) {
    for (const arm of ARMS) for (const i of [0, 1]) {
      const [a, b] = [arm[i], arm[i + 1]];
      if (Math.min(front.points[a].v, front.points[b].v, beside.points[a].v, beside.points[b].v) < 0.8) continue;
      // Straight from the two pictures, before anything has been made to fit.
      const length = gap(this.solve(front.points[a], beside.points[a], front, beside), this.solve(front.points[b], beside.points[b], front, beside));
      if (Math.abs(length / BONES[i] - 1) > ODD * 1.5) continue;
      this.measured[i] = Math.min(KNOWN * 6, this.measured[i] + 1);
      this.bones[i] = clamp(this.bones[i] + (length - this.bones[i]) / Math.max(KNOWN / 2, this.measured[i]), BONES[i] * (1 - ODD), BONES[i] * (1 + ODD));
    }
  }

  /** Shortens an arm that comes out impossibly long. */
  private fitArm(arm: readonly number[], points: Map<number, Point>, front: View | null, beside: View) {
    for (const i of [0, 1]) {
      const from = points.get(arm[i])!, to = points.get(arm[i + 1])!, length = gap(from, to);
      const a = front ? trust(Math.min(front.points[arm[i]].v, front.points[arm[i + 1]].v)) : 0, b = trust(Math.min(beside.points[arm[i]].v, beside.points[arm[i + 1]].v));
      const most = this.bones[i] * 1.25;
      if (length <= most) continue;
      // Give way first in the direction seen worst, then in all of them.
      const d = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }, weak = a < b ? this.stand().turned.near : { x: 0, y: 0, z: 1 };
      const along = dot(d, weak), rest = Math.sqrt(Math.max(0, length ** 2 - along ** 2));
      const keep = Math.min(1, most / rest), go = rest < most ? Math.sign(along) * Math.sqrt(most ** 2 - rest ** 2) : 0;
      const fit = { x: (d.x - along * weak.x) * keep + go * weak.x, y: (d.y - along * weak.y) * keep + go * weak.y, z: (d.z - along * weak.z) * keep + go * weak.z };
      const moved = { x: from.x + fit.x - to.x, y: from.y + fit.y - to.y, z: from.z + fit.z - to.z };
      for (const id of arm.slice(i + 1)) { const p = points.get(id)!; points.set(id, { x: p.x + moved.x, y: p.y + moved.y, z: p.z + moved.z }); }
    }
  }

  /** The second camera's view at time `t`: between two readings, or a little past the newest. */
  private sideAt(t: number): View | null {
    const n = this.near.length, newest = this.near[n - 1];
    if (!newest || t - newest.t > STALE) return null;
    let i = n - 1;
    while (i > 0 && this.near[i - 1].t >= t) i--;
    const b = this.near[i], a = this.near[i - 1];
    if (!a || b.t - a.t > 0.15) return copy(b);
    // Past the newest reading, go on the way it was going, but never extrapolate backward or too far ahead.
    const k = (clamp(t, a.t, b.t + AHEAD) - a.t) / (b.t - a.t), on = (p: number, q: number) => p + (q - p) * k;
    return { ...b, cx: on(a.cx, b.cx), cy: on(a.cy, b.cy), points: b.points.map((q, j) => { const p = a.points[j]; return { x: on(p.x, q.x), y: on(p.y, q.y), z: q.z, v: q.v }; }) };
  }

  /**
   * The first camera lost the player but the second hasn't, as when they turn side-on or step out of
   * its picture. Start from where both last saw them and move them as the second camera sees them move:
   * up, down and across its picture exactly, and towards it by how much bigger they look.
   */
  private carryOn(beside: View, t: number, dt: number): View | null {
    const a = this.anchor;
    if (!a || !this.unitFront || t - a.t > ALONE) return null;
    this.alone += (beside.unit - this.alone) * (1 - Math.exp(-dt / 0.25));
    const { across, near } = this.axes(), went = beside.cx / this.alone - a.sideX / a.sideUnit, closer = beside.lens / a.sideUnit - beside.lens / this.alone;
    const x = across.x * went + near.x * Math.sign(closer) * Math.max(0, Math.abs(closer) - ROUGH);
    return { ...a.front, cx: a.front.cx + clamp(x, -3, 3) * this.unitFront, cy: a.front.cy + ((beside.cy - a.sideY) / a.sideUnit) * this.unitFront };
  }

  /** Keeps left on the left when a reading suddenly names a body the other way round from the one before it. */
  private keepSides(v: View, before: View | null | undefined, which: 'front' | 'side') {
    if (!before || v.t - before.t > 0.15) { this.flips[which] = -1; return; }
    const off = (from: number, to: number) => (v.points[from].v < 0.4 || before.points[to].v < 0.4 ? 0 : Math.min(0.8 * v.unit, Math.hypot(v.points[from].x - before.points[to].x, v.points[from].y - before.points[to].y)));
    let as = 0, swapped = 0;
    for (const [l, r] of PAIRS) { as += off(l, l) + off(r, r); swapped += off(l, r) + off(r, l); }
    if (swapped > as * 0.7 - 0.25 * v.unit) { this.flips[which] = -1; return; }
    if (this.flips[which] < 0) this.flips[which] = v.t;
    if (v.t - this.flips[which] < FLIP) swapSides(v);
  }
}

/** How far to believe a reading: not at all for a guess at a hidden joint, fully for a clear one. */
function trust(v: number) { const k = clamp((v - 0.3) / 0.45, 0, 1); return k * k; }
/** People don't change size, but they walk nearer and bend, so follow slowly. */
function settle(now: number, next: number, dt: number) { return now ? now + (next - now) * (1 - Math.exp(-dt / 0.7)) : next; }
function swapSides(v: View) { for (const [l, r] of PAIRS) [v.points[l], v.points[r]] = [v.points[r], v.points[l]]; }
function swapArms(v: View) { for (const k of [1, 2, 3]) [v.points[ARMS[0][k]], v.points[ARMS[1][k]]] = [v.points[ARMS[1][k]], v.points[ARMS[0][k]]]; }
/** Stands in for a joint in a picture that isn't there. */
const NOWHERE: Flat = { x: 0, y: 0, z: 0, v: 0 };
interface Axes { across: Point; up: Point; near: Point }
const HERE: Point = { x: 0, y: 0, z: 0 };
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y + a.z * b.z;
const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const copy = (v: View): View => ({ ...v, points: v.points.map((p) => ({ ...p })) });

/** Picture heights from the middle of the picture, x right, y up, z towards the camera from the shoulders. */
function flatten(lm: RawLandmark[], aspect: number, t: number): View {
  const z0 = ((lm[LM.lShoulder].z ?? 0) + (lm[LM.rShoulder].z ?? 0)) / 2;
  const points = lm.map((l) => ({ x: (l.x - 0.5) * aspect, y: 0.5 - l.y, z: (z0 - (l.z ?? 0)) * aspect, v: l.visibility ?? 1 }));
  const mid = (a: number, b: number) => ({ x: (points[a].x + points[b].x) / 2, y: (points[a].y + points[b].y) / 2 });
  const s = mid(LM.lShoulder, LM.rShoulder), h = mid(LM.lHip, LM.rHip);
  return { t, points, cx: s.x, cy: s.y, unit: Math.max(0.03, Math.hypot(s.x - h.x, s.y - h.y)), lens: LENS * Math.min(1, aspect), wide: aspect };
}
