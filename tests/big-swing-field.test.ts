import { afterEach, describe, expect, it, vi } from 'vitest';
import { baseball } from '../src/games/baseball';
import type { Play } from '../src/games/baseball/play';
import { arcade } from './arcade';

interface Half { state: string; down: number; batted: number; play: Play | null; fielding: { want: { x: number; y: number } } | null; pitcher: { player: number }; hits: number; outs: number }
const choose = (mode: string) => vi.stubGlobal('localStorage', { getItem: (k: string) => (k === 'rumpus:baseballMode' ? JSON.stringify(mode) : null), setItem() {} });
/** Plays a round by moving a body: it pitches, reaches its glove to the ball if `gloved`, and throws as soon as it has it. */
function round(mode: string, gloved: boolean, level: { kids?: boolean; pro?: boolean; seed?: number }) {
  choose(mode); const p = arcade(baseball, { players: 1, ...level }); let last = -9; const seen = { states: new Set<string>(), most: 0, fielded: 0 };
  p.go(600, ({ game, bodies: [b], t }) => {
    const [d] = (game as unknown as { duels: Half[] }).duels, live = d.state === 'hit' && d.pitcher.player >= 0; seen.states.add(d.state); seen.most = Math.max(seen.most, d.down);
    if (live && d.play!.holder === null && d.fielding && b.style === 'catch') b.crouchWith(gloved ? d.fielding.want.x : -d.fielding.want.x * 3 - 1, gloved ? d.fielding.want.y : -d.fielding.want.y);
    if (t - last > (live && d.play!.holder !== null ? 0.6 : 1.7) && !(live && d.play!.holder === null)) { last = t; if (live) seen.fielded++; b.throw('right'); }
  });
  const [d] = (p.game as unknown as { duels: Half[] }).duels, said = p.pops.join(' '); p.close();
  return { d, said, seen, prompts: p.prompts, scores: p.scores, note: p.note };
}

describe('Big Swing in the field', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('pitches until three are out, however many pitches that takes, and lets the pitcher field and throw', () => {
    for (const level of [{ kids: true }, {}, { pro: true }]) {
      const all = [1, 2, 3].map((seed) => round('pitch', true, { ...level, seed }));
      for (const r of all) { expect(r.scores).toHaveLength(1); expect(r.seen.most).toBeLessThanOrEqual(3); expect(r.note).toMatch(/batters? out, \d+ runs? let in/); }
      expect(all.reduce((n, r) => n + r.d.outs, 0)).toBeGreaterThanOrEqual(15); expect(all.map((r) => r.said).join(' ')).toMatch(/Out at first!/); expect(all.map((r) => r.said).join(' ')).toMatch(/Caught!/);
      expect(all.reduce((n, r) => n + r.seen.fielded, 0)).toBeGreaterThan(0);
    }
  });
  it('makes good hands matter', () => {
    const missed = (gloved: boolean) => [1, 2, 3, 4].map((seed) => round('pitch', gloved, { seed }).said).join(' ').match(/It got past!|Dropped it!/g)?.length ?? 0;
    expect(missed(true)).toBe(0); expect(missed(false)).toBeGreaterThan(3);
  });
  it('plays a whole game against the computer and says who won', () => {
    const r = round('both', true, { seed: 4 }); expect(r.scores).toHaveLength(1); expect(r.note).toMatch(/won \d+ to \d+|runs? each/);
  });
});
