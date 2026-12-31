import { describe, expect, it } from 'vitest';
import { seeded } from '../src/engine/stage';
import { gloves, Target, tempo, wanted } from '../src/games/baseball/fielding';
import { carry, FEET, LONGEST, meet, wallAt, type Contact, type Hit } from '../src/games/baseball/hit';
import { BASES, FIELD, Play, walk, type Call, type Rules } from '../src/games/baseball/play';

const EMPTY = [false, false, false], LEVELS = [{ kids: true, pro: false }, { kids: false, pro: false }, { kids: false, pro: true }];
const swing = (more: Partial<Contact> = {}): Contact => ({ off: 0, high: 0, climb: 15, speed: 10, to: -1, kids: false, ...more });
const ball = (spray: number, launch: number, pace: number): Hit => ({ clean: 1, part: 'sweet' as Hit['part'], spray, launch, pace });
/** Plays one ball out. `throws` is for a person: where to throw, or null to hold on to it. */
function play(h: Hit, on: readonly boolean[] = EMPTY, outs = 0, more: Partial<Rules> = {}, person?: { ready?: boolean; throws?: (p: Play) => number | null }) {
  const p = new Play(h, on, outs, { kids: false, pro: false, rand: () => 0.5, person: !!person, batting: !person, ...more }), calls: Call[] = [];
  for (let i = 0; i < 60 * 40 && !p.done; i++) { if (person) { p.ready = person.ready ?? true; const to = p.holder !== null && p.t > 0 ? person.throws?.(p) : null; if (to !== null && to !== undefined) p.throwTo(to); } calls.push(...p.step(1 / 60)); }
  return { p, calls, kinds: calls.map((c) => c.kind) };
}

describe('how far a ball goes', () => {
  it('never goes past 550 feet, whoever hits it and whatever was thrown', () => {
    for (const kids of [false, true]) for (let speed = 2; speed <= 40; speed += 2) for (let climb = -10; climb <= 45; climb += 5) for (const mph of [40, 80, 110]) {
      const h = meet(swing({ speed, climb, kids, pitch: { kind: 'Fastball', mph, y: 2.4 } })); if (h) expect(carry(h) * FEET).toBeLessThanOrEqual(LONGEST);
    }
  });
  it('gets there only with a great swing, and depends on how well it was hit', () => {
    const far = (c: Partial<Contact>) => carry(meet(swing({ climb: 20, ...c }))!) * FEET;
    expect(far({ speed: 18 })).toBeGreaterThan(480); expect(far({ speed: 10 })).toBeGreaterThan(far({ speed: 7 }) + 40);
    expect(far({})).toBeGreaterThan(far({ off: 0.06 }) + 30); expect(far({})).toBeGreaterThan(far({ high: -0.6, climb: 0 }) + 30);
  });
  it('is pulled left by a right-hander who is early, and goes right when they are late. A left-hander is the other way round', () => {
    expect(meet(swing({ off: -0.07, to: -1 }))!.spray).toBeLessThan(-10); expect(meet(swing({ off: 0.07, to: -1 }))!.spray).toBeGreaterThan(10);
    expect(meet(swing({ off: -0.07, to: 1 }))!.spray).toBeGreaterThan(10); expect(meet(swing({ off: 0.07, to: 1 }))!.spray).toBeLessThan(-10);
  });
  it('depends on the pitch: sinkers are beaten into the ground, floaters are lifted, and fast ones come off faster', () => {
    const off = (kind: 'Fastball' | 'Sinker' | 'Eephus', mph = 75, y = 2) => meet(swing({ pitch: { kind, mph, y } }))!;
    expect(off('Sinker').launch).toBeLessThan(off('Fastball').launch - 5); expect(off('Eephus').launch).toBeGreaterThan(off('Fastball').launch);
    expect(meet(swing({ speed: 6, pitch: { kind: 'Fastball', mph: 95, y: 2 } }))!.pace).toBeGreaterThan(meet(swing({ speed: 6, pitch: { kind: 'Fastball', mph: 55, y: 2 } }))!.pace);
    expect(off('Fastball', 75, 2.9).launch).toBeGreaterThan(off('Fastball', 75, 1.2).launch);
  });
});

