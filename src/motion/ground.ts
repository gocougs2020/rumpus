/** Pictures it needs of someone standing at different distances before it will say where the horizon is. */
const NEED = 14;
/** How much their size has to have changed, as a share of itself, for that to mean anything. */
const SPREAD = 0.045;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/**
 * Finds the floor with one camera, from the feet that stand on it.
 *
 * Someone who walks towards the camera grows, and everything about them moves away from the
 * horizon. Where the horizon is depends on how the camera is tilted, which nobody can see from
 * one spot. But the feet stay on the floor, so once they have been seen at two distances their
 * height in the picture gives it away: it goes up in a straight line with how small they look.
 * From then on a step nearer can be told from a duck, and a step back from a jump, exactly.
 */
export class Ground {
  private n = 0;
  private w = 0; private y = 0; private ww = 0; private wy = 0;
  private found: number | null = null;

  /** Where level with the camera is in its picture, from the bottom, or null until that is known. */
  get horizon() { return this.found; }

  /**
   * Both feet are flat on the floor.
   * @param size one torso length in the picture. @param y the height of the feet in it.
   */
  stand(size: number, y: number) {
    // Older readings fade, in case the camera is nudged.
    const keep = 0.996;
    this.n = this.n * keep + 1; this.w = this.w * keep + size; this.y = this.y * keep + y; this.ww = this.ww * keep + size * size; this.wy = this.wy * keep + size * y;
    const { n } = this, w = this.w / n, spread = Math.sqrt(Math.max(0, this.ww / n - w * w));
    if (n < NEED || spread < SPREAD * w) return;
    const slope = (this.wy / n - (w * this.y) / n) / (spread * spread), at = this.y / n - slope * w;
    // Feet are below the horizon, and nobody points a camera at the ceiling to play.
    if (slope < 0 && at > 0 && at < 1.4) this.found = this.found === null ? at : this.found + (at - this.found) * 0.1;
  }

  /** Someone else has stepped in. The camera hasn't moved, but their size says something different about how far away they are. */
  someoneNew() { this.n = this.w = this.y = this.ww = this.wy = 0; }
  /** The camera has moved. */
  reset() { this.someoneNew(); this.found = null; }

  /** How far a point has risen, in torso lengths, allowing for the player being `scale` times as big as when it was at `was`. */
  rise(y: number, was: number, scale: number, unit: number) {
    const h = clamp(this.found!, 0, 1.4);
    return (y - h - (was - h) * scale) / (unit * scale);
  }
}
