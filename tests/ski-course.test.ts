import { describe, expect, it } from 'vitest';
import { seeded } from '../src/engine/stage';
import { carried, Course, finishAt, LENGTH, RAMPS, speedAt, WIDE } from '../src/games/ski/course';

const SEEDS = [1, 2, 3, 4, 5, 6], all = (kids: boolean, gentle = false, pro = false) => SEEDS.map((n) => new Course(seeded(n * 977), kids, gentle, pro));
const LEVELS = [{ kids: true, pro: false }, { kids: false, pro: false }, { kids: false, pro: true }];

describe('the ski run', () => {
  it('goes downhill all the way, steeper in some places than others', () => {
    for (const c of all(false)) {
      let steepest = 0, easiest = 1;
      for (let s = 1; s < c.finish; s++) { expect(c.place(s, 0).y).toBeLessThan(c.place(s - 1, 0).y); steepest = Math.max(steepest, c.steep(s)); easiest = Math.min(easiest, c.steep(s)); }
      expect(steepest).toBeGreaterThan(0.45); expect(easiest).toBeLessThan(0.25);
      expect(c.place(0, 0).y - c.place(c.finish, 0).y).toBeGreaterThan(400);
    }
  });
  it('winds both ways in real turns, without doubling back or turning too sharply', () => {
    for (const { kids, pro } of LEVELS) for (const c of all(kids, false, pro)) {
      let left = 0, right = 0, was = 0;
      for (let s = 0; s < c.finish; s++) {
        const { h, k } = c.at(s); expect(Math.abs(h)).toBeLessThan(1); expect(Math.abs(k)).toBeLessThan(1 / 36);
        const now = k > 0.012 ? 1 : k < -0.012 ? -1 : 0; if (now && now !== was) { if (now > 0) right++; else left++; } if (now) was = now;
      }
      expect(left).toBeGreaterThan(4); expect(right).toBeGreaterThan(4);
    }
  });
  it('is gentler for anyone who asked for less motion', () => {
    const sharpest = (c: Course) => { let k = 0; for (let s = 0; s < c.finish; s++) k = Math.max(k, Math.abs(c.at(s).k)); return k; };
    all(false, true).forEach((c, i) => expect(sharpest(c)).toBeLessThan(sharpest(all(false)[i]) * 0.7));
  });
  it('finds its way back from the hill to the run', () => {
    const [c] = all(false);
    for (let s = 5; s < c.finish; s += 7) for (const x of [-6, 0, 5]) { const p = c.place(s, x); expect(Math.abs(c.across(p.x, p.u) - x)).toBeLessThan(1.2); }
  });
  it('can be skied: every gate is within a lean, and is worth leaning for', () => {
    for (const { kids, pro } of LEVELS) for (const c of all(kids, false, pro)) {
      expect(c.gates.length).toBeGreaterThan(20);
      for (const g of c.gates) expect(Math.abs(g.x - carried(c.at(g.s).k, kids)), `gate at ${g.s.toFixed(0)}`).toBeLessThanOrEqual(WIDE);
      c.gates.slice(1).forEach((g, i) => expect(g.s - c.gates[i].s).toBeGreaterThan(20));
    }
  });
  it('rewards leaning: a good skier makes nearly every gate, and one who stands still misses most', () => {
    const run = (c: Course, steer: boolean) => {
      let s = 0, x = 0, made = 0; const dt = 1 / 60;
      for (let t = 0; t < LENGTH; t += dt) {
        const next = c.gates.find((g) => g.s > s), push = carried(c.at(s).k, c.kids), was = s;
        const lean = steer && next ? Math.max(-1, Math.min(1, (next.x - push) / WIDE)) : 0, want = Math.max(-WIDE, Math.min(WIDE, lean * WIDE + push));
        // The same handling as the game's.
        x += (want - x) * (1 - Math.exp(-4.2 * dt)); s += speedAt(t, c.kids, c.pro) * dt;
        for (const g of c.gates) if (g.s > was && g.s <= s && Math.abs(x - g.x) < g.half) made++;
      }
      return made / c.gates.length;
    };
    for (const { kids, pro } of LEVELS) for (const c of all(kids, false, pro)) { expect(run(c, true)).toBeGreaterThan(0.95); expect(run(c, false)).toBeLessThan(kids ? 0.8 : 0.65); }
  });
  it('puts jumps on the straights, with room to fly and land', () => {
    for (const { kids, pro } of LEVELS) for (const c of all(kids, false, pro)) {
      expect(c.ramps.length).toBeGreaterThan(5);
      for (const r of c.ramps) {
        // As far as the best spring can carry anyone at the top speed.
        const fly = RAMPS[r.size].air * 1.55 * speedAt(LENGTH, kids, pro);
        for (let s = r.s - 12; s < r.s + fly * 0.75; s += 2) expect(Math.abs(c.at(s).k)).toBeLessThan(0.012);
        expect(c.gates.some((g) => g.s > r.s - 8 && g.s < r.s + RAMPS[r.size].air * speedAt(LENGTH, kids, pro))).toBe(false);
      }
    }
  });
  it('keeps trees off the run', () => { const [c] = all(false); for (const t of c.trees(seeded(3), 3)) expect(Math.abs(c.across(t.x, t.u))).toBeGreaterThan(WIDE + 3); });
  it('reaches the finish as time runs out', () => {
    for (const { kids, pro } of LEVELS) { let d = 0; for (let t = 0; t < LENGTH; t += 0.01) d += speedAt(t, kids, pro) * 0.01; expect(Math.abs(d - finishAt(kids, pro))).toBeLessThan(2); }
  });
  it('is the same for the same seed', () => { expect(new Course(seeded(9), false).gates).toEqual(new Course(seeded(9), false).gates); });
});
