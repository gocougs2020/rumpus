import { baseball } from './baseball';
import { bowling } from './bowling';
import { bop } from './bop';
import { boxer } from './boxer';
import { football } from './football';
import { freeze } from './freeze';
import { glider } from './glider';
import { goalie } from './goalie';
import { runner } from './runner';
import { ski } from './ski';
import { slice } from './slice';
import type { GameInfo } from './types';
import { wall } from './wall';

/** Add a game here and it appears on the home screen. See docs/making-a-game.md. */
export const GAMES: GameInfo[] = [runner, slice, wall, goalie, boxer, football, baseball, bowling, bop, glider, freeze, ski];
