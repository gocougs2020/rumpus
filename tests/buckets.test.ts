import { afterEach, describe, expect, it, vi } from 'vitest';
import { buckets } from '../src/games/buckets';
import { blocks, crisp, cutting, Dribble, dribbles, judgeShot, offGreen, offOpen, pick, POSSESSIONS, Reach, scores, sweep } from '../src/games/buckets/rules';
import { MotionTracker } from '../src/motion/tracker';
import type { Side } from '../src/motion/types';
import { VirtualBody } from '../src/motion/virtual-body';
import { arcade, type Played } from './arcade';

const FPS = 30;
/** Someone in front of a camera: stands still for two seconds, then does what `act` says. */
function perform(seconds: number, act: (b: VirtualBody, t: number) => void, watch: (m: MotionTracker, t: number, dt: number) => void) {
  const b = new VirtualBody(), m = new MotionTracker(), dt = 1 / FPS;
  for (let i = 0; i < (seconds + 2) * FPS; i++) {
    const now = i * dt, t = now - 2; if (t >= 0) act(b, t);
    m.ingest(b.step(dt), b.aspect, now); m.tick(now, dt); m.drain(); if (t >= 0) watch(m, t, dt);
  }
}
/** A hand going up and down, `rate` times a second, starting from the top. */
const pump = (t: number, rate: number, size = 0.2, mid = -0.6) => mid + size * Math.cos(t * rate * Math.PI * 2);

describe('Buckets: shooting', () => {
  it('scores a jump on the green light highest, and is kinder in Kids mode', () => {
    expect(judgeShot(0.05, false)).toBe('swish'); expect(judgeShot(-0.3, false)).toBe('good'); expect(judgeShot(0.6, false)).toBe('miss');
    expect(judgeShot(0.2, false)).toBe('good'); expect(judgeShot(0.2, true)).toBe('swish'); expect(dribbles(true)).toBeLessThan(dribbles(false));
  });
  it('asks for better timing from behind the arc', () => { expect(judgeShot(0.13, false)).toBe('swish'); expect(judgeShot(0.13, false, false, true)).toBe('good'); });
  it('measures from the nearest green light', () => {
    const s = sweep(false); expect(offGreen(0.1, false)).toBeCloseTo(0.1 - s);
    expect(offGreen(s - 0.2, false)).toBeCloseTo(-0.2); expect(offGreen(s + 0.2, false)).toBeCloseTo(0.2); expect(offGreen(2 * s - 0.1, false)).toBeCloseTo(-0.1);
  });
  it('sees both hands up during a jump, whichever comes first', () => {
    for (const lead of [0.5, -0.12]) {
      let jumped = -9, shot = 0;
      perform(2, (b, t) => { if (t > 1 - lead) { b.left = { x: -0.4, y: 1.4 }; b.right = { x: 0.4, y: 1.4 }; } if (t >= 1 && t < 1.04) b.jump(); },
        (m, t) => { if (m.did('jump')) jumped = t; if (t - jumped < 0.45 && m.hands.left.raised && m.hands.right.raised) { shot++; jumped = -9; } });
      expect(shot, `hands ${lead > 0 ? 'before' : 'after'}`).toBe(1);
    }
  });
  it('lets a perfect shot over a hand, but not a decent one', () => { expect(scores('swish', true)).toBe(true); expect(scores('good', false)).toBe(true); expect(scores('good', true)).toBe(false); expect(scores('miss', false)).toBe(false); });
  it('blocks with a jump as the ball leaves, and not with one long before or after', () => { expect(blocks(10, 10, false)).toBe(true); expect(blocks(9.4, 10, false)).toBe(false); expect(blocks(10.4, 10, false)).toBe(false); expect(blocks(10.3, 10, true)).toBe(true); });
});

describe('Buckets: passing', () => {
  it('frees one team-mate and then the other', () => {
    const every = cutting(false), free = (side: Side) => Array.from({ length: 100 }, (_, i) => (i / 100) * every).filter((t) => crisp(offOpen(t, side, false), false));
    expect(free('left').length).toBeGreaterThan(20); expect(free('left').some((t) => free('right').includes(t))).toBe(false); expect(offOpen(every * 0.4, 'left', false)).toBeCloseTo(0);
  });
  it('picks off a pass with an arm out before it goes by, but not one that guessed', () => { expect(pick(-0.1, 0.75, false)).toBe('early'); expect(pick(0.3, 0.75, false)).toBe('steal'); expect(pick(0.7, 0.75, false)).toBe('late'); });
  it('counts an arm going out once, and not one that stays there, goes up or hangs down', () => {
    const count = (pose: (t: number) => { x: number; y: number }) => { const r = new Reach(), out: (Side | null)[] = []; perform(3, (b, t) => { b.right = pose(t); }, (m) => { const s = r.read(m.hands, false); if (s) out.push(s); }); return out; };
    expect(count((t) => (t > 1 ? { x: 1.6, y: 0 } : { x: 0.4, y: -0.6 }))).toEqual(['right']);
    expect(count((t) => (t % 1.4 > 0.7 ? { x: 1.6, y: 0 } : { x: 0.4, y: -0.6 }))).toEqual(['right', 'right']);
    expect(count((t) => (t > 1 ? { x: 0.5, y: 1.3 } : { x: 0.4, y: -0.6 }))).toEqual([]); expect(count((t) => ({ x: 0.6, y: pump(t, 2) }))).toEqual([]);
  });
});

