import { OneEuro } from './one-euro';
import { blendPose, clamp, clonePose, normVec, restPose, type Pose, type Vec } from './skeleton';
import { LM, type HandState, type Lane, type MotionEvent, type MotionStats, type RawLandmark, type Side } from './types';

const USED = Object.values(LM);
const ARM_IDS = new Set<number>([LM.lElbow, LM.rElbow, LM.lWrist, LM.rWrist, LM.lIndex, LM.rIndex]);
const SEEN = 0.5;

export type TrackerStatus = 'searching' | 'settling' | 'ready';
/** How much of the body the camera can see. */
export type Framing = 'none' | 'shoulders' | 'hips' | 'knees' | 'full';

interface Baseline {
  sx: number; sy: number; hx: number; hy: number; ky: number; ay: number;
  /** One torso length in image heights. Every measurement is divided by this. */
  unit: number;
  headTilt: number;
}

/**
 * Turns one person's landmarks into game input: jumps, ducks, lane changes, arm
 * raises, throws, running in place, and a full Pose for the on-screen character.
 *
 * It first learns how the player stands (calibration), then measures everything
 * relative to that in torso lengths. Distance from the camera, height and age
 * therefore don't change how a move is read.
 */
export class MotionTracker {
  status: TrackerStatus = 'searching';
  /** Calibration progress, 0..1. */
  progress = 0;
  framing: Framing = 'none';
  present = false;
  /** Events since the last drain(). */
  private queue: MotionEvent[] = [];
  /** Events for the current game frame. */
  events: MotionEvent[] = [];

