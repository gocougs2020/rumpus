import { afterEach, describe, expect, it, vi } from 'vitest';
import { seeded } from '../src/engine/stage';
import { buckets } from '../src/games/buckets';
import { closing, lands, offBeat, ruling, Shooter, SHOTS, tip, whole, why, type Form } from '../src/games/buckets/free';
import { arcade } from './arcade';

const GOOD: Form = { legs: 1, push: 1, hands: 1, finish: 1 };
const LEVELS = [{ kids: true, pro: false }, { kids: false, pro: false }, { kids: false, pro: true }];

describe('a free throw', () => {
  it('goes straight in when the timing, the aim and the form are all good', () => {
    for (const { kids, pro } of LEVELS) expect(ruling(lands(0.03, 0, GOOD, [1, 1], kids, pro), kids, pro)).toBe('swish');
  });
  it('falls short when it is early, goes long when it is late, and goes where it was pointed', () => {
    expect(lands(-0.3, 0, GOOD, [0, 0], false).z).toBeLessThan(-0.4); expect(lands(0.3, 0, GOOD, [0, 0], false).z).toBeGreaterThan(0.4);
    expect(lands(0, 0.9, GOOD, [0, 0], false).x).toBeGreaterThan(0.8); expect(ruling(lands(0, 0.9, GOOD, [0, 0], false), false)).toBe('rim');
    expect(why({ x: -1, z: 0.2 })).toBe('Too far left'); expect(why({ x: 0.1, z: -1 })).toContain('short');
  });
  it('is less sure with poor form, and says what to work on', () => {
    const rand = seeded(4), rate = (f: Form) => { let n = 0; for (let i = 0; i < 400; i++) { const r = ruling(lands((rand() - 0.5) * 0.16, (rand() - 0.5) * 0.3, f, [rand() * 2 - 1, rand() * 2 - 1], false), false); n += r === 'swish' || r === 'in' ? 1 / 400 : 0; } return n; };
    const poor: Form = { legs: 0.1, push: 0.5, hands: 0.4, finish: 0 };
    expect(rate(GOOD)).toBeGreaterThan(0.95); expect(rate(poor)).toBeLessThan(0.6); expect(rate(poor)).toBeGreaterThan(0.2); expect(whole(GOOD)).toBeCloseTo(1);
    expect(tip({ ...GOOD, legs: 0.1 })).toContain('knees'); expect(tip({ ...GOOD, finish: 0.2 })).toContain('hand up'); expect(tip(GOOD)).toBe('');
  });
  it('is kinder to children, and stricter in Pro', () => {
    const made = (kids: boolean, pro: boolean) => { let n = 0; for (let off = -0.6; off <= 0.6; off += 0.02) { const r = ruling(lands(off, 0.2, GOOD, [0, 0], kids, pro), kids, pro); if (r === 'swish' || r === 'in') n++; } return n; };
    expect(made(true, false)).toBeGreaterThan(made(false, false)); expect(made(false, false)).toBeGreaterThan(made(false, true));
  });
  it('is timed from the nearest time the ring closed', () => { const e = closing(false); expect(offBeat(e - 0.2, false)).toBeCloseTo(-0.2); expect(offBeat(e + 0.2, false)).toBeCloseTo(0.2); expect(offBeat(0.1, false)).toBeLessThan(-1); });
});

describe('the shooter', () => {
  const hand = (x: number, y: number) => ({ fromX: x, fromY: y, raised: y > 0.62, visible: true });
  /** Holds the ball at the chest, bends this deep, and pushes up over this long. The hands are `apart`, and stay up for `held` seconds. */
  const shoot = ({ deep = 0.3, over = 0.25, apart = 0.3, held = 1 } = {}) => {
    const s = new Shooter(), dt = 1 / 30; let let_go = -1;
    for (let t = 0; t < 3; t += dt) {
      const k = Math.min(1, Math.max(0, (t - 1) / over)), y = t > 1 + over + held ? -0.8 : -0.3 + k * 1.5, h = { left: hand(-apart / 2, y), right: hand(apart / 2, y) };
      if (let_go < 0) { if (s.read(h, t > 0.5 && t < 1.05 ? deep : 0, dt, false)) let_go = t; } else s.after(h, dt);
    }
    return { let_go, form: s.form };
  };
  it('lets go as the hands get above the head, once', () => { const { let_go } = shoot(); expect(let_go).toBeGreaterThan(1.05); expect(let_go).toBeLessThan(1.3); });
  it('marks the knees, the hands, the push and the finish', () => {
    expect(whole(shoot().form)).toBeGreaterThan(0.95);
    expect(shoot({ deep: 0.02 }).form.legs).toBeLessThan(0.2); expect(shoot({ apart: 1.4 }).form.hands).toBeLessThan(0.4); expect(shoot({ over: 1.4 }).form.push).toBeLessThan(0.7); expect(shoot({ held: 0.05 }).form.finish).toBeLessThan(0.6);
  });
  it('does not shoot for hands that were up all along', () => { const s = new Shooter(), h = { left: hand(-0.1, 1), right: hand(0.1, 1) }; for (let i = 0; i < 60; i++) expect(s.read(h, 0, 1 / 30, false)).toBe(false); });
});

describe('a round of free throws', () => {
  afterEach(() => vi.unstubAllGlobals());
  const choose = () => vi.stubGlobal('localStorage', { getItem: (k: string) => (k === 'rumpus:bucketsMode' ? '"free"' : null), setItem() {} });
  interface Bay { phase: string; t: number; aim: number; made: number }
  /** Plays whole rounds. With `care` the player lines up each shot and lets go as the ring closes. */
  const round = (level: object, players: number, care: boolean) => {
    choose(); const p = arcade(buckets, { ...level, players }), pro = 'pro' in level, kids = 'kids' in level, every = closing(kids, pro);
    p.go(200, ({ game, bodies }) => (game as unknown as { bays: Bay[] }).bays.forEach((b, i) => {
      if (b.phase !== 'aim') return;
      const body = bodies[i], off = offBeat(b.t, kids, pro);
      if (care) { body.stand = Math.max(-1.6, Math.min(1.6, body.stand - b.aim * 0.03)); if (b.t > every * 0.6 && Math.abs(off + 0.5) < 0.02) body.throw('right'); } else if (b.t > 0.2) body.throw('right');
    }));
    const made = (p.game as unknown as { bays: Bay[] }).bays.map((b) => b.made); p.close(); return { p, made };
  };
  it('goes in nearly every time for someone who lines it up and times it, on every level', () => {
    for (const level of [{ kids: true }, {}, { pro: true }]) { const { p, made } = round(level, 1, true); expect(p.scores, JSON.stringify(level)).not.toBeNull(); expect(made[0], JSON.stringify(level)).toBeGreaterThanOrEqual('pro' in level ? 6 : 8); expect(p.note).toContain(`of ${SHOTS} made`); }
  });
  it('mostly misses for someone who just throws it up', () => { expect(round({}, 1, false).made[0]).toBeLessThan(5); });
  it('gives two players a hoop each', () => { const { p } = round({}, 2, true); expect(p.scores).toHaveLength(2); expect((p.ctx.stage.views).length).toBe(2); });
});
