import type { GameAudio } from '../engine/audio';
import type { Kit } from '../engine/avatar';
import type { Stage } from '../engine/stage';
import type { Swing } from '../motion/swing';
import type { MotionTracker } from '../motion/tracker';
import type { MoveIcon } from '../ui/icons';
import type { Hud } from '../ui/hud';

export interface Player { index: number; kit: Kit; motion: MotionTracker }

/** People who play one after the other, with one of them in front of the camera at a time. */
export interface Turns {
  /** Whose turn it is. */
  readonly up: number;
  /**
   * Asks this player to step up. The game stops, and carries on once they are standing ready. The camera
   * measures them afresh, so nothing the game knows about the last person's body applies.
   */
  call(player: number): void;
}

export interface GameContext {
  stage: Stage;
  hud: Hud;
  audio: GameAudio;
  players: Player[];
  /** Set when the players take turns. They then all have the same `motion`, which follows whoever is up. Null when everybody plays at once. */
  turns: Turns | null;
  /** Kids mode: gentler pacing and wider early/late jump and timing grace periods. */
  kids: boolean;
  /**
   * Pro: much faster and busier, with the help taken away. No landing marks, no guide lines and no
   * early warnings, so the player has to read what is coming for themselves. Never on along with `kids`.
   */
  pro: boolean;
  /** Repeatable random numbers for this round. */
  rand: () => number;
  /**
   * Makes a player's throw keys do this game's own swing when they play from the keyboard. `catch` crouches and
   * holds one glove up instead. `bow` holds a bow, and `club` a golf club: call it again after each shot to get ready for the next.
   */
  keySwing: (player: number, style: 'punch' | 'catch' | 'bow' | 'club' | 'disc' | Swing['style']) => void;
  /**
   * Tells a player how to stand, for a stroke that one camera sees best from an angle. It says nothing on the
   * keyboard, or when a second camera is helping. Call it as the stroke first comes up, not every time.
   */
  stand: (player: number, how: string, picture?: MoveIcon) => void;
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
  /** What else people call it out loud, such as the sport it is. */
  called?: string[];
  /** Card colour, and the text colour that reads on it. */
  color: string;
  ink: string;
  length: string;
  moves: { icon: MoveIcon; text: string }[];
  /** A game for one player at a time. It needs more of the room, or a second camera, than two people can share. */
  solo?: boolean;
  /** Up to four people can take turns, one in front of the camera at a time. The game has to call each of them up: see `Turns`. */
  turns?: boolean;
  /** Two players get half the screen each. */
  split?: boolean;
  /** What a fast reach is called in this game. Leave it out if the game doesn't use one. */
  throwing?: string;
  /** What a full arm swing is called in this game. Leave it out if the game doesn't use one. */
  swinging?: string;
  /** How much of the player the camera has to see for this game to be at its best. The page before it asks for that, but never insists. */
  needs?: 'hips' | 'knees' | 'full';
  /** A second camera makes this one a good deal better, and its card and its page say so. It can always be played with one. */
  better?: boolean;
  /** How to stand when only one camera is watching. Its page says this whenever there is no second one. */
  stance?: string;
  /** Extra line about what the camera needs to see. */
  space?: string;
  create(ctx: GameContext): Game;
  /** Adds this game's own options to its page, such as the runner's themes. */
  options?(el: HTMLElement, refresh: () => void): void;
}
