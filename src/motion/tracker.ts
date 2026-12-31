import { BatTracker, type BatHand } from './bat-tracker';
import { Build } from './build';
import { DeepSwingReader, type DeepPoint } from './deep-swing';
import { Ground } from './ground';
import type { RoomHand } from './hands-apart';
import { History, type Moment } from './history';
import type { Personal } from './motion-id';
import { OneEuro } from './one-euro';
import { blendPose, clamp, clonePose, normVec, restPose, type Pose, type Vec } from './skeleton';
import { LENS, SwingReader, type Swing } from './swing';
import { Treads } from './treads';
import type { Depth, Stance } from './two-views';
import { LM, type FootState, type HandState, type Lane, type MotionEvent, type MotionStats, type Move, type RawLandmark, type Side } from './types';

const USED = Object.values(LM);
const ARM_IDS = new Set<number>([LM.lElbow, LM.rElbow, LM.lWrist, LM.rWrist, LM.lIndex, LM.rIndex]);
/**
 * How each part of the body is smoothed: how steady it is held at rest, how quickly it lets go when it
 * moves, and how quickly it notices that it does. Hands are for hitting things with. The trunk decides
 * jumps and steps, which a twitch would spoil. A foot that is standing on the floor is staying there.
 */
type Feel = readonly [steady: number, quick: number, notice: number];
const HAND: Feel = [1.1, 6, 6.5], ELBOW: Feel = [1.8, 4.5, 5], HEAD: Feel = [1.4, 2.6, 2.5], TRUNK: Feel = [1.5, 2.8, 2.5], LEG: Feel = [1.3, 3, 3], REST: Feel = HEAD;
const FEEL: Partial<Record<number, Feel>> = {
  [LM.lWrist]: HAND, [LM.rWrist]: HAND, [LM.lIndex]: HAND, [LM.rIndex]: HAND, [LM.lElbow]: ELBOW, [LM.rElbow]: ELBOW,
  [LM.lShoulder]: TRUNK, [LM.rShoulder]: TRUNK, [LM.lHip]: TRUNK, [LM.rHip]: TRUNK,
  [LM.lKnee]: LEG, [LM.rKnee]: LEG, [LM.lAnkle]: LEG, [LM.rAnkle]: LEG,
};
const SEEN = 0.5;
const SHOULDER_SEEN = 0.34;

/** A move a game can say is due. */
export type Due = 'jump' | 'duck' | 'throw';
/** A move that is due needs this much of its usual size. One that isn't needs a little extra. */
const EASIER = 0.8, STRICTER = 1.1;
/** Seconds before a move is due that it starts to get easier, and that it is as easy as it gets. */
const DUE_FROM = 1, DUE_FULL = 0.6;
/** Knees bend before a jump and again on landing. For this many seconds such a bend isn't taken for a duck, unless it lasts. */
const BEND = 0.24;
/** A jump that comes within this many seconds of a duck was what the duck was for. */
const WOUND = 0.6;
/** A sensitivity for each kind of move. 1 is normal, and more makes smaller moves count. */
export type Moves = Record<'jump' | 'duck' | 'step' | 'throw' | 'run', number>;
export const EVEN: Moves = { jump: 1, duck: 1, step: 1, throw: 1, run: 1 };
/** How far a player can step each way from where they start, in picture heights. */
export interface Room { left: number; right: number }
/** A hint a game stops repeating is forgotten after this many seconds. */
const HINT_LASTS = 0.25;

export type TrackerStatus = 'searching' | 'settling' | 'ready';
/** How much of the body the camera can see. */
export type Framing = 'none' | 'shoulders' | 'hips' | 'knees' | 'full';

interface Baseline {
  sx: number; sy: number; hx: number; hy: number; ky: number; ay: number; ny: number;
  /** One torso length in image heights. Every measurement is divided by this. */
  unit: number;
  /** Calibrated shoulder width in image heights. */
  shoulderW: number;
  /** Calibrated full arm span (upper + lower arm) in torso units, so kids and adults get equal 0..1 reach. */
  armSpan: number;
  headTilt: number;
  hasHips: boolean;
  hasFeet: boolean;
}

interface Sample {
  t: number; sx: number; sy: number; hy: number; hx: number; ky: number; ay: number; ny: number;
  unit: number; shoulderW: number; armSpan: number; tilt: number; hipsSeen: boolean; feetSeen: boolean;
}

/**
 * Turns one person's landmarks into game input: jumps, ducks, lane changes, arm
 * raises, throws, running in place, and a full Pose for the on-screen character.
 *
 * It first learns how the player stands (calibration), then measures everything
 * relative to that in torso lengths and personal arm proportions. Distance from
 * the camera, height, and age (kids through adults) therefore produce consistent,
 * responsive controls, and automatic recalibration smoothly follows position shifts.
 */
