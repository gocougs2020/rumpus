import { afterEach, describe, expect, it, vi } from 'vitest';
import { seeded } from '../src/engine/stage';
import { baseball } from '../src/games/baseball';
import { Derby, GOLDEN, lofted, longest, SECONDS, serve, WORTH } from '../src/games/baseball/derby';
import { carry, FEET, LONGEST, meet } from '../src/games/baseball/hit';
import { Play } from '../src/games/baseball/play';
import { arcade } from './arcade';

/** How many of a lot of swings go over the wall. `loose` is how far out the timing and the height usually are, and `speed` how hard it is swung. */
function over(level: { kids: boolean; pro: boolean }, loose: number, speed: number) {
  const rand = seeded(7), wobble = () => (rand() + rand() + rand() - 1.5) / 0.5, n = 1500; let gone = 0, far = 0;
  for (let i = 0; i < n; i++) {
    const p = serve(rand, level.kids, level.pro), met = meet({ off: wobble() * loose, high: wobble() * loose * 6, climb: 5 + wobble() * 10, speed: speed + wobble(), to: -1, kids: level.kids, pitch: { kind: p.name, mph: p.mph, y: p.y } });
    if (!met) continue;
    const h = lofted(met, level.kids, level.pro); far = Math.max(far, carry(h) * FEET);
    gone += Number(new Play(h, [false, false, false], 0, { ...level, rand, person: false, batting: true, derby: true }).homer);
  }
  return { rate: gone / n, far };
}
const KIDS = { kids: true, pro: false }, STANDARD = { kids: false, pro: false }, PRO = { kids: false, pro: true };

describe('a home run derby', () => {
  it('rewards a good swing, gives everybody a chance, and never goes past 550 feet', () => {
    const child = over(KIDS, 0.07, 6), learner = over(STANDARD, 0.07, 8), good = over(STANDARD, 0.035, 10), best = over(PRO, 0.03, 11);
    const all = JSON.stringify({ child, learner, good, best });
    expect(child.rate, all).toBeGreaterThan(0.2); expect(learner.rate, all).toBeGreaterThan(0.1); expect(learner.rate, all).toBeLessThan(0.45); expect(good.rate, all).toBeGreaterThan(0.45); expect(good.rate, all).toBeLessThan(0.9); expect(best.rate, all).toBeLessThan(0.9);
    for (const r of [child, learner, good, best, over(STANDARD, 0.01, 40)]) expect(r.far).toBeLessThanOrEqual(LONGEST);
  });
  it('throws pitches that can be hit, in the strike zone', () => { const rand = seeded(2); for (const { kids, pro } of [KIDS, STANDARD, PRO]) for (let i = 0; i < 100; i++) { const p = serve(rand, kids, pro); expect(Math.abs(p.x)).toBeLessThan(0.7); expect(p.y).toBeGreaterThan(1.3); expect(p.y).toBeLessThan(3); } });
  it('turns to gold near the end, once, and then runs out, once', () => {
    const d = new Derby(), said: string[] = []; for (let i = 0; i < (SECONDS + 5) * 10; i++) { const s = d.tick(0.1); if (s) said.push(`${s} ${Math.round(d.left)}`); }
    expect(said).toEqual([`golden ${GOLDEN}`, 'time 0']); expect(d.over).toBe(true);
  });
  it('counts gold ones double and keeps the longest', () => {
    const d = new Derby(); expect(d.count(400, true, false)).toBe(WORTH.homer); expect(d.count(520, false, false)).toBe(0); expect(d.count(390, true, true)).toBe(WORTH.homer * 2);
    expect(d.homers).toBe(2); expect(d.longest).toBe(400);
  });
  it('settles a tie by the longest one, and is worth less than another home run', () => { expect(longest([{ longest: 400 }, { longest: 450 }])).toEqual([0, WORTH.longest]); expect(longest([{ longest: 0 }, { longest: 0 }])).toEqual([0, 0]); expect(longest([{ longest: 400 }])).toEqual([0]); expect(WORTH.longest).toBeLessThan(WORTH.homer); });
  it('has nobody run and nobody field, and is soon over when it is on the ground', () => {
    const hit = (launch: number, pace: number) => new Play({ clean: 1, part: 'sweet' as never, spray: 0, launch, pace }, [false, false, false], 0, { ...STANDARD, rand: () => 0.5, person: false, batting: true, derby: true });
    const roller = hit(-10, 30), homer = hit(30, 46); while (!roller.done) roller.step(1 / 60); while (!homer.done) homer.step(1 / 60); const soon = roller.t; homer.coast(2); roller.coast(1);
    expect(soon).toBeLessThan(1); expect(roller.outs + roller.runs).toBe(0); expect(roller.holder).toBeNull(); expect(roller.runners[0].s).toBe(0); expect(homer.homer).toBe(true); expect(homer.runners[0].s).toBe(0);
  });
});

describe('Big Swing as a derby', () => {
  afterEach(() => vi.unstubAllGlobals());
  /** Swings as the ball gets to the plate, or not at all. */
  const go = (swings: boolean, level: { kids?: boolean; pro?: boolean } = {}) => {
    vi.stubGlobal('localStorage', { getItem: (k: string) => (k === 'rumpus:baseballMode' ? '"derby"' : null), setItem() {} });
    const p = arcade(baseball, { players: 1, ...level }); let pitches = 0, was = '', done = false;
    p.go(300, ({ game, bodies: [b] }) => {
      const [d] = (game as unknown as { duels: { state: string; travel: number; pitch: { time: number } }[] }).duels;
      if (d.state === 'flight' && was !== 'flight') { pitches++; done = false; }
      if (swings && d.state === 'flight' && !done && d.travel > d.pitch.time - 0.22) { done = true; b.throw('right'); }
      was = d.state;
    });
    p.close(); return { ...p, pitches, t: p.t };
  };
  it('pitches until time is up at every level, and says how it went', () => {
    for (const level of [{ kids: true }, {}, { pro: true }]) {
      const r = go(true, level), homers = r.pops.filter((s) => /HOME RUN!|GOLDEN!/.test(s)).length;
      expect(r.t).toBeGreaterThan(SECONDS); expect(r.t).toBeLessThan(SECONDS + 15); expect(r.pitches).toBeGreaterThan(13); expect(r.pops).toContain('Gold balls!'); expect(r.pops.join()).not.toMatch(/Strike|Ball \d|Out at/);
      expect(r.note).toMatch(new RegExp(`^${homers} home runs?`)); expect(r.scores![0]).toBeGreaterThanOrEqual(homers * WORTH.homer);
    }
  });
  it('gives nothing for watching them go by', () => { const r = go(false); expect(r.scores).toEqual([0]); expect(r.note).toBe('0 home runs'); expect(r.pops).toContain('Swing away!'); });
});
