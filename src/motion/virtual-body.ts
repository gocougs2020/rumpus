import { clamp } from './skeleton';
import { LM, type Lane, type RawLandmark } from './types';

/**
 * A pretend player that outputs the same 33 landmarks a camera would. Keyboard
 * play and the unit tests both use it, so they exercise the real motion code.
 */
export class VirtualBody {
  lane: Lane = 0;
  duck = false;
  run = false;
  /** Hand targets in torso lengths from the shoulder centre, or null to hang. */
  left: { x: number; y: number } | null = null;
  right: { x: number; y: number } | null = null;
  /** Size of one torso in image heights: smaller is further from the camera. */
  constructor(public centre = 0.5, public unit = 0.2, public aspect = 16 / 9) {}

  private x = 0;
  private drop = 0;
  private air = -1;
  private punch = { left: -1, right: -1 };
  private phase = 0;
  private l = { x: -0.5, y: -1.05 };
  private r = { x: 0.5, y: -1.05 };

  jump() { if (this.air < 0) this.air = 0; }
  throw(hand: 'left' | 'right') { if (this.punch[hand] < 0) this.punch[hand] = 0; }

  step(dt: number): RawLandmark[] {
    const ease = (rate: number) => 1 - Math.exp(-dt * rate);
    this.x += (this.lane * 0.95 - this.x) * ease(16);
    this.drop += ((this.duck ? 1 : 0) - this.drop) * ease(18);
    let lift = 0;
    if (this.air >= 0) {
      this.air += dt / 0.55;
      if (this.air >= 1) this.air = -1; else lift = 4 * 0.55 * this.air * (1 - this.air);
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
    return out;
  }
}
