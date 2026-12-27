/**
 * How far to believe each part of a measured stroke, from 0 to 1. Only two cameras can compare notes, so
 * a stroke that one camera read by itself comes without it, and games treat that one as they always have.
 */
export interface MotionConfidence {
  /** Where the hand was in the first camera's picture, and how far forward it was. */
  position: number; depth: number;
  /** Which way it was going, and how fast. */
  direction: number; velocity: number;
  /** When it was at its fastest. */
  timing: number;
  /** How much of it both cameras had really seen, and how much was carried forward for the slower one. */
  cameraSync: number;
}

/**
 * How much weight a measurement deserves: all of it when it is sure, none when it is a guess, and
 * smoothly in between, so that a camera on the edge never makes a game change its mind back and forth.
 */
export function weight(sure: number | undefined, none = 0.4, all = 0.8) {
  const k = Math.min(1, Math.max(0, ((sure ?? 1) - none) / (all - none)));
  return k * k * (3 - 2 * k);
}
