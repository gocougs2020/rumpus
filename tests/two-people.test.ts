import { describe, expect, it } from 'vitest';
import { describeRig } from '../src/ui/rig-words';
import { allInView } from '../src/ui/stick';
import { beside, Duo, type Together } from './duo';
import { ADULT, CHILD, HANGING } from './room';
import { behind, STANCES, throwing, truth } from './strokes';

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const quietly = { left: HANGING, right: HANGING };

describe('two players with a second camera at 45 degrees', () => {
  it('has both followed in depth, whoever the cameras were measured with', () => {
    for (const builds of [[ADULT, ADULT], [ADULT, CHILD], [CHILD, ADULT]] satisfies Together['builds'][]) for (const seed of [1, 3]) {
      const d = new Duo(seed, { builds }).play(12); d.clear().play(6); const { rig, all } = d.views;
      expect(Math.abs(rig!.yaw - d.second.yaw)).toBeLessThan(6); expect(all[1].rig).toBe(rig);
      for (const off of d.off) { expect(off.length).toBeGreaterThan(300); expect(mean(off)).toBeLessThan(0.18); }
    }
  });
  it('reads an arm the main camera can’t see, for the one who threw and nobody else', () => {
    const errors: number[] = [], only: number[] = [];
    for (const player of [0, 1] as const) for (const seed of [1, 3]) for (const aim of [{ yaw: -15 }, { yaw: 20, up: 10 }]) {
      const calm: Together['moves'] = (t, p) => ({ x: p ? 0.55 : -0.55, z: 0.05 * Math.sin(t), ...quietly }), real = truth(STANCES['side-on'], aim);
      const moves: Together['moves'] = (t, p) => (t < 10 ? beside(t, p) : calm(t, p));
      const seen = (alone: boolean) => new Duo(seed, { moves, alone }).play(10.5).stroke(player, STANCES['side-on'], throwing(aim), behind).filter((s) => s.at > 0.85 && s.at < 1.7);
      const got = seen(false), one = seen(true); only.push(one.filter((s) => s.release).length);
      expect(got.map((s) => [s.player, s.hand, s.style]), `${player} ${seed}`).toEqual([[player, 'right', 'over']]);
      errors.push(Math.abs(got[0].release!.yaw - real.yaw));
    }
    expect(mean(errors)).toBeLessThan(8); expect(Math.max(...only)).toBe(0);
  });
  it('leaves whoever is hidden from it to the main camera, and still helps the other', () => {
    const d = new Duo(2, { yaw: 90 }).play(12), out = d.film();
    expect(out.map((o) => !!o.depth)).toEqual([false, true]); expect(out[0].lm).not.toBeNull(); expect(d.wrong).toBe(0);
  });
  it('finds it again for both when it is moved', () => {
    const d = new Duo(1).play(12), to = new Duo(3, { yaw: 68 }).second;
    Object.assign(d.second, to, { lens: d.second.lens }); d.play(14);
    for (const v of d.views.all) expect(Math.abs(v.rig!.yaw - 68)).toBeLessThan(6);
  });
  it('keeps what it measured when a second player joins in, and when they leave', () => {
    const d = new Duo(1).play(12), { views } = d, { rig } = views;
    views.setPlayers(1); expect(views.rig).toBe(rig); views.setPlayers(2);
    expect(views.all.map((v) => v.rig)).toEqual([rig, rig]);
    d.clear().play(3); expect(d.wrong).toBe(0); expect(d.off.every((o) => o.length > 100 && mean(o) < 0.25)).toBe(true);
    views.forgetRig(); expect(views.all.map((v) => v.rig)).toEqual([null, null]);
  });
  it('tells them how to place it', () => {
    const body = (tall: number) => Array.from({ length: 33 }, (_, i) => ({ x: 0.5, y: 0.1 + (tall * i) / 32, z: 0, visibility: 1 }));
    expect(allInView([], 2)).toBe('nobody'); expect(allInView([body(0.7)], 2)).toBe('one'); expect(allInView([body(0.7)], 1)).toBe('good'); expect(allInView([body(0.7), body(0.2)], 2)).toBe('far');
    const rig = { yaw: 88, tilt: [0, 0], roll: [0, 0], lens: [1.2, 1.2], at: { x: 4, y: 0, z: -4 }, floor: null, far: [5, 5], quality: 0.9, give: 1 } satisfies Parameters<typeof describeRig>[0];
    expect(describeRig(rig, 0, 2).advice).toMatch(/hides the other/); expect(describeRig(rig).advice).toBe(''); expect(describeRig({ ...rig, yaw: 45 }, 0, 2).advice).toBe('');
  });
});
