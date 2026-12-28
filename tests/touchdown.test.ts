import { afterEach, describe, expect, it, vi } from 'vitest';
import { football } from '../src/games/football';
import { ideal, type Route } from '../src/games/football-plays';
import { arcade } from './arcade';

interface Field { index: number; phase: string; score: number; goes: number; completions: number; root: { visible: boolean }; play: { state: string; t: number; route: Route } | null; kick: { state: string; t: number } | null }
const fieldsOf = (game: unknown) => (game as { fields: Field[] }).fields;
/** What a decent player does: throws on time, and swings a leg, or an arm, at the ball. `at` is whose body it is. */
function play(f: Field, body: { throw(hand: 'left' | 'right'): void; aim: number }) {
  if (f.phase === 'qb' && f.play!.state === 'live' && f.play!.t > ideal(f.play!.route) - 0.25) body.throw('right');
  if (f.phase === 'kick' && f.kick!.state === 'aim' && f.kick!.t > 1) body.throw('right');
}

describe('Touchdown', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('has two play at once, each on their own field and at their own position', () => {
    const p = arcade(football, { players: 2 }), apart = new Set<string>();
    // Only the first one ever throws, so nothing one does may move the other.
    p.go(90, ({ bodies, game }) => { const [a, b] = fieldsOf(game); play(a, bodies[0]); apart.add(`${a.phase},${b.phase}`); });
    expect(p.ctx.stage.views).toHaveLength(2); expect(p.calls).toEqual([]); expect(p.scores).toHaveLength(2);
    expect(apart).toContain('rb,qb'); expect(p.scores![0]).toBeGreaterThan(p.scores![1]); expect(fieldsOf(p.game)[1].completions).toBe(0);
    // The words in the middle belong to both, so what is only for one is said over their own half.
    expect(p.said).toEqual(['Throw when it turns green!']); expect(p.pops.join()).toContain('Run for the end zone!'); p.close();
  });
  it('gives three people two goes each, one after another, and each keeps their own score', () => {
    const p = arcade(football, { players: 3, turns: true }), seen: string[] = [];
    p.go(400, ({ bodies, game, ctx }) => {
      const fields = fieldsOf(game), f = fields[ctx.turns!.up]; play(f, bodies[0]);
      const now = `${f.index}:${f.goes}`; if (seen.at(-1) !== now) seen.push(now);
      expect(fields.filter((q) => q.root.visible)).toEqual([f]); expect(ctx.stage.views).toHaveLength(1);
    });
    expect(p.calls).toEqual([1, 2, 0, 1, 2]); expect(seen).toEqual(['0:0', '1:0', '2:0', '0:1', '1:1', '2:1']);
    expect(p.scores).toHaveLength(3); for (const s of p.scores!) expect(s).toBeGreaterThan(40); expect(p.t).toBeGreaterThan(239); expect(p.t).toBeLessThan(262); p.close();
  });
});
