/** Milliseconds between readings while holding back, which is 30 a second from a 60 a second camera. */
const HOLD = 25;
/** A reading this quick leaves plenty of time, so every picture is always read. */
const QUICK = 10;
/** Up to this, every picture can be tried. Past the second, the tracker can't keep up with them anyway. */
const ABLE = 14, STRAIN = 17;
/** How long to watch the drawing before deciding anything. */
const WATCH = 2000;
/** How long to leave it after reading every picture made the game stutter. Doubles each time, up to the second. */
const WAIT = 15_000, LONGEST = 120_000;

/**
 * Decides how often to read the camera. A fast swing lasts five pictures at 30 a second and
 * ten at 60, so every picture is worth reading, but the tracker and the game share one
 * graphics card. This tries reading them all, watches how smoothly the page is drawing, and
 * goes back to every other picture if the drawing suffers.
 */
export class Pace {
  /** Every picture is being read. */
  full = false;
  private since = -1;
  private sum = 0;
  private count = 0;
  /** Milliseconds between drawings while holding back: what smooth looks like on this computer, in this scene. */
  private usual = 0;
  private retryAt = 0;
  private wait = WAIT;
  private goodSince = 0;

  reset() { this.full = false; this.since = -1; this.sum = this.count = this.usual = this.retryAt = 0; this.wait = WAIT; }

  /** The least time to leave between two readings, when one takes `ms`. */
  gap(ms: number) { return this.full || ms <= QUICK ? 0 : HOLD; }

  /** Call each time the page draws. `dt` is the time since it last did, `ms` how long a reading takes. */
  drew(dt: number, now: number, ms: number) {
    // The tab was hidden, or something else stalled the page. That says nothing about tracking.
    if (this.since < 0 || dt > 250) { this.since = now; this.sum = this.count = 0; return; }
    this.sum += dt; this.count++;
    if (now - this.since < WATCH) return;
    const mean = this.sum / this.count, enough = this.count >= 20;
    this.since = now; this.sum = this.count = 0;
    if (!enough) return;
    if (!this.full) {
      this.usual = mean;
      if (ms > QUICK && ms <= ABLE && now >= this.retryAt) { this.full = true; this.goodSince = now; }
    } else if (ms > STRAIN || mean > this.usual * 1.15 + 0.5) {
      this.full = false;
      this.retryAt = now + this.wait;
      this.wait = Math.min(LONGEST, this.wait * 2);
    } else if (now - this.goodSince > 30_000) this.wait = WAIT;
  }
}
