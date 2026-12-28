import { clamp } from './skeleton';

/** Seconds from one beat to the next. Slow enough that a late screen can't be mistaken for an early clap. */
export const BEAT = 1;
/** The first few are for finding the beat, and don't count. */
const LEAD = 3;
/** How many claps it takes, and how far apart they may be, in seconds, before nothing can be said. */
const ENOUGH = 8, LOOSE = 0.075;
/** The longest delay that is believed. */
const MOST = 0.3;

/**
 * Finds out how late a screen shows things, from someone clapping along with something they can only see.
 * It measures how the whole of it feels to them: the screen, and their own habit of being a little early
 * or late. That is what a game has to allow for. It isn't a measurement of the television.
 */
export class BeatTest {
  private offs: number[] = [];
  /** How many claps have counted. */
  get count() { return this.offs.length; }
  get progress() { return clamp(this.offs.length / ENOUGH, 0, 1); }
  /** @param at seconds since the first beat was drawn. Returns whether it counted. */
  clap(at: number) {
    const beat = Math.round((at - 0.1) / BEAT);
    if (beat < LEAD) return false;
    this.offs.push(at - beat * BEAT);
    // Only the latest count, so a poor start is soon forgotten.
    if (this.offs.length > ENOUGH + 4) this.offs.shift();
    return true;
  }
  /** The delay in seconds, or null until there are enough claps that agree. */
  get lag(): number | null {
    if (this.offs.length < ENOUGH) return null;
    const middle = (n: number[]) => { const s = [...n].sort((a, b) => a - b), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
    const m = middle(this.offs), spread = middle(this.offs.map((o) => Math.abs(o - m)));
    return spread > LOOSE ? null : Math.round(clamp(m, 0, MOST) * 100) / 100;
  }
}