describe('Buckets: dribbling', () => {
  const run = (act: (b: VirtualBody, t: number) => void, seconds = 6) => {
    const d = new Dribble(), at: { t: number; by: Side }[] = [], seen: { t: number; high: number; hand: number }[] = []; d.start('right');
    perform(seconds, act, (m, t, dt) => { const by = d.read(m.hands, dt, false); if (by) at.push({ t, by }); seen.push({ t, high: d.high, hand: m.hands.right.fromY }); }); return { d, at, seen };
  };
  it('bounces once for every push, however fast they come', () => {
    for (const rate of [0.8, 1.4, 2, 2.8]) { const { at } = run((b, t) => { b.right = { x: 0.6, y: pump(t, rate) }; }); expect(Math.abs(at.length - rate * 6), `${rate} a second`).toBeLessThanOrEqual(1); expect(at.every((p) => p.by === 'right')).toBe(true); }
  });
  it('is up in the hand when the hand is up, and down when it is down', () => {
    for (const rate of [1.4, 2, 2.6]) {
      const { seen } = run((b, t) => { b.right = { x: 0.6, y: pump(t, rate) }; }), late = seen.filter((s) => s.t > 2), mean = (of: typeof late) => of.reduce((n, s) => n + s.high, 0) / of.length;
      const up = mean(late.filter((s) => s.hand > -0.5)), down = mean(late.filter((s) => s.hand < -0.7)); expect(up - down, `${rate} a second`).toBeGreaterThan(0.25); expect(up).toBeGreaterThan(0.6);
    }
  });
  it('goes with the hand that is doing it, and follows a change of hands', () => {
    // The other arm swings a little too.
    const { at } = run((b, t) => { const l = t > 3; b.right = { x: 0.6, y: l ? pump(t, 2, 0.07) : pump(t, 2) }; b.left = { x: -0.6, y: l ? pump(t, 2) : pump(t, 2, 0.07) }; });
    expect(at.filter((p) => p.t < 3 && p.by !== 'right')).toEqual([]); expect(at.filter((p) => p.t > 4 && p.by !== 'left')).toEqual([]); expect(at.length).toBeGreaterThan(9);
  });
  it('stays in the hand when nobody pushes it', () => { const { at, d } = run((b, t) => { b.right = { x: 0.6, y: -0.4 - t * 0.05 }; }); expect(at).toEqual([]); expect(d.k).toBe(-1); });
});

/** The parts of the game a player can see. */
interface Seen { phase: string; t: number; wind: number; fly: number; side: Side; turn: number; count: number; clean: boolean; atk: { i: number; x: number; ai: { gather: number; warning: number } | null }; def: { i: number; x: number } }
const look = (p: Played) => p.game as unknown as Seen;
const LOW = { x: 0.6, y: -0.45 }, UP = (s: number) => ({ x: s * 0.4, y: 1.4 });
/** Plays one player's part, about as well as anyone could. `skill` says what they bother with. */
function player(i: number, { catches = true, dribble = true, shoot = 0 as number | null, steal = false, block = false, pass = false, guard = true } = {}) {
  let jumped = -9;
  return (p: Played) => {
    const g = look(p), b = p.bodies[i], mine = g.atk.i === i;
    b.left = null; b.right = { ...LOW }; b.lane = 0;
    const out = (s: Side) => { b[s] = { x: s === 'left' ? -1.6 : 1.6, y: 0.1 }; }, k = (g.t - g.wind) / g.fly;
    if (mine) {
      if (g.phase === 'feed' && catches && k > 0.3) out(g.side);
      if (g.phase !== 'live') return;
      const { kids, pro } = p.ctx;
      if (pass && g.count < dribbles(kids, pro)) { if (g.t > 0.5 && Math.abs(offOpen(g.t, 'left', kids, pro)) < 0.15) out('left'); return; }
      if (dribble && g.count < dribbles(kids, pro)) { b.right = { x: 0.6, y: pump(g.t, 2) }; return; }
      if (shoot === null) return;
      const off = offGreen(g.t - shoot + 0.08, kids, pro); if (off > -0.6 && off < 0.5) { b.left = UP(-1); b.right = UP(1); if (off > 0 && p.t - jumped > 1) { jumped = p.t; b.jump(); } }
    } else {
      if (guard) b.lane = g.atk.x * -1 > 0.9 ? 1 : g.atk.x * -1 < -0.9 ? -1 : 0;
      if (steal && g.phase === 'feed' && k > 0.12 && k < 1) out(g.side === 'left' ? 'right' : 'left');
      if (block && g.atk.ai && g.atk.ai.gather > g.atk.ai.warning - 0.3) { b.left = UP(-1); b.right = UP(1); if (p.t - jumped > 1 && g.atk.ai.gather > g.atk.ai.warning - 0.12) { jumped = p.t; b.jump(); } }
    }
  };
}
const count = (p: Played, text: string) => p.pops.filter((s) => s.includes(text)).length;

