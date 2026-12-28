import { KITS, type Kit } from '../engine/kits';
import { cleanName } from '../motion/motion-id';
import { settings, updateSettings } from '../settings';
import type { GameInfo } from './types';

/** The most people who can play one after another, and the fewest who need to say how many they are. */
export const MOST_TURNS = KITS.length, MANY = 3;
type Who = Pick<typeof settings, 'players' | 'turns'>;

export interface Seats {
  /** How many people are in front of the camera at once. */
  view: 1 | 2;
  /** How many the game itself swaps between, or 1. */
  turns: number;
  /** How many play a whole round each, one after another, because the game has no turns of its own. Or 1. */
  relay: number;
}
/** Where everyone goes. One or two share the picture. More than that take turns in it, and so do two in a game they can't share. */
export function seatsFor(g: Pick<GameInfo, 'solo' | 'turns'>, who: Who = settings): Seats {
  const many = Math.min(MOST_TURNS, Math.round(who.turns) || 1), people = many >= MANY ? many : g.solo && who.players > 1 ? 2 : 1;
  if (people > 1) return { view: 1, turns: g.turns ? people : 1, relay: g.turns ? 1 : people };
  return { view: who.players, turns: 1, relay: 1 };
}

/** Someone who plays in turn: their colours, and the name they gave, or were recognised by, or else their number. */
export function castOf(i: number, known: string | null = null): Kit {
  const { names } = settings;
  return { ...KITS[i], name: names[i] || (known && !names.includes(known) ? known : KITS[i].name) };
}
/** Keeps the name someone gave for the next time. An empty one forgets it. */
export function callThem(i: number, name: string) {
  const names = Array.from({ length: MOST_TURNS }, (_, k) => settings.names[k] ?? '');
  names[i] = cleanName(name); updateSettings({ names });
}
