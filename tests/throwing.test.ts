import { describe, expect, it } from 'vitest';
import { batHeight, meet, ZONE } from '../src/games/baseball/hit';
import { pace, pitchingArm, placePitch } from '../src/games/baseball/pitch';
import { ThrowReader, type Throw } from '../src/games/aim';
import { throwTo } from '../src/games/football-arm';
import { airTime, hang, ideal, judge, landsAt, letsGo, PATIENCE, passMph, routes, runAt, throwLine, zoneOf } from '../src/games/football-plays';
import type { Side } from '../src/motion/types';
import { ease, play, type P, type Swing } from './film';
import { behind, HANG, mix, STANCES, throwing, truth, type Aim } from './strokes';

const SEEDS = [3, 29, 131];
type Stance = (t: number) => number;
/** The one throw both cameras saw, or a complaint. */
function thrown(stance: Stance, aim: Aim, cam: number, fps: number, seed: number) {
  const found = play(stance, throwing(aim), behind, { yaw: cam, angle: cam, seed, fps }).swings.filter((s) => s.at > 0.9 && s.at < 1.6);
  expect(found.map((s) => s.style), JSON.stringify({ aim, cam, fps, seed })).toEqual(['over']);
  expect(found[0].release).toBeDefined();
  return found[0];
}
const still = { x: 0.4, vx: 0 }, mean = (n: number[]) => n.reduce((a, b) => a + b) / n.length;
const third = (s: Swing, hand: Side = 'right') => zoneOf(throwLine(hand, still, still, 0, s));

describe.each([[90, 30], [90, 60], [45, 30], [45, 60]])('two cameras %i degrees apart at %i pictures a second', (cam, fps) => {
  for (const [name, stance] of Object.entries(STANCES)) {
    it(`measure which way an arm really threw, standing ${name}`, () => {
      const off = { yaw: [] as number[], up: [] as number[] };
      for (const aim of [{ yaw: -25 }, { yaw: 0 }, { yaw: 25 }, { up: -15 }, { up: 12 }, { time: 0.28 }, { time: 0.5 }, { yaw: -25, time: 0.5 }, { yaw: 25, time: 0.5 }, { yaw: -25, time: 0.65 }, { yaw: 25, time: 0.65 }] as Aim[]) for (const seed of SEEDS) {
        const real = truth(stance, aim), { release } = thrown(stance, aim, cam, fps, seed);
        off.yaw.push(Math.abs(release!.yaw - real.yaw)); off.up.push(Math.abs(release!.up - real.up));
        expect(release!.speed / real.v).toBeGreaterThan(0.8); expect(release!.speed / real.v).toBeLessThan(1.15);
      }
      expect(mean(off.yaw)).toBeLessThan(4); expect(Math.max(...off.yaw)).toBeLessThan(9);
      expect(mean(off.up)).toBeLessThan(7);
    });

    it(`send a pass to the third of the field it was thrown at, standing ${name}`, () => {
      for (const [yaw, want] of [[-28, -1], [-20, -1], [0, 0], [20, 1], [28, 1]] as const) for (const time of [0.36, 0.65]) for (const seed of SEEDS) {
        expect(third(thrown(stance, { yaw, time }, cam, fps, seed)), `${yaw} ${time} ${seed}`).toBe(want);
      }
    });
  }
});