describe('Buckets: a whole game', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('gives one player and the computer the ball in turn, and an even number of times', () => {
    const p = arcade(buckets), who: number[] = []; p.go(400, () => { const g = look(p); if (who[g.turn] === undefined) who[g.turn] = g.atk.i; });
    expect(who).toEqual(Array.from({ length: POSSESSIONS * 2 }, (_, i) => (i % 2 ? -1 : 0))); expect(p.scores).toHaveLength(1); expect(p.t).toBeLessThan(240); expect(p.said).toContain('Your ball!'); expect(p.said).toContain('Defend!'); p.close();
  });
  it('rewards catching, dribbling in and shooting on green', () => {
    let good = 0, idle = 0;
    for (const seed of [1, 2, 3]) { const p = arcade(buckets, { seed }), act = player(0); p.go(400, () => act(p)); expect(count(p, 'Got it!'), p.pops.join()).toBeGreaterThan(3); good += p.scores![0]; p.close(); const q = arcade(buckets, { seed }); q.go(400); idle += q.scores![0]; q.close(); }
    expect(good / 3).toBeGreaterThan(7); expect(idle).toBe(0);
  });
  it('goes give and go with a pass to a team-mate who is free', () => {
    const p = arcade(buckets, { seed: 3 }); let passes = 0; const act = player(0, { pass: true }); p.go(400, () => { act(p); passes = count(p, 'Sharp pass!'); }); expect(passes, p.pops.join()).toBeGreaterThan(3); expect(count(p, 'Give and go!')).toBeGreaterThan(2); p.close();
  });
  it('starts every attack afresh, even after a sharp pass was picked off', () => {
    let stolen = 0;
    for (const seed of [1, 2, 3, 4]) {
      const p = arcade(buckets, { pro: true, seed }), act = player(0, { pass: true }); let turn = 0, sharp = false;
      // The bonus for a sharp pass must not go to whoever has the ball next.
      p.go(400, () => { act(p); const g = look(p); if (g.turn !== turn) { turn = g.turn; if (sharp) stolen++; expect(g.clean).toBe(false); } sharp = g.clean; }); p.close();
    }
    expect(stolen).toBeGreaterThan(0);
  });
  it('lets a defender steal a pass, and block a shot', () => {
    const p = arcade(buckets, { seed: 4 }), act = player(0, { catches: false, steal: true }); p.go(400, () => act(p)); expect(count(p, 'Picked off! +1'), p.pops.join()).toBeGreaterThan(3); expect(p.scores![0]).toBeGreaterThan(3); p.close();
    let got = 0; for (const seed of [4, 5, 6]) { const q = arcade(buckets, { seed }), stop = player(0, { catches: false, block: true }); q.go(400, () => stop(q)); got += count(q, 'Blocked! +1'); q.close(); } expect(got).toBeGreaterThan(3);
  });
  it('gives two players half the screen each, one attacking and one defending, and swaps them over', () => {
    const p = arcade(buckets, { players: 2, seed: 2 }), a = player(0), b = player(1, { shoot: 0.05 }), who: number[] = []; p.go(400, () => { a(p); b(p); const g = look(p); who[g.turn] ??= g.atk.i; });
    expect(p.ctx.stage.views).toHaveLength(2); expect(who).toEqual(Array.from({ length: POSSESSIONS * 2 }, (_, i) => i % 2)); expect(p.scores, p.pops.join()).toHaveLength(2); for (const s of p.scores!) expect(s).toBeGreaterThan(3); expect(p.said).toContain('Switch!'); p.close();
  });
  it('can be played on every level', () => { for (const level of [{ kids: true }, { pro: true }]) { const p = arcade(buckets, { ...level, seed: 9 }), act = player(0); p.go(400, () => act(p)); expect(p.scores, JSON.stringify(level)).not.toBeNull(); expect(p.scores![0]).toBeGreaterThan(level.kids ? 5 : 0); p.close(); } });
});
