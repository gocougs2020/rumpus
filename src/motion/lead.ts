import { LM, type RawLandmark } from './types';

/** How long the other player has to look bigger before they take over, and how much bigger. */
const LONGER = 1.2, BIGGER = 1.12;
/** How long Player 1 can be out of the picture before the other player takes over. */
const GONE = 2;

/** How big someone is in the picture: their trunk, which doesn't shrink when they turn side-on. */
export function bodySize(p: RawLandmark[]) {
  const seen = (i: number) => (p[i].visibility ?? 1) > 0.5, mid = (a: number, b: number) => ({ x: (p[a].x + p[b].x) / 2, y: (p[a].y + p[b].y) / 2 });
  const s = mid(LM.lShoulder, LM.rShoulder), width = Math.hypot(p[LM.lShoulder].x - p[LM.rShoulder].x, p[LM.lShoulder].y - p[LM.rShoulder].y);
  if (!seen(LM.lHip) || !seen(LM.rHip)) return width * 1.35;
  const h = mid(LM.lHip, LM.rHip);
  return Math.max(width * 0.9, Math.hypot(s.x - h.x, s.y - h.y));
}

/**
 * Decides which of two players is Player 1: the one who runs the menus. It is whoever is
 * bigger in the picture, which is the taller of two people standing side by side. It changes
 * hands only when someone clearly bigger has been there a while, or Player 1 has walked off.
 */
export class Lead {
  /** Which place Player 1 is standing in: 0 on the left, 1 on the right. */
  index = 0;
  private size = [0, 0];
  private seen = [-99, -99];
  private since = -1;
  private last = -1;
  private chosen = false;

  reset() { this.index = 0; this.size = [0, 0]; this.seen = [-99, -99]; this.since = this.last = -1; this.chosen = false; }

  /**
   * @param people who stands in each place, at time `t` in seconds.
   * @param hold keep Player 1 as they are, for the length of a round.
   */
  update(people: readonly (RawLandmark[] | null)[], t: number, hold = false) {
    const k = this.last < 0 ? 1 : 1 - Math.exp(-Math.min(0.5, Math.max(0, t - this.last)) / 0.4);
    this.last = t;
    people.forEach((p, i) => {
      if (!p || i > 1) return;
      const s = bodySize(p);
      // Someone new in this place starts from their own size, not from whoever stood there before.
      this.size[i] = t - this.seen[i] > GONE ? s : this.size[i] + (s - this.size[i]) * k;
      this.seen[i] = t;
    });
    if (hold) { this.since = -1; return this.index; }
    const here = (i: number) => t - this.seen[i] < 0.5, me = this.index, other = 1 - me;
    if (!here(other)) { this.since = -1; if (here(me)) this.chosen = true; return me; }
    // Nobody has been Player 1 yet, or they have gone: whoever is here is.
    if (!this.chosen || t - this.seen[me] > GONE) { this.chosen = true; this.since = -1; this.index = here(me) && this.size[me] >= this.size[other] ? me : other; return this.index; }
    if (here(me) && this.size[other] > this.size[me] * BIGGER) {
      if (this.since < 0) this.since = t;
      if (t - this.since >= LONGER) { this.index = other; this.since = -1; }
    } else this.since = -1;
    return this.index;
  }
}
