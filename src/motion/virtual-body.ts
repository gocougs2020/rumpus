import { clamp } from './skeleton';
import { LENS, type Swing } from './swing';
import { LM, type Lane, type RawLandmark } from './types';

/**
 * A pretend player that outputs the same 33 landmarks a camera would. Keyboard
 * play and the unit tests both use it, so they exercise the real motion code.
 */
export class VirtualBody {
  lane: Lane = 0;
  duck = false;
  /** How deep a duck goes: 1 is a good low one. */
  depth = 1;
  run = false;
  /** Steps a second while it runs. */
  quick = 3;
  /** Hand targets in torso lengths from the shoulder centre, or null to hang. */
  left: { x: number; y: number } | null = null;
  right: { x: number; y: number } | null = null;
  /** What `throw` does: a straight punch, or the swing the game being played asks for. A catcher does neither, and nor does someone flying with their arms. */
  style: 'punch' | 'catch' | 'wings' | 'shot' | 'bow' | 'club' | 'disc' | 'kick' | Swing['style'] = 'punch';
  /** Where a swing is aimed, in degrees: right is positive, or higher and rising for a side swing. */
  aim = 0;
  /** Where it has shuffled to for a shot that is aimed with the feet, in the units of a step. */
  stand = 0;
  /** Where a bow points, from -1 to 1 each way. */
  point = { x: 0, y: 0 };
  /** Seconds into drawing a bow, or into swinging a club, or -1. */
  private pull = -1;
  private square = 0;
  /** How far back a club goes, from 0 to 1, when nobody is holding a key to say. */
  back = 0.7;
  /** The key that takes the club back is still down. */
  holding = false;
  private down = -1;
  private top = 0;
  private fore = false;

  /** Size of one torso in image heights: smaller is further from the camera. */
  constructor(public centre = 0.5, public unit = 0.2, public aspect = 16 / 9) {}

  private x = 0;
  private drop = 0;
  private air = -1;
  private hop = 0.55;
  private punch = { left: -1, right: -1 };
  /** Which leg is kicking, and for how long, or -1. */
  private boot = { side: 1, t: -1 };
  private stroke: { hand: 'left' | 'right'; style: Swing['style']; aim: number; t: number } | null = null;
  private phase = 0;
  private l = { x: -0.5, y: -1.05 };
  private r = { x: 0.5, y: -1.05 };

  /** @param height in torso lengths. */
  jump(height = 0.55) { if (this.air < 0) { this.air = 0; this.hop = height; } }
  throw(hand: 'left' | 'right') {
    if (this.style === 'catch' || this.style === 'wings') return;
    if (this.style === 'bow' || this.style === 'club' || this.style === 'disc' || this.style === 'shot') { if (this.pull < 0) { this.pull = 0; this.down = -1; this.fore = hand === 'left'; } return; }
    if (this.style === 'kick') { if (this.boot.t < 0) this.boot = { side: hand === 'left' ? -1 : 1, t: 0 }; return; }
    if (this.style !== 'punch') this.stroke ??= { hand, style: this.style, aim: this.aim, t: 0 };
    else if (this.punch[hand] < 0) this.punch[hand] = 0;
  }

  /** Goes back to how this game starts a stroke, and points straight ahead for a moment, as anyone does while they get ready. */
  settle() { this.pull = this.down = -1; this.holding = false; this.square = 0.7; this.stand = 0; }

  /** Holds a bow up in front of it, and draws it when told to. */
  private holdBow(dt: number) {
    // One that was asked for while they were still getting ready waits until they are.
    this.square = Math.max(0, this.square - dt); if (this.pull >= 0 && !this.square) this.pull += dt;
    if (this.pull > 3) this.pull = -1;
    const on = this.square > 0 ? 0 : 1, x = -0.3 + this.point.x * 0.42 * on, y = 0.28 + this.point.y * 0.3 * on, k = this.pull < 0 ? 0 : clamp(this.pull / 0.35, 0, 1);
    this.left = { x, y }; this.right = { x: x + 0.06 + (0.24 - x) * k, y: y + (0.2 - y) * k };
  }