describe('a measured pass', () => {
  it('never leaves while the arm is only being drawn back', () => {
    for (const cam of [90, 45]) for (const fps of [30, 60]) for (const [name, stance] of Object.entries(STANCES)) for (const seed of SEEDS) {
      const left: number[] = [];
      const { swings } = play(stance, throwing(), behind, { yaw: cam, angle: cam, fps, seed, each: (m, at) => { for (const e of m.events) if (e.type === 'throw' && e.hand === 'right' && letsGo(e.aim, m.hands.right)) left.push(at); } });
      for (const at of left) { expect(at, `${name} ${cam} ${fps}`).toBeGreaterThan(1); expect(at).toBeLessThan(1.45); }
      // One the quick reading held back still goes, on the measured swing.
      expect(swings.filter((s) => s.style !== 'under' && s.speed > 5.5 && s.at > 0.9 && s.at < 1.6)).toHaveLength(1);
      expect(swings.filter((s) => s.style !== 'under' && s.at <= 0.9)).toHaveLength(0);
    }
  });
  it('is still measured when a slow arm let the ball go early', () => {
    let late = 0;
    for (const cam of [90, 45]) for (const fps of [20, 30, 60]) for (const [name, stance] of Object.entries(STANCES)) for (const [yaw, want] of [[-25, -1], [0, 0], [25, 1]] as const) for (const seed of SEEDS) {
      const reader = new ThrowReader(PATIENCE);
      let ball: Throw | null = null, left = 0, wait = -1;
      play(stance, throwing({ yaw, time: 0.65 }), behind, { yaw: cam, angle: cam, fps, seed, each: (m, at) => {
        const { started, detailed } = reader.read(m.events, 1 / fps), go = started.find((s) => letsGo(s.aim, m.hands[s.hand]));
        if (!ball && at > 0.9 && go) { ball = go; left = at; }
        if (ball && wait < 0 && detailed.includes(ball)) wait = at - left;
      } });
      // Otherwise the ball leaves on the measured swing itself.
      if (!ball) continue;
      const { swing } = ball as Throw, about = `${name} ${cam} ${fps} ${yaw} ${seed}`;
      expect(swing?.release, about).toBeDefined(); expect(zoneOf(throwLine('right', still, still, 0, swing!)), about).toBe(want);
      if (wait > 0.28) late++;
    }
    expect(late).toBeGreaterThan(0);
    expect(PATIENCE).toBeLessThan((hang(7.5) - 0.12) * 0.85);
  });
  const release = (yaw: number, up = 0, speed = 11) => ({ style: 'over', release: { yaw, up, speed } }) as Swing;
  it('is not swayed by where the hand was held or a step to the side', () => {
    for (const lane of [-1, 0, 1]) expect(zoneOf(throwLine('right', { x: 2, vx: 9 }, { x: 2 }, lane, release(-20)))).toBe(-1);
  });
  it('comes down as far across as it was thrown, in the third that was called', () => {
    const across = [-25, -12, -5, 0, 5, 12, 25].map((yaw) => landsAt(throwLine('right', still, still, 0, release(yaw))));
    expect([...across].sort((a, b) => a - b)).toEqual(across);
    expect(landsAt(0)).toBe(0); expect(across[5]).toBeGreaterThan(0.5); expect(across[4]).toBeLessThan(0.5);
  });
  it('flies higher from a lifted arm and flatter from a fast one', () => {
    const r = routes(1)[2], arc = (up: number, pace: number, quick = 1) => throwTo(r, ideal(r), { across: 1, up, pace, quick }, false).arc!;
    expect(arc(25, 0)).toBeGreaterThan(arc(0, 0)); expect(arc(0, 0.6, 0.8)).toBeLessThan(arc(0, -0.3, 1.1));
  });
});

describe('the speed of a pass', () => {
  const arm = (forward?: number) => ({ style: 'over', angle: 0, bend: 0, to: 0, speed: 11, x: 0, y: 0, ago: 0, both: false, forward }) as const;
  it('gets there sooner from an arm that came forward faster, and is ordinary with one camera', () => {
    expect(airTime(null)).toBe(1); expect(airTime(arm())).toBe(1); expect(airTime(arm(18))).toBeLessThan(airTime(arm(11))); expect(airTime(arm(5))).toBeGreaterThan(airTime(arm(11)));
    expect(passMph(18)).toBeGreaterThan(passMph(8));
  });
  it('makes up for a late throw when it is hard, and never spoils one that was on time', () => {
    for (const s of [1, -1] as const) for (const r of routes(s)) {
      const zone = zoneOf(runAt(r, r.open).across);
      for (const v of [4, 8, 11, 15, 20]) { const p = judge(r, ideal(r), zone, false, airTime(arm(v))); expect(p.call, `${r.name} at ${v}`).toBe('catch'); expect(p.stride).toBe(true); }
      const late = ideal(r) + 0.36;
      expect(judge(r, late, zone, false).stride).toBe(false); expect(judge(r, late, zone, false, airTime(arm(20))).stride).toBe(true);
    }
  });
});

