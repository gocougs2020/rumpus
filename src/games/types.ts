import type { GameAudio } from '../engine/audio';
import type { Kit } from '../engine/avatar';
import type { Stage } from '../engine/stage';
import type { Swing } from '../motion/swing';
import type { MotionTracker } from '../motion/tracker';
import type { MoveIcon } from '../ui/icons';
import type { Hud } from '../ui/hud';

export interface Player { index: number; kit: Kit; motion: MotionTracker }

export interface GameContext {
  stage: Stage;
  hud: Hud;
  audio: GameAudio;
  players: Player[];
  /** Kids mode: gentler pacing and wider early/late jump and timing grace periods. */
  kids: boolean;
  /**
   * Pro: much faster and busier, with the help taken away. No landing marks, no guide lines and no
   * early warnings, so the player has to read what is coming for themselves. Never on along with `kids`.
   */
  pro: boolean;
  /** Repeatable random numbers for this round. */
  rand: () => number;
  /** Makes a player's throw keys do this game's own swing when they play from the keyboard. `catch` holds both hands together instead, and crouches. */
  keySwing: (player: number, style: 'punch' | 'catch' | Swing['style']) => void;
  /** Ends the round. One score per player, in player order. */
  finish: (scores: number[], note?: string) => void;
}

export interface Game {
  /** Runs once per frame. `dt` is seconds since the last one, `t` seconds since the start. */
  update(dt: number, t: number): void;
  dispose?(): void;
}

export interface GameInfo {
  id: string;
  title: string;
  /** One line for the game's card. */
  tagline: string;
  /** Card colour, and the text colour that reads on it. */
  color: string;
  ink: string;
  length: string;
  moves: { icon: MoveIcon; text: string }[];
  /** A game for one player at a time. It needs more of the room, or a second camera, than two people can share. */
  solo?: boolean;
  /** Two players get half the screen each. */
  split?: boolean;
  /** What a fast reach is called in this game. Leave it out if the game doesn't use one. */
  throwing?: string;
  /** What a full arm swing is called in this game. Leave it out if the game doesn't use one. */
  swinging?: string;
  /** How much of the player the camera has to see for this game to be at its best. The page before it asks for that, but never insists. */
  needs?: 'hips' | 'knees' | 'full';
  /** Extra line about what the camera needs to see. */
  space?: string;
  create(ctx: GameContext): Game;
  /** Adds this game's own options to its page, such as the runner's themes. */
  options?(el: HTMLElement, refresh: () => void): void;
}