  /** Holds a club low in both hands. It goes back for as long as the key is held, or as far as `back`, and then swings through. */
  private holdClub(dt: number) {
    const ease = (t: number, time: number) => { const k = clamp(t / time, 0, 1); return k * k * (3 - 2 * k); };
    let a = 0;
    // One that was asked for while they were still getting ready waits until they are.
    this.square = Math.max(0, this.square - dt);
    if (this.pull >= 0 && !this.square) {
      this.pull += dt;
      if (this.down < 0) { const far = this.holding ? 2.3 : this.back * 2.2; a = this.top = Math.min(far, this.pull * (this.holding ? 1.25 : 2.6)); if (!this.holding && a >= far) this.down = 0; }
      else { this.down += dt; a = (this.top - (this.top + Math.min(this.top, 1.6)) * ease(this.down - 0.06, 0.34)) * (1 - ease(this.down - 0.7, 0.4)); if (this.down > 1.15) this.pull = -1; }
    }
    const x = this.x + Math.sin(a) * 0.95, y = 0.05 - Math.cos(a) * 1.2;
    this.left = { x: x - 0.05, y }; this.right = { x: x + 0.05, y };
  }
  /** Holds a disc across the body, and throws it backhand, or forehand after bringing it out to the other side. */
  private holdDisc(dt: number) {
    this.square = Math.max(0, this.square - dt); if (this.pull >= 0 && !this.square) this.pull += dt;
    // Moving over to the other side has to be slow, or it would look like a throw itself.
    const { pull: t, fore } = this, ease = (from: number, time: number) => { const k = clamp((t - from) / time, 0, 1); return k * k * (3 - 2 * k); }, out = fore ? ease(0, 0.95) : 0, sweep = ease(fore ? 1.15 : 0.08, 0.3);
    this.left = null; this.right = { x: this.x - 0.6 + (fore ? 1.85 * out - 1.7 * sweep : 1.8 * sweep), y: -0.4 + 0.2 * sweep };
    if (t > (fore ? 2.4 : 1.3)) this.pull = -1;
  }
  /** Holds a ball at the chest. The knees bend for as long as the key is held, and then both arms push the ball up and stay there for a moment. */
  private holdShot(dt: number) {
    if (this.pull >= 0) { this.pull += dt; if (this.down < 0 && !this.holding && this.pull > 0.34) this.down = 0; else if (this.down >= 0) this.down += dt; if (this.down > 0.95) this.pull = this.down = -1; }
    const k = this.down < 0 ? 0 : clamp(this.down / 0.16, 0, 1); this.duck = this.pull >= 0 && this.down < 0; this.depth = 0.75;
    for (const side of ['left', 'right'] as const) this[side] = { x: this.x + (side === 'left' ? -0.14 : 0.14), y: -0.3 - this.drop * 0.5 + 1.55 * k };
  }
  /** Lets go of the key that is taking a club back, or bending the knees for a shot. */
  release() { if (!this.holding) return; this.holding = false; if (this.style === 'shot') return; if (this.pull > 0 && this.down < 0) this.down = 0; else if (!this.pull) this.pull = -1; }

  /** Crouches like a catcher with one glove up and the other hand out of the way. x and y run from -1 to 1: across the body, and from the knees up to the face. */
  crouchWith(x: number, y: number) {
    this.duck = true;
    // Hand targets count from where the shoulders are standing up, and crouching brings them down.
    this.left = { x: x * 0.55, y: y * 0.45 - 0.35 - this.drop * 0.7 };
    this.right = { x: 0.45, y: -1.15 - this.drop * 0.7 };
  }

  /** Holds both arms out as wings. x tips them and y raises or lowers both, from -1 to 1. */
  flyWith(x: number, y: number) {
    const a = x * 0.5, up = 0.05 + y * 0.68;
    this.left = { x: -1.15 * Math.cos(a), y: 1.15 * Math.sin(a) + up }; this.right = { x: 1.15 * Math.cos(a), y: -1.15 * Math.sin(a) + up };
  }

