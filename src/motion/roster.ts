import { Meter } from './measure';
import { people, recognise, refine, unlike, type MotionId } from './motion-id';
import type { Depth } from './two-views';
import type { RawLandmark } from './types';

/** Someone gone this long may be someone else when they come back. */
const GONE = 3;
/** Seconds between looks at who it is. It has to come out the same twice running. */
const LOOK = 0.6;
/** Readings before what was seen of someone improves their Motion ID, and how many of its own it counts against. */
const LEARN = 100, SETTLED = 600;
/** Someone who said who they are can be this unlike their scan before it learns nothing from them, and someone recognised this unlike it later on wasn't them. */
const DOUBT = 2.3;

export interface Seat {
  meter: Meter;
  who: MotionId | null;
  /** They said so, so it isn't argued with. */
  said: boolean;
  /** It could be any of these, so somebody has to say. */
  maybe: MotionId[];
  /** They were asked, and it was none of those. */
  declined: boolean;
  away: number; looked: number; guess: string; learned: boolean;
}
const empty = (): Seat => ({ meter: new Meter(), who: null, said: false, maybe: [], declined: false, away: -1, looked: 0, guess: '', learned: false });

/** Knows who is standing where. It recognises people by their proportions, and gets to know them better the more they play. */
export class Roster {
  seats: Seat[] = [];
  /** Nobody becomes someone else half-way through a round. */
  hold = false;
  onChange: () => void = () => {};

  sit(players: number) { this.seats = Array.from({ length: players }, empty); this.onChange(); }
  at(i: number) { return this.seats[i]?.who ?? null; }

  /** A reading of whoever is in this place, or null when nobody was seen there. `t` is in seconds. */
  see(i: number, lm: RawLandmark[] | null, aspect: number, depth: Depth | null, t: number) {
    const s = this.seats[i];
    if (!s) return;
    if (!lm) {
      if (s.away < 0) s.away = t;
      if (t - s.away > GONE && !this.hold && (s.who || s.maybe.length || s.declined || s.meter.progress)) this.free(i);
      return;
    }
    s.away = -1;
    s.meter.see(lm, aspect, depth);
    if (this.hold || t - s.looked < LOOK || !people.list.length) return;
    s.looked = t;
    const sizes = s.meter.sizes();
    if (s.who) {
      const off = unlike(sizes, s.who.sizes);
      if (!s.said && off < Infinity && off > DOUBT) { if (s.guess === 'not') this.free(i); else s.guess = 'not'; return; }
      s.guess = '';
      if (!s.learned && s.meter.count >= LEARN && off < DOUBT) { s.learned = true; this.learn(s); }
      return;
    }
    const others = this.seats.flatMap((o) => (o !== s && o.who ? [o.who.id] : [])), got = recognise(sizes, people.list.filter((p) => !others.includes(p.id)));
    const guess = !got ? '' : got.sure ? got.who.id : got.who.map((p) => p.id).sort().join();
    if (guess !== s.guess) { s.guess = guess; return; }
    if (got?.sure && !s.declined) { this.seat(i, got.who, false); return; }
    const maybe = got && !got.sure && !s.declined ? got.who : [];
    if (maybe.map((p) => p.id).join() !== s.maybe.map((p) => p.id).join()) { s.maybe = maybe; this.onChange(); }
  }

  /** The player says who they are, or that they are nobody it knows. */
  say(i: number, who: MotionId | null) {
    const s = this.seats[i];
    if (!s) return;
    // One person can't stand in two places.
    if (who) for (const o of this.seats) if (o !== s && o.who?.id === who.id) Object.assign(o, { who: null, said: false, maybe: [], guess: '' });
    if (who) this.seat(i, who, true); else { Object.assign(s, { who: null, said: false, maybe: [], declined: true, guess: '' }); this.onChange(); }
  }
  /** Motion IDs were changed or deleted. */
  refresh() { for (const s of this.seats) { if (s.who) s.who = people.get(s.who.id); s.maybe = s.maybe.filter((p) => people.get(p.id)); } this.onChange(); }

  private seat(i: number, who: MotionId, said: boolean) {
    Object.assign(this.seats[i], { who, said, maybe: [], declined: false, guess: '', learned: false });
    who.last = Date.now(); people.put(who); this.onChange();
  }
  private free(i: number) { this.seats[i] = { ...empty(), away: this.seats[i].away }; this.onChange(); }
  private learn(s: Seat) {
    const who = s.who!;
    // A scan is made on purpose and with care, so playing only nudges it.
    who.sizes = refine(who.sizes, Math.min(SETTLED, who.readings), s.meter.sizes(), LEARN / 2);
    who.readings += LEARN / 2; people.put(who);
  }
}
