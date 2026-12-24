import { describe, expect, it } from 'vitest';
import { ease, play, type P, type Setup } from './film';
import { behind, gripping, HANG, mix, round, STANCES, throwing, under } from './strokes';

const go = (a: P, b: P, time: number) => (t: number): P => mix(a, b, ease((t - 1) / time));
/** Everything counted while the arm moved: finished swings, and the quick signal that something was thrown. */
function counted(stance: keyof typeof STANCES, hand: (t: number) => P, angle: number, seed: number, other?: Setup['other']) {
  let throws = 0;
  const { swings } = play(STANCES[stance], hand, behind, { angle, yaw: angle, seed: seed * 131, other, each: (m, at) => { if (at > 0.95 && at < 1.7) throws += m.events.filter((e) => e.type === 'throw').length; } });
  return { swings: swings.filter((s) => s.at > 0.95 && s.at < 1.7), throws };
}
const ANGLES = [90, 45, 30], SEEDS = [1, 2, 3], stances = Object.keys(STANCES) as (keyof typeof STANCES)[];

describe('an arm going backwards, with a second camera', () => {
  const BACK: Record<string, (t: number) => P> = {
    'a hand drawn back for a throw': go({ x: 0.1, y: -0.2, z: 0.7 }, { x: 0.15, y: 0.25, z: -0.85 }, 0.24),
    'a hanging hand cocked behind the ear': go(HANG, { x: 0.05, y: 0.15, z: -0.9 }, 0.24),
    'a bowler’s backswing': under(0.6, -1.3, 0.32),
    'an arm brought down past the hip': under(1.8, -0.8, 0.35),
  };
  for (const [name, hand] of Object.entries(BACK)) it(`never counts ${name}`, () => {
    for (const stance of stances) for (const angle of ANGLES) for (const seed of SEEDS) expect(counted(stance, hand, angle, seed), `${stance} ${angle}`).toEqual({ swings: [], throws: 0 });
  });
  it('never counts a bat being loaded, high or low', () => {
    for (const stance of stances) for (const angle of ANGLES) for (const y of [0.1, -0.4, -0.9]) {
      const { hand, other } = gripping(STANCES[stance], round(0.2, 1.9, y - 0.1, y, 0.26));
      expect(counted(stance, hand, angle, 5, other).swings, `${stance} ${angle} ${y}`).toEqual([]);
    }
  });
});

describe('an arm going forwards, with a second camera', () => {
  it('still counts a throw, a roll and a bat', () => {
    for (const stance of stances) for (const angle of ANGLES) for (const seed of SEEDS) {
      const said = `${stance} ${angle}`, { hand, other } = gripping(STANCES[stance], round(1.9, -1.2, 0, -0.3)), pass = counted(stance, throwing(), angle, seed);
      expect(pass.swings.map((s) => s.style), said).toEqual(['over']); expect(pass.throws, said).toBe(1);
      expect(counted(stance, under(-1.1, 1.3), angle, seed).swings.map((s) => s.style), said).toEqual(['under']);
      expect(counted(stance, hand, angle, seed, other).swings.map((s) => s.style), said).toContain('side');
    }
  });
  it('measures a quicker arm as faster, for a throw and for a roll', () => {
    for (const stance of stances) for (const angle of ANGLES) for (const make of [(time: number) => throwing({ time }), (time: number) => under(-1.1, 1.3, time)]) {
      const speeds = [0.6, 0.46, 0.34, 0.26].map((time) => counted(stance, make(time), angle, 2).swings[0].forward!);
      for (let i = 1; i < speeds.length; i++) expect(speeds[i], `${stance} ${angle}: ${speeds.map((s) => s.toFixed(1))}`).toBeGreaterThan(speeds[i - 1] + 0.5);
    }
  });
  it('measures how high the hands were on the body as a bat goes through', () => {
    for (const stance of stances) for (const angle of ANGLES) for (const y of [0.25, -0.1, -0.5, -0.95]) {
      const { hand, other } = gripping(STANCES[stance], round(1.9, -1.2, y, y)), bat = counted(stance, hand, angle, 3, other).swings[0];
      expect(Math.abs(bat.y - y), `${stance} ${angle} at ${y}: ${bat.y.toFixed(2)}`).toBeLessThan(0.08);
    }
  });
});
