import { settings } from '../settings';
import type { GameInfo } from './types';

export const MOST_TURNS = 4;
type Who = Pick<typeof settings, 'players' | 'turns'>;

/** How many people a game has in front of the camera at once, and how many take turns there. `turns` is 1 when nobody does. */
export function seatsFor(g: Pick<GameInfo, 'solo' | 'turns'>, who: Who = settings): { view: 1 | 2; turns: number } {
  const turns = Math.min(MOST_TURNS, Math.max(1, Math.round(who.turns) || 1));
  if (g.turns && turns > 1) return { view: 1, turns };
  // Two people can't share the picture in this one, so they go one after the other.
  if (g.turns && g.solo && who.players > 1) return { view: 1, turns: 2 };
  return { view: who.players, turns: 1 };
}
/** Whether a game can be played by the number of people chosen. */
export const playable = (g: Pick<GameInfo, 'solo' | 'turns'>, who: Who = settings) => seatsFor(g, who).view === 1 || !g.solo;
