import type { GameAudio } from '../engine/audio';
import type { Kit } from '../engine/avatar';
import type { Stage } from '../engine/stage';
import type { SecondUse } from '../motion/input';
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
   * holds one glove up instead, `wings` holds both arms out, and `shot` bends and shoots a ball. `bow` holds a bow, and `club` a golf club: call it again after each shot to get ready for the next.
   */
  keySwing: (player: number, style: 'punch' | 'catch' | 'wings' | 'shot' | 'bow' | 'club' | 'disc' | 'kick' | Swing['style']) => void;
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
  /** Two people can't share the picture in this one, so they go one after the other. */
  solo?: boolean;
  /** The game itself swaps between people who take turns, and calls each of them up: see `Turns`. Without it, everyone in a rotation plays a whole round. */
  turns?: boolean;
  /** Two players get half the screen each. */
  split?: boolean;
  /** What a fast reach is called in this game. Leave it out if the game doesn't use one. */
  throwing?: string;
  /** What a full arm swing is called in this game. Leave it out if the game doesn't use one. */
  swinging?: string;
  /** How much of the player the camera has to see for this game to be at its best. The page before it asks for that, but never insists. */
  needs?: 'hips' | 'knees' | 'full';
  /**
   * What a second camera is for here, if anything. `full` is for a throw or a bat, whose way towards the screen is half
   * of what counts. `hands` plays from the main camera and only asks the second one how far apart or how far forward the
   * hands are. Leave it out and the game never listens to one, as an extra view of plain steps, jumps and reaches only
   * adds shake. Games that have it say so on their card, and can always be played with one camera.
   */
  second?: NonNullable<SecondUse>;
  /** How to stand when only one camera is watching. Its page says this whenever there is no second one. */
  stance?: string;
  create(ctx: GameContext): Game;
  /** Adds this game's own options to its page, such as the runner's themes. */
  options?(el: HTMLElement, refresh: () => void): void;
}
