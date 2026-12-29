import type { RoomHand } from './hands-apart';
import type { Swing } from './swing';

/** One MediaPipe pose landmark. x and y are 0..1 across the image, y down. */
export interface RawLandmark { x: number; y: number; z?: number; visibility?: number }

/** MediaPipe pose landmark indices used by the tracker. */
export const LM = {
  nose: 0, lEar: 7, rEar: 8,
  lShoulder: 11, rShoulder: 12, lElbow: 13, rElbow: 14, lWrist: 15, rWrist: 16,
  lIndex: 19, rIndex: 20, lHip: 23, rHip: 24, lKnee: 25, rKnee: 26, lAnkle: 27, rAnkle: 28,
} as const;

export type Side = 'left' | 'right';
export type Lane = -1 | 0 | 1;

/** When a move was made. All of these are on the tracker's clock, which `MotionTracker.now` reads. */
export interface Timing {
  /** When the picture was taken that gave it away. */
  capturedAt: number;
  /** When the game heard of it. */
  detectedAt: number;
  /** When they really did it, as near as can be told: feet leaving the floor, or a hand at its fastest. */
  occurredAt: number;
  /** From 0 to 1, how well the camera saw the parts of the body it was read from. */
  confidence: number;
}
export type MotionEvent = Move & Timing;
export type Move =
  | { type: 'jump'; direction: Lane }
  | { type: 'land' }
  | { type: 'duck' }
  | { type: 'stand' }
  | { type: 'lane'; lane: Lane; direction: -1 | 1 }
  | { type: 'handUp'; hand: Side }
  | { type: 'handsUp' }
  | { type: 'armsOut' }
  | { type: 'clap' }
  | { type: 'step' }
  /** A fast reach: a throw or a punch. `aim` is where the hand pointed just before it, and `ago` is how many seconds ago the camera saw it. */
  | { type: 'throw'; hand: Side; aim: { x: number; y: number }; power: number; ago: number }
  /** A full swing of the arm, measured in detail: a bowl, a pitch or a bat. */
  | ({ type: 'swing'; hand: Side } & Swing);

/** Hand position in torso lengths from the calibrated shoulder centre. x right, y up. */
export interface HandState {
  x: number; y: number;
  /** The same, but from the middle of the shoulders as they are now, so crouching or stepping aside doesn't change it. */
  fromX: number; fromY: number;
  vx: number; vy: number;
  /** Torso lengths per second towards the screen. Null when only one camera is watching, as it can't tell. */
  ahead: number | null;
  /** How far in front of the shoulder it is, in torso lengths. Null with one camera. */
  out: number | null;
  /** Torso lengths per second, including movement toward the camera. */
  speed: number;
  /** 0 = hand at the shoulder, 1 = arm straight. */
  reach: number;
  /** Rate of arm extension in arm-spans per second (positive when punching/reaching out). */
  extend: number;
  raised: boolean;
  visible: boolean;
  /** How sure the main camera is of where the wrist is, from 0 to 1. */
  sure: number;
  /** Where both cameras put it, in a game that asks the second one for the hands and nothing else. Null whenever they can't. */
  room?: RoomHand | null;
}

/** Where a foot is from the middle of the hips, in torso lengths: x right, y up, z towards the screen. Null z means nothing measured it. */
export interface FootState { x: number; y: number; z: number | null; /** When the camera saw it there, in seconds. */ t: number; /** It is standing on the floor, and not in the air or on its way somewhere. */ down: boolean }

export interface MotionStats { jumps: number; ducks: number; dodges: number; throws: number; steps: number; reach: number }