describe('a ball in play', () => {
  it('is an out at first when it is hit on the ground at an infielder', () => {
    for (const spray of [-35, -20, 0, 20, 35]) { const { p, calls } = play(ball(spray, -8, 34)); expect(p.outs, `${spray}`).toBe(1); expect(calls.at(-1)).toMatchObject({ kind: 'out', base: 1, force: true }); }
  });
  it('is caught when it is hit in the air near somebody, and a hit when it drops between them', () => {
    const fly = play(ball(0, 25, 38)); expect(fly.kinds).toContain('caught'); expect(fly.p.outs).toBe(1); expect(fly.p.reached).toBe(0);
    const gap = play(ball(14, 22, 36)); expect(gap.kinds).not.toContain('caught'); expect(gap.p.reached).toBeGreaterThan(0); expect(gap.p.clean).toBe(true);
  });
  it('is a home run over the wall, and everybody on base scores', () => {
    const { p, calls } = play(ball(0, 32, 46), [true, false, true]); expect(calls).toEqual([{ kind: 'homer', runs: 3 }]); expect(p.runs).toBe(3); expect(p.reached).toBe(4);
  });
  it('takes 370 feet to clear the wall down the lines and 400 in center, and always more than that', () => {
    expect(wallAt(0) * FEET).toBeGreaterThanOrEqual(400); expect(wallAt(45) * FEET).toBeGreaterThanOrEqual(370); expect(wallAt(-45)).toBe(wallAt(45)); expect(wallAt(45) * FEET).toBeLessThan(380);
    let seen = 0; for (let spray = -45; spray <= 45; spray += 5) { let least = Infinity; for (let launch = 15; launch <= 50; launch += 5) for (let pace = 34; pace < 48; pace += 0.25) { const h = ball(spray, launch, pace), p = new Play(h, EMPTY, 0, { kids: false, pro: false, rand: () => 0.5, person: false, batting: true }); if (p.homer) { seen++; least = Math.min(least, carry(h) * FEET); } }
      expect(least, `${spray}`).toBeGreaterThanOrEqual(wallAt(spray) * FEET - 1); expect(least, `${spray}`).toBeLessThan(wallAt(spray) * FEET + 25); }
    expect(seen).toBeGreaterThan(100);
  });
  it('is foul outside the lines, and nobody moves', () => { const { p, kinds } = play(ball(-60, 20, 34), [true, true, false]); expect(kinds).toEqual(['foul']); expect(p.outs + p.runs).toBe(0); });
  it('can be a double play with somebody on first', () => {
    // Only the hardest ones, straight at somebody, are turned.
    let turned = 0; for (let spray = -35; spray <= 35; spray += 5) for (const pace of [30, 38, 46]) turned += Number(play(ball(spray, -8, pace), [true, false, false], 0, { pro: true }).p.outs === 2);
    expect(turned).toBeGreaterThan(0);
  });
  it('lets a runner on third score on a deep fly, but not when that is the third out', () => {
    const deep = ball(0, 40, 33), score = play(deep, [false, false, true]), last = play(deep, [false, false, true], 2);
    expect(score.kinds).toContain('caught'); expect(score.p.runs).toBe(1); expect(last.p.outs).toBe(1); expect(last.p.runs).toBe(0);
  });
  it('never loses a runner, or puts two on one base, however it goes', () => {
    const rand = seeded(5);
    for (let n = 0; n < 500; n++) {
      const on = [rand() < 0.5, rand() < 0.5, rand() < 0.5], outs = Math.floor(rand() * 3), level = LEVELS[n % 3], person = n % 2 === 0, before = 1 + on.filter(Boolean).length;
      const { p } = play(ball(rand() * 100 - 50, rand() * 70 - 20, 18 + rand() * 28), on, outs, { ...level, rand }, person ? { ready: rand() < 0.7, throws: (q) => (rand() < 0.03 ? (rand() < 0.7 ? q.best() : Math.floor(rand() * 4)) : null) } : undefined);
      expect(p.done, `${n}`).toBe(true); expect(p.t).toBeLessThan(25); expect(outs + p.outs).toBeLessThanOrEqual(3);
      if (p.foul || outs + p.outs === 3) continue;
      const standing = p.runners.filter((r) => !r.out && !r.home), spots = standing.map((r) => Math.round(r.s));
      expect(new Set(spots).size, `${n}: ${spots}`).toBe(spots.length); expect(p.runs + p.outs + p.bases.filter(Boolean).length, `${n}`).toBe(before);
    }
  });
});

