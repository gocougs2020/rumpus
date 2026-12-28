import type { Lane, Side } from './types';

/** What the camera saw of a player in one picture. Positions are in the tracker's own units. */
export interface Moment {
  /** When the picture was taken, on the tracker's clock. */
  t: number;
  /** Sideways, as in `pose.x`, and height above standing. */
  x: number; lift: number; crouch: number; lane: Lane;
  /** Hands as in `hands`, or null when they were out of sight. */
  hands: Record<Side, { x: number; y: number } | null>;
}

/** A jump or a duck. `to` is null while it goes on. */
interface Span { from: number; to: number | null }

/** Seconds that are remembered. */
const KEEP = 0.8;
/** The furthest past the last picture that a movement is carried on, in seconds. */
const AHEAD = 0.05;

/**
 * The last moment of a player's movement, by when it happened and not by when it was noticed.
 *
 * A camera's picture is some 50 to 150 thousandths of a second old by the time a game hears of
 * it. A game that asks "are they in the air?" as the hurdle goes by is asking about a moment ago.
 * This lets it ask about the moment it means.
 */
export class History {
  private moments: Moment[] = [];
  private spans: Record<'jump' | 'duck', Span[]> = { jump: [], duck: [] };

  push(m: Moment) {
    const last = this.moments[this.moments.length - 1];
    if (last && m.t <= last.t) return;
    this.moments.push(m);
    while (this.moments.length > 2 && m.t - this.moments[1].t > KEEP) this.moments.shift();
    for (const list of Object.values(this.spans)) while (list.length && list[0].to !== null && m.t - list[0].to > KEEP) list.shift();
  }

  start(move: 'jump' | 'duck', from: number) { this.spans[move].push({ from, to: null }); }
  end(move: 'jump' | 'duck', to: number) { const s = this.spans[move], last = s[s.length - 1]; if (last && last.to === null) last.to = Math.max(last.from, to); }
  /** That wasn't one after all. */
  undo(move: 'jump' | 'duck') { this.spans[move].pop(); }

  /** Whether any part of a jump or a duck fell between two moments. */
  during(move: 'jump' | 'duck', from: number, to = from) { return this.spans[move].some((s) => s.from <= to && (s.to === null || s.to >= from)); }

  /** Where they were at a moment, between the two pictures on either side of it. Null if nothing was seen around then. */
  at(t: number): Moment | null {
    const { moments: m } = this, n = m.length;
    if (!n || t < m[0].t - 0.1) return null;
    if (n === 1 || t <= m[0].t) return m[0];
    let i = n - 1;
    while (i > 1 && m[i - 1].t >= t) i--;
    const a = m[i - 1], b = m[i];
    // Two pictures far apart say nothing about what went on between them.
    if (b.t - a.t > 0.25) return t - a.t < b.t - t ? a : b;
    const k = (Math.min(t, b.t + AHEAD) - a.t) / (b.t - a.t), mix = (p: number, q: number) => p + (q - p) * k;
    const hand = (s: Side) => { const p = a.hands[s], q = b.hands[s]; return p && q ? { x: mix(p.x, q.x), y: mix(p.y, q.y) } : q ?? p; };
    return { t, x: mix(a.x, b.x), lift: mix(a.lift, b.lift), crouch: Math.max(0, mix(a.crouch, b.crouch)), lane: k < 0.5 ? a.lane : b.lane, hands: { left: hand('left'), right: hand('right') } };
  }

  /** How fast they were going, per second, taken over the 0.07 seconds around a moment. */
  speed(t: number) {
    const a = this.at(t - 0.035), b = this.at(t + 0.035);
    return a && b ? { x: (b.x - a.x) / 0.07, lift: (b.lift - a.lift) / 0.07 } : { x: 0, lift: 0 };
  }

  /** When something about them last passed a level, on its way to where it is now. */
  crossed(of: (m: Moment) => number, level: number, within = 0.3): number | null {
    const { moments: m } = this, last = m[m.length - 1];
    for (let i = m.length - 1; i > 0 && last.t - m[i - 1].t < within; i--) {
      const a = of(m[i - 1]), b = of(m[i]);
      if ((a - level) * (b - level) <= 0 && a !== b) return m[i - 1].t + ((level - a) / (b - a)) * (m[i].t - m[i - 1].t);
    }
    return null;
  }

  /** The latest moment there is. */
  get last(): Moment | undefined { return this.moments[this.moments.length - 1]; }

  clear() { this.moments = []; this.spans = { jump: [], duck: [] }; }
}
