import type { GameContext } from './types';

/** Picks a number, or anything else, for the level being played. */
export const tier = <T>({ kids, pro }: Pick<GameContext, 'kids' | 'pro'>, forKids: T, standard: T, forPro: T): T => (kids ? forKids : pro ? forPro : standard);
/** The same for the rules that are written as plain functions, which are told the level and not the whole game. */
export const byLevel = <T>(kids: boolean, pro: boolean, forKids: T, standard: T, forPro: T): T => tier({ kids, pro }, forKids, standard, forPro);