  /** Height of the body above standing, in torso lengths. */
  lift = 0;
  crouch = 0;
  /** Sideways distance from the starting spot, in shoulder widths. */
  offset = 0;
  lane: Lane = 0;
  jumping = false;
  ducking = false;
  handsUp = false;
  armsOut = false;
  /** Running in place: steps per second, and 0..1 effort. */
  cadence = 0;
  running = 0;
  pose: Pose = restPose();
  hands: Record<Side, HandState> = { left: blankHand(), right: blankHand() };
  stats: MotionStats = blankStats();
  /** Smoothed landmarks in image space for drawing the skeleton: x 0..1, y 0..1. */
  points: { x: number; y: number; v: number }[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, v: 0 }));

  /** 0.6 = needs big moves, 1 = normal, 1.6 = small moves count. */
  sensitivity = 1;
  /** Gentler thresholds and extended timing grace for younger players. */
  kidsMode = false;
  /** Seconds of standing still before play. */
  settleTime = 0.9;

  private fx = new Map<number, OneEuro>();
  private fy = new Map<number, OneEuro>();
  private fz = new Map<number, OneEuro>();
  private held = new Map<number, { x: number; y: number; z: number; t: number }>();
  private targetPose: Pose = restPose();
  private poseFresh = true;
  private base: Baseline | null = null;
  private last = 0;
  private clock = 0;
  private seenAt = -1e9;
  private searchFrom = 0;
  private settle: { t: number; sx: number; sy: number; hy: number; hx: number; ky: number; ay: number; unit: number; tilt: number }[] = [];
  private history: { t: number; lift: number; x: number }[] = [];
  private jumpAt = -99;
  private duckAt = -99;
  private throwAt = -99;
  private upSince = 0;
  private outSince = 0;
  private quietSince = 0;
  private raw: Record<Side, RawHand> = { left: rawHand(), right: rawHand() };
  private handDistance = 1;
  private stride: Record<'knees' | 'arms' | 'bob', { side: number; times: number[] }> = {
    knees: { side: 0, times: [] }, arms: { side: 0, times: [] }, bob: { side: 0, times: [] },
  };

  recalibrate() {
    this.status = 'searching';
    this.progress = 0;
    this.base = null;
    this.settle = [];
    this.searchFrom = this.last;
    this.resetSignals();
  }

  private resetSignals() {
    this.queue = []; this.events = []; this.history = [];
    this.lift = this.crouch = this.offset = this.cadence = this.running = 0;
    this.lane = 0;
    this.jumping = this.ducking = this.handsUp = this.armsOut = false;
    this.jumpAt = this.duckAt = this.throwAt = -99;
    this.held.clear();
    this.poseFresh = true;
    for (const s of Object.values(this.stride)) { s.side = 0; s.times = []; }
  }

  resetStats() { this.stats = blankStats(); }

  /** Move queued events into `events` for this frame. The app calls it once per frame. */
  drain() { this.events = this.queue; this.queue = []; }

  did(type: MotionEvent['type']) { return this.events.some((e) => e.type === type); }

  /** True if the player started a jump within the last `window` seconds (or is currently jumping). */
  jumpedWithin(window: number) { return this.jumping || this.clock - this.jumpAt <= window; }
  /** True if the player started a duck within the last `window` seconds (or is currently ducking). */
  duckedWithin(window: number) { return this.ducking || this.clock - this.duckAt <= window; }
  /** True if the player threw/punched within the last `window` seconds. */
  threwWithin(window: number) { return this.clock - this.throwAt <= window; }

  private emit(e: MotionEvent) { this.queue.push(e); }

  /**
   * Feed one camera frame. Landmarks must already be mirrored so the player's
   * right hand is on the right of the image. `t` is in seconds.
   */
  ingest(lm: RawLandmark[] | null, aspect: number, t: number) {
    const dt = clamp(t - this.last, 1 / 240, 0.2);
    this.clock = t;
    if (!lm || lm.length < 33 || vis(lm[LM.lShoulder]) < SEEN || vis(lm[LM.rShoulder]) < SEEN) {
      if (t - this.seenAt > 0.7) this.lose(t);
      this.last = t;
      return;
    }
    if (t - this.seenAt > 0.7) {
      for (const m of [this.fx, this.fy, this.fz]) m.forEach((f) => f.reset());
      this.held.clear();
      this.poseFresh = true;
    }
    this.last = t;
    this.seenAt = t;
    this.present = true;

    // Convert raw landmarks to image-height coordinates (y up) before filtering.
    const rawPts = {} as Record<number, { x: number; y: number; z: number; v: number }>;
    for (const i of USED) {
      const l = lm[i];
      rawPts[i] = { x: l.x * aspect, y: 1 - l.y, z: -(l.z ?? 0) * aspect, v: vis(l) };
    }
    const estWidth = Math.hypot(rawPts[LM.lShoulder].x - rawPts[LM.rShoulder].x, rawPts[LM.lShoulder].y - rawPts[LM.rShoulder].y);
    const estUnit = Math.max(0.03, this.base?.unit ?? estWidth * 1.35);
    const midShoulderX = (rawPts[LM.lShoulder].x + rawPts[LM.rShoulder].x) * 0.5;

    // Prevent momentary MediaPipe left/right label swaps when hands cross in front of the body.
    this.preventCrossoverSwap(rawPts, LM.lWrist, LM.rWrist, midShoulderX, estUnit, t);
    this.preventCrossoverSwap(rawPts, LM.lElbow, LM.rElbow, midShoulderX, estUnit, t);

    // Filter each landmark. Low-confidence arm landmarks hold their last good reading instead
    // of polluting the OneEuro filter with occluded coordinates during cross-body motion.
    const p = {} as Points;
    for (const i of USED) {
      const r = rawPts[i];
      const prev = this.held.get(i);
      const isArm = ARM_IDS.has(i);
      let rx = r.x, ry = r.y, rz = r.z, v = r.v;

      if (isArm && prev && t - prev.t < 0.35) {
        if (v < 0.35) {
          // Hold last good position during brief self-occlusion (e.g. crossing behind the other arm).
          rx = prev.x; ry = prev.y; rz = prev.z;
          // Keep arm smoothly rendered through brief < 0.16s occlusions without popping out.
          if (t - prev.t < 0.16) v = Math.max(v, 0.38);
        } else {
          // Damp impossible single-frame teleports when confidence is mediocre during a crossover.
          const jump = Math.hypot(rx - prev.x, ry - prev.y);
          const maxStep = estUnit * (v < 0.65 ? 1.15 : 2.3);
          if (jump > maxStep) {
            const s = maxStep / jump;
            rx = prev.x + (rx - prev.x) * s;
            ry = prev.y + (ry - prev.y) * s;
            rz = prev.z + (rz - prev.z) * s;
          }
        }
      }

      const cutoff = isArm ? 1.9 : 1.6;
      const beta = isArm ? 14 : 12;
      const q = {
        x: filter(this.fx, i, rx, dt, cutoff, beta),
        y: filter(this.fy, i, ry, dt, cutoff, beta),
        z: filter(this.fz, i, rz, dt, 1.3, 4.5),
        v,
      };
      if (r.v >= 0.35 || !prev) this.held.set(i, { x: q.x, y: q.y, z: q.z, t });
      p[i] = q;
      this.points[i] = { x: q.x / aspect, y: 1 - q.y, v: q.v };
    }

    const hipsSeen = both(p, LM.lHip, LM.rHip), kneesSeen = hipsSeen && both(p, LM.lKnee, LM.rKnee), feetSeen = kneesSeen && both(p, LM.lAnkle, LM.rAnkle);
    this.framing = feetSeen ? 'full' : kneesSeen ? 'knees' : hipsSeen ? 'hips' : 'shoulders';

    const s = mid(p, LM.lShoulder, LM.rShoulder), h = mid(p, LM.lHip, LM.rHip);
    const width = Math.hypot(p[LM.lShoulder].x - p[LM.rShoulder].x, p[LM.lShoulder].y - p[LM.rShoulder].y);
    const unit = Math.max(0.03, hipsSeen ? Math.hypot(s.x - h.x, s.y - h.y) : width * 1.35);
    const tilt = (p[LM.nose].x - (p[LM.lEar].x + p[LM.rEar].x) / 2) / unit;

    if (!this.base) {
      this.calibrate(t, { sx: s.x, sy: s.y, hx: hipsSeen ? h.x : s.x, hy: h.y, unit, tilt, ky: p[LM.lKnee].y - p[LM.rKnee].y, ay: (p[LM.lAnkle].y + p[LM.rAnkle].y) / 2 }, hipsSeen);
      this.readHands(p, s, unit, t, dt, false);
      this.readPose(p, s, h, unit, hipsSeen, feetSeen);
      return;
    }

    const b = this.base, u = b.unit;
    const shoulderLift = (s.y - b.sy) / u, hipLift = (h.y - b.hy) / u;
    const armsHigh = p[LM.lWrist].y > p[LM.nose].y || p[LM.rWrist].y > p[LM.nose].y;
    // Raising your arms hitches the shoulders up; the hips tell a real jump apart.
    this.lift = hipsSeen ? hipLift * 0.65 + shoulderLift * 0.35 : shoulderLift - (armsHigh ? 0.14 : 0);
    this.crouch = clamp(-shoulderLift / 0.95, 0, 1);
    const cx = hipsSeen ? ((s.x - b.sx) + (h.x - b.hx)) / 2 : s.x - b.sx;
    this.offset = cx / (u * 0.78);

    this.history.push({ t, lift: this.lift, x: this.offset });
    while (this.history.length > 2 && t - this.history[1].t > 0.075) this.history.shift();
    const old = this.history[0], span = Math.max(t - old.t, 1e-3);
    const rise = (this.lift - old.lift) / span, slide = (this.offset - old.x) / span;

    this.readJump(t, rise, slide, feetSeen ? (Math.min(p[LM.lAnkle].y, p[LM.rAnkle].y) - b.ay) / u : null);
    this.readDuck(t, shoulderLift);
    this.readLane();
    this.readHands(p, s, u, t, dt, true);
    this.readArmPoses(p, t);
    this.readRun(p, kneesSeen, u, t);
    this.readPose(p, s, h, u, hipsSeen, feetSeen);
    this.drift(t, dt, rise, slide, { s, h, unit, hipsSeen });
  }

  /** Rejects momentary left/right MediaPipe swaps when arms cross near each other or across the chest. */
  private preventCrossoverSwap(raw: Points, leftId: number, rightId: number, midX: number, unit: number, t: number) {
    const prevL = this.held.get(leftId), prevR = this.held.get(rightId);
    if (!prevL || !prevR || t - prevL.t > 0.25 || t - prevR.t > 0.25) return;
    const curL = raw[leftId], curR = raw[rightId];
    if (curL.v < 0.25 || curR.v < 0.25) return;
    const nearCross =
      Math.hypot(prevL.x - prevR.x, prevL.y - prevR.y) < unit * 0.95 ||
      prevL.x > midX - unit * 0.15 ||
      prevR.x < midX + unit * 0.15;
    if (!nearCross) return;
    const direct = Math.hypot(curL.x - prevL.x, curL.y - prevL.y) + Math.hypot(curR.x - prevR.x, curR.y - prevR.y);
    const swapped = Math.hypot(curL.x - prevR.x, curL.y - prevR.y) + Math.hypot(curR.x - prevL.x, curR.y - prevL.y);
    if (swapped + unit * 0.14 < direct) {
      raw[leftId] = curR;
      raw[rightId] = curL;
    }
  }

  private lose(t: number) {
    if (this.present) { this.present = false; this.framing = 'none'; this.resetSignals(); }
    if (!this.base) { this.status = 'searching'; this.progress = 0; this.settle = []; this.searchFrom = t; }
    for (const side of ['left', 'right'] as const) this.raw[side].visible = false;
  }

  private calibrate(t: number, m: { sx: number; sy: number; hx: number; hy: number; ky: number; ay: number; unit: number; tilt: number }, hipsSeen: boolean) {
    // Hips make jumps far more reliable, so hold out a few seconds for them.
    if (!hipsSeen && t - this.searchFrom < 4) { this.settle = []; this.progress = 0; this.status = 'searching'; return; }
    this.status = 'settling';
    this.settle.push({ t, ...m });
    const ref = this.settle[0];
    if (Math.hypot(m.sx - ref.sx, m.sy - ref.sy) > m.unit * 0.16) this.settle = [{ t, ...m }];
    this.progress = clamp((t - this.settle[0].t) / this.settleTime, 0, 1);
    if (this.progress < 1) return;
    const avg = (k: 'sx' | 'sy' | 'hx' | 'hy' | 'ky' | 'ay' | 'unit' | 'tilt') => this.settle.reduce((n, q) => n + q[k], 0) / this.settle.length;
    this.base = { sx: avg('sx'), sy: avg('sy'), hx: avg('hx'), hy: avg('hy'), ky: avg('ky'), ay: avg('ay'), unit: avg('unit'), headTilt: avg('tilt') };
    this.settle = [];
    this.resetSignals();
    this.status = 'ready';
  }

  private effectiveSensitivity() { return this.sensitivity * (this.kidsMode ? 1.18 : 1); }

  private readJump(t: number, rise: number, slide: number, feet: number | null) {
    const k = this.effectiveSensitivity();
    if (!this.jumping) {
      // Both feet leaving the floor makes it certain; feet staying put means tiptoes.
      const trust = feet === null ? 1 : feet > 0.07 ? 0.75 : 1.5;
      if (this.lift > (0.2 * trust) / k && rise > 0.85 / k) {
        this.jumping = true;
        this.jumpAt = t;
        this.stats.jumps++;
        const direction: Lane = slide > 1 ? 1 : slide < -1 ? -1 : 0;
        this.emit({ type: 'jump', direction });
      }
    } else if (this.lift < 0.09 && t - this.jumpAt > 0.12) {
      this.jumping = false;
      this.emit({ type: 'land' });
    } else if (t - this.jumpAt > 1) {
      // Nobody hangs in the air this long: the player moved, so learn the new height.
      this.jumping = false;
      if (this.base) { this.base.sy += this.lift * this.base.unit; this.base.hy += this.lift * this.base.unit; }
      this.emit({ type: 'land' });
    }
  }

  private readDuck(t: number, shoulderLift: number) {
    const enter = -0.34 / this.effectiveSensitivity();
    if (!this.ducking && !this.jumping && shoulderLift < enter) {
      this.ducking = true;
      this.duckAt = t;
      this.stats.ducks++;
      this.emit({ type: 'duck' });
    } else if (this.ducking && shoulderLift > enter * 0.62) {
      this.ducking = false;
      this.emit({ type: 'stand' });
    }
  }

  private readLane() {
    const enter = 0.68 / this.effectiveSensitivity(), exit = enter * 0.6;
    let lane: Lane = this.lane;
    if (this.offset > enter) lane = 1;
    else if (this.offset < -enter) lane = -1;
    else if (Math.abs(this.offset) < exit) lane = 0;
    if (lane === this.lane) return;
    const direction = lane > this.lane ? 1 : -1;
    this.lane = lane;
    this.stats.dodges++;
    this.emit({ type: 'lane', lane, direction });
  }

  private readHands(p: Points, s: { x: number; y: number }, u: number, t: number, dt: number, live: boolean) {
    const ox = this.base?.sx ?? s.x, oy = this.base?.sy ?? s.y;
    const velK = 1 - Math.exp(-dt * 28);
    for (const side of ['left', 'right'] as const) {
      const L = side === 'left';
      const w = p[L ? LM.lWrist : LM.rWrist], e = p[L ? LM.lElbow : LM.rElbow], sh = p[L ? LM.lShoulder : LM.rShoulder];
      const r = this.raw[side];
      r.visible = w.v > 0.35;
      if (!r.visible) { r.vx = r.vy = r.vz = 0; r.armed = true; continue; }
      // Extend slightly past the wrist to reach the palm.
      const x = (w.x + (w.x - e.x) * 0.2 - ox) / u, y = (w.y + (w.y - e.y) * 0.2 - oy) / u, z = (w.z - sh.z) / u;
      if (t - r.t < 0.2) {
        r.vx += ((x - r.x) / dt - r.vx) * velK; r.vy += ((y - r.y) / dt - r.vy) * velK; r.vz += ((z - r.z) / dt - r.vz) * velK;
        this.stats.reach += Math.hypot(x - r.x, y - r.y);
      }
      const reach = Math.hypot((w.x - sh.x) / u, (w.y - sh.y) / u, z * 0.6) / 1.1;
      const extend = (reach - r.reach) / dt;
      r.extend += (extend - r.extend) * velK;
      r.x = x; r.y = y; r.z = z; r.t = t; r.reach = reach;
      r.trail.push({ t, x, y });
      while (r.trail.length && t - r.trail[0].t > 0.3) r.trail.shift();
      const speed = Math.hypot(r.vx, r.vy, r.vz * 0.6);
      r.speed = speed;
      const fast = 4.2 / this.effectiveSensitivity();
      if (live && r.armed && speed > fast && r.extend > (this.kidsMode ? 1.05 : 1.4) && t - r.thrown > 0.35) {
        r.armed = false;
        r.thrown = t;
        this.throwAt = t;
        this.stats.throws++;
        const before = r.trail.filter((q) => t - q.t > 0.11);
        const aim = before.length ? { x: avg(before, 'x'), y: avg(before, 'y') } : { x, y };
        this.emit({ type: 'throw', hand: side, aim, power: clamp(speed / 9, 0.3, 1.5) });
      } else if (speed < fast * 0.55) r.armed = true;

      const raised = w.y > p[LM.nose].y + u * 0.08;
      if (live && raised && !r.raised) this.emit({ type: 'handUp', hand: side });
      r.raised = raised;
    }
  }

  private readArmPoses(p: Points, t: number) {
    const { left, right } = this.raw;
    const up = left.visible && right.visible && left.raised && right.raised;
    if (!up) { this.upSince = t; this.handsUp = false; }
    else if (!this.handsUp && t - this.upSince > 0.1) { this.handsUp = true; this.emit({ type: 'handsUp' }); }

    const level = (w: number, s: number) => Math.abs(p[w].y - p[s].y) < this.base!.unit * 0.32;
    const out = left.visible && right.visible && left.reach > 0.72 && right.reach > 0.72 && right.x - left.x > 2 && level(LM.lWrist, LM.lShoulder) && level(LM.rWrist, LM.rShoulder);
    if (!out) { this.outSince = t; this.armsOut = false; }
    else if (!this.armsOut && t - this.outSince > 0.12) { this.armsOut = true; this.emit({ type: 'armsOut' }); }

    const gap = left.visible && right.visible ? Math.hypot(left.x - right.x, left.y - right.y) : 1;
    if (gap < 0.3 && this.handDistance >= 0.3 && Math.max(left.speed, right.speed) > 1.2) this.emit({ type: 'clap' });
    this.handDistance = gap < 0.3 ? gap : gap > 0.55 ? gap : this.handDistance;
  }

  private readRun(p: Points, kneesSeen: boolean, u: number, t: number) {
    if (kneesSeen) this.stepOn('knees', (p[LM.lKnee].y - p[LM.rKnee].y - this.base!.ky) / u, 0.07, t);
    if (this.raw.left.visible && this.raw.right.visible) this.stepOn('arms', (p[LM.lWrist].y - p[LM.rWrist].y) / u, 0.2, t);
    if (!kneesSeen && !this.jumping) this.stepOn('bob', this.lift, 0.035, t, 0.5);
    let best = 0;
    for (const s of Object.values(this.stride)) {
      while (s.times.length && t - s.times[0] > 1.3) s.times.shift();
      // Three alternating steps before it counts, so one kick isn't running.
      const n = s.times.length;
      const since = n ? t - s.times[n - 1] : 9;
      if (n >= 3 && since < 0.75) best = Math.max(best, (n - 1) / (Math.max(s.times[n - 1], t - 0.35) - s.times[0]));
    }
    this.cadence = best;
    this.running = clamp((best - 0.9) / 2.1, 0, 1);
  }

  private stepOn(kind: 'knees' | 'arms' | 'bob', value: number, threshold: number, t: number, weight = 1) {
    const s = this.stride[kind];
    const side = value > threshold ? 1 : value < -threshold * weight ? -1 : 0;
    if (!side || side === s.side) return;
    s.side = side;
    s.times.push(t);
    if (kind === 'knees' || this.framing === 'hips' || this.framing === 'shoulders') {
      if (kind !== 'arms' && s.times.length >= 3) { this.stats.steps++; this.emit({ type: 'step' }); }
    }
  }

  private readPose(p: Points, s: { x: number; y: number }, h: { x: number; y: number }, u: number, hipsSeen: boolean, feetSeen: boolean) {
    const pose = this.targetPose;
    pose.x = this.offset * 0.78;
    pose.lift = this.jumping || this.lift > 0.16 ? Math.max(0, this.lift) : 0;
    pose.crouch = this.jumping ? 0 : this.crouch < 0.08 ? 0 : this.crouch;
    pose.lean = hipsSeen ? clamp((s.x - h.x) / Math.max(0.3 * u, s.y - h.y), -0.8, 0.8) : 0;
    const l = p[LM.lShoulder], r = p[LM.rShoulder];
    pose.roll = clamp(Math.atan2(r.y - l.y, Math.max(0.05, r.x - l.x)), -0.6, 0.6);
    pose.headTilt = clamp((p[LM.nose].x - s.x) / u, -0.6, 0.6);
    const torsoBand = (y: number) => clamp((y - (h.y - 0.2 * u)) / (0.3 * u), 0, 1) * clamp((s.y + 0.45 * u - y) / (0.35 * u), 0, 1);
    for (const side of ['left', 'right'] as const) {
      const L = side === 'left', limb = pose[side];
      const sh = p[L ? LM.lShoulder : LM.rShoulder], e = p[L ? LM.lElbow : LM.rElbow], w = p[L ? LM.lWrist : LM.rWrist];
      // How far this side's arm has crossed across the torso midline toward the opposite side.
      const crossOf = (pt: { x: number; y: number }) => clamp(((L ? pt.x - s.x : s.x - pt.x) / u + 0.12) / 0.55, 0, 1) * torsoBand(pt.y);
      if (e.v > 0.35) limb.upper = boneDir(e.x - sh.x, e.y - sh.y, e.z - sh.z, u * 0.56, crossOf(e) * 0.5);
      if (w.v > 0.35 && e.v > 0.35) limb.lower = boneDir(w.x - e.x, w.y - e.y, w.z - e.z, u * 0.5, Math.max(crossOf(w), crossOf(e) * 0.7) * 0.65);
      const foot = L ? pose.leftFoot : pose.rightFoot, sign = L ? -1 : 1;
      if (feetSeen && this.base) {
        const a = p[L ? LM.lAnkle : LM.rAnkle];
        foot.x = clamp((a.x - h.x) / u, -1.1, 1.1);
        const y = (a.y - this.base.ay) / u - pose.lift;
        foot.y = y > 0.12 ? Math.min(0.9, y) : 0;
      } else { foot.x = sign * 0.26; foot.y = 0; }
    }
    if (this.poseFresh) {
      this.pose = clonePose(pose);
      this.poseFresh = false;
    }
  }

  /** While the player stands quietly, follow slow changes such as edging closer. */
  private drift(t: number, dt: number, rise: number, slide: number, m: { s: { x: number; y: number }; h: { x: number; y: number }; unit: number; hipsSeen: boolean }) {
    const quiet = Math.abs(rise) < 0.25 && Math.abs(slide) < 0.4 && Math.abs(this.lift) < 0.3 && !this.ducking && !this.jumping;
    if (!quiet) { this.quietSince = t; return; }
    if (t - this.quietSince < 0.8) return;
    const b = this.base!, k = 1 - Math.exp(-dt * 0.45);
    b.sy += (m.s.y - b.sy) * k;
    if (m.hipsSeen) b.hy += (m.h.y - b.hy) * k;
    b.unit += (m.unit - b.unit) * k;
    if (this.lane === 0) { b.sx += (m.s.x - b.sx) * k * 0.3; if (m.hipsSeen) b.hx += (m.h.x - b.hx) * k * 0.3; }
  }

  /**
   * Call once per rendered frame. Cameras deliver about 30 frames a second, so
   * hands are carried forward along their velocity and the body pose interpolates
   * smoothly between camera readings.
   */
  tick(now: number, dt: number) {
    this.clock = now;
    const k = 1 - Math.exp(-dt * 38);
    for (const side of ['left', 'right'] as const) {
      const r = this.raw[side], h = this.hands[side];
      const ahead = clamp(now - r.t, 0, 0.04);
      const x = r.x + r.vx * ahead, y = r.y + r.vy * ahead;
      if (r.visible && !h.visible) { h.x = x; h.y = y; }
      h.visible = r.visible && this.present;
      h.x += (x - h.x) * k; h.y += (y - h.y) * k;
      h.vx = r.vx; h.vy = r.vy; h.speed = r.visible ? r.speed : 0;
      h.reach = r.reach; h.raised = r.raised && h.visible;
    }
    if (this.present && !this.poseFresh) {
      const bodyK = 1 - Math.exp(-dt * 28);
      const limbK = 1 - Math.exp(-dt * 24);
      blendPose(this.pose, this.targetPose, bodyK, limbK);
    }
  }
}

