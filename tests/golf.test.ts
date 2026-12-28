import { afterEach, describe, expect, it, vi } from 'vitest';
import { golf } from '../src/games/golf';
import { advise, CLUBS, cup, GIVEN, GolfBall, LIE, type Plan } from '../src/games/golf/ball';
import { Club, FULL, PUTT, REAL } from '../src/games/golf/club';
import { HOLES } from '../src/games/golf/holes';
import { grow, lengthOf, offLine, pinOf, result, surfaceAt, versus } from '../src/games/links/hole';
import { arcade } from './arcade';
import { clubbing, clubSwing, filmed, shaky, watch } from './one-camera';

const CALM = { x: 0, z: 0, power: 0 };
/** Swings a club in front of one camera, and says how hard it hit each time. */
function swing(top: number, { turn = 0, down = 0.3, noise = 0.01, way = 1 as 1 | -1, scale = 1, seed = 7 } = {}) {
  const c = new Club(scale), hits: number[] = [], f = clubSwing(top, { down });
  watch(4, (t) => clubbing(turn, f(t), way), (m, _, dt) => { if (c.update(m.hands, dt) === 'hit') hits.push(c.power); }, { noise, seed });
  return { hits, way: c.way };
}

describe('a golf swing in front of one camera', () => {
  it('hits once, as hard as the backswing was long, however they stand', () => {
    for (const turn of [-0.5, 0, 0.4, 0.75, 1.1]) for (const way of [1, -1] as const) for (const down of [0.2, 0.4]) for (const noise of [0.006, 0.02]) {
      let last = 0;
      for (const [top, about] of [[0.5, 0.29], [0.8, 0.46], [1.2, 0.68], [1.75, 0.98]]) {
        const { hits, way: seen } = swing(top, { turn, way, down, noise }), said = `${turn} ${way} ${down} ${noise} ${top}`;
        expect(hits, said).toHaveLength(1); expect(Math.abs(hits[0] - about), said).toBeLessThan(0.11); expect(hits[0]).toBeGreaterThan(last); expect(seen, said).toBe(way); last = hits[0];
      }
    }
  });
  it('gives a putter the same feel over a shorter swing', () => { const { hits } = swing(0.5, { scale: 0.55 }); expect(hits).toHaveLength(1); expect(hits[0]).toBeGreaterThan(0.45); expect(hits[0]).toBeLessThan(0.65); });
  it('leaves the ball alone when the club comes back down gently, or nobody swings', () => {
    const c = new Club(); let hits = 0;
    watch(8, (t) => clubbing(0, 1.4 * Math.max(0, Math.sin((Math.min(t, 7) - 1) * 0.52))), (m, _, dt) => { if (c.update(m.hands, dt)) hits++; }); expect(hits).toBe(0); expect(c.state).toBe('ready');
    for (const seed of [3, 41, 977]) { const d = new Club(); let n = 0; watch(20, () => clubbing(0.3, 0), (m, _, dt) => { if (d.update(m.hands, dt)) n++; }, { noise: 0.02, seed }); expect(n).toBe(0); }
    // Arms by the sides, walking about.
    const e = new Club(); let n = 0; watch(6, () => ({}), (m, _, dt) => { if (e.update(m.hands, dt)) n++; }); expect(n).toBe(0); expect(e.state).toBe('away');
  });
});

/** Plays one hole as the caddie says, and says how many shots it took. */
function round(i: number, wobble: (p: Plan) => number = () => 0) {
  const h = HOLES[i], b = new GolfBall(h, grow(h, 40 + i), CALM, [0, 0], cup(false, false)); let shots = 0;
  while (shots < 12) {
    const from = { x: b.x, z: b.z }, p = advise(h, b.x, b.z); b.hit(p.club, p.power + wobble(p), p.aim, LIE[b.on]); shots++;
    for (let k = 0; k < 60 * 40 && !['still', 'in', 'wet'].includes(b.phase); k++) b.step(1 / 60);
    if (b.phase === 'in') return shots; expect(['still', 'wet']).toContain(b.phase);
    if (b.phase === 'wet') { shots++; Object.assign(b, from, { phase: 'still' }); }
    const [x, z] = pinOf(h); if (b.on === 'green' && Math.hypot(x - b.x, z - b.z) < GIVEN) return shots + 1;
  }
  return shots;
}

describe('a bunker', () => {
  it('is only called once, however far the ball rolls through it', () => {
    let found = 0;
    HOLES.forEach((h, i) => { for (const aim of [-0.2, -0.12, 0, 0.12, 0.2]) for (const power of [0.6, 0.8, 1]) {
      const b = new GolfBall(h, grow(h, 40 + i), CALM, [0, 0], cup(false, false)); b.hit(CLUBS.at(-1)!, power, aim, 1); let sand = 0;
      for (let k = 0; k < 900; k++) { b.step(1 / 60); if (b.event === 'sand') sand++; } expect(sand).toBeLessThan(2); found += sand;
    } });
    expect(found).toBeGreaterThan(0);
  });
});

