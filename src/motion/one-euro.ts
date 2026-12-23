const alpha = (cutoff: number, dt: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));

/**
 * One Euro filter (Casiez et al. 2012) for a point: steady when the body is still, and
 * nearly lag-free when it moves fast. That trade is what makes jumps feel instant.
 *
 * All axes open up together, by the speed of the whole point. Filtering each axis by its
 * own speed would smooth away the small sideways part of a fast swing, which is exactly
 * the part that aims a ball. Speed is measured in body lengths, so a small child far from
 * the camera gets the same response as an adult close to it.
 */
export class OneEuro {
  private at: number[] = [];
  private slope: number[] = [];
  constructor(private minCutoff = 1.7, private beta = 2.6, private slopeCutoff = 1.5) {}

  /** @param unit one body length, in the same units as the input. */
  next(input: number[], dt: number, unit = 1): number[] {
    if (!input.every(Number.isFinite)) return this.at.length ? [...this.at] : input.map(() => 0);
    if (!this.at.length) { this.at = [...input]; this.slope = input.map(() => 0); return [...input]; }
    const step = Number.isFinite(dt) ? Math.min(0.25, Math.max(1 / 240, dt)) : 1 / 30;
    const a = alpha(this.slopeCutoff, step);
    this.slope = this.slope.map((s, i) => s + a * ((input[i] - this.at[i]) / step - s));
    const k = alpha(this.minCutoff + (this.beta * Math.hypot(...this.slope)) / unit, step);
    this.at = this.at.map((v, i) => v + k * (input[i] - v));
    return [...this.at];
  }
  reset() { this.at = []; }
}
