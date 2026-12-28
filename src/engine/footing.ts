import { SIZE, solveKnee, type Joints, type Pose } from '../motion/skeleton';

/** How far a foot on the floor may be from where the camera now says it is before it has really moved. */
const LEASH = 0.15;
interface Hold { x: number; f: number; on: boolean; /** How far it still is from where it belongs after letting go. */ dx: number; df: number }

/**
 * Keeps feet that are standing on the floor where they are. The body and the feet are smoothed apart from
 * each other, so when someone sways or bends, planted feet slide about a little. It only changes how the toy
 * looks: moves are read from the camera, never from here.
 */
export class Footing {
  private holds: Record<'left' | 'right', Hold> = { left: { x: 0, f: 0, on: false, dx: 0, df: 0 }, right: { x: 0, f: 0, on: false, dx: 0, df: 0 } };

  /** Changes `j` in place. @param x where the whole toy has been moved to, which the floor doesn't follow. */
  apply(j: Joints, pose: Pose, dt: number, x: number) {
    const fade = Math.exp(-dt * 14);
    for (const side of ['left', 'right'] as const) {
      const h = this.holds[side], L = side === 'left', foot = j[L ? 'lFoot' : 'rFoot'], down = (L ? pose.leftFoot : pose.rightFoot).down === true && pose.lift < 0.08;
      const at = foot.x + x, far = Math.hypot(h.x - at, h.f - foot.f);
      if (h.on && (!down || far > LEASH)) { h.on = false; h.dx = h.x - at; h.df = h.f - foot.f; }
      else if (!h.on && down && far < 0.02 + LEASH / 3 && Math.hypot(h.dx, h.df) < 0.02) h.on = true;
      if (h.on) {
        // Creep towards where it is seen, so a slow drift never ends in a jump.
        const k = 1 - Math.exp(-dt * 0.8);
        h.x += (at - h.x) * k; h.f += (foot.f - h.f) * k;
        foot.x = h.x - x; foot.f = h.f;
      } else {
        h.dx *= fade; h.df *= fade;
        foot.x += h.dx; foot.f += h.df;
        h.x = foot.x + x; h.f = foot.f;
      }
      const hip = j[L ? 'lHip' : 'rHip'], bent = solveKnee(hip, foot, SIZE.thigh, SIZE.shin, L ? -1 : 1, pose.crouch, pose.turn);
      j[L ? 'lKnee' : 'rKnee'] = bent;
    }
  }
  reset() { for (const h of [this.holds.left, this.holds.right]) { h.on = false; h.dx = h.df = 0; } }
}