type Points = Record<number, { x: number; y: number; z: number; v: number }>;
interface RawHand { x: number; y: number; z: number; vx: number; vy: number; vz: number; speed: number; reach: number; extend: number; raised: boolean; visible: boolean; armed: boolean; t: number; thrown: number; trail: { t: number; x: number; y: number }[] }

const vis = (l: RawLandmark) => l.visibility ?? 1;
const both = (p: Points, a: number, b: number) => p[a].v > SEEN && p[b].v > SEEN;
const mid = (p: Points, a: number, b: number) => ({ x: (p[a].x + p[b].x) / 2, y: (p[a].y + p[b].y) / 2 });
const avg = (list: { x: number; y: number }[], k: 'x' | 'y') => list.reduce((n, q) => n + q[k], 0) / list.length;

function filter(map: Map<number, OneEuro>, i: number, value: number, dt: number, cutoff?: number, beta?: number) {
  let f = map.get(i);
  if (!f) map.set(i, (f = new OneEuro(cutoff, beta)));
  return f.next(value, dt);
}

/**
 * Turns a 2D bone delta plus smoothed depth into a 3D unit direction.
 * Foreshortened bones point forward, and arms crossing over the torso arc
 * smoothly in front of the chest instead of clipping through it.
 */
function boneDir(dx: number, dy: number, dz: number, length: number, crossForward = 0): Vec {
  const len = Math.hypot(dx, dy) || 1e-4;
  const ratio = Math.min(1, len / (length * 0.86));
  const fGeom = Math.sqrt(Math.max(0, 1 - ratio * ratio));
  const zHint = clamp(dz / (length * 1.15), -0.25, 0.82);
  const f = Math.max(fGeom, zHint > 0 ? zHint : 0) + crossForward;
  return normVec({ x: (dx / len) * ratio, y: (dy / len) * ratio, f });
}

function rawHand(): RawHand { return { x: 0, y: -1, z: 0, vx: 0, vy: 0, vz: 0, speed: 0, reach: 1, extend: 0, raised: false, visible: false, armed: true, t: -1, thrown: -1, trail: [] }; }
function blankHand(): HandState { return { x: 0, y: -1, vx: 0, vy: 0, speed: 0, reach: 1, raised: false, visible: false }; }
function blankStats(): MotionStats { return { jumps: 0, ducks: 0, dodges: 0, throws: 0, steps: 0, reach: 0 }; }
