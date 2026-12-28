import { describe, expect, it } from 'vitest';
import { describeRig } from '../src/ui/rig-words';
import { ADULT, CHILD, figure, type Build } from './room';
import { room, Session } from './session';
import { behind, STANCES, throwing, truth } from './strokes';

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
/** Rooms set up by hand: cameras 33 to 117 degrees apart, tilted, rolled, and with lenses nobody has measured. */
const settled = (seed: number, build: Build = ADULT, seconds = 9) => new Session(room(seed), { build }).play(seconds);

describe('working out where the cameras are', () => {
  // It expects ordinary proportions until it has seen more, and a small child's are the furthest from those.
  it.each([['an adult', ADULT, 5, 2], ['a small child', CHILD, 8, 3.5]] as const)('finds the angle, tilt, lens and distance by watching %s play', (_, build, most, usual) => {
    const off = { yaw: [] as number[], tilt: [] as number[], roll: [] as number[], lens: [] as number[], far: [] as number[] };
    for (let seed = 1; seed <= 6; seed++) {
      const { room: r, views: { rig } } = settled(seed, build), cams = [r.main, r.second];
      expect(rig, `room ${seed}`).not.toBeNull();
      expect(Math.sign(rig!.yaw)).toBe(1);
      off.yaw.push(Math.abs(rig!.yaw - r.second.yaw));
      cams.forEach((c, i) => {
        off.tilt.push(Math.abs(rig!.tilt[i] - c.tilt)); off.roll.push(Math.abs(rig!.roll[i] - c.roll)); off.lens.push(Math.abs(rig!.lens[i] / c.lens - 1));
        off.far.push(Math.abs((rig!.far[i] * build.torso) / Math.hypot(c.at.x, c.at.z) - 1));
      });
    }
    expect(Math.max(...off.yaw)).toBeLessThan(most); expect(mean(off.yaw)).toBeLessThan(usual);
    expect(mean(off.tilt)).toBeLessThan(1.5); expect(mean(off.roll)).toBeLessThan(1.5);
    expect(mean(off.lens)).toBeLessThan(0.12); expect(mean(off.far)).toBeLessThan(0.12);
  }, 30_000);

  it('knows its left from its right, and where the floor is', () => {
    const s = new Session(room(4, { right: false })).play(9), { rig } = s.views;
    expect(rig!.yaw).toBeLessThan(-25); expect(s.views.side).toBe(-1);
    expect(-rig!.floor! * ADULT.torso).toBeCloseTo(s.room.main.at.y, 0);
  });

  it('says nothing until it has seen enough, and plays with one camera until then', () => {
    const s = new Session(room(2)), first = s.film(figure(ADULT));
    for (let i = 0; i < 60; i++) s.film(figure(ADULT));
    expect(first.depth).toBeNull(); expect(s.views.rig).toBeNull(); expect(s.views.calibrator.progress).toBeLessThan(0.5);
    s.play(8);
    expect(s.film(figure(ADULT)).depth?.view).toBeTruthy();
  });

  it.each([['round the player', 85, 45], ['to the other side', 90, -90]])('notices that the camera was moved %s, and finds it again', (_, from, to) => {
    const before = room(1, { yaw: [from, from] }), after = room(51, { yaw: [Math.abs(to), Math.abs(to)], right: to > 0 }).second, s = new Session(before).play(8);
    expect(Math.abs(s.views.rig!.yaw - before.second.yaw)).toBeLessThan(5);
    let lost = 0; s.views.onRig = (r) => { if (!r) lost++; };
    Object.assign(s.room.second, after, { lens: before.second.lens });
    s.play(9);
    expect(lost).toBe(1); expect(Math.abs(s.views.rig!.yaw - after.yaw)).toBeLessThan(5);
  }, 20_000);

  it('doesn’t take ordinary play for a camera that was moved', () => {
    const s = settled(5); let lost = 0; s.views.onRig = (r) => { if (!r) lost++; };
    s.play(20, { wander: 0.6, turn: 0.9 });
    expect(lost).toBe(0);
  }, 20_000);

  it('measures throws better than a guess at the nearest of two angles did', () => {
    const errors = (measured: boolean) => {
      const sideways: number[] = [], up: number[] = [];
      for (const seed of [2, 5, 6]) {
        const s = new Session(room(seed));
        if (!measured) s.views.tell(1, s.room.second.yaw > 67 ? 90 : 45);
        s.play(8);
        for (const stance of Object.values(STANCES)) for (const aim of [{ yaw: -20 }, { yaw: 20, up: 10 }]) {
          const got = s.stroke(stance, throwing(aim), behind).filter((q) => q.at > 0.85 && q.at < 1.7), real = truth(stance, aim);
          if (measured) expect(got).toHaveLength(1);
          if (got[0]?.release) { sideways.push(Math.abs(got[0].release.yaw - real.yaw)); up.push(Math.abs(got[0].release.up - real.up)); }
        }
      }
      return { sideways: mean(sideways), up: mean(up) };
    };
    const now = errors(true), then = errors(false);
    expect(now.sideways).toBeLessThan(4); expect(now.up).toBeLessThan(7);
    expect(now.sideways).toBeLessThan(then.sideways); expect(now.up).toBeLessThan(then.up * 0.6);
  }, 30_000);
});

describe('telling the player where it is', () => {
  const rig = { yaw: -72.4, tilt: [6.2, 0.4] as [number, number], roll: [0, 0] as [number, number], lens: [1.25, 0.7] as [number, number], at: { x: -4, y: -0.6, z: -4 }, floor: -2.4, far: [5.2, 5] as [number, number], quality: 0.9, give: 0.6 };
  it('uses words for places and the player’s own height for distances', () => {
    const said = describeRig(rig);
    expect(said.where).toBe('On your left, 72° round');
    expect(said.rows[0][1]).toBe('2.5 m (8 feet) away, about waist high, level');
    expect(said.rows[1][1]).toBe('2.6 m (9 feet) away, about chest high, tilted 6° down');
    expect(describeRig(rig, 120).rows[0][1]).toContain('1.7 m');
    expect(said.advice).toBe(''); expect(describeRig({ ...rig, yaw: 12 }).advice).toMatch(/further round/);
  });
});
