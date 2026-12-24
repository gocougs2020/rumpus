import { LM, type RawLandmark } from './types';

/** A rectangle of the camera picture, in fractions of its width and height. */
export interface Box { x: number; y: number; w: number; h: number }
/**
 * What to do with the next picture. `look` reads it. `probe` reads it with the player painted
 * out, to see who else is there. `blank` shows the tracker nothing, so that it lets go of
 * whoever it is holding and searches again. `hide` is painted out in any of them.
 */
export interface Plan { kind: 'look' | 'probe' | 'blank'; hide: Box[] }
export const LOOK: Plan = { kind: 'look', hide: [] };

/** `body` is the head and trunk: painted out, the tracker rarely finds a bystander there. `all` goes down to the feet, which hides even someone close. */
interface Person { x: number; y: number; size: number; body: Box; all: Box }
interface Lock extends Person { t: number }

/** How long a player may be out of sight before somebody else can take their place. */
const HOLD = 1.5;
/** How long somebody else may be all the tracker finds before they are taken to be the player. */
const TRIAL = 0.6;
/** How long a bystander stays painted out. They may have walked off. */
const HIDE_FOR = 10;
const MOST_HIDDEN = 4;
/** A player this still loses nothing if a picture or two is spent looking around. */
const STILL = 1;

/**
 * Keeps one body tracker on one player when other people are in the picture.
 *
 * The tracker reports a single person and chooses which by itself. It follows them from
 * picture to picture, but when a fast move blurs them it searches afresh and often comes back
 * with somebody standing still behind, who is sharper. So each reading is checked against
 * where the player was and how big they were. A stranger is ignored and painted out of the
 * following pictures, which leaves the player as the only one to find.
 *
 * It also looks around: for a new player at once, and later whenever they stand still. The
 * player is painted out for one picture, and whoever turns up is either a better choice, being
 * nearer the middle and nearer the camera, or a bystander to paint out from then on.
 */
export class Follow {
  /** The picture's width over its height. Landmarks are in fractions of each. */
  aspect = 16 / 9;
  /** Where across the picture this player is expected to stand: the middle, or the middle of their own side when two play. */
  home = 0.5;
  private lock: Lock | null = null;
  private hidden: (Box & { until: number })[] = [];
  private blank = false;
  /** The tracker has just been shown nothing, ready to look for somebody other than the player. */
  private letGo = false;
  private letGoAt = -1;
  /** How many times since the player was last seen a fresh search has found somebody else. */
  private strikes = 0;
  /** When a stranger first turned up in place of the player. */
  private doubtAt = -1;
  /** Nobody has looked yet for a better choice than this player. */
  private fresh = true;
  private probeAt = 0;
  private gap = 2;
  private marks: { x: number; y: number }[] = [];
  private movedAt = 0;
  private lively = 0;
  /** Somebody who has been moving like a player is only given up for a much better choice. */
  private earned = false;

  /**
   * What to do with a picture taken at `t`. Pictures are often dropped unread when a newer one
   * arrives, so this changes nothing: `sent` says which plan was carried out.
   */
  plan(t: number): Plan {
    this.hidden = this.hidden.filter((h) => h.until > t);
    if (this.blank) return { kind: 'blank', hide: [] };
    const { lock } = this, ready = this.letGo && t - this.letGoAt < 0.6;
    if (lock && t - lock.t < (ready ? 0.8 : 0.25) && (ready || t >= this.probeAt) && (this.fresh || t - this.movedAt > STILL) && this.hidden.length < MOST_HIDDEN) {
      // The tracker stays on someone it is following even when they are painted out, so it has to let go first.
      return ready ? { kind: 'probe', hide: [...this.hidden, lock.all] } : { kind: 'blank', hide: [] };
    }
    return { kind: 'look', hide: [...this.hidden] };
  }

  /** The picture taken at `t` has gone to the tracker with this plan. */
  sent(plan: Plan, t: number) {
    if (plan.kind === 'blank') {
      if (this.blank) this.blank = this.letGo = false;
      else { this.letGo = true; this.letGoAt = t; }
    } else if (plan.kind === 'probe') { this.letGo = false; this.probeAt = t + 0.3; }
  }

  /**
   * @param other the tracker following the other player, whose player is nobody's bystander.
   * @returns the player, null if they are not in the picture, or undefined if this picture
   * could not say either way.
   */
  take(found: RawLandmark[] | null | undefined, plan: Plan, t: number, other?: Follow): RawLandmark[] | null | undefined {
    if (plan.kind === 'blank') return undefined;
    const p = found && found.length >= 33 ? this.measure(found) : null, { lock } = this;
    const probing = plan.kind === 'probe' && !!lock;
    if (!p) {
      if (probing) { this.looked(t, false); return undefined; }
      if (lock && t - lock.t > (this.doubtAt >= 0 ? TRIAL : HOLD)) this.release();
      return null;
    }
    if (!lock) { this.keep(p, found!, t); return found!; }
    if (this.same(lock, p, t)) {
      // Painting them out didn't hide them, so nobody else was looked for, and the reading is a poor one.
      if (probing) { this.looked(t, false); return undefined; }
      this.keep(p, found!, t);
      return found!;
    }

    // A picture taken before the tracker was made to let go of this stranger says nothing new.
    if (this.blank) return undefined;
    const theirs = !!other?.lock && other.same(other.lock, p, t);
    if (probing) {
      const need = this.earned ? 2 : 1.2;
      if (!theirs && this.prominence(p) > this.prominence(lock) * need) {
        // The bystanders already found are still bystanders, and so now is the one given up.
        const { hidden } = this;
        this.release();
        this.hidden = hidden;
        this.hide(lock.body, p, t);
        this.keep(p, found!, t);
        return found!;
      }
      if (!theirs) this.hide(p.body, lock, t);
      // The tracker is holding the bystander now.
      this.blank = true;
      this.looked(t, !theirs);
      return undefined;
    }
    if (this.doubtAt < 0) this.doubtAt = t;
    // Only this person can be found, so the player has gone or this is the player after all.
    if (++this.strikes > 2 && t - this.doubtAt > TRIAL && !theirs) { this.release(); this.keep(p, found!, t); return found!; }
    if (!theirs) this.hide(p.body, lock, t);
    this.blank = true;
    return undefined;
  }

