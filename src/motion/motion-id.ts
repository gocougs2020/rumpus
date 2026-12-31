import { load, save } from '../settings';
import { PARTS, plausible, USUAL, type Part, type Sizes } from './measure';
import { clamp } from './skeleton';
import type { Side } from './types';

/** How big someone's own moves usually are, in the units the tracker reads them in. */
export interface Moves { /** Highest point of a jump, in torso lengths. */ jump: number; /** How far down a duck goes, in torso lengths. */ duck: number; /** How far a step goes, in shoulder widths. */ step: number; /** Fastest point of a throw, in torso lengths a second. */ throw: number }
export type Move = keyof Moves;

/** Someone the game knows. Only numbers and what they typed: no picture of them is ever kept. */
export interface MotionId {
  id: string; name: string;
  /** Their age, and the day they gave it, since it goes up by itself. */
  age: number | null; aged: number;
  /** In centimetres. */
  height: number | null;
  hand: Side | null;
  sizes: Partial<Sizes>;
  /** How many readings the sizes come from. */
  readings: number;
  /** Only in an enhanced Motion ID. */
  moves: Partial<Moves>;
  made: number; last: number;
}

const YEAR = 365.25 * 864e5;
/** Children this young get the gentler tracking of Kids mode, whoever they play with. */
const YOUNG = 7;
export const ageNow = (p: MotionId, now = Date.now()) => (p.age === null ? null : p.age + Math.max(0, Math.floor((now - p.aged) / YEAR)));
export const isYoung = (p: MotionId | null) => { const age = p && ageNow(p); return age !== null && age <= YOUNG; };
/** Someone whose age is known, and who is older than that. */
export const isGrown = (p: MotionId | null) => !!p && ageNow(p) !== null && !isYoung(p);
export const enhanced = (p: MotionId) => Object.keys(p.moves).length > 0;

/**
 * How far apart two measurements of the same person can be: clothes, a camera at another height
 * and joints the tracker puts a little to one side all count. A trunk measured `TRUNK` too short,
 * as a share, makes everything else look that much too long, so parts that are all out together say less.
 */
const GIVE: Sizes = { shoulders: 0.04, hips: 0.032, upper: 0.028, fore: 0.03, thigh: 0.042, shin: 0.052, neck: 0.034 }, TRUNK = 0.035;
/** Someone further from their own measurements than `KNOWN` isn't them, and anyone else has to be `CLEARLY` further off. */
const KNOWN = 1.55, CLEARLY = 0.65;
/** Parts both have to have. Fewer say too little. */
const SHARED = 5;

/** How unlike two bodies are: about 1 for one person measured twice. Infinite when there is too little to go on. */
export function unlike(a: Partial<Sizes>, b: Partial<Sizes>) {
  let sum = 0, along = 0, trunk = 1, n = 0;
  for (const p of PARTS) {
    const x = a[p], y = b[p];
    if (x === undefined || y === undefined) continue;
    const off = clamp((x - y) / GIVE[p], -6, 6), pull = ((x + y) / 2) * (TRUNK / GIVE[p]);
    sum += off * off; along += off * pull; trunk += pull * pull; n++;
  }
  return n < SHARED ? Infinity : Math.sqrt(Math.max(0, sum - along * along / trunk) / n);
}

export type Match = { who: MotionId; sure: true } | { who: MotionId[]; sure: false } | null;
/**
 * Whose body this is. Two people of the same build can't be told apart by their proportions, and
 * being called by someone else's name is worse than being asked, so a close call isn't made.
 * @returns the one it must be, or those it could be, or null for a stranger.
 */
export function recognise(sizes: Partial<Sizes>, people: readonly MotionId[]): Match {
  const near = people.map((who) => ({ who, d: unlike(sizes, who.sizes) })).filter((q) => q.d < Infinity).sort((a, b) => a.d - b.d);
  if (!near.length || near[0].d > KNOWN) return null;
  const could = near.filter((q) => q.d < near[0].d + CLEARLY);
  return could.length === 1 ? { who: near[0].who, sure: true } : { who: could.map((q) => q.who), sure: false };
}

