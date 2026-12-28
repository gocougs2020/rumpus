import { SIZE, solveKnee, type Joints, type Pose, type SolveOverrides } from '../motion/skeleton';

/** The furthest a foot on the floor may be drawn from where the camera now says it is. */
const LEASH = 0.15;
/**
 * Whether the camera's own view of the feet is what is being drawn. A game that runs, jumps or crouches the
 * toy itself knows better. One that only says where the toy stands, as nearly all of them do, doesn't change that.
 */
export const ownFeet = (o: SolveOverrides) => !o.run && !o.lift && !o.crouch;

interface Hold { x: number; f: number; on: boolean; /** How far it still is from where it belongs after letting go. */ dx: number; df: number; /** Where it was is not known, or no longer matters. */ fresh: boolean }

/**
 * Keeps feet that are standing on the floor where they are. The body and the feet are smoothed apart from
 * each other, so when someone sways or bends, planted feet slide about a little. It only changes how the toy
 * looks: moves are read from the camera, never from here.
 */
export class Footing {
  private holds: Record<'left' | 'right', Hold> = { left: { x: 0, f: 0, on: false, dx: 0, df: 0, fresh: true }, right: { x: 0, f: 0, on: false, dx: 0, df: 0, fresh: true } };

  /** Changes `j` in place. @param x where the whole toy has been moved to, which the floor doesn't follow. */
  apply(j: Joints, pose: Pose, dt: number, x: number) {
    const fade = Math.exp(-dt * 14);
    for (const side of ['left', 'right'] as const) {
      const h = this.holds[side], L = side === 'left', foot = j[L ? 'lFoot' : 'rFoot'], down = (L ? pose.leftFoot : pose.rightFoot).down === true && pose.lift < 0.08;
      const at = foot.x + x;
      if (h.fresh) { h.fresh = false; h.x = at; h.f = foot.f; }
      const far = Math.hypot(h.x - at, h.f - foot.f);
      if (h.on && !down) { h.on = false; h.dx = h.x - at; h.df = h.f - foot.f; }
      else if (!h.on && down && Math.hypot(h.dx, h.df) < 0.02) h.on = true;
      if (h.on) {
        // At the end of the leash the foot is dragged along, which looks better than letting go and catching it again.
        if (far > LEASH) { h.x = at + ((h.x - at) * LEASH) / far; h.f = foot.f + ((h.f - foot.f) * LEASH) / far; }
        // It creeps towards where it is seen, and faster the further off it is.
        const k = 1 - Math.exp(-dt * (0.8 + 5 * Math.min(1, far / LEASH) ** 4));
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
  reset() { for (const h of [this.holds.left, this.holds.right]) { h.on = false; h.fresh = true; h.dx = h.df = 0; } }
}