export class MotionTracker {
  status: TrackerStatus = 'searching';
  /** Hands no camera sees at the moment, put where they must be by now. */
  private guessed: Record<Side, boolean> = NEITHER;
  /** The last places each hand was really seen, how fast it went between them, and when it was last only guessed. */
  private truly: Record<Side, { at: DeepPoint | null; fast: { t: number; v: number }[]; guess: number }> = { left: { at: null, fast: [], guess: -9 }, right: { at: null, fast: [], guess: -9 } };
  /** Calibration progress, 0..1. */
  progress = 0;
  framing: Framing = 'none';
  present = false;
  /** Timestamp (seconds) of the last automatic or manual recenter, for UI cues. */
  recenteredAt = -99;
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
  /** How fast each leg is moving against its hip, in torso lengths a second. Arms and a swaying trunk don't count. */
  legSpeed: Record<Side, number> = { left: 0, right: 0 };
  /** Every step they take, one at a time. */
  readonly treads = new Treads();
  /** Both feet, or null when the camera can't see them. */
  feet: Record<Side, FootState> | null = null;
  /** How far nearer the screen they are than where they started, in torso lengths. Stepping back is negative. */
  stepped = 0;
  /** The camera can see both knees, so `legSpeed` means something. */
  legsSeen = false;
  pose: Pose = restPose();
  hands: Record<Side, HandState> = { left: blankHand(), right: blankHand() };
  stats: MotionStats = blankStats();
  /** Smoothed landmarks in image space for drawing the skeleton: x 0..1, y 0..1. */
  points: { x: number; y: number; v: number }[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, v: 0 }));

  /** 0.6 = needs big moves, 1 = normal, 1.6 = small moves count. */
  sensitivity = 1;
  /** The same for each kind of move, on top of that. */
  moves: Moves = EVEN;
  /** How much room they have to move about in, if it has been measured. */
  room: Room | null = null;
  /** How long the screen takes to show what the game draws, in seconds, if that has been measured. Players answer to what they see. */
  screenLag = 0;
  /** Gentler thresholds and extended timing grace for younger players. */
  kidsMode = false;
  /** Their age is known, and they aren't a small child, whatever they look like. */
  grown = false;
  /** How they are built, which gives a small child away on any level. */
  private build = new Build();
  /** Whether to read their moves as a small child's: on the Kids level, or because they look like one. It changes how moves are read, and never the rules of a game. */
  get young() { return this.kidsMode || (this.build.small && !this.grown); }
  /** Automatically adapt baseline when a camera player shifts position or distance. Disabled for keyboard mode. */
  autoRecenter = true;
  /** Re-anchor horizontal center when standing still in a side lane. Disabled during active rounds so held lanes don't drift. */
  lateralAutoRecenter = true;
  /** Seconds of standing still before play. Fast enough for restless kids. */
  settleTime = 0.55;
  /** Measured seconds between camera capture and rendered frame (0 in keyboard/test mode). */
  lag = 0;

  /** What is known about this very player, from their Motion ID. */
  get personal() { return this.known; }
  set personal(p: Personal | null) { this.known = p; if (p && this.base) this.base.armSpan = this.arm(this.base.armSpan); }
  private known: Personal | null = null;

  /** The latest reading has measured depth. */
  private solid = false;
  /** How the main camera stands, when that has been measured. */
  private view: Stance | null = null;
  /** What they did in the last moment, by when they did it. */
  private readonly past = new History();
  private readonly ground = new Ground();
  /** The last while of trunk positions, to tell standing still from moving even when the picture is grainy. */
  private stance: { t: number; x: number; y: number }[] = [];
  private steady = false;
  /** How fast the legs seem to go when they aren't going anywhere. */
  private legIdle = 0;
  /** For how many seconds that has been watched. */
  private legKnown = 0;
  private landedAt = -99;
  private stoodAt = -99;
  /** When the body first went low enough for a duck, while it is still in question whether it is one. */
  private lowSince = -1;
  /** How fast the body is going sideways and leaning over, in the pose's units a second, and how fast it was going a picture ago. */
  private going = { x: 0, was: 0, lean: 0 };
  private leant = 0;
  /** How well the trunk, the arms and the legs are seen at the moment. */
  private clear = { trunk: 0, arms: 0, legs: 0 };
  private filters = new Map<number, { xy: OneEuro; z: OneEuro }>();
  private held = new Map<number, { x: number; y: number; z: number; t: number; vx: number; vy: number }>();
  private targetPose: Pose = restPose();
  private poseFresh = true;
  private base: Baseline | null = null;
  private latestSample: Sample | null = null;
  /** The last moment of samples, to tell standing still from moving. */
  private recent: Sample[] = [];
  /** How much bigger the player looks than at calibration: above 1 is nearer the camera. */
  private scale = 1;
  /** How far the body has folded down, in torso lengths, whatever the distance to the camera. */
  private drop = 0;
  /** How much taller they stand than at calibration, when the feet are in view. */
  private taller = 0;
  private tallSince = 0;
  private last = 0;
  private clock = 0;
  private seenAt = -1e9;
  private searchFrom = 0;
  private settle: Sample[] = [];
  private history: { t: number; lift: number; x: number }[] = [];
  private jumpAt = -99;
  private duckAt = -99;
  /** How far down this duck had to go, so a hint that comes or goes half-way can't end it. */
  private duckFrom = 0;
  /** What the game says is due. `near` runs from 0, not yet, to 1, any moment. */
  private hint: { move: Due | null; near: number; at: number } | null = null;
  private throwAt = -99;
  private batAt = -99;
  private upSince = 0;
  private outSince = 0;
  private quietSince = 0;
  private stillSince = 0;
  private offCenterSince = 0;
  private raw: Record<Side, RawHand> = { left: rawHand(), right: rawHand() };
  private handDistance = 1;
  private swings: Record<Reader, SwingReader> = { left: new SwingReader(), right: new SwingReader(), bat: new SwingReader() };
  /** The same strokes in three dimensions, for arms the first camera can't follow. */
  private deepSwings: Record<Reader, DeepSwingReader> = { left: new DeepSwingReader(), right: new DeepSwingReader(), bat: new DeepSwingReader() };
  private bat = new BatTracker();
  /** Where the shoulders and hands were in readings the second camera may still put right. */
  private reported: { t: number; x: number; y: number; z: number; u: number; hands: Record<Side, BatHand | null> }[] = [];
  /** When each arm last needed it. */
  private deepAt = never();
  /** A stroke the main camera read by itself, waiting for both cameras to say what it really was. */
  private flat: Record<Reader, { swing: Omit<Swing, 'both'>; t: number } | null> = { left: null, right: null, bat: null };
  /** When the last stroke of each arm was at its fastest. */
  private strokeAt = never();
  /** The shoulders' own velocity, in torso lengths a second. */
  private body = { x: 0, y: 0, vx: 0, vy: 0, t: -1 };
  private legTrail: Record<Side, { t: number; kx: number; ky: number; ax: number; ay: number; foot: boolean }[]> = { left: [], right: [] };
  private stride: Record<'knees' | 'arms' | 'bob', { side: number; times: number[] }> = {
    knees: { side: 0, times: [] }, arms: { side: 0, times: [] }, bob: { side: 0, times: [] },
  };

  /** Full reset back to calibration (used when switching games or camera settings). */
  recalibrate() {
    this.status = 'searching';
    this.progress = 0;
    this.base = null;
    this.settle = [];
    this.build.forget();
    this.searchFrom = this.last;
    this.resetSignals();
  }

  /**
   * Instant, zero-pause recentering onto wherever the player is standing right now.
   * Returns true if immediately recentered; falls back to fast recalibration if not visible.
   */
  recenterNow(): boolean {
    const m = this.latestSample;
    if (!this.present || !m || this.clock - this.seenAt > 0.5) {
      this.recalibrate();
      return false;
    }
    this.base = {
      sx: m.sx, sy: m.sy, hx: m.hx, hy: m.hy, ky: m.ky, ay: m.ay, ny: m.ny,
      unit: m.unit, shoulderW: m.shoulderW, armSpan: this.arm(m.armSpan), headTilt: m.tilt,
      hasHips: m.hipsSeen, hasFeet: m.feetSeen,
    };
    this.freshBase();
    this.settle = [];
    this.status = 'ready';
    this.progress = 1;
    this.recenteredAt = this.clock;
    this.lift = this.crouch = this.offset = 0;
    this.lane = 0;
    this.jumping = this.ducking = false;
    this.history = []; this.past.clear(); this.lowSince = -1;
    return true;
  }

  /** Forget comparisons with the old baseline. */
  private freshBase() {
    this.scale = 1; this.drop = this.taller = 0;
    this.tallSince = this.quietSince = this.stillSince = this.offCenterSince = this.clock;
  }

  private resetSignals() {
    this.queue = []; this.events = []; this.history = [];
    this.lift = this.crouch = this.offset = this.cadence = this.running = 0;
    this.lane = 0;
    this.jumping = this.ducking = this.handsUp = this.armsOut = false;
    this.jumpAt = this.duckAt = this.throwAt = this.landedAt = this.stoodAt = -99; this.lowSince = -1;
    this.past.clear(); this.stance = []; this.steady = false; this.going = { x: 0, was: 0, lean: 0 };
    // Whoever comes next may be another size, which would say something else about the floor.
    this.ground.someoneNew();
    this.held.clear();
    for (const r of Object.values(this.swings)) r.reset();
    this.forgetDeep(); this.batAt = -99;
    this.deepAt = never(); this.strokeAt = never();
    this.poseFresh = true; this.hint = null;
    for (const s of Object.values(this.stride)) { s.side = 0; s.times = []; }
    this.legSpeed = { left: 0, right: 0 }; this.legsSeen = false; this.feet = null; this.stepped = 0; this.legTrail = { left: [], right: [] };
  }

  /** Strokes measured in three dimensions can't carry on through a change of cameras. */
  private forgetDeep() { for (const r of Object.values(this.deepSwings)) r.reset(); this.bat.reset(); this.reported = []; this.flat = { left: null, right: null, bat: null }; }

  resetStats() { this.stats = blankStats(); }

  /** Move queued events into `events` for this frame. The app calls it once per frame. */
  drain() {
    const pipeline = this.last > 0 ? clamp(this.clock - this.last, 0, 0.15) : 0;
    for (const e of this.queue) {
      e.detectedAt = this.clock;
      if (e.type === 'swing' || e.type === 'throw') e.ago += pipeline;
    }
    this.events = this.queue; this.queue = [];
  }

  /** The time now, in seconds, on the clock that every reading and every `ago` is counted from. */
  get now() { return this.clock; }

  did(type: MotionEvent['type']) { return this.events.some((e) => e.type === type); }

  /** True if the player started a jump within the last `window` seconds (or is currently jumping). */
  jumpedWithin(window: number) { return this.jumping || this.clock - this.jumpAt <= window; }
  /** True if the player started a duck within the last `window` seconds (or is currently ducking). */
  duckedWithin(window: number) { return this.ducking || this.clock - this.duckAt <= window; }
  /** True if the player threw/punched within the last `window` seconds. */
  threwWithin(window: number) { return this.clock - this.throwAt <= window; }

  /**
   * How late the game hears of what a player does about something it draws, in seconds: the camera's
   * delay, and the screen's if that has been measured. A game that judges a moment should wait this
   * long after it before saying that they missed.
   */
  get late() { return Math.min(0.4, this.lag + this.screenLag); }
  /** The moment on this tracker's clock when the player saw what the game drew `ago` seconds ago. */
  then(ago = 0) { return this.clock - ago + this.screenLag; }
  /** Whether they were off the floor at a moment, or at any time between two. Give it times from `then`. */
  wasJumpingAt(from: number, to = from) { return this.past.during('jump', from, to); }
  wasDuckingAt(from: number, to = from) { return this.past.during('duck', from, to); }
  /** Where a hand was at a moment, as in `hands`, or null if it couldn't be seen. */
  handPositionAt(side: Side, t: number) { return this.past.at(t)?.hands[side] ?? null; }
  /** Where their body was at a moment: `x` as in `pose.x`, `lift`, `crouch` and `lane`. Null if nobody was seen. */
  bodyPositionAt(t: number): Moment | null { return this.past.at(t); }
  /** How fast they were going sideways and upwards at a moment, in the same units a second. */
  velocityAt(t: number) { return this.past.speed(t); }

  /**
   * Where they stand across the room, for games that turn a step into a longer one.
   * @param gain how far a step takes them. @param most as far as they can go in the game. @param x where they stand, if not as drawn.
   * With their play area measured, its edges are as far as the game goes, however big the room is.
   * They get there with finer steering near the middle and more of it towards the edges.
   */
  across(gain: number, most: number, x = this.pose.x) {
    const side = this.reachOf(x < 0 ? 'left' : 'right');
    if (side === null) return clamp(x * gain, -most, most);
    const k = Math.min(1, Math.abs(x) / (side * POSE_X));
    return Math.sign(x) * most * (0.72 * k + 0.28 * k * k * k);
  }
  /** The room they have to one side, in the units of `offset`, or null if it hasn't been measured. A little short of it is all the way: nobody plays with a shoulder to the wall. */
  private reachOf(side: Side) {
    const b = this.base;
    return this.room && b ? Math.max(0.35, (this.room[side] * 0.9) / this.strideOf(b)) : null;
  }
  /** What a sideways step is measured by, in picture heights: a mix of torso and shoulders, at the distance they stand. */
  private strideOf(b: Baseline) { return Math.max(b.unit * 0.72, Math.min(b.unit * 0.82, b.shoulderW * 1.05)) * this.scale; }
  /** Where they stand from the middle, in picture heights. For measuring the room. */
  get aside() { return this.base ? this.offset * this.strideOf(this.base) : 0; }
  /** The camera has been moved or changed, so what was learned about its view is no use. */
  forgetView() { this.ground.reset(); this.filters.clear(); this.legIdle = this.legKnown = 0; }

  /**
   * A game says which move it is waiting for, and in how many seconds, so that a borderline one
   * counts when it makes sense and a wobble at any other time doesn't. Call it every frame, with
   * null while nothing is due. Games that never call it get the ordinary sizes.
   */
  expect(move: Due | null, seconds = 0) {
    this.hint = { move, near: move ? clamp((DUE_FROM - seconds) / (DUE_FROM - DUE_FULL), 0, 1) : 0, at: this.clock };
  }

  /** What the hint multiplies a move's usual size by. */
  private hinted(move: Due) {
    const h = this.hint;
    if (!h || this.clock - h.at > HINT_LASTS) return 1;
    // Small children get the help without the strictness. An unexpected punch does no harm, so that isn't held back either.
    const usual = this.young || move === 'throw' ? 1 : STRICTER;
    if (h.move !== move) return usual;
    // Someone running in place bobs up and down, which a smaller jump could be mistaken for.
    if (move === 'jump' && this.running > 0.3) return 1;
    return usual + (EASIER - usual) * h.near;
  }

  /** @param at when it really happened, if that isn't when the picture was taken. */
  private emit(e: Move, at = 'ago' in e ? this.clock - e.ago : this.clock) {
    const { trunk, arms, legs } = this.clear, arm = ['throw', 'swing', 'clap', 'handUp', 'handsUp', 'armsOut'].includes(e.type);
    // Feet that can be seen leaving the floor settle what a rise of the shoulders only suggests.
    const confidence = arm ? Math.min(arms, trunk) : trunk * (0.75 + 0.25 * legs);
    this.queue.push({ ...e, capturedAt: this.clock, detectedAt: this.clock, occurredAt: Math.min(this.clock, at), confidence });
  }

  /**
   * Feed one camera frame. Landmarks must already be mirrored so the player's
   * right hand is on the right of the image. `t` is in seconds.
   * @param depth given when a second camera measured how far forward each point is, so `z` can be believed.
   */
  ingest(lm: RawLandmark[] | null, aspect: number, t: number, depth: Depth | null = null) {
    // Where the hands are in the room is only true of the reading it came with, and is put back after each one that has it.
    this.place(null);
    const solid = !!depth;
    this.view = depth?.view ?? null;
    this.guessed = depth?.guessed ?? NEITHER;
    // Guessed and measured depths don't agree, so going from one to the other must not look like a fast hand.
    if (solid !== this.solid) { this.solid = solid; this.filters.clear(); this.raw.left.t = this.raw.right.t = -1; this.forgetDeep(); }
    const dt = clamp(t - this.last, 1 / 240, 0.2);
    this.clock = t;
    const lsV = lm && lm.length >= 33 ? vis(lm[LM.lShoulder]) : 0;
    const rsV = lm && lm.length >= 33 ? vis(lm[LM.rShoulder]) : 0;
    const prevLSh = this.held.get(LM.lShoulder), prevRSh = this.held.get(LM.rShoulder);
    const canBridgeL = lsV < SHOULDER_SEEN && rsV >= SHOULDER_SEEN && !!prevLSh && !!prevRSh && t - prevLSh.t < 0.22;
    const canBridgeR = rsV < SHOULDER_SEEN && lsV >= SHOULDER_SEEN && !!prevLSh && !!prevRSh && t - prevRSh.t < 0.22;
    if (!lm || lm.length < 33 || ((lsV < SHOULDER_SEEN && !canBridgeL) || (rsV < SHOULDER_SEEN && !canBridgeR))) {
      if (t - this.seenAt > 0.7) this.lose(t);
      this.last = t;
      return;
    }
    if (t - this.seenAt > 0.7) {
      this.filters.forEach((f) => { f.xy.reset(); f.z.reset(); });
      this.held.clear(); this.recent = [];
      this.poseFresh = true;
    }
    this.last = t;
    this.seenAt = t;
    this.present = true;
    this.build.see(lm, aspect, t);

    // Convert raw landmarks to image-height coordinates (y up) before filtering.
    const rawPts = {} as Record<number, { x: number; y: number; z: number; v: number }>;
    for (const i of USED) {
      const l = lm[i];
      rawPts[i] = { x: l.x * aspect, y: 1 - l.y, z: -(l.z ?? 0) * aspect, v: vis(l) };
    }
    // Bridge a briefly occluded shoulder (e.g., player turning sideways to throw) using the visible shoulder.
    if (canBridgeL && prevLSh && prevRSh) {
      rawPts[LM.lShoulder] = {
        x: rawPts[LM.rShoulder].x + (prevLSh.x - prevRSh.x),
        y: rawPts[LM.rShoulder].y + (prevLSh.y - prevRSh.y),
        z: rawPts[LM.rShoulder].z + (prevLSh.z - prevRSh.z),
        v: 0.45,
      };
    } else if (canBridgeR && prevLSh && prevRSh) {
      rawPts[LM.rShoulder] = {
        x: rawPts[LM.lShoulder].x + (prevRSh.x - prevLSh.x),
        y: rawPts[LM.lShoulder].y + (prevRSh.y - prevLSh.y),
        z: rawPts[LM.lShoulder].z + (prevRSh.z - prevLSh.z),
        v: 0.45,
      };
    }

    const estWidth = Math.hypot(rawPts[LM.lShoulder].x - rawPts[LM.rShoulder].x, rawPts[LM.lShoulder].y - rawPts[LM.rShoulder].y);
    const estUnit = Math.max(0.03, this.base?.unit ?? estWidth * 1.35);
    const midShoulderX = (rawPts[LM.lShoulder].x + rawPts[LM.rShoulder].x) * 0.5;

    // Prevent momentary MediaPipe left/right label swaps when hands cross in front of the body.
    this.preventCrossoverSwap(rawPts, LM.lWrist, LM.rWrist, midShoulderX, estUnit, t);
    this.preventCrossoverSwap(rawPts, LM.lElbow, LM.rElbow, midShoulderX, estUnit, t);

    // Filter each landmark. Low-confidence landmarks hold their last good reading instead
    // of polluting the OneEuro filter with occluded coordinates or single-frame teleports.
    const p = {} as Points;
    for (const i of USED) {
      const r = rawPts[i];
      const prev = this.held.get(i);
      const isArm = ARM_IDS.has(i);
      let rx = r.x, ry = r.y, rz = r.z, v = r.v;

      if (prev && t - prev.t < (isArm ? 0.35 : 0.25)) {
        if (v < 0.35) {
          // Hidden or blurred. An arm in mid-swing carries on along its path for a moment, since
          // freezing it would lose the fastest part of a throw. Everything else holds still.
          const carry = isArm ? Math.min(t - prev.t, 0.07) : 0;
          const gx = prev.x + prev.vx * carry, gy = prev.y + prev.vy * carry;
          // Blur lowers the confidence of a reading more than its accuracy: use one that fits the path.
          if (!isArm || v < 0.12 || Math.hypot(rx - gx, ry - gy) > estUnit * 0.4) { rx = gx; ry = gy; rz = prev.z; }
          // Keep arms smoothly rendered through brief < 0.16s occlusions without popping out.
          if (isArm && t - prev.t < 0.16) v = Math.max(v, 0.38);
        } else {
          // Damp impossible single-frame teleports using actual elapsed gap since this joint was last seen
          // so 60fps cameras don't allow 2x glitches and joints returning from brief occlusion aren't pinned.
          const gap = Math.max(dt, t - prev.t);
          const jump = Math.hypot(rx - prev.x, ry - prev.y);
          const maxStep = estUnit * (isArm ? (v < 0.65 ? 0.45 + 24 * gap : 0.65 + 52 * gap) : (v < 0.65 ? 0.1 + 6 * gap : 0.22 + 16 * gap));
          if (jump > maxStep) {
            const s = maxStep / jump;
            rx = prev.x + (rx - prev.x) * s;
            ry = prev.y + (ry - prev.y) * s;
            rz = prev.z + (rz - prev.z) * s;
          }
        }
      }

      let f = this.filters.get(i);
      if (!f) this.filters.set(i, (f = { xy: new OneEuro(...(FEEL[i] ?? REST)), z: new OneEuro(1.4, 1) }));
      // Measured depth moves with the point, so filter all three together. A guess needs heavier smoothing.
      const [x, y, ahead = 0] = f.xy.next([rx, ry, solid ? rz : 0], dt, estUnit, this.steady), z = solid ? ahead : f.z.next([rz], dt, estUnit)[0];
      const q = { x, y, z, v };
      const isBridgedShoulder = (i === LM.lShoulder && canBridgeL) || (i === LM.rShoulder && canBridgeR);
      if (!isBridgedShoulder && (r.v >= 0.35 || !prev)) {
        const gap = prev ? t - prev.t : 1;
        this.held.set(i, { x, y, z, t, vx: gap < 0.2 ? (x - prev!.x) / gap : 0, vy: gap < 0.2 ? (y - prev!.y) / gap : 0 });
      }
      p[i] = q;
      this.points[i] = { x: q.x / aspect, y: 1 - q.y, v: q.v };
    }

    const hipsSeen = both(p, LM.lHip, LM.rHip), kneesSeen = hipsSeen && both(p, LM.lKnee, LM.rKnee), feetSeen = kneesSeen && both(p, LM.lAnkle, LM.rAnkle);
    // Only trust ankles for floor-clearance checks when both are clearly inside the bottom frame edge.
    const feetClear = feetSeen && p[LM.lAnkle].v > 0.62 && p[LM.rAnkle].v > 0.62 && p[LM.lAnkle].y > 0.05 && p[LM.rAnkle].y > 0.05;
    this.framing = feetSeen ? 'full' : kneesSeen ? 'knees' : hipsSeen ? 'hips' : 'shoulders';

    const s = mid(p, LM.lShoulder, LM.rShoulder), h = mid(p, LM.lHip, LM.rHip);
    const sight = (...ids: number[]) => ids.reduce((n, i) => n + p[i].v, 0) / ids.length;
    this.clear = { trunk: sight(LM.lShoulder, LM.rShoulder, ...(hipsSeen ? [LM.lHip, LM.rHip] : [])), arms: Math.max(p[LM.lWrist].v, p[LM.rWrist].v), legs: feetSeen ? sight(LM.lAnkle, LM.rAnkle) : 0 };
    this.settleDown(t, rawPts, estUnit);
    // Turning side-on narrows the shoulders in the picture, but not in three dimensions.
    const width = Math.hypot(p[LM.lShoulder].x - p[LM.rShoulder].x, p[LM.lShoulder].y - p[LM.rShoulder].y, solid ? p[LM.lShoulder].z - p[LM.rShoulder].z : 0);
    const unit = Math.max(0.03, hipsSeen ? Math.hypot(s.x - h.x, s.y - h.y) : width * 1.35);
    const tilt = (p[LM.nose].x - (p[LM.lEar].x + p[LM.rEar].x) / 2) / unit;
    const armSpan = measureArmSpan(p, unit, this.base?.armSpan ?? 1.08);

    const sample: Sample = {
      t, sx: s.x, sy: s.y, hx: hipsSeen ? h.x : s.x, hy: h.y,
      ky: p[LM.lKnee].y - p[LM.rKnee].y, ay: (p[LM.lAnkle].y + p[LM.rAnkle].y) / 2, ny: p[LM.nose].y,
      unit, shoulderW: Math.max(0.02, width), armSpan, tilt, hipsSeen, feetSeen: feetClear,
    };
    this.latestSample = sample;
    this.recent.push(sample);
    while (this.recent.length > 2 && t - this.recent[1].t > 0.18) this.recent.shift();

    if (!this.base) {
      this.calibrate(t, sample);
      this.readHands(p, s, unit, armSpan, t, dt, false);
      this.readPose(p, s, h, unit, hipsSeen, feetSeen);
      return;
    }

    const b = this.base;
    // Upgrade a shoulders-only baseline seamlessly once hips or feet enter the frame.
    if (!b.hasHips && hipsSeen && !this.jumping && !this.ducking) {
      b.hy = h.y; b.hx = h.x; b.unit = unit; b.shoulderW = sample.shoulderW; b.hasHips = true; this.scale = 1;
    }
    if (!b.hasFeet && feetClear && !this.jumping && !this.ducking) {
      b.ay = sample.ay; b.ky = sample.ky; b.hasFeet = true;
    }

    const u = b.unit;
    this.scale += (closeness(sample, b) - this.scale) * (1 - Math.exp(-dt * 9));
    const scaledU = u * this.scale;
    this.stepped = ((this.view?.lens ?? LENS) / u) * (1 - 1 / this.scale);
    const shoulderLift = this.liftOf(s.y, b.sy), hipLift = this.liftOf(h.y, b.hy);
    this.drop = this.readDrop(sample, shoulderLift, p[LM.nose].v > SEEN);
    // Raising arms hitches the shoulders up smoothly; a continuous ramp avoids step-discontinuity false jumps when lowering hands.
    const highWrist = Math.max(p[LM.lWrist].v > 0.35 ? p[LM.lWrist].y : -9, p[LM.rWrist].v > 0.35 ? p[LM.rWrist].y : -9);
    const armHitch = clamp((highWrist - s.y) / scaledU, 0, 1) * 0.14;
    this.lift = hipsSeen ? hipLift * 0.65 + shoulderLift * 0.35 : shoulderLift - armHitch;
    this.crouch = clamp(this.drop / 0.95, 0, 1);
    const cx = hipsSeen ? ((s.x - b.sx) + (h.x - b.hx)) / 2 : s.x - b.sx;
    // Normalize lateral stride by calibrated torso + shoulder proportions and current distance scale.
    this.offset = cx / this.strideOf(b);

    this.history.push({ t, lift: this.lift, x: this.offset });
    while (this.history.length > 2 && t - this.history[1].t > 0.075) this.history.shift();
    const old = this.history[0], span = Math.max(t - old.t, 1e-3);
    const rise = (this.lift - old.lift) / span, slide = (this.offset - old.x) / span;

    this.going = { x: slide * POSE_X, was: this.going.x, lean: this.poseFresh ? 0 : (this.targetPose.lean - this.leant) / Math.max(dt, 1 / 60) };
    this.leant = this.targetPose.lean;

    // Actual body motion over the last moment (independent of the moving baseline), for telling when
    // someone stands still. One frame to the next is mostly noise on a small, distant body.
    const from = this.recent[0], over = Math.max(0.03, sample.unit) * Math.max(t - from.t, 1e-3);
    const rawRise = (sample.sy - from.sy) / over, rawSlide = (sample.sx - from.sx) / over;

    const feetLift = feetClear && b.hasFeet ? this.liftOf(Math.min(p[LM.lAnkle].y, p[LM.rAnkle].y), b.ay) : null;
    // Walking nearer or further moves the body up or down the picture too. How fast depends on the
    // camera's tilt, so allow for the most it could be before calling a rise a jump.
    const grew = Math.abs(closeness(sample, b) - closeness(from, b));
    const walking = grew > 0.02 ? (grew / Math.max(t - from.t, 1e-3)) * Math.max(s.y, 1 - s.y) / u : 0;
    this.findFloor(p, feetClear, scaledU);
    this.readJump(t, rise - walking, slide, feetLift);
    this.readDuck(t);
    this.readLane();
    this.readHands(p, s, scaledU, b.armSpan, t, dt, true);
    this.readSwings(rawPts, p, s, aspect, t, depth);
    this.readArmPoses(p, t, scaledU);
    this.readRun(p, kneesSeen, feetSeen, scaledU, t);
    this.readLegs(p, kneesSeen, feetSeen, scaledU, t);
    this.readPose(p, s, h, scaledU, hipsSeen, feetSeen);
    this.past.push({ t, x: this.offset * POSE_X, lift: this.lift, crouch: this.crouch, lane: this.lane, hands: { left: spot(this.raw.left), right: spot(this.raw.right) } });
    this.drift(t, dt, rawRise, rawSlide, sample);
  }

  /**
   * Whether they are standing still, by where the trunk was on the whole a moment ago and is on the
   * whole now. One picture to the next is no guide in a grainy one, and it is only while they stand
   * still that the grain can be measured.
   */
  private settleDown(t: number, raw: Points, unit: number) {
    const list = this.stance, ids: number[] = [LM.lShoulder, LM.rShoulder, LM.nose];
    list.push({ t, x: ids.reduce((n, i) => n + raw[i].x, 0) / 3 / unit, y: ids.reduce((n, i) => n + raw[i].y, 0) / 3 / unit });
    while (list.length && t - list[0].t > 0.7) list.shift();
    if (list.length < 6 || t - list[0].t < 0.45) { this.steady = false; return; }
    const half = list.length >> 1, middle = (part: typeof list, k: 'x' | 'y') => part.reduce((n, q) => n + q[k], 0) / part.length;
    const a = list.slice(0, half), b = list.slice(half);
    this.steady = !this.jumping && !this.ducking && this.cadence === 0 && Math.hypot(middle(a, 'x') - middle(b, 'x'), middle(a, 'y') - middle(b, 'y')) < 0.045;
  }

  /** Both feet are flat on the floor, so where they are in the picture says where it is. */
  private findFloor(p: Points, clearly: boolean, u: number) {
    const { ay } = this.latestSample!, apart = Math.abs(p[LM.lAnkle].y - p[LM.rAnkle].y);
    if (clearly && !this.view && !this.jumping && !this.ducking && this.cadence === 0 && this.crouch < 0.12 && apart < 0.1 * u && Math.max(this.legSpeed.left, this.legSpeed.right) < 0.5) this.ground.stand(u, ay);
  }

  /** A length in the picture as it is in the room. A camera that looks down sees a hand held out in front as lower than it is. */
  private level(x: number, y: number, z: number) {
    const v = this.view;
    return v ? { x: v.across.x * x + v.up.x * y + v.near.x * z, y: v.across.y * x + v.up.y * y + v.near.y * z, z: v.across.z * x + v.up.z * y + v.near.z * z } : { x, y, z };
  }

  /**
   * How far a point has risen, in torso lengths. Someone walking towards the camera grows
   * away from the horizon, so a small child's shoulders sink in the picture as if ducking.
   * Where the horizon lies depends on how the camera is tilted, so this works the rise out
   * with and without that growth and believes only the part both agree on.
   */
  private liftOf(y: number, was: number) {
    const u = this.base!.unit, plain = (y - was) / u, d = this.scale - 1;
    if (this.ground.horizon !== null) return this.ground.rise(y, was, this.scale, u);
    if (Math.abs(d) < 0.03) return plain;
    const s = 1 + d - Math.sign(d) * 0.03, grown = (y - 0.5 - (was - 0.5) * s) / (u * s);
    return plain * grown <= 0 ? 0 : Math.abs(plain) < Math.abs(grown) ? plain : grown;
  }

  /** How far the player has folded down. Uses the head too: small children duck by bowing. */
  private readDrop(m: Sample, shoulderLift: number, noseSeen: boolean) {
    const b = this.base!, head = noseSeen ? -this.liftOf(m.ny, b.ny) : -shoulderLift;
    const drop = (Math.max(-shoulderLift, head) - shoulderLift) / 2;
    this.taller = 0;
    if (!m.feetSeen || !b.hasFeet) return drop;
    // With the feet in view, shoulders-to-floor is the body's own height wherever it stands.
    this.taller = ((m.sy - m.ay) / this.scale - (b.sy - b.ay)) / b.unit;
    const folded = Math.max(0, 0.05 - this.taller * 1.1);
    // After walking nearer or further, where the shoulders are in the picture says little.
    return Math.abs(this.scale - 1) > 0.05 ? folded : Math.min(drop, folded);
  }

  /**
   * Leg length sets how far anyone can duck or jump. A toddler's legs are barely longer than
   * their torso, so they get smaller thresholds, whoever they play beside. Adults measure 1.
   */
  private legs() {
    const b = this.base!;
    return b.hasHips && b.hasFeet ? clamp((b.hy - b.ay) / b.unit / 1.6, 0.7, 1) : 1;
  }
  private duckDepth() {
    const own = this.known?.duck ?? null;
    if (own !== null) return (0.34 * own) / this.sense('duck');
    const depth = 0.34 * this.legs();
    return Math.max(0.24, this.young ? Math.min(0.29, depth) : depth) / this.sense('duck');
  }

  /** Rejects momentary left/right MediaPipe swaps when arms cross near each other or across the chest. */
  private preventCrossoverSwap(raw: Points, leftId: number, rightId: number, midX: number, unit: number, t: number) {
    const prevL = this.held.get(leftId), prevR = this.held.get(rightId);
    if (!prevL || !prevR || t - prevL.t > 0.25 || t - prevR.t > 0.25) return;
    const curL = raw[leftId], curR = raw[rightId];
    if (curL.v < 0.25 || curR.v < 0.25) return;
    // Side-on, one arm is behind the other in the picture. Measured depth still tells them apart.
    const gap = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => Math.hypot(a.x - b.x, a.y - b.y, this.solid ? a.z - b.z : 0);
    const nearCross = gap(prevL, prevR) < unit * 0.95 || (!this.solid && (prevL.x > midX - unit * 0.15 || prevR.x < midX + unit * 0.15));
    if (!nearCross) return;
    const direct = gap(curL, prevL) + gap(curR, prevR);
    const swapped = gap(curL, prevR) + gap(curR, prevL);
    if (swapped + unit * 0.14 < direct) {
      raw[leftId] = curR;
      raw[rightId] = curL;
    }
  }

  private lose(t: number) {
    if (this.present) { this.present = false; this.framing = 'none'; this.build.forget(); this.resetSignals(); }
    if (!this.base) { this.status = 'searching'; this.progress = 0; this.settle = []; this.searchFrom = t; }
    for (const side of ['left', 'right'] as const) this.raw[side].visible = false;
  }

  private calibrate(t: number, m: Sample) {
    // Hips make jumps far more reliable, so hold out briefly for them (1.8s max so play starts quickly).
    if (!m.hipsSeen && t - this.searchFrom < 1.8) { this.settle = []; this.progress = 0; this.status = 'searching'; return; }
    this.status = 'settling';
    this.settle.push(m);
    // Sliding stability window: tolerates kid fidgeting without wiping progress back to zero on small wiggles.
    const wiggle = m.unit * (this.young ? 0.30 : 0.24);
    while (this.settle.length > 1 && Math.hypot(m.sx - this.settle[0].sx, m.sy - this.settle[0].sy) > wiggle) {
      this.settle.shift();
    }
    this.progress = clamp((t - this.settle[0].t) / this.settleTime, 0, 1);
    if (this.progress < 1) return;
    const med = (k: 'sx' | 'sy' | 'hx' | 'hy' | 'ky' | 'ay' | 'ny' | 'unit' | 'shoulderW' | 'armSpan' | 'tilt') => median(this.settle.map((q) => q[k]));
    this.base = {
      sx: med('sx'), sy: med('sy'), hx: med('hx'), hy: med('hy'), ky: med('ky'), ay: med('ay'), ny: med('ny'),
      unit: med('unit'), shoulderW: med('shoulderW'), armSpan: this.arm(med('armSpan')), headTilt: med('tilt'),
      hasHips: m.hipsSeen, hasFeet: m.feetSeen,
    };
    this.settle = [];
    this.resetSignals();
    this.freshBase();
    this.status = 'ready';
  }

  /** How long both parts of their arm are, in torso lengths: known, or as it looks. */
  private arm(looks: number) { return this.known ? clamp(this.known.upper + this.known.fore, 0.7, 1.4) : looks; }

  private sense(move: keyof Moves) { return this.sensitivity * this.moves[move] * (this.young ? 1.22 : 1); }

  private readJump(t: number, rise: number, slide: number, feet: number | null) {
    const k = this.sense('jump');
    if (!this.jumping) {
      // Both feet leaving the floor makes it certain; feet staying put means tiptoes.
      const trust = feet === null ? 1 : feet > 0.065 ? 0.75 : 1.45;
      const size = (this.known?.jump ?? Math.max(0.8, this.legs())) * this.hinted('jump');
      // Feet planted while the body gets taller: they were stooping when we measured them.
      const straightening = feet !== null && feet < 0.065 && this.taller > 0.24;
      if (!straightening && this.lift > (0.195 * trust * size) / k && rise > (0.82 * size) / k) {
        this.jumping = true;
        this.jumpAt = t;
        this.stats.jumps++;
        const direction: Lane = slide > 1 ? 1 : slide < -1 ? -1 : 0;
        const off = this.tookOff(t);
        // Bending the knees to spring off isn't a duck, even if it went as low as one. They are mostly upright again by now.
        if ((this.ducking || t - this.stoodAt < 0.2) && t - this.duckAt < WOUND) {
          this.stats.ducks = Math.max(0, this.stats.ducks - 1); this.past.undo('duck');
          if (this.ducking) { this.ducking = false; this.emit({ type: 'stand' }); }
        }
        this.lowSince = -1;
        this.past.start('jump', off);
        this.emit({ type: 'jump', direction }, off);
      }
    } else if (this.lift < 0.09 && t - this.jumpAt > 0.12) {
      this.jumping = false; this.landedAt = t; this.past.end('jump', t - SMOOTHING);
      this.emit({ type: 'land' });
    } else if (t - this.jumpAt > 1) {
      // Nobody hangs in the air this long: the player moved, so learn the new height.
      this.jumping = false; this.past.end('jump', t);
      if (this.base) {
        const delta = this.lift * this.base.unit;
        this.base.sy += delta; this.base.hy += delta; this.base.ny += delta;
        if (this.latestSample?.feetSeen) this.base.ay = this.latestSample.ay;
      }
      this.emit({ type: 'land' });
    }
  }

  /** When the feet left the floor: as the body passed its standing height, which is a little while before it is high enough to be a jump. */
  private tookOff(t: number) {
    const before = this.past.last, passed = 0.05;
    const at = before && before.lift < passed && this.lift > passed ? before.t + ((passed - before.lift) / (this.lift - before.lift)) * (t - before.t) : this.past.crossed((m) => m.lift, passed);
    return clamp(at ?? t, t - 0.25, t) - SMOOTHING;
  }
  private readDuck(t: number) {
    const enter = this.ducking ? this.duckFrom : this.duckDepth() * this.hinted('duck');
    if (!this.ducking && !this.jumping && this.drop > enter) {
      if (this.lowSince < 0) this.lowSince = t;
      // With a jump due, or just made, bent knees are most likely part of it. Give them a moment to straighten.
      if (t - this.lowSince < (this.bending(t) ? BEND : 0)) return;
      this.ducking = true;
      this.duckFrom = enter;
      this.duckAt = t;
      this.stats.ducks++;
      this.past.start('duck', this.lowSince - SMOOTHING);
      this.emit({ type: 'duck' }, this.lowSince - SMOOTHING);
    } else if (this.ducking && this.drop < enter * 0.62) {
      this.ducking = false; this.stoodAt = t; this.past.end('duck', t - SMOOTHING);
      this.emit({ type: 'stand' });
    }
    if (this.drop <= enter) this.lowSince = -1;
  }
  /** Bent knees would be the start of a jump, or the end of one. */
  private bending(t: number) {
    const h = this.hint;
    if (h?.move === 'duck' && h.near > 0 && t - h.at <= HINT_LASTS) return false;
    return t - this.landedAt < 0.3 || (h?.move === 'jump' && h.near > 0 && this.clock - h.at <= HINT_LASTS);
  }

  private readLane() {
    const step = (0.68 * (this.known?.step ?? 1)) / this.sense('step');
    // In a small room a full step may not fit, so a side is most of the way to its edge.
    const enter = Math.min(step, ...[this.reachOf(this.offset < 0 ? 'left' : 'right')].map((r) => (r === null ? step : Math.max(0.3, r * 0.65)))), exit = enter * 0.6;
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

  private readHands(p: Points, s: { x: number; y: number }, u: number, armSpan: number, t: number, dt: number, live: boolean) {
    // Guessed depth counts for less than what the camera can see.
    const deep = this.solid ? 1 : 0.6;
    const ox = this.base?.sx ?? s.x, oy = this.base?.sy ?? s.y;
    const body = this.body, moved = t - body.t < 0.2;
    const bx = moved ? (s.x - body.x) / u / dt : 0, by = moved ? (s.y - body.y) / u / dt : 0;
    const bodyK = 1 - Math.exp(-dt * (Math.hypot(bx, by) > Math.hypot(body.vx, body.vy) ? 75 : 28));
    // Crouching folds the trunk up, so it looks shorter than it is. Shoulders stay as wide as ever, and a trunk is longer than they are.
    const size = Math.max(u, 1.2 * Math.abs(p[LM.rShoulder].x - p[LM.lShoulder].x));
    this.body = { x: s.x, y: s.y, vx: body.vx + (bx - body.vx) * bodyK, vy: body.vy + (by - body.vy) * bodyK, t };
    for (const side of ['left', 'right'] as const) {
      const L = side === 'left';
      const w = p[L ? LM.lWrist : LM.rWrist], e = p[L ? LM.lElbow : LM.rElbow], sh = p[L ? LM.lShoulder : LM.rShoulder];
      const r = this.raw[side];
      r.visible = w.v > 0.35; r.sure = w.v;
      if (!r.visible) { r.vx = r.vy = r.vz = 0; r.armed = true; continue; }
      // Extend slightly past the wrist to reach the palm.
      const x = (w.x + (w.x - e.x) * 0.2 - ox) / u, y = (w.y + (w.y - e.y) * 0.2 - oy) / u, z = this.level(w.x - sh.x, w.y - sh.y, w.z - sh.z).z / u;
      let velK = 1 - Math.exp(-dt * 28);
      // Coming back into sight a little way from where it was thought to be isn't a movement.
      const back = t - this.truly[side].guess < 0.07 && !this.guessed[side];
      if (t - r.t < 0.2 && !back) {
        // Believe a burst of speed at once, since a quick throw lasts three or four camera frames.
        velK = 1 - Math.exp(-dt * (Math.hypot(x - r.x, y - r.y, (z - r.z) * deep) / dt > r.speed ? 75 : 28));
        r.vx += ((x - r.x) / dt - r.vx) * velK; r.vy += ((y - r.y) / dt - r.vy) * velK; r.vz += ((z - r.z) / dt - r.vz) * velK;
        this.stats.reach += Math.hypot(x - r.x, y - r.y);
      }
      // Normalize arm extension by the player's own arm span so kids with shorter arms get full 0..1 reach.
      const reach = Math.hypot((w.x - sh.x) / u, (w.y - sh.y) / u, z * deep) / Math.max(0.82, armSpan);
      const extend = back ? r.extend : (reach - r.reach) / dt;
      r.extend += (extend - r.extend) * velK;
      r.x = x; r.y = y; r.z = z; r.t = t; r.fromX = (x * u + ox - s.x) / size; r.fromY = (y * u + oy - s.y) / size; r.reach = reach;
      r.trail.push({ t, x, y });
      while (r.trail.length && t - r.trail[0].t > 0.3) r.trail.shift();
      const speed = Math.hypot(r.vx, r.vy, r.vz * deep);
      r.prevSpeed = r.speed;
      r.speed = speed;
      // A duck or a hop carries the hands along with it. Only the arm's own speed makes a throw.
      const arm = Math.min(speed, Math.hypot(r.vx - this.body.vx, r.vy - this.body.vy, r.vz * deep));
      const fast = (3.5 * (this.known?.throw ?? 1) * this.hinted('throw')) / this.sense('throw');
      // Nobody whips an arm at twice that speed by accident, so a straight-armed fling counts too.
      const flung = r.extend > (this.young ? 1.0 : 1.4) || arm > fast * 2.1;
      // When depth is measured, a hand being drawn back is seen for what it is, and the throw is still to come.
      const onward = !this.solid || (r.vz > 2 && r.vz > Math.abs(r.vy));
      // Where a hand must be by now is good enough to show, but nothing starts with a guess.
      const real = !this.guessed[side] && !back;
      if (live && real && r.armed && arm > fast && flung && onward && t - r.thrown > 0.35) {
        r.armed = false;
        r.thrown = t;
        this.throwAt = t;
        this.stats.throws++;
        const before = r.trail.filter((q) => t - q.t > 0.11);
        const aim = before.length ? { x: avg(before, 'x'), y: avg(before, 'y') } : { x, y };
        this.emit({ type: 'throw', hand: side, aim, power: clamp(speed / 9, 0.3, 1.5), ago: 0 });
      } else if (arm < fast * 0.55) r.armed = true;

      // Kids have a proportionally taller head above shoulders, so allow nose-level raises in Kids mode.
      const raised = w.y > p[LM.nose].y + u * (this.young ? 0.0 : 0.06);
      if (live && real && raised && !r.raised) this.emit({ type: 'handUp', hand: side });
      if (real) r.raised = raised;
    }
  }

  /**
   * Measures full arm swings from the unsmoothed wrists, relative to the shoulders so a step or a lean doesn't count.
   *
   * One camera reads an arm swung in front of it very finely. With two, a second reader follows the
   * stroke in three dimensions, and has the only say when the player is side-on or the arm is out of sight.
   * Two hands on a bat are read as the one thing they are, by a reader of their own.
   */
  private readSwings(raw: Points, p: Points, s: { x: number; y: number }, aspect: number, t: number, depth: Depth | null) {
    const { unit, armSpan } = this.base!, u = unit * this.scale, lens = this.view?.lens ?? LENS, axis = { axisX: (aspect / 2 - s.x) / u, axisY: (0.5 - s.y) / u, distance: lens / u };
    const away = Math.abs(p[LM.lShoulder].z - p[LM.rShoulder].z), deepU = this.view?.unit ?? u, sideOn = !!depth && away > Math.abs(p[LM.rShoulder].x - p[LM.lShoulder].x);
    const middle = { t, x: s.x, y: s.y, z: (p[LM.lShoulder].z + p[LM.rShoulder].z) / 2, u: deepU };
    /** A wrist from the middle of the shoulders. Measured depth also says how much nearer things have grown in the picture. */
    const place = (l: { x: number; y: number; z: number }, f = middle): DeepPoint => {
      const z = l.z - f.z, near = depth ? 1 - z / lens : 1;
      return { t: f.t, ...this.level(((l.x - aspect / 2) * near + aspect / 2 - f.x) / f.u, ((l.y - 0.5) * near + 0.5 - f.y) / f.u, z / f.u), ...(depth && { across: depth.across }) };
    };
    const now: Record<Side, BatHand | null> = { left: null, right: null };
    for (const side of ['left', 'right'] as const) {
      const w = raw[side === 'left' ? LM.lWrist : LM.rWrist], blind = !!depth?.hidden[side];
      if (w.v < 0.3 || !this.raw[side].visible) continue;
      now[side] = { ...place(w), sure: blind ? 0.3 : w.v, ...(depth && { blind, high: depth.high[side], early: depth.early }) };
      this.keepTruth(side, now[side]!, t);
    }
    if (depth) {
      for (const l of depth.late) {
        const was = this.reported.find((f) => Math.abs(f.t - l.t) < 1e-4);
        if (!was) continue;
        const again = (side: Side): BatHand | null => { const h = was.hands[side], w = l.wrist[side]; return h && { ...h, ...place({ x: w.x * aspect, y: 1 - w.y, z: -(w.z ?? 0) * aspect }, was), high: l.high[side], early: false }; };
        const left = again('left'), right = again('right'), grip = this.bat.fix(left, right);
        if (left) this.deepSwings.left.fix(left);
        if (right) this.deepSwings.right.fix(right);
        if (grip) this.deepSwings.bat.fix(grip);
      }
      if (depth.early) { this.reported.push({ ...middle, hands: now }); if (this.reported.length > 12) this.reported.shift(); }
    }
    const grip = this.bat.follow(now.left, now.right);
    for (const what of ['bat', 'left', 'right'] as const) {
      let flat: Omit<Swing, 'both'> | null = null, at: DeepPoint | null;
      if (what === 'bat') {
        at = grip;
        if (at) flat = this.swings.bat.push({ t, x: at.x, y: at.y, z: at.z }, { shoulderX: 0, shoulderY: 0, arm: armSpan, ...axis });
      } else {
        at = now[what];
        const w = raw[what === 'left' ? LM.lWrist : LM.rWrist], sh = p[what === 'left' ? LM.lShoulder : LM.rShoulder];
        if (w.v >= 0.3) flat = this.swings[what].push({ t, x: (w.x - s.x) / u, y: (w.y - s.y) / u, z: (w.z - sh.z) / u }, { shoulderX: (sh.x - s.x) / u, shoulderY: (sh.y - s.y) / u, arm: armSpan, ...axis });
      }
      if (!at) continue;
      let swing = flat;
      if (depth) {
        if (sideOn || at.blind) this.deepAt[what] = t;
        swing = this.agree(what, flat, this.deepSwings[what].push(at, what === 'bat'), at.z, t);
      }
      if (!swing) continue;
      const when = t - swing.ago, both = what === 'bat';
      // What matters is whose hands were on it at its fastest. A throwing hand often finishes up beside the other one.
      if (this.bat.heldAt(when) !== both || when - this.strokeAt[what] < (depth ? 0.3 : 0) || (!both && when - this.batAt < 0.25)) continue;
      this.strokeAt[what] = when;
      if (!both && !this.reallyMoved(what, swing.speed, t)) continue;
      if (!both) { this.emit({ type: 'swing', hand: what, both, ...swing }); continue; }
      if (when - this.batAt < 0.25) continue;
      this.batAt = when;
      const bat = depth && this.bat.swing(when, swing.speed);
      this.emit({ type: 'swing', hand: this.raw.left.speed > this.raw.right.speed ? 'left' : 'right', both, ...swing, ...(bat && { bat }) });
    }
  }

  private keepTruth(side: Side, at: DeepPoint, t: number) {
    const it = this.truly[side], was = it.at;
    it.fast = it.fast.filter((f) => t - f.t < 0.6);
    if (this.guessed[side]) { it.guess = t; it.at = null; return; }
    if (was && t - was.t < 0.12 && t > was.t) it.fast.push({ t, v: Math.hypot(at.x - was.x, at.y - was.y, at.z - was.z) / (t - was.t) });
    it.at = at;
  }
  /** A stroke that was partly guessed counts when the hand was seen moving like that on one side of the gap or the other. */
  private reallyMoved(side: Side, speed: number, t: number) { const { guess, fast } = this.truly[side]; return t - guess > 0.6 || fast.some((f) => f.v > speed * REAL); }

  /**
   * Settles what a stroke was when two cameras watched it. Facing the main camera, a hand going back
   * for an overarm throw rises in its picture just as an underarm roll does, so it can't be believed
   * until the measured path has had its say. It is still used for a stroke that only it caught.
   */
  private agree(side: Reader, flat: Omit<Swing, 'both'> | null, found: Omit<Swing, 'both'> | null, z: number, t: number) {
    // Side-on or out of sight, what the main camera makes of an arm means nothing.
    if (t - this.deepAt[side] < 0.4) { this.flat[side] = null; return found; }
    const was = this.flat[side];
    if (flat && (!was || flat.speed > was.swing.speed)) this.flat[side] = { swing: flat, t };
    const now = this.flat[side];
    if (!now) return found;
    const aged = { ...now.swing, ago: now.swing.ago + t - now.t };
    if (found) {
      this.flat[side] = null;
      // It reads the line of an underarm roll more finely than anything else can, but how fast is for the other one to say.
      return found.style === 'under' && aged.style === 'under' ? { ...aged, speed: found.speed, forward: found.forward, release: found.release, sure: found.sure } : found;
    }
    const waited = t - now.t;
    if (waited < 0.1 || (waited < 0.4 && (this.deepSwings[side].moving || this.deepSwings[side].holding))) return null;
    this.flat[side] = null;
    // A roll finishes out in front. A hand that rose behind the shoulder was only being drawn back.
    if (aged.style === 'under' && z < 0.2) return null;
    // Nothing thrown goes backwards, and a bat hardly does.
    const came = this.deepSwings[side].came(t - aged.ago);
    return came !== null && came < (aged.style === 'side' ? -0.3 : 0.25) ? null : aged;
  }

  private readArmPoses(p: Points, t: number, u: number) {
    const { left, right } = this.raw;
    const up = left.visible && right.visible && left.raised && right.raised;
    if (!up) { this.upSince = t; this.handsUp = false; }
    else if (!this.handsUp && t - this.upSince > 0.1) { this.handsUp = true; this.emit({ type: 'handsUp' }); }

    const level = (w: number, s: number) => Math.abs(p[w].y - p[s].y) < u * (this.young ? 0.38 : 0.32);
    const minReach = this.young ? 0.64 : 0.7;
    const minSpan = Math.min(2.0, this.base!.armSpan * (this.young ? 1.65 : 1.8));
    const out = left.visible && right.visible && left.reach > minReach && right.reach > minReach && right.x - left.x > minSpan && level(LM.lWrist, LM.lShoulder) && level(LM.rWrist, LM.rShoulder);
    if (!out) { this.outSince = t; this.armsOut = false; }
    else if (!this.armsOut && t - this.outSince > 0.12) { this.armsOut = true; this.emit({ type: 'armsOut' }); }

    const gap = left.visible && right.visible ? Math.hypot(left.x - right.x, left.y - right.y) : 1;
    if (gap < 0.3 && this.handDistance >= 0.3 && Math.max(left.speed, right.speed) > 1.2) this.emit({ type: 'clap' });
    this.handDistance = gap < 0.3 ? gap : gap > 0.55 ? gap : this.handDistance;
  }

  private readRun(p: Points, kneesSeen: boolean, feetSeen: boolean, u: number, t: number) {
    const scale = (this.young ? 0.85 : 1) / this.moves.run;
    if (kneesSeen) this.stepOn('knees', (p[LM.lKnee].y - p[LM.rKnee].y - this.base!.ky) / u, 0.07 * scale, t);
    if (this.raw.left.visible && this.raw.right.visible) this.stepOn('arms', (p[LM.lWrist].y - p[LM.rWrist].y) / u, 0.2 * scale, t);
    if (!kneesSeen && !this.jumping) this.stepOn('bob', this.lift, 0.035 * scale, t, 0.5);
    if (kneesSeen) this.treads.read((p[LM.lKnee].y - p[LM.rKnee].y - this.base!.ky) / u, feetSeen ? (p[LM.lAnkle].y - p[LM.rAnkle].y) / u : null, 0.07 * scale, this.steady, t);
    else if (!this.jumping) this.treads.bob(this.lift, 0.017 * scale, t);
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

  /**
   * The speed of each knee and foot, measured from the hip above it so that a hop, a lean or a
   * step sideways moves nothing. It is taken across a few readings, since one reading to the next
   * is mostly the camera's own jitter.
   */
  private readLegs(p: Points, kneesSeen: boolean, feetSeen: boolean, u: number, t: number) {
    this.legsSeen = kneesSeen;
    const hip = { x: (p[LM.lHip].x + p[LM.rHip].x) / 2, y: (p[LM.lHip].y + p[LM.rHip].y) / 2, z: (p[LM.lHip].z + p[LM.rHip].z) / 2 };
    const floor = Math.min(p[LM.lAnkle].y, p[LM.rAnkle].y);
    const foot = (id: number, side: Side): FootState => ({ down: !this.jumping && p[id].y - floor < 0.09 * u && this.legSpeed[side] < 0.55, x: (p[id].x - hip.x) / u, y: (p[id].y - hip.y) / u, z: this.solid ? this.level(p[id].x - hip.x, p[id].y - hip.y, p[id].z - hip.z).z / u : null, t });
    this.feet = feetSeen ? { left: foot(LM.lAnkle, 'left'), right: foot(LM.rAnkle, 'right') } : null;
    const idle = this.legIdle, step = clamp(t - (this.legTrail.left[this.legTrail.left.length - 1]?.t ?? t), 0, 0.1) / 2;
    if (this.steady) this.legKnown += step * 2;
    for (const [side, hip, knee, ankle] of [['left', LM.lHip, LM.lKnee, LM.lAnkle], ['right', LM.rHip, LM.rKnee, LM.rAnkle]] as const) {
      const trail = this.legTrail[side];
      if (!kneesSeen) { trail.length = 0; this.legSpeed[side] = 0; continue; }
      const now = { t, kx: p[knee].x - p[hip].x, ky: p[knee].y - p[hip].y, ax: p[ankle].x - p[hip].x, ay: p[ankle].y - p[hip].y, foot: feetSeen };
      while (trail.length && t - trail[0].t > 0.3) trail.shift();
      // The oldest reading that is no more than a sixth of a second old.
      const was = trail.find((q) => t - q.t <= 0.17);
      trail.push(now);
      if (!was || t - was.t < 0.05) continue;
      const gap = t - was.t, kneeV = Math.hypot(now.kx - was.kx, now.ky - was.ky) / gap / u;
      // A foot travels further than the knee above it for the same step.
      const footV = now.foot && was.foot ? (Math.hypot(now.ax - was.ax, now.ay - was.ay) / gap / u) * 0.6 : 0;
      // A grainy picture makes legs seem to move when they don't. How much was measured while they stood still.
      const seems = Math.max(kneeV, footV), v = Math.sqrt(Math.max(0, seems * seems - (idle * 1.7) ** 2));
      // It settles where a quarter of the readings are below it, so a few real steps hardly shift it.
      if (this.steady) this.legIdle = clamp(this.legIdle + (seems > idle ? (this.legKnown < 1.5 ? 0.35 : 0.15) : -0.4) * step, 0, 0.55);
      this.legSpeed[side] += (v - this.legSpeed[side]) * (1 - Math.exp(-Math.min(0.2, t - trail[trail.length - 2].t) / 0.1));
    }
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
    pose.x = this.offset * POSE_X;
    pose.lift = this.jumping || this.lift > 0.16 ? Math.max(0, this.lift) : 0;
    pose.crouch = this.jumping ? 0 : this.crouch < 0.08 ? 0 : this.crouch;
    pose.lean = hipsSeen ? clamp((s.x - h.x) / Math.max(0.3 * u, s.y - h.y), -0.8, 0.8) : 0;
    const l = p[LM.lShoulder], r = p[LM.rShoulder];
    const across = r.x - l.x, away = l.z - r.z;
    pose.roll = clamp(Math.atan2(r.y - l.y, Math.max(0.05, this.solid ? Math.hypot(across, away) : across)), -0.6, 0.6);
    // Leave small turns out: nobody stands perfectly square, and shape games compare against someone who does.
    const turn = this.solid ? Math.atan2(away, across) : 0;
    pose.turn = clamp(Math.sign(turn) * Math.max(0, Math.abs(turn) - 0.3) * 1.25, -2, 2);
    pose.headTilt = clamp((p[LM.nose].x - s.x) / u, -0.6, 0.6);
    const torsoBand = (y: number) => clamp((y - (h.y - 0.2 * u)) / (0.3 * u), 0, 1) * clamp((s.y + 0.45 * u - y) / (0.35 * u), 0, 1);
    for (const side of ['left', 'right'] as const) {
      const L = side === 'left', limb = pose[side];
      const sh = p[L ? LM.lShoulder : LM.rShoulder], e = p[L ? LM.lElbow : LM.rElbow], w = p[L ? LM.lWrist : LM.rWrist];
      // How far this side's arm has crossed across the torso midline toward the opposite side.
      const crossOf = (pt: { x: number; y: number }) => clamp(((L ? pt.x - s.x : s.x - pt.x) / u + 0.12) / 0.55, 0, 1) * torsoBand(pt.y);
      if (this.solid) {
        const bone = (a: Points[number], b: Points[number]) => { const { x, y, z } = this.level(b.x - a.x, b.y - a.y, b.z - a.z); return normVec({ x, y, f: z }); };
        if (e.v > 0.35) limb.upper = bone(sh, e);
        if (w.v > 0.35 && e.v > 0.35) limb.lower = bone(e, w);
      } else if (e.v > 0.35) limb.upper = boneDir(e.x - sh.x, e.y - sh.y, e.z - sh.z, u * (this.known?.upper ?? 0.56), crossOf(e) * 0.5);
      if (!this.solid && w.v > 0.35 && e.v > 0.35) limb.lower = boneDir(w.x - e.x, w.y - e.y, w.z - e.z, u * (this.known?.fore ?? 0.5), Math.max(crossOf(w), crossOf(e) * 0.7) * 0.65);
      const foot = L ? pose.leftFoot : pose.rightFoot, sign = L ? -1 : 1;
      if (feetSeen && this.base) {
        const a = p[L ? LM.lAnkle : LM.rAnkle];
        foot.x = clamp((a.x - h.x) / u, -1.1, 1.1);
        const y = (a.y - this.base.ay) / u - pose.lift;
        foot.y = y > 0.12 ? Math.min(0.9, y) : 0;
        const hip = (p[LM.lHip].z + p[LM.rHip].z) / 2;
        foot.down = this.feet?.[side].down ?? false;
        foot.f = this.solid ? clamp(this.level(a.x - h.x, a.y - h.y, a.z - hip).z / u, -1.1, 1.1) : 0;
      } else { foot.x = sign * 0.26; foot.y = foot.f = 0; foot.down = false; }
    }
    if (this.poseFresh) {
      this.pose = clonePose(pose);
      this.poseFresh = false;
    }
  }

  /**
   * Automatic seamless recalibration:
   * 1. Gentle quiet drift tracks gradual leaning or edging closer/farther (including ankles & arm span).
   * 2. Fast scale/height recovery detects stepping significantly closer/farther or swapping adult <-> kid
   *    so players never get stuck ducking or floating.
   * 3. Lateral re-anchoring smoothly adopts a new standing center if the player settles in a new spot.
   */
  private drift(t: number, dt: number, rise: number, slide: number, m: Sample) {
    if (!this.autoRecenter) return;
    const b = this.base!;
    const lowVel = Math.abs(rise) < 0.22 && Math.abs(slide) < 0.3;
    if (!lowVel) this.stillSince = t;

    // Ducking shortens the torso without moving anyone closer, so go by the whole body's size.
    const scaleDiff = Math.abs(closeness(m, b) - 1);
    const quiet = lowVel && Math.abs(this.lift) < 0.28 && !this.ducking && !this.jumping;
    if (!quiet) this.quietSince = t;

    if (this.lane === 0 || !lowVel) this.offCenterSince = t;

    // Taller than the baseline with both feet on the floor: they were stooping or sitting back
    // when it was taken. Standing is the tallest anyone gets, so take the new height at once.
    // Raised arms pull the shoulders up with them, so wait until the hands are down.
    const handsDown = [this.raw.left, this.raw.right].every((h) => !h.visible || h.y < -0.3);
    const planted = this.taller > 0.14 && handsDown && !this.jumping && Math.abs(m.ay - b.ay) / b.unit < 0.1;
    if (!planted) this.tallSince = t;
    if (planted && t - this.tallSince > 0.3) {
      b.sy = m.sy; b.ny = m.ny; b.ay = m.ay;
      if (m.hipsSeen) { b.hy = m.hy; b.unit = m.unit; }
      b.shoulderW = m.shoulderW;
      this.scale = 1; this.tallSince = this.recenteredAt = t;
      return;
    }

    // 1. Distance / height / adult-to-kid swap recovery: if standing still at a noticeably different
    // scale or stuck at an offset height (not a brief deliberate duck), re-anchor swiftly.
    const stillFor = t - this.stillSince;
    const scaleRelocated = stillFor > 0.85 && scaleDiff > 0.18 && !this.jumping;
    // Someone holding a duck is still ducking. Without feet in view it could also be a step or a
    // nudged camera, so that waits less long before it becomes the new standing height.
    const patience = this.ducking ? (m.feetSeen && b.hasFeet ? 10 : 5) : 2.2;
    const stuckHeight = stillFor > patience && (Math.abs(this.lift) > 0.28 || this.ducking) && !this.jumping;
    if (scaleRelocated || stuckHeight) {
      const k = 1 - Math.exp(-dt * 3.4);
      b.sy += (m.sy - b.sy) * k; b.ny += (m.ny - b.ny) * k;
      if (m.hipsSeen) b.hy += (m.hy - b.hy) * k;
      if (m.feetSeen) { b.ay += (m.ay - b.ay) * k; b.ky += (m.ky - b.ky) * k; b.hasFeet = true; }
      b.unit += (m.unit - b.unit) * k;
      b.shoulderW += (m.shoulderW - b.shoulderW) * k;
      b.armSpan += (this.arm(m.armSpan) - b.armSpan) * k;
      if (stillFor > 1.2) {
        b.sx += (m.sx - b.sx) * k * 0.65;
        if (m.hipsSeen) b.hx += (m.hx - b.hx) * k * 0.65;
      }
      if (scaleDiff > 0.22 || stuckHeight) this.recenteredAt = t;
      return;
    }

    // 2. Lateral center recovery: if the player walked to a new spot and stands still there > 2.6s,
    // smoothly adopt that spot as their new center lane (skipped during active rounds so held lanes stay put).
    if (this.lateralAutoRecenter && this.lane !== 0 && t - this.offCenterSince > 2.6 && !this.jumping) {
      const k = 1 - Math.exp(-dt * 1.8);
      b.sx += (m.sx - b.sx) * k;
      if (m.hipsSeen) b.hx += (m.hx - b.hx) * k;
      this.recenteredAt = t;
    }

    // 3. Normal gentle standing drift (all vertical + scale metrics including ankles & arm span).
    if (!quiet || t - this.quietSince < 0.55) return;
    const k = 1 - Math.exp(-dt * 0.65);
    b.sy += (m.sy - b.sy) * k; b.ny += (m.ny - b.ny) * k;
    if (m.hipsSeen) b.hy += (m.hy - b.hy) * k;
    if (m.feetSeen) { b.ay += (m.ay - b.ay) * k; b.ky += (m.ky - b.ky) * k; b.hasFeet = true; }
    b.unit += (m.unit - b.unit) * k;
    b.shoulderW += (m.shoulderW - b.shoulderW) * k;
    b.armSpan += (this.arm(m.armSpan) - b.armSpan) * (k * 0.4);
    if (this.lane === 0) {
      b.sx += (m.sx - b.sx) * k * 0.4;
      if (m.hipsSeen) b.hx += (m.hx - b.hx) * k * 0.4;
    }
  }

  /**
   * How far ahead of the last picture to draw the body, in seconds. Only for a trunk that is seen well and
   * is going one way at a good pace: carried on from a wobble or through a turn it would overshoot. Moves
   * are read from what was seen, never from this.
   */
  private bodyLead(now: number) {
    const { x, was } = this.going, fast = Math.abs(x);
    if (fast < 0.5 || x * was <= 0 || now - this.last > 0.15) return 0;
    const slowing = fast < Math.abs(was) * 0.9;
    return BODY_LEAD * clamp((fast - 0.5) / 1.2, 0, 1) * clamp((this.clear.trunk - 0.5) / 0.35, 0, 1) * (slowing ? 0.3 : 1);
  }

  /** Where both cameras put the hands, in a game that wants nothing else from the second one. */
  place(hands: Record<Side, RoomHand | null> | null) { this.hands.left.room = hands?.left ?? null; this.hands.right.room = hands?.right ?? null; }

  /**
   * Call once per rendered frame. Cameras deliver about 30 frames a second, so
   * moving hands are carried forward along their velocity and the body pose
   * interpolates smoothly between camera readings.
   */
  tick(now: number, dt: number) {
    this.clock = now;
    if (this.present && this.last > 0) {
      const sampleLag = clamp(now - this.last, 0, 0.15);
      this.lag += (sampleLag - this.lag) * (1 - Math.exp(-dt * 4));
    }
    for (const side of ['left', 'right'] as const) {
      const r = this.raw[side], h = this.hands[side];
      // Extrapolate fast swings for instant feel, suppress lead when stationary or decelerating to kill overshoot.
      const leadScale = clamp((r.speed - 0.35) / 1.4, 0, 1);
      const decel = r.speed < r.prevSpeed * 0.92;
      const ahead = clamp(now - r.t, 0, 0.035) * leadScale * (decel ? 0.35 : 1);
      const x = r.x + r.vx * ahead, y = r.y + r.vy * ahead;
      if (r.visible && !h.visible) { h.x = x; h.y = y; h.fromX = r.fromX; h.fromY = r.fromY; }
      h.visible = r.visible && this.present; h.sure = r.sure;
      const k = 1 - Math.exp(-dt * (42 + 48 * leadScale));
      h.x += (x - h.x) * k; h.y += (y - h.y) * k; h.fromX += (r.fromX + x - r.x - h.fromX) * k; h.fromY += (r.fromY + y - r.y - h.fromY) * k;
      h.vx = r.vx; h.vy = r.vy; h.ahead = this.solid ? r.vz : null; h.out = this.solid ? r.z : null; h.speed = r.visible ? r.speed : 0;
      h.reach = r.reach; h.extend = r.visible ? r.extend : 0; h.raised = r.raised && h.visible;
    }
    if (this.present && !this.poseFresh) {
      const bodyK = 1 - Math.exp(-dt * 34);
      const limbK = 1 - Math.exp(-dt * 30);
      const { x, lean } = this.targetPose, ahead = this.bodyLead(now);
      this.targetPose.x = x + this.going.x * ahead; this.targetPose.lean = clamp(lean + this.going.lean * ahead * 0.7, -0.8, 0.8);
      blendPose(this.pose, this.targetPose, bodyK, limbK);
      this.targetPose.x = x; this.targetPose.lean = lean;
    }
  }
}

/** What a swing can be read from: either hand, or a bat held in both. */
type Reader = Side | 'bat';
const never = (): Record<Reader, number> => ({ left: -99, right: -99, bat: -99 });
type Points = Record<number, { x: number; y: number; z: number; v: number }>;
interface RawHand { x: number; y: number; z: number; fromX: number; fromY: number; vx: number; vy: number; vz: number; speed: number; prevSpeed: number; reach: number; extend: number; raised: boolean; visible: boolean; armed: boolean; sure: number; t: number; thrown: number; trail: { t: number; x: number; y: number }[] }

/** Shoulder widths of a step to the units a pose is in. */
export const POSE_X = 0.78;
/** The furthest ahead of the camera the body is drawn, in seconds. */
const BODY_LEAD = 0.03;
/** How far behind the body the smoothed readings run while it goes up or down, in seconds. */
const SMOOTHING = 0.025;
const spot = (h: RawHand) => (h.visible ? { x: h.x, y: h.y } : null);
/** How much of a stroke's speed has to have been seen, when part of it was guessed. */
const REAL = 0.4;
const NEITHER: Record<Side, boolean> = { left: false, right: false };
const vis = (l: RawLandmark) => l.visibility ?? 1;
const both = (p: Points, a: number, b: number) => p[a].v > SEEN && p[b].v > SEEN;
const mid = (p: Points, a: number, b: number) => ({ x: (p[a].x + p[b].x) / 2, y: (p[a].y + p[b].y) / 2 });
const avg = (list: { x: number; y: number }[], k: 'x' | 'y') => list.reduce((n, q) => n + q[k], 0) / list.length;

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) * 0.5;
}

