import { describe, expect, it } from 'vitest';
import { Pace } from '../src/motion/pace';

/** Draws for `seconds`, `every` milliseconds apart, and returns the time it ended. */
function draw(pace: Pace, from: number, seconds: number, every: number, ms: number) {
  let now = from;
  for (; now < from + seconds * 1000; now += every) pace.drew(every, now, ms);
  return now;
}

describe('how often the camera is read', () => {
  it('always reads every picture when a reading is very quick', () => {
    expect(new Pace().gap(8)).toBe(0);
  });

  it('holds back at first, then reads every picture once the game is seen to draw smoothly', () => {
    const pace = new Pace();
    expect(pace.gap(12)).toBe(25);
    draw(pace, 0, 5, 16.7, 12);
    expect(pace.full).toBe(true);
    expect(pace.gap(12)).toBe(0);
  });

  it('never tries when the tracker couldn’t keep up', () => {
    const pace = new Pace();
    draw(pace, 0, 20, 16.7, 20);
    expect(pace.full).toBe(false);
  });

  it('goes back when the game starts to stutter, and waits longer each time before trying again', () => {
    const pace = new Pace();
    let now = draw(pace, 0, 5, 16.7, 12);
    expect(pace.full).toBe(true);
    now = draw(pace, now, 5, 21, 12);
    expect(pace.full).toBe(false);
    // Smooth again while holding back, but it has only just failed.
    now = draw(pace, now, 10, 16.7, 12);
    expect(pace.full).toBe(false);
    now = draw(pace, now, 8, 16.7, 12);
    expect(pace.full).toBe(true);
    now = draw(pace, now, 5, 21, 12);
    now = draw(pace, now, 20, 16.7, 12);
    expect(pace.full).toBe(false);
    draw(pace, now, 14, 16.7, 12);
    expect(pace.full).toBe(true);
  });

  it('goes back when readings slow down', () => {
    const pace = new Pace(), now = draw(pace, 0, 5, 16.7, 12);
    draw(pace, now, 5, 16.7, 19);
    expect(pace.full).toBe(false);
  });

  it('judges a heavier scene against how that scene draws, not the menu', () => {
    const pace = new Pace();
    // The game only manages 40 a second here, with or without the extra readings.
    draw(pace, 0, 5, 25, 12);
    expect(pace.full).toBe(true);
    draw(pace, 5000, 10, 25, 12);
    expect(pace.full).toBe(true);
  });

  it('makes nothing of a hidden tab', () => {
    const pace = new Pace();
    let now = draw(pace, 0, 5, 16.7, 12);
    pace.drew(60_000, now += 60_000, 12);
    draw(pace, now, 5, 16.7, 12);
    expect(pace.full).toBe(true);
  });
});
