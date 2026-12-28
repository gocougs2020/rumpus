const alpha = (cutoff: number, dt: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));

/** Anything faster than this, in body lengths a second, is a movement and not the camera. */
const MOST_IDLE = 0.4;

/**
 * One Euro filter (Casiez et al. 2012) for a point: steady when the body is still, and
 * nearly lag-free when it moves fast. That trade is what makes jumps feel instant.
 *
 * All axes open up together, by the speed of the whole point. Filtering each axis by its
 * own speed would smooth away the small sideways part of a fast swing, which is exactly
 * the part that aims a ball. Speed is measured in body lengths, so a small child far from
 * the camera gets the same response as an adult close to it.
 *
 * It also learns how fast the point seems to be going while the player stands still. That is the
 * camera's own jitter, so only what goes beyond it opens the filter up. A hand held still in a
 * dim, grainy picture is then as steady as one in a good picture.
 */
export class OneEuro {
  private at: number[] = [];
  private slope: number[] = [];
  /** How fast it seems to go when it isn't going anywhere, in body lengths a second. */
  private idle = 0;
  constructor(private minCutoff = 1.7, private beta = 2.6, private slopeCutoff = 1.5) {}

  /**
   * @param unit one body length, in the same units as the input.
   * @param still the player is standing still, so any movement is only jitter.
   */
  next(input: number[], dt: number, unit = 1, still = false): number[] {
    if (!input.every(Number.isFinite)) return this.at.length ? [...this.at] : input.map(() => 0);
    if (!this.at.length) { this.at = [...input]; this.slope = input.map(() => 0); return [...input]; }
    const step = Number.isFinite(dt) ? Math.min(0.25, Math.max(1 / 240, dt)) : 1 / 30;
    const a = alpha(this.slopeCutoff, step);
    this.slope = this.slope.map((s, i) => s + a * ((input[i] - this.at[i]) / step - s));
    const speed = Math.hypot(...this.slope) / unit;
    if (still) this.idle += (Math.min(speed, MOST_IDLE) - this.idle) * (1 - Math.exp(-step / 0.7));
    const k = alpha(this.minCutoff + this.beta * Math.max(0, speed - this.idle * 1.8), step);
    this.at = this.at.map((v, i) => v + k * (input[i] - v));
    return [...this.at];
  }
  /** Forgets where it was, but not what it has learned about the camera. */
  reset() { this.at = []; }
}
