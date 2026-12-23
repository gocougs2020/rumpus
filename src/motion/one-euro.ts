const alpha = (cutoff: number, dt: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));

/**
 * One Euro filter (Casiez et al. 2012): steady when the body is still, and
 * nearly lag-free when it moves fast. That trade is what makes jumps feel instant.
 */
export class OneEuro {
  private value = 0;
  private slope = 0;
  private ready = false;
  constructor(private minCutoff = 1.6, private beta = 12, private slopeCutoff = 1.5) {}

  next(input: number, dt: number): number {
    if (!this.ready) { this.ready = true; this.value = input; this.slope = 0; return input; }
    const slope = (input - this.value) / dt;
    this.slope += alpha(this.slopeCutoff, dt) * (slope - this.slope);
    this.value += alpha(this.minCutoff + this.beta * Math.abs(this.slope), dt) * (input - this.value);
    return this.value;
  }
  reset() { this.ready = false; }
}