/** Folds a new measurement into what is known. Each one counts less than the last, but never nothing, because children grow. */
export function refine(old: Partial<Sizes>, readings: number, now: Partial<Sizes>, count: number): Partial<Sizes> {
  const k = clamp(count / (readings + count), 0.05, 1), out = { ...old };
  for (const p of PARTS) { const n = now[p]; if (n !== undefined) out[p] = plausible(p, old[p] === undefined ? n : old[p]! + (n - old[p]!) * k); }
  return out;
}

/** What the tracker is told about the player in front of it. Multipliers are of a move's usual size. */
export interface Personal { upper: number; fore: number; /** Null when it wasn't recorded, so the length of their legs has to say. */ jump: number | null; duck: number | null; step: number; throw: number; hand: Side | null }

/** What the tracker counts as each move unless it knows better, and what share of someone's own usual move is enough. */
const COUNTS: Record<Move, [number, number, number, number]> = { jump: [0.195, 0.45, 0.65, 1.25], duck: [0.34, 0.5, 0.65, 1.2], step: [0.68, 0.5, 0.7, 1.2], throw: [3.5, 0.42, 0.65, 1.3] };
export function personal(p: MotionId): Personal {
  const size = (m: Move) => { const [usual, share, least, most] = COUNTS[m], mine = p.moves[m]; return mine === undefined ? null : clamp((mine * share) / usual, least, most); };
  return { upper: p.sizes.upper ?? USUAL.upper, fore: p.sizes.fore ?? USUAL.fore, jump: size('jump'), duck: size('duck'), step: size('step') ?? 1, throw: size('throw') ?? 1, hand: p.hand };
}

const number = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : null);
const only = <K extends string>(from: unknown, keys: readonly K[], ok: (k: K, v: number) => number) => {
  const out: Partial<Record<K, number>> = {};
  for (const k of keys) { const v = number((from as Record<string, unknown> | null)?.[k], 0, 99); if (v !== null) out[k] = ok(k, v); }
  return out;
};
/** Storage can hold anything: an older version, or something edited by hand. */
function tidy(raw: unknown): MotionId | null {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r.id !== 'string' || !/^\w+$/.test(r.id) || typeof r.name !== 'string') return null;
  return {
    id: r.id, name: cleanName(r.name) || 'Player', age: number(r.age, 1, 120), aged: number(r.aged, 0, 1e14) ?? Date.now(), height: number(r.height, 50, 250), hand: r.hand === 'left' || r.hand === 'right' ? r.hand : null,
    sizes: only<Part>(r.sizes, PARTS, plausible), readings: number(r.readings, 0, 1e6) ?? 0, moves: only<Move>(r.moves, ['jump', 'duck', 'step', 'throw'], (_, v) => v),
    made: number(r.made, 0, 1e14) ?? Date.now(), last: number(r.last, 0, 1e14) ?? 0,
  };
}
export const cleanName = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 16);

/** Everyone the game knows, kept in this browser and nowhere else. */
class People {
  list: MotionId[] = ([] as unknown[]).concat(load<unknown>('people', [])).map(tidy).filter((p) => p !== null);
  onChange: () => void = () => {};
  get(id: string) { return this.list.find((p) => p.id === id) ?? null; }
  put(p: MotionId) { const i = this.list.findIndex((q) => q.id === p.id); if (i < 0) this.list.push(p); else this.list[i] = p; this.store(); }
  drop(id: string) { this.list = this.list.filter((p) => p.id !== id); this.store(); }
  private store() { save('people', this.list); this.onChange(); }
}
export const people = new People();

/** A new Motion ID, with nothing measured yet. */
export function newId(details: Pick<MotionId, 'name' | 'age' | 'height' | 'hand'>, now = Date.now()): MotionId {
  return { id: `${now.toString(36)}${Math.random().toString(36).slice(2, 7)}`, ...details, aged: now, sizes: {}, readings: 0, moves: {}, made: now, last: 0 };
}
