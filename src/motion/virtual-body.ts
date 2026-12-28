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
  /** Hand targets in torso lengths from the shoulder centre, or null to hang. */
  left: { x: number; y: number } | null = null;
  right: { x: number; y: number } | null = null;
  /** What `throw` does: a straight punch, or the swing the game being played asks for. A catcher does neither. */
  style: 'punch' | 'catch' | Swing['style'] = 'punch';
  /** Where a swing is aimed, in degrees: right is positive, or higher and rising for a side swing. */
  aim = 0;
  /** Size of one torso in image heights: smaller is further from the camera. */
  constructor(public centre = 0.5, public unit = 0.2, public aspect = 16 / 9) {}

  private x = 0;
  private drop = 0;
  private air = -1;
  private hop = 0.55;
  private punch = { left: -1, right: -1 };
  private stroke: { hand: 'left' | 'right'; style: Swing['style']; aim: number; t: number } | null = null;
  private phase = 0;
  private l = { x: -0.5, y: -1.05 };
  private r = { x: 0.5, y: -1.05 };

  /** @param height in torso lengths. */
  jump(height = 0.55) { if (this.air < 0) { this.air = 0; this.hop = height; } }
  throw(hand: 'left' | 'right') {
    if (this.style === 'catch') return;
    if (this.style !== 'punch') this.stroke ??= { hand, style: this.style, aim: this.aim, t: 0 };
    else if (this.punch[hand] < 0) this.punch[hand] = 0;
  }

  /** Crouches like a catcher with one glove up and the other hand out of the way. x and y run from -1 to 1: across the body, and from the knees up to the face. */
  crouchWith(x: number, y: number) {
    this.duck = true;
    // Hand targets count from where the shoulders are standing up, and crouching brings them down.
    this.left = { x: x * 0.55, y: y * 0.45 - 0.35 - this.drop * 0.7 };
    this.right = { x: 0.45, y: -1.15 - this.drop * 0.7 };
  }

  step(dt: number): RawLandmark[] {
    const ease = (rate: number) => 1 - Math.exp(-dt * rate);
    this.x += (this.lane * 0.95 - this.x) * ease(16);
    this.drop += ((this.duck ? this.depth : 0) - this.drop) * ease(18);
    let lift = 0;
    if (this.air >= 0) {
      this.air += dt / 0.55;
      if (this.air >= 1) this.air = -1; else lift = 4 * this.hop * this.air * (1 - this.air);
    }
    if (this.run) this.phase += dt * Math.PI * 3; else this.phase = 0;
    const kick = this.run ? Math.sin(this.phase) * 0.3 : 0;
    lift += this.run ? Math.abs(Math.sin(this.phase)) * 0.07 : 0;

    const U = this.unit, a = this.aspect;
    const out: RawLandmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0 }));
    const floor = 0.5 + 2.1 * U;
    const put = (i: number, x: number, y: number, z = 0) => { out[i] = { x: this.centre + (x * U) / a, y: floor - y * U, z: (-z * U) / a, visibility: 0.99 }; };
    const hip = 1.75 - this.drop * 0.5 + lift, sh = hip + 1 - this.drop * 0.2, x = this.x;
    put(LM.nose, x, sh + 0.55, 0.3); put(LM.lEar, x - 0.16, sh + 0.58); put(LM.rEar, x + 0.16, sh + 0.58);
    put(LM.lShoulder, x - 0.38, sh); put(LM.rShoulder, x + 0.38, sh);
    put(LM.lHip, x - 0.22, hip); put(LM.rHip, x + 0.22, hip);
    put(LM.lKnee, x - 0.25, 0.9 - this.drop * 0.15 + lift + Math.max(0, kick)); put(LM.rKnee, x + 0.25, 0.9 - this.drop * 0.15 + lift + Math.max(0, -kick));
    put(LM.lAnkle, x - 0.26, 0.1 + lift + Math.max(0, kick)); put(LM.rAnkle, x + 0.26, 0.1 + lift + Math.max(0, -kick));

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
