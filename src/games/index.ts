import { baseball } from './baseball';
import { bowling } from './bowling';
import { boxer } from './boxer';
import { football } from './football';
import { goalie } from './goalie';
import { runner } from './runner';
import { slice } from './slice';
import { snowball } from './snowball';
import type { GameInfo } from './types';
import { wall } from './wall';

/** Add a game here and it appears on the home screen. See docs/making-a-game.md. */
export const GAMES: GameInfo[] = [runner, slice, wall, snowball, goalie, boxer, football, bowling, baseball];