/** Measures apparent upper+lower arm length in torso units when clearly visible, falling back smoothly. */
function measureArmSpan(p: Points, unit: number, fallback: number): number {
  let sum = 0, n = 0;
  for (const [sh, el, wr] of [[LM.lShoulder, LM.lElbow, LM.lWrist], [LM.rShoulder, LM.rElbow, LM.rWrist]] as const) {
    if (p[sh].v > SEEN && p[el].v > SEEN && p[wr].v > SEEN) {
      const upper = Math.hypot(p[el].x - p[sh].x, p[el].y - p[sh].y);
      const lower = Math.hypot(p[wr].x - p[el].x, p[wr].y - p[el].y);
      const total = (upper + lower) / unit;
      // Ignore severely foreshortened arms pointing straight at the camera.
      if (total > 0.72) { sum += total; n++; }
    }
  }
  return n ? clamp(sum / n, 0.82, 1.32) : fallback;
}

/**
 * How much bigger someone looks than at calibration. Torso and shoulders must agree: leaning
 * shortens only the torso and turning narrows only the shoulders, but distance changes both.
 */
function closeness(m: Sample, b: Baseline) {
  const across = m.shoulderW / b.shoulderW;
  if (!m.hipsSeen || !b.hasHips) return across;
  const down = m.unit / b.unit;
  return across > 1 && down > 1 ? Math.min(across, down) : across < 1 && down < 1 ? Math.max(across, down) : 1;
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

function rawHand(): RawHand { return { x: 0, y: -1, z: 0, fromX: 0, fromY: -1, vx: 0, vy: 0, vz: 0, speed: 0, prevSpeed: 0, reach: 1, extend: 0, raised: false, visible: false, armed: true, sure: 0, t: -1, thrown: -1, trail: [] }; }
function blankHand(): HandState { return { x: 0, y: -1, fromX: 0, fromY: -1, vx: 0, vy: 0, ahead: null, out: null, speed: 0, reach: 1, extend: 0, raised: false, visible: false, sure: 0 }; }
function blankStats(): MotionStats { return { jumps: 0, ducks: 0, dodges: 0, throws: 0, steps: 0, reach: 0 }; }
