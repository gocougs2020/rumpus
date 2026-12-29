import { describe, expect, it } from 'vitest';
import { GAMES } from '../src/games';
import { bowling } from '../src/games/bowling';
import { callThem, castOf, seatsFor } from '../src/games/seats';
import { settings, updateSettings } from '../src/settings';
import { Hud } from '../src/ui/hud';
import { arcade } from './arcade';

describe('who plays', () => {
  const who = (players: 1 | 2, turns = 1) => ({ players, turns });
  it('puts one person in front of the camera at a time when there are three or more', () => {
    expect(seatsFor({ turns: true }, who(1, 3))).toEqual({ view: 1, turns: 3, relay: 1 });
    expect(seatsFor({ turns: true }, who(2, 8))).toEqual({ view: 1, turns: 8, relay: 1 });
    // Saved by hand, or by a later version.
    expect(seatsFor({ turns: true }, who(1, 99)).turns).toBe(8); expect(seatsFor({ turns: true }, who(1, NaN)).turns).toBe(1);
  });
  it('has everyone play a whole round, one after another, in a game without turns', () => {
    for (const g of GAMES) { const s = seatsFor(g, who(1, 5)); expect(s.view, g.id).toBe(1); expect(s.turns * s.relay, g.id).toBe(5); }
    expect(seatsFor({}, who(2, 4))).toEqual({ view: 1, turns: 1, relay: 4 });
  });
  it('has two play side by side, or one after the other in a game they can’t share', () => {
    expect(seatsFor({ turns: true }, who(2))).toEqual({ view: 2, turns: 1, relay: 1 });
    expect(seatsFor({ solo: true, turns: true }, who(2))).toEqual({ view: 1, turns: 2, relay: 1 }); expect(seatsFor({ solo: true }, who(2))).toEqual({ view: 1, turns: 1, relay: 2 });
    expect(seatsFor({ solo: true }, who(1))).toEqual({ view: 1, turns: 1, relay: 1 });
  });
  it('calls people what they said, or what they are known as, or by their number', () => {
    updateSettings({ names: [] }); callThem(1, '  Sam ');
    expect(castOf(1).name).toBe('Sam'); expect(castOf(0).name).toBe('Player 1'); expect(castOf(2, 'Ana').name).toBe('Ana');
    // It can’t be Sam again, and what someone types counts for more than who the camera takes them for.
    expect(castOf(0, 'Sam').name).toBe('Player 1'); expect(castOf(1, 'Ana').name).toBe('Sam');
    callThem(1, ''); expect(castOf(1).name).toBe('Player 2'); expect(settings.names).toHaveLength(8);
    expect(new Set(Array.from({ length: 8 }, (_, i) => castOf(i).css)).size).toBe(8);
  });
  it('uses a second camera in six games and no others, and says how to stand with one', () => {
    const uses = (what: string) => GAMES.filter((g) => g.second === what).map((g) => g.id).sort();
    expect(uses('full')).toEqual(['baseball', 'bowling', 'football']); expect(uses('hands')).toEqual(['archery', 'golf', 'tennis']);
    // Bowling is rolled facing the screen, which one camera sees well enough.
    for (const g of GAMES) if (g.second && g.id !== 'bowling') expect(g.stance, g.id).toMatch(/half-turned/);
  });
});

describe('whose turn it is', () => {
  it('takes down the hint of whoever was up before, and leaves the next person’s', () => {
    const part = () => { const on = new Set<string>(); return { on, textContent: '', setAttribute() {}, removeAttribute() {}, classList: { toggle: (c: string, yes: boolean) => { if (yes) on.add(c); else on.delete(c); }, remove: (...c: string[]) => { c.forEach((x) => on.delete(x)); } } }; };
    // Just the parts of it that show hints, as there is no page here. Player 2 hasn't had one yet.
    const cards = [part(), part(), part()], prompts = [part(), undefined, part()], hud = Object.create(Hud.prototype) as Hud; Object.assign(hud, { cards, prompts, level: 'standard' });
    hud.prompt(0, 'Swing!', 'go'); hud.up(1); expect(prompts[0]!.on.size).toBe(0); expect(cards.map((c) => c.on.has('up'))).toEqual([false, true, false]);
    hud.prompt(2, 'Get ready'); hud.up(2); expect(prompts[2]!.on.has('on')).toBe(true);
  });
});

describe('Strike Alley', () => {
  it('has everyone bowl five frames at a time, ten in all', () => {
    const p = arcade(bowling, { players: 3, turns: true }); let last = -9;
    p.go(1500, ({ bodies, t }) => { if (t - last > 1.6) { last = t; bodies[0].throw('right'); } });
    expect(p.calls).toEqual([1, 2, 0, 1, 2]); expect(p.scores).toHaveLength(3); for (const s of p.scores!) expect(s).toBeGreaterThan(20);
    p.close();
  });
  it('has nobody called up when two bowl side by side, or one alone', () => {
    for (const players of [1, 2]) { const p = arcade(bowling, { players }); let last = -9; p.go(600, ({ bodies, t }) => { if (t - last > 1.6) { last = t; for (const b of bodies) b.throw('right'); } }); expect(p.calls).toEqual([]); expect(p.scores).toHaveLength(players); p.close(); }
  });
});
