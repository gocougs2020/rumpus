import type { Side } from './types';

/** Nobody's feet leave the floor closer together than this, in seconds. */
const APART = 0.11;

/**
 * Counts steps one at a time, as each foot comes up. `cadence` in the tracker needs a few steps before it
 * believes in them, which suits a game that must not mistake one kick for running. This is for a game whose
 * toy takes every step the player does, from the very first.
 */
export class Treads {
  /** How many there have been. */
  count = 0;
  /** Which foot came up last, and when the camera saw it. */
  side: Side = 'right';
  t = -9;
  private up: -1 | 0 | 1 = 0;
  /** How much higher the left foot looks when both are on the floor, or null until they have been seen standing still. */
  private flat: number | null = null;

  /**
   * @param knees how much higher the left knee is than the right, in torso lengths.
   * @param feet the same for the feet, or null when they are out of the picture. Someone who kicks their heels up behind them hardly lifts their knees.
   * @param enough how much counts as a step.
   */
  read(knees: number, feet: number | null, enough: number, still: boolean, t: number) {
    if (feet !== null && still) this.flat = this.flat === null ? feet : this.flat + (feet - this.flat) * 0.1;
    // A foot travels further than the knee above it.
    const foot = feet === null || this.flat === null ? 0 : (feet - this.flat) * 0.6, value = Math.abs(foot) > Math.abs(knees) ? foot : knees;
    if (Math.abs(value) < enough * 0.45) this.up = 0;
    const up = value > enough ? 1 : value < -enough ? -1 : 0;
    if (!up || up === this.up) return;
    this.up = up; this.add(up > 0 ? 'left' : 'right', t);
  }
  /**
   * Goes by the body bobbing up when the legs are out of the picture. It can't tell which foot, so they take turns.
   * Each rise is measured from the last dip, as the height someone stands at soon drifts while they run.
   */
  bob(lift: number, enough: number, t: number) {
    if (this.rising) { this.turn = Math.max(this.turn, lift); if (lift < this.turn - enough) { this.rising = false; this.turn = lift; } return; }
    this.turn = Math.min(this.turn, lift);
    if (lift > this.turn + enough) { this.rising = true; this.turn = lift; this.add(this.side === 'left' ? 'right' : 'left', t); }
  }
  private rising = false;
  private turn = 0;
  private add(side: Side, t: number) { if (t - this.t < APART) return; this.count++; this.side = side; this.t = t; }
}
