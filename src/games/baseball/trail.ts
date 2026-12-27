/**
 * Where the ball was on the screen, moment by moment, so a swing can be judged against what the
 * batter was looking at when they swung, and not against where the ball is once the camera has said so.
 *
 * The ball slows down at the plate while a bat is coming, to give the camera time to see it through.
 * So there are two honest answers to when it crossed: when it was going to, which is what someone
 * who reads the pitch well swings for, and when it did, which is what someone who waits for the ring
 * swings for. A swing at either, or in between, is on time.
 */
export class BallTrail {
  private seen: { at: number; travel: number }[];
  /** @param from when it left the pitcher's hand, and @param time how long it should take to reach the plate, in seconds. */
  constructor(private from: number, readonly time: number) { this.seen = [{ at: from, travel: 0 }]; }

  /** The ball has just been drawn this far along: `travel` is `time` as it crosses the plate. */
  show(at: number, travel: number) { if (at > this.seen[this.seen.length - 1].at) this.seen.push({ at, travel }); }

  /** How far along it was at a moment. Between two pictures, or since the last one, it carries on the way it was going. */
  travelAt(at: number) {
    const { seen } = this, n = seen.length;
    if (n < 2 || at <= seen[0].at) return at - this.from;
    let i = n - 1;
    while (i > 1 && seen[i - 1].at >= at) i--;
    const a = seen[i - 1], b = seen[i];
    return a.travel + ((b.travel - a.travel) * (at - a.at)) / (b.at - a.at);
  }

  /** How early (less than nothing) or late a swing at that moment was, in seconds of the ball's flight. */
  off(at: number) {
    const planned = at - this.from - this.time, shown = this.travelAt(at) - this.time;
    return planned <= 0 ? Math.min(0, Math.max(planned, shown)) : Math.max(0, Math.min(planned, shown));
  }
}