  step(dt: number): RawLandmark[] {
    const ease = (rate: number) => 1 - Math.exp(-dt * rate);
    this.x += (this.lane * 0.95 + this.stand - this.x) * ease(16);
    this.drop += ((this.duck ? this.depth : 0) - this.drop) * ease(18);
    if (this.style === 'bow') this.holdBow(dt); else if (this.style === 'club') this.holdClub(dt); else if (this.style === 'disc') this.holdDisc(dt); else if (this.style === 'shot') this.holdShot(dt);
    let lift = 0;
    if (this.air >= 0) {
      this.air += dt / 0.55;
      if (this.air >= 1) this.air = -1; else lift = 4 * this.hop * this.air * (1 - this.air);
    }
    if (this.run) this.phase += dt * Math.PI * this.quick; else this.phase = 0;
    const kick = this.run ? Math.sin(this.phase) * 0.3 : 0;
    lift += this.run ? Math.abs(Math.sin(this.phase)) * 0.07 : 0;

    if (this.boot.t >= 0 && (this.boot.t += dt) > 0.7) this.boot.t = -1;
    // Up quickly, and down again.
    const up = this.boot.t < 0 ? 0 : Math.sin(Math.min(1, this.boot.t < 0.2 ? this.boot.t / 0.4 : 0.5 + (this.boot.t - 0.2)) * Math.PI), boot = (side: number) => (side === this.boot.side ? up : 0);

    const U = this.unit, a = this.aspect;
    const out: RawLandmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0 }));
    const floor = 0.5 + 2.1 * U;
    const put = (i: number, x: number, y: number, z = 0) => { out[i] = { x: this.centre + (x * U) / a, y: floor - y * U, z: (-z * U) / a, visibility: 0.99 }; };
    const hip = 1.75 - this.drop * 0.5 + lift, sh = hip + 1 - this.drop * 0.2, x = this.x;
    put(LM.nose, x, sh + 0.55, 0.3); put(LM.lEar, x - 0.16, sh + 0.58); put(LM.rEar, x + 0.16, sh + 0.58);
    put(LM.lShoulder, x - 0.38, sh); put(LM.rShoulder, x + 0.38, sh);
    put(LM.lHip, x - 0.22, hip); put(LM.rHip, x + 0.22, hip);
    put(LM.lKnee, x - 0.25, 0.9 - this.drop * 0.15 + lift + Math.max(0, kick) + boot(-1) * 0.5); put(LM.rKnee, x + 0.25, 0.9 - this.drop * 0.15 + lift + Math.max(0, -kick) + boot(1) * 0.5);
    put(LM.lAnkle, x - 0.26, 0.1 + lift + Math.max(0, kick) + boot(-1)); put(LM.rAnkle, x + 0.26, 0.1 + lift + Math.max(0, -kick) + boot(1));

    const hand = (side: 'left' | 'right', s: number) => {
      const target = this[side], h = side === 'left' ? this.l : this.r;
      // Targets are relative to the starting spot; hanging arms follow the body.
      const tx = target ? target.x : x + s * 0.5, ty = target ? target.y : -1.05 + s * -kick * 0.4 + (sh - 2.75);
      h.x += (tx - h.x) * ease(30); h.y += (ty - h.y) * ease(30);
      let z = 0;
      if (this.punch[side] >= 0) {
        this.punch[side] += dt / 0.28;
        if (this.punch[side] >= 1) this.punch[side] = -1; else z = Math.sin(this.punch[side] * Math.PI) * 1.5;
      }
      const sx = x + s * 0.38;
      // Keep the hand within arm's length.
      const dx = h.x - sx, dy = h.y - (sh - 2.75), d = Math.hypot(dx, dy) || 1, r = Math.min(1, 1.6 / d);
      const wx = sx + dx * r, wy = sh + dy * r;
      const bend = clamp(1.1 - d, 0, 1) * 0.35;
      const ex = (sx + wx) / 2 + s * bend, ey = (sh + wy) / 2 - bend;
      put(side === 'left' ? LM.lElbow : LM.rElbow, ex, ey, z / 2);
      put(side === 'left' ? LM.lWrist : LM.rWrist, wx - (wx - ex) * 0.17, wy - (wy - ey) * 0.17, z);
      put(side === 'left' ? LM.lIndex : LM.rIndex, wx, wy, z);
    };
    hand('left', -1); hand('right', 1);
    if (this.stroke) {
      const k = this.stroke, L = k.hand === 'left', at = strokeAt(k.style, (k.t += dt), k.aim, L ? -1 : 1);
      if (!at) this.stroke = null;
      else for (const [id, along] of [[L ? LM.lElbow : LM.rElbow, 0.5], [L ? LM.lWrist : LM.rWrist, 1], [L ? LM.lIndex : LM.rIndex, 1.15]] as const) {
        // As through a real lens: nearer things are bigger and further from the middle of the picture.
        const s = out[L ? LM.lShoulder : LM.rShoulder], near = 1 / (1 - (at.z * along * U) / LENS);
        out[id] = { x: 0.5 + (s.x + (at.x * along * U) / a - 0.5) * near, y: 0.5 + (s.y - at.y * along * U - 0.5) * near, z: (-at.z * along * U) / a, visibility: 0.99 };
      }
    }
    return out;
  }
}

/** A straight arm part-way through a swing, in torso lengths from the shoulder. z is towards the camera. */
function strokeAt(style: Swing['style'], t: number, aim: number, s: 1 | -1) {
  const ease = (from: number, time: number) => { const k = clamp((t - from) / time, 0, 1); return k * k * k * (10 - 15 * k + 6 * k * k); };
  const ARM = 1.1, tilt = (aim * Math.PI) / 180;
  if (style === 'under') {
    if (t > 0.72) return null;
    const turn = -0.6 * ease(0, 0.24) + 2.2 * ease(0.24, 0.4);
    return { x: Math.sin(turn) * Math.sin(tilt) * ARM, y: -Math.cos(turn) * ARM, z: Math.sin(turn) * Math.cos(tilt) * ARM };
  }
  if (style === 'over') {
    if (t > 0.5) return null;
    const turn = -0.4 + 2.7 * ease(0.08, 0.34), y = Math.cos(turn) * ARM;
    return { x: (ARM - y) * Math.tan(tilt) * 0.9, y, z: Math.sin(turn) * ARM };
  }
  if (t > 0.36) return null;
  const along = 0.75 - 1.7 * ease(0.03, 0.26);
  return { x: s * along, y: -0.5 + aim * 0.016 + (0.35 - along) * Math.tan(tilt * 0.6), z: 0.4 };
}
