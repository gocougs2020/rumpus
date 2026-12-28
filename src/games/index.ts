import { archery } from './archery';
import { baseball } from './baseball';
import { basketball } from './basketball';
import { bowling } from './bowling';
import { bop } from './bop';
import { boxer } from './boxer';
import { climb } from './climb';
import { football } from './football';
import { freeze } from './freeze';
import { glider } from './glider';
import { disc } from './disc';
import { golf } from './golf';
import { goalie } from './goalie';
import { kayak } from './kayak';
import { rope } from './rope';
import { runner } from './runner';
import { ski } from './ski';
import { slice } from './slice';
import { spells } from './spells';
import type { GameInfo } from './types';
import { tennis } from './tennis';
import { wall } from './wall';

/** The home screen's games: the first six down the left, the rest down the right, with More games as the last card. See docs/making-a-game.md. */
export const HOME: GameInfo[] = [runner, slice, ski, goalie, boxer, bop, football, baseball, bowling, glider, freeze];
/** The games behind the More games card. Add a new one here. */
export const MORE: GameInfo[] = [wall, basketball, rope, climb, kayak, spells, archery, golf, disc, tennis];
/** Every game, for voice commands and anything else that looks one up. */
export const GAMES: GameInfo[] = [...HOME, ...MORE];
