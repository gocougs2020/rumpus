import { describe, expect, it } from 'vitest';
import { beside, Duo, type Together } from './duo';
import { ADULT, CHILD, HANGING, playing } from './room';

/** They change places after 14 seconds, one in front of the other. */
const swapping: Together['moves'] = (t, p) => { const k = Math.min(1, Math.max(0, (t - 14) / 1.2)), s = beside(t, p); return { ...s, x: (p ? 0.55 : -0.55) * Math.cos(Math.PI * k), z: s.z! + (p ? 0.5 : -0.3) * Math.sin(Math.PI * k) }; };

describe('telling two people apart in the second camera’s picture', () => {
  const quiet = { left: HANGING, right: HANGING };
  it.each<[string, Together]>([
    ['at 45 degrees', {}], ['from the left', { yaw: -45 }], ['from nearer the screen', { yaw: 30 }], ['from nearly straight out', { yaw: 70 }],
    ['an adult and a small child', { builds: [ADULT, CHILD] }], ['a small child and an adult', { builds: [CHILD, ADULT] }],
    ['with its pictures arriving late', { late: 3 }], ['when they were told where it is', { told: [1, 45] }],
    ['two who stand still', { moves: (_, p) => ({ x: p ? 0.55 : -0.55, ...quiet }) }], ['two who do the same thing', { moves: (t, p) => ({ ...beside(t, 0), x: p ? 0.55 : -0.55 }) }],
    ['one further back, so they are the other way round from the side', { yaw: 90, moves: (t, p) => ({ ...beside(t, p), z: p ? 0.5 : -0.4 }) }],
    ['two who change places', { moves: swapping }], ['two who wander about', { moves: (t, p) => { const s = playing(t + p * 4, { wander: 0.4, turn: 0.8 }); return { ...s, x: (p ? 0.8 : -0.8) + s.x! }; } }],
  ])('never gives anyone the other one’s body: %s', (_, setup) => {
    for (const seed of [1, 4]) {
      const d = new Duo(seed, setup).play(18);
      expect(d.knew, `room ${seed}`).toBeLessThan(1); expect(d.wrong, `room ${seed}`).toBe(0); expect(d.unused / d.right, `room ${seed}`).toBeLessThan(0.05);
    }
  });
  it('changes its mind when it was wrong, and forgets what it had learned', () => {
    const d = new Duo(2).play(3); d.views.pairing.way = -1; (d.views.pairing as unknown as { lean: number }).lean = -1;
    let changed = 0; const was = d.views.pairing.onChange; d.views.pairing.onChange = () => { changed++; was(); };
    d.play(4); expect(changed).toBe(1); d.clear().play(3); expect(d.wrong).toBe(0); expect(d.right).toBeGreaterThan(170);
  });
});