describe('Tee Time', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('has holes that can be played in par or better by following the caddie', () => {
    HOLES.forEach((h, i) => { expect(round(i), h.name).toBeLessThanOrEqual(h.par); expect(round(i), h.name).toBeGreaterThan(1); });
  });
  it('costs shots to hit it badly', () => {
    const sum = (w?: (p: Plan) => number) => HOLES.reduce((n, _, i) => n + round(i, w), 0); let k = 0;
    expect(sum(() => (k++ % 2 ? 0.22 : -0.22))).toBeGreaterThan(sum() + 4);
  });
  it('never asks for a swing too small to see, or too big to make', () => {
    HOLES.forEach((h) => { const [px, pz] = pinOf(h); for (let z = 0; z > pz - 14; z -= 3) for (let x = -15; x < 60; x += 5) { const on = surfaceAt(h, x, z), far = Math.hypot(px - x, pz - z); if (on === 'water' || (on === 'green' && far < GIVEN)) continue; const p = advise(h, x, z), round = p.power * FULL * (p.putt ? PUTT : 1); expect(round, `${h.name} ${x} ${z} ${p.club.name}`).toBeGreaterThan(REAL * 1.3); expect(p.power).toBeLessThanOrEqual(1); } });
  });
  it('keeps trees off the grass, the sand and the water', () => {
    HOLES.forEach((h, i) => { const trees = grow(h, 40 + i); expect(trees.length).toBeGreaterThan(20); for (const [x, z] of trees.slice(h.trees?.length ?? 0)) { expect(offLine(h, x, z)).toBeGreaterThan(h.width + 3); expect(surfaceAt(h, x, z)).toBe('rough'); } expect(grow(h, 40 + i)).toEqual(trees); expect(surfaceAt(h, ...pinOf(h))).toBe('green'); expect(surfaceAt(h, 0, 0)).toBe('tee'); });
    expect(lengthOf(HOLES[5])).toBeGreaterThan(lengthOf(HOLES[0]) * 3);
  });
  it('drops a ball that is near enough and slow enough, and no other', () => {
    const h = HOLES[0], [x, z] = pinOf(h), putt = (power: number, off = 0) => { const b = new GolfBall(h, [], CALM, [0, 0], cup(false, false)); b.x = x; b.z = z + 5; b.hit({ name: 'Putter', carry: 14, run: 0, high: 0 }, power, off, 1); for (let i = 0; i < 1200; i++) b.step(1 / 60); return b.phase; };
    expect(putt(5.5 / 14)).toBe('in'); expect(putt(1)).toBe('still'); expect(putt(3 / 14)).toBe('still'); expect(putt(5.5 / 14, 0.2)).toBe('still');
  });
  it('names scores as golfers do, and pays more for fewer shots', () => {
    expect([1, 2, 3, 4, 5, 6].map((n) => result(n, 4).name)).toEqual(['Hole in one!', 'Eagle!', 'Birdie!', 'Par', 'Bogey', 'Double bogey']);
    for (let n = 1; n < 9; n++) expect(result(n, 4).points).toBeGreaterThanOrEqual(result(n + 1, 4).points); expect(versus(-2)).toBe('2 under par'); expect(versus(0)).toBe('level par');
  });

  interface Inside { shot: Plan; people: { club: Club }[]; state: string }
  const seatsOf = (game: unknown) => (game as { seats: Inside[] }).seats;
  /** How far back to go for a power, and the same for the pretend player on the keyboard. */
  const roundTo = (p: Plan) => p.power * FULL * (p.putt ? PUTT : 1), keyboard = (p: Plan) => Math.acos(1 - (1.65 * (1 - Math.cos(roundTo(p)))) / 1.2) / 2.2;
  it('can be played from the keyboard by one, or by three in turn', () => {
    for (const players of [1, 3]) {
      const p = arcade(golf, { players, turns: players > 1 }); let last = 0;
      p.go(900, ({ bodies, t, game }) => { const [g] = seatsOf(game); if (g.state === 'ready' && t - last > 3.4) { last = t; bodies[0].back = Math.min(1, keyboard(g.shot) || 1); bodies[0].throw('right'); } });
      expect(p.scores, `${players}`).toHaveLength(players); for (const s of p.scores!) expect(s).toBeGreaterThan(200); expect(p.calls).toEqual(players > 1 ? [1, 2, 0, 1, 2, 0, 1, 2] : []); p.close();
    }
  });
  it('has two play the same hole at once, each at their own pace, and start the next one together', () => {
    const p = arcade(golf, { players: 2 }), last = [0, 0], holes: number[] = [], own = new Set<string>();
    p.go(1500, ({ bodies, t, game }) => {
      const seats = seatsOf(game), { at } = game as unknown as { at: number }; if (holes.at(-1) !== at) holes.push(at); own.add(seats.map((s) => s.state).join());
      // The second one takes their time.
      seats.forEach((s, i) => { if (s.state === 'ready' && t - last[i] > (i ? 6 : 3.4)) { last[i] = t; bodies[i].back = Math.min(1, keyboard(s.shot) || 1); bodies[i].throw('right'); } });
    });
    expect(p.ctx.stage.views).toHaveLength(2); expect(p.calls).toEqual([]); expect(holes).toEqual([0, 1, 2]); expect(own).toContain('moving,ready'); expect(own).toContain('waiting,ready');
    expect(p.scores).toHaveLength(2); for (const s of p.scores!) expect(s).toBeGreaterThan(200); expect(p.prompts.join()).toContain('Cheer them on'); p.close();
  });
  it('can be played in front of one camera, whichever way they face', () => {
    for (const turn of [0, 0.7]) for (const way of [1, -1] as const) {
      const shake = shaky(77, 0.012); let from = 0, f = clubSwing(0), slip = 0;
      const p: ReturnType<typeof arcade> = arcade(golf, { film: (t) => {
        if (t < 0) return filmed({}, shake);
        const [g] = seatsOf(p.game); if (g.state === 'ready' && t - from > 3.6) { from = t; slip = slip > 0 ? -0.06 : 0.06; f = clubSwing(roundTo(g.shot) * (1 + slip)); }
        return filmed(clubbing(turn, from && t - from < 2.4 ? f(t - from) : 0, way), shake);
      } });
      p.go(500); expect(p.scores, `${turn} ${way}`).not.toBeNull(); expect(p.scores![0], `${turn} ${way}: ${p.note}`).toBeGreaterThan(200); p.close();
    }
  });
});