describe('fielding by hand', () => {
  const grounder = ball(-20, -8, 34);
  it('goes to whoever is nearest to where it is going', () => {
    const by = (h: Hit) => FIELD[new Play(h, EMPTY, 0, { kids: false, pro: false, rand: () => 0.5, person: true, batting: false }).chaser];
    expect(by(grounder)).toBe('shortstop'); expect(by(ball(20, -8, 34))).toBe('second base'); expect(by(ball(0, 25, 40))).toBe('center field'); expect(by(ball(0, 60, 14))).toMatch(/pitcher|catcher/);
  });
  it('gets the runner with a throw to the right base, and not with one to the wrong base or none at all', () => {
    const throws = (base: number | null) => { let went = false; return play(grounder, EMPTY, 0, {}, { throws: () => (went ? null : ((went = true), base)) }).p; };
    expect(throws(1).outs).toBe(1); expect(throws(3).outs).toBe(0); expect(throws(null).outs).toBe(0); expect(throws(null).reached).toBeGreaterThan(0);
  });
  it('leaves a person time to see it, pick a base and throw', () => { for (const level of LEVELS) { const { p } = play(grounder, EMPTY, 0, level, { throws: (q) => (q.t > q.meets + 0.6 ? q.best() : null) }); expect(p.outs).toBe(1); } });
  it('lets a ball past a glove that is not there', () => { const { p, kinds } = play(grounder, EMPTY, 0, {}, { ready: false }); expect(kinds).toContain('missed'); expect(p.outs).toBe(0); expect(p.clean).toBe(false); });
  it('asks for a glove down for a grounder and up for a fly, and forgives a child more', () => {
    const rand = seeded(3); for (let i = 0; i < 40; i++) { expect(wanted(0.3, rand, false, false).y).toBeLessThan(-0.8); expect(wanted(2.9, rand, false, false).y).toBe(1); expect(Math.abs(wanted(1, rand, true, false).x)).toBeLessThanOrEqual(0.25); }
    const want = { x: 0.6, y: -1 }; expect(gloves({ x: 0.5, y: -0.8 }, want, false, true)).toBe(true); expect(gloves({ x: -0.1, y: -0.6 }, want, false, false)).toBe(false); expect(gloves({ x: -0.1, y: -0.6 }, want, true, false)).toBe(true); expect(gloves(null, want, true, false)).toBe(false);
  });
  it('slows a hard one down enough to react to, and never speeds one up', () => { for (const { kids, pro } of LEVELS) { expect(0.6 / tempo(0.6, kids, pro)).toBeGreaterThan(1.3); expect(tempo(9, kids, pro)).toBe(1); } });
  it('picks a base with a step, the same way round as the fielder sees them', () => {
    const all = [1, 2, 3], t = new Target(all, 1, false); expect(t.base).toBe(2); expect(t.look(all, -0.8)).toBe(1); expect(t.look(all, 0)).toBe(2); expect(t.look(all, 0.8)).toBe(3);
    const two = new Target([1, 2], 2, false); expect(two.base).toBe(1); expect(two.look([1, 2], 0.05)).toBe(1); expect(two.look([1, 2], 0.5)).toBe(2); expect(two.look([1, 2], 0)).toBe(2);
    expect(new Target([1, 2], 2, true).base).toBe(2); expect(two.look([3], 0)).toBe(3);
  });
});

describe('four balls', () => {
  it('moves up only the runners who have to make way', () => {
    expect(walk(EMPTY)).toEqual({ on: [true, false, false], runs: 0 }); expect(walk([false, true, false])).toEqual({ on: [true, true, false], runs: 0 });
    expect(walk([true, false, true])).toEqual({ on: [true, true, true], runs: 0 }); expect(walk([true, true, true])).toEqual({ on: [true, true, true], runs: 1 });
  });
});
it('has the bases a real diamond apart', () => { for (let i = 0; i < 4; i++) { const a = BASES[i], b = BASES[(i + 1) % 4]; expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeCloseTo(26.87, 1); } });