describe('a pitch both cameras measured', () => {
  const middle = { x: 0, y: 0 };
  it('goes where the arm sent it, wherever the mitt was', () => {
    for (const cam of [90, 45]) for (const stance of [STANCES['side-on'], STANCES.turning]) for (const seed of SEEDS) {
      const at = (aim: Aim, want = middle) => { const arm = pitchingArm('right'); placePitch(thrown(stance, {}, cam, 30, seed), arm, middle, false); return placePitch(thrown(stance, aim, cam, 30, seed), arm, want, false); };
      const [left, straight, right] = [-12, 0, 12].map((yaw) => at({ yaw }).x), [low, high] = [-15, 12].map((up) => at({ up }).y);
      expect(left).toBeLessThan(straight - 0.7); expect(right).toBeGreaterThan(straight + 0.7);
      expect(high).toBeGreaterThan(low + 1);
      expect(at({ yaw: -12 }, { x: 0.8, y: 0.8 }).x).toBeCloseTo(left, 5);
    }
  });
  it('is faster from a faster arm, all the way up', () => {
    const speeds = [0.5, 0.36, 0.26].map((time) => thrown(STANCES['side-on'], { time }, 90, 60, 3).speed), balls = speeds.map((s) => pace(s, false));
    expect(balls[1].mph).toBeGreaterThan(balls[0].mph + 3); expect(balls[2].mph).toBeGreaterThan(balls[1].mph + 3);
    for (const kids of [false, true]) for (let v = 3; v < 21; v++) { expect(pace(v + 1, kids).time).toBeLessThan(pace(v, kids).time); expect(pace(v + 1, kids).mph).toBeGreaterThanOrEqual(pace(v, kids).mph); }
    expect(pace(20, false).time).toBeGreaterThan(0.65);
  });
});

describe('a bat both cameras measured', () => {
  /** Both hands round the front of the chest at one height, from a batter standing side-on. */
  const bat = (y: number, seed: number, second = true) => {
    const turn: Stance = (t) => 1.45 * ease(t / 0.4);
    const hands = (t: number): P => { const a = -0.9 + 2.3 * ease((t - 1) / 0.36); return { x: Math.cos(a) * 0.8, y, z: Math.sin(a) * 0.8 }; };
    const from = (sign: number) => (t: number): P => { const h = mix(HANG, hands(t), ease((t - 0.3) / 0.5)), w = 0.38 * sign; return { x: h.x - w * Math.cos(turn(t)), y: h.y, z: h.z + w * Math.sin(turn(t)) }; };
    return play(turn, from(1), () => [], { other: from(-1), seed, second }).swings.filter((s) => s.at > 0.9 && s.at < 1.6);
  };
  const HEIGHTS = { top: -0.2, middle: -0.55, bottom: -0.92 };
  it('passes at the top, the middle or the bottom of the strike zone', () => {
    for (const seed of SEEDS) {
      const [top, middle, bottom] = Object.values(HEIGHTS).map((y) => { const found = bat(y, seed); expect(found.map((s) => s.style)).toEqual(['side']); return (batHeight(found[0].y) - ZONE.y) / ZONE.halfH; });
      expect(top).toBeGreaterThan(0.5); expect(Math.abs(middle)).toBeLessThan(0.33); expect(bottom).toBeLessThan(-0.5);
    }
  });
  it('meets a pitch at its own height well, and misses one at the other end of the zone', () => {
    const swing = (y: number, pitch: number) => { const s = bat(y, 3)[0]; return meet({ off: 0, high: batHeight(s.y) - (ZONE.y + pitch * ZONE.halfH), climb: s.angle, speed: s.speed, to: -1, kids: false }); };
    expect(swing(HEIGHTS.top, 0.75)!.clean).toBeGreaterThan(0.8); expect(swing(HEIGHTS.bottom, -0.75)!.clean).toBeGreaterThan(0.8);
    expect(swing(HEIGHTS.top, -0.75)).toBeNull(); expect(swing(HEIGHTS.bottom, 0.75)).toBeNull();
  });
  it('knows when the swing was at its fastest', () => {
    for (const seed of SEEDS) expect(Math.abs(bat(-0.5, seed)[0].at - 1.18)).toBeLessThan(0.05);
  });
});
