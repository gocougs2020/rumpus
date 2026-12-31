import { afterEach, describe, expect, it, vi } from 'vitest';
import { baseball } from '../src/games/baseball';
import { arcade } from './arcade';

type Side = { player: number };
interface Park { state: string; shown: boolean; batter?: Side; pitcher?: Side }
const parksOf = (game: unknown) => { const g = game as { duels: Park[]; catchers: Park[] }; return g.catchers.length ? g.catchers : g.duels; };
const choose = (mode: string) => vi.stubGlobal('localStorage', { getItem: (k: string) => (k === 'rumpus:baseballMode' ? JSON.stringify(mode) : null), setItem() {} });
/** Everybody swings or throws now and then, which is enough to get through a round. */
const busy = () => { let last = -9; return ({ bodies, t }: { bodies: { throw(h: 'left' | 'right'): void }[]; t: number }) => { if (t - last > 1.7) { last = t; for (const b of bodies) b.throw('right'); } }; };

describe('Big Swing with two people at once', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('has one pitch to the other in one ballpark, each on their own half, and then they swap', () => {
    choose('both'); const p = arcade(baseball, { players: 2 }), roles = new Set<string>(), act = busy();
    p.go(400, (q) => { act(q); const [d] = parksOf(q.game); roles.add(`${d.batter!.player} bats, ${d.pitcher!.player} pitches`); });
    expect(parksOf(p.game)).toHaveLength(1); expect(p.ctx.stage.views).toHaveLength(2); expect([...roles]).toEqual(['0 bats, 1 pitches', '1 bats, 0 pitches']);
    expect(p.said).toContain('Switch sides!'); expect(p.calls).toEqual([]); expect(p.scores).toHaveLength(2); p.close();
  });
  it('gives each their own ballpark to bat, pitch or catch in', () => {
    for (const mode of ['derby', 'bat', 'pitch', 'catch']) {
      choose(mode); const p = arcade(baseball, { players: 2 }); p.go(400, busy());
      expect(parksOf(p.game).map((d) => d.shown), mode).toEqual([true, true]); expect(p.ctx.stage.views, mode).toHaveLength(2); expect(p.scores, mode).toHaveLength(2); p.close();
    }
  });
});

describe('Big Swing taking turns', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('gives everyone two goes against the computer, in every way of playing', () => {
    for (const mode of ['both', 'bat', 'pitch', 'catch']) {
      choose(mode); const p = arcade(baseball, { players: 3, turns: true }), act = busy(), did: string[] = [];
      p.go(900, (q) => {
        act(q); const parks = parksOf(q.game), up = q.ctx.turns!.up, d = parks[up];
        expect(parks.map((x) => x.shown)).toEqual(parks.map((_, i) => i === up)); expect(q.ctx.stage.views).toHaveLength(1);
        const now = `${up} ${d.pitcher && 'player' in d.pitcher ? (d.batter!.player === up ? 'bats' : 'pitches') : 'catches'}`; if (did.at(-1) !== now) did.push(now);
      });
      expect(p.calls, mode).toEqual([1, 2, 0, 1, 2]); expect(p.scores, mode).toHaveLength(3);
      const [first, second] = { both: ['bats', 'pitches'], bat: ['bats', 'bats'], pitch: ['pitches', 'pitches'], catch: ['catches', 'catches'] }[mode]!;
      expect(did, mode).toEqual([...[0, 1, 2].map((i) => `${i} ${first}`), ...[0, 1, 2].map((i) => `${i} ${second}`)]); p.close();
    }
  });
  it('gives everyone one go in a derby, which is as long as it needs to be', () => {
    choose('derby'); const p = arcade(baseball, { players: 3, turns: true }), act = busy(); p.go(600, act);
    expect(p.calls).toEqual([1, 2]); expect(p.scores).toHaveLength(3); expect(p.note).toMatch(/^Longest: |^Nobody/); p.close();
  });
  it('goes by the hand of whoever stepped up, not of whoever was there before', () => {
    choose('bat'); const p = arcade(baseball, { players: 2, turns: true }), sides: number[] = [];
    p.go(400, (q) => { const up = q.ctx.turns!.up; q.trackers[0].personal = { hand: up ? 'left' : 'right' } as never; sides[up] ??= 0; if (q.t > 1) sides[up] = (parksOf(q.game)[up].batter as unknown as { side: number }).side; });
    expect(sides).toEqual([1, -1]); p.close();
  });
});
