import { describe, expect, it } from 'vitest';
import { GAMES } from '../src/games';
import { playable, seatsFor } from '../src/games/seats';
import { arcade } from './arcade';

/** The ones where each player has a part of the screen to themselves. In all the others both share the one picture. */
const SPLIT = ['archery', 'baseball', 'bowling', 'buckets', 'climb', 'disc', 'football', 'freeze', 'golf', 'kayak', 'runner', 'tennis'];
/** The ones up to four can play in turn. */
const TURNS = ['archery', 'baseball', 'bowling', 'disc', 'football', 'golf'];

describe('two players', () => {
  it('can play every game there is at the same time', () => {
    for (const g of GAMES) { expect(playable(g, { players: 2, turns: 1 }), g.id).toBe(true); expect(seatsFor(g, { players: 2, turns: 1 }), g.id).toEqual({ view: 2, turns: 1 }); }
    expect(GAMES.filter((g) => g.split).map((g) => g.id).sort()).toEqual(SPLIT); expect(GAMES.filter((g) => g.turns).map((g) => g.id).sort()).toEqual(TURNS);
  });
  for (const g of GAMES) it(`each have a part in ${g.title}, on ${g.split ? 'their own half' : 'one screen'}, and a score of their own`, () => {
    const p = arcade(g, { players: 2 }); let n = 0;
    // The second takes three times as long over everything as the first.
    p.go(900, ({ bodies: [a, b], t }) => { if (t > n * 1.7) { if (++n % 3 === 0) b.throw('right'); a.throw('right'); } });
    expect(p.ctx.stage.views).toHaveLength(g.split ? 2 : 1); expect(p.calls).toEqual([]); expect(p.scores).toHaveLength(2); for (const s of p.scores!) expect(Number.isFinite(s)).toBe(true); p.close();
  });
});