  reset() { this.release(); this.blank = this.letGo = false; }

  private release() {
    this.lock = null; this.hidden = []; this.doubtAt = -1; this.strikes = 0;
    this.lively = 0; this.earned = false; this.marks = [];
  }

  /** @param more somebody else turned up, so there may be others behind them. */
  private looked(t: number, more: boolean) {
    if (more) this.gap = 2;
    else { this.fresh = false; this.gap = Math.min(this.earned ? 8 : 4, this.gap * 2); }
    this.probeAt = t + (more ? 0.4 : this.gap);
  }

  private keep(p: Person, lm: RawLandmark[], t: number) {
    const was = this.lock;
    // Somebody who turns up somewhere else after a gap could be anyone, so look round them as for a new player.
    if (!was || (t - was.t > 0.5 && Math.hypot(p.x - was.x, p.y - was.y) > was.size * 1.5)) { this.fresh = true; this.gap = 1; this.probeAt = t + 0.3; this.movedAt = t; this.marks = []; }
    const size = was ? was.size + (p.size - was.size) * 0.2 : p.size;
    this.lock = { ...p, size, t };
    this.doubtAt = -1; this.strikes = 0;
    // A bystander's spot that the player has walked into must not blind the tracker to the player.
    this.hidden = this.hidden.filter((h) => !overlaps(h, p.body));

    const { aspect } = this, marks = [{ x: p.x, y: p.y }];
    for (const i of [LM.lWrist, LM.rWrist]) if ((lm[i].visibility ?? 1) > 0.5) marks.push({ x: lm[i].x * aspect, y: lm[i].y });
    const moved = marks.some((m, i) => this.marks[i] && Math.hypot(m.x - this.marks[i].x, m.y - this.marks[i].y) > size * (i ? 0.7 : 0.35));
    this.lively *= Math.exp(-(was ? t - was.t : 0) / 4);
    if (moved || marks.length !== this.marks.length) this.marks = marks;
    if (moved) {
      this.movedAt = t;
      if (++this.lively > 4) this.earned = true;
    }
  }

  private same(lock: Lock, p: Person, t: number) {
    // As far as a person can get in the time. After a while out of sight they are no likelier to be anywhere.
    const reach = lock.size * Math.min(3.5, 1.2 + 3 * Math.max(0, t - lock.t)), ratio = p.size / lock.size;
    return Math.hypot(p.x - lock.x, p.y - lock.y) <= reach && ratio > 0.6 && ratio < 1.7;
  }

  /** Nearer where the player should stand and nearer the camera is likelier to be the one playing. */
  private prominence(p: Person) {
    return p.size ** 0.75 * Math.max(0.1, 1 - 1.8 * Math.abs(p.x / this.aspect - this.home));
  }

  private hide(box: Box, keepClear: Person, t: number) {
    if (overlaps(box, keepClear.body)) return;
    this.hidden = this.hidden.filter((h) => !overlaps(h, box));
    this.hidden.push({ ...box, until: t + HIDE_FOR });
    if (this.hidden.length > MOST_HIDDEN) this.hidden.shift();
  }

  /** Works in picture heights both ways, so that distances mean the same in every direction. */
  private measure(lm: RawLandmark[]): Person {
    const { aspect } = this, at = (i: number) => ({ x: lm[i].x * aspect, y: lm[i].y });
    const ls = at(LM.lShoulder), rs = at(LM.rShoulder), lh = at(LM.lHip), rh = at(LM.rHip), nose = at(LM.nose);
    const x = (ls.x + rs.x) / 2, y = (ls.y + rs.y) / 2;
    // Shoulders shrink to nothing on someone who turns side-on. Their trunk doesn't.
    const size = Math.max(Math.hypot(ls.x - rs.x, ls.y - rs.y), 0.55 * Math.hypot(x - (lh.x + rh.x) / 2, y - (lh.y + rh.y) / 2), 0.01);
    const head = Math.max(Math.hypot(nose.x - x, nose.y - y), size * 0.5);
    const box = (x0: number, y0: number, x1: number, y1: number): Box => ({ x: x0 / aspect, y: y0, w: (x1 - x0) / aspect, h: y1 - y0 });
    const xs = [ls.x, rs.x, lh.x, rh.x, nose.x - head * 0.7, nose.x + head * 0.7], ys = [ls.y, rs.y, lh.y, rh.y, nose.y - head], pad = size * 0.15;
    const x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
    return { x, y, size, body: box(x0, y0, x1, y1), all: box(x0 - pad, y0, x1 + pad, Math.max(y1, lm[LM.lAnkle].y, lm[LM.rAnkle].y) + pad) };
  }
}

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
