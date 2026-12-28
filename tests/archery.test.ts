import { afterEach, describe, expect, it, vi } from 'vitest';
import { archery } from '../src/games/archery';
import { Bow, RANGE } from '../src/games/archery/bow';
import { ANIMALS, blown, drive, EYE, FACE, GAIN, ringScore, TRACKS, windFor } from '../src/games/archery/range';
import { seeded } from '../src/engine/stage';
import { PlayerAssigner } from '../src/motion/assign';
import { MotionTracker } from '../src/motion/tracker';
import { arcade } from './arcade';
import { ease } from './film';
import { archer, filmed, shaky, watch } from './one-camera';
/** Shoots `arrows` arrows, one every four seconds, and says when each went and where it pointed. */
function shoot({ turn = 0.75, left = true, yaw = (n: number): number => n * 0, pitch = (n: number): number => n * 0, noise = 0.008, seed = 7, arrows = 1, draw = 0.7, hold = 1.2, stop = 1 } = {}) {
  const bow = new Bow(), gone: { t: number; x: number; y: number; front: string }[] = []; let quick = 0;
  watch(arrows * 4, (t) => {
    const n = Math.floor(t / 4), at = t - n * 4;
    return archer({ turn: turn * Math.min(1, t / 0.4), left, up: ease(at / 0.6) - ease((at - 3.3) / 0.5), draw: stop * ease((at - 1.1) / draw) * (1 - ease((at - 3.1) / 0.2)), yaw: yaw(n), pitch: pitch(n) });
  }, (m, t, dt) => { if (bow.state === 'drawn') quick++; if (bow.update(m.hands, dt, hold) === 'loose') gone.push({ t, ...bow.aim, front: bow.front }); }, { noise, seed });
  return { gone, bow, quick };
}

describe('drawing a bow in front of one camera', () => {
  it('works for two people side by side, who both face the screen', () => {
    for (const apart of [0.9, 1.2, 1.6]) for (const seed of [5, 91]) {
      const who = new PlayerAssigner(2), seen = [0, 1].map(() => new MotionTracker()), bows = [new Bow(), new Bow()], gone = [0, 0], shake = shaky(seed, 0.012), dt = 1 / 30;
      for (let i = 0; i < 12 / dt; i++) {
        const now = i * dt, act = (late: number) => { const u = (now - 1.4 - late) % 5; return u < 0 ? {} : archer({ turn: 0, up: ease(u / 0.7) - ease((u - 4.1) / 0.5), draw: ease((u - 1.1) / 0.7) * (1 - ease((u - 3.8) / 0.2)) }); };
        const both = [filmed({ ...act(0), at: -apart / 2 }, shake), filmed({ ...act(0.7), at: apart / 2 }, shake)]; if (i % 2) both.reverse();
        who.assign(both, now).forEach((lm, k) => { if (lm) seen[k].ingest(lm, 16 / 9, now); seen[k].tick(now, dt); seen[k].drain(); if (now > 1.4 && bows[k].update(seen[k].hands, dt, 1.2) === 'loose') gone[k]++; });
      }
      expect(gone, `${apart} ${seed}`).toEqual([2, 2]);
    }
  });
  it('looses one arrow for each draw, however they stand and whichever hand holds the bow', () => {
    for (const left of [true, false]) for (const turn of [0, 0.4, 0.75, 1.1, 1.4]) for (const noise of [0.004, 0.012, 0.02]) {
      const { gone } = shoot({ left, turn: left ? turn : -turn, noise, arrows: 3 }), who = `${left ? 'left' : 'right'} ${turn} ${noise}`;
      expect(gone.length, who).toBe(3); expect(gone.map((g) => g.front), who).toEqual(Array(3).fill(left ? 'left' : 'right'));
      // Drawn by 1.8 seconds, then held for 1.2.
      for (const [i, g] of gone.entries()) { expect(g.t - i * 4, who).toBeGreaterThan(2.3); expect(g.t - i * 4, who).toBeLessThan(3.4); }
    }
  });
  it('points where the front wrist does', () => {
    for (const turn of [0, 0.75, 1.1]) {
      const { gone } = shoot({ turn, arrows: 5, yaw: (n) => [0, 8, -8, 0, 0][n], pitch: (n) => [0, 0, 0, 6, -6][n] }), [mid, right, left, high, low] = gone;
      expect(right.x - mid.x).toBeGreaterThan(0.12); expect(mid.x - left.x).toBeGreaterThan(0.12); expect(high.y - mid.y).toBeGreaterThan(0.08); expect(mid.y - low.y).toBeGreaterThan(0.08);
      expect(Math.abs(high.x - mid.x)).toBeLessThan(0.04); expect(Math.abs(right.y - mid.y)).toBeLessThan(0.04); expect(Math.hypot(mid.x, mid.y)).toBeLessThan(0.08);
    }
  });
  it('holds still enough to hit what it points at', () => {
    for (let seed = 1; seed < 9; seed++) { const { gone } = shoot({ seed: seed * 97, noise: 0.012, arrows: 3 }), x = gone.map((g) => g.x), y = gone.map((g) => g.y); for (const v of [x, y]) expect(Math.max(...v) - Math.min(...v)).toBeLessThan(0.03); }
  });
  it('waits for a real draw', () => {
    expect(shoot({ stop: 0 }).gone).toHaveLength(0);
    const hands = (sep: number, y = 0.3) => ({ left: { fromX: -0.3, fromY: y, visible: true }, right: { fromX: -0.3 + sep, fromY: y, visible: true } }), run = (bow: Bow, s: number, h: ReturnType<typeof hands>) => { let n = 0; for (let i = 0; i < s * 30; i++) if (bow.update(h, 1 / 30, 1)) n++; return n; };
    // Hands together down by the waist, and arms just hanging.
    for (const h of [hands(0.1, -0.8), hands(1, -1)]) { const b = new Bow(); expect(run(b, 1, h) + run(b, 2, hands(0.7))).toBe(0); expect(b.state).toBe('down'); }
    // Easing the string back before it goes keeps the arrow, and so does dropping both arms.
    let b = new Bow(); run(b, 1, hands(0.05)); run(b, 0.3, hands(0.7)); expect(b.state).toBe('drawn'); expect(run(b, 1, hands(0.05))).toBe(0); expect(b.state).toBe('nocked');
    b = new Bow(); run(b, 1, hands(0.05)); run(b, 0.3, hands(0.7)); expect(run(b, 1, hands(1, -1))).toBe(0); expect(b.state).toBe('down');
  });
  it('counts letting go a little early, and aims from just before it', () => {
    const b = new Bow(), h = (x: number, sep: number) => ({ left: { fromX: x, fromY: 0.3, visible: true }, right: { fromX: x + sep, fromY: 0.3, visible: true } }); const go = (n: number, q: ReturnType<typeof h>) => { let out = 0; for (let i = 0; i < n; i++) if (b.update(q, 1 / 30, 1)) out++; return out; };
    go(20, h(-0.3, 0.05)); go(5, h(-0.3, 0.7)); expect(go(20, h(-0.2, 0.7))).toBe(0); expect(go(1, h(0.3, 0.2))).toBe(1); expect(b.aim.x).toBeCloseTo(0.1, 1);
  });
  it('never runs out of room to aim, however far they turn in between', () => {
    const { bow, gone } = shoot({ arrows: 3, yaw: (n) => [0, 45, 45][n], turn: 0.4 }); expect(gone).toHaveLength(3); expect(Math.abs(bow.aim.x)).toBeLessThanOrEqual(RANGE.x);
  });
});

const mode = (m: 'target' | 'hunt') => vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(m), setItem: () => {} });
/** What a test needs to see of the game, to aim as someone watching the screen would. */
interface Inside { people: { bow: Bow; lane: number }[]; beasts: { x: number; r: { track: number; way: number; speed: number; kind: keyof typeof ANIMALS }; group: { position: { y: number } } }[]; wind: number; distance: number; mode: 'target' | 'hunt' }
/** Where to point to hit the middle, in torso lengths. */
const dead = (g: Inside) => { const far = g.distance + EYE.z; return { x: -blown(g.wind, g.distance) / (GAIN.target * far), y: 0 }; };

/** Someone in a room, who sees where the bow points and moves their arm to put it right, a little late and never quite right. */
function shooter(p: () => ReturnType<typeof arcade>, turn: number, seed: number, noise: number) {
  const shake = shaky(seed, noise), rand = seeded(seed); let from = 0, yaw = 0, pitch = 0, slip = { x: 0, y: 0 }; const seen: { x: number; y: number }[] = [];
  return (t: number) => {
    if (t < 0) return filmed({}, shake);
    const g = p().game as unknown as Inside, bow = g.people[0].bow, at = t - from;
    if (at > 1.2 && bow.state === 'down') { if (at > 3.1) { from = t; slip = { x: (rand() - 0.5) * 0.05, y: (rand() - 0.5) * 0.05 }; } }
    const want = g.mode === 'target' ? dead(g) : { x: 0, y: 0 };
    seen.push({ x: bow.aim.x - want.x - slip.x, y: bow.aim.y - want.y - slip.y }); const late = seen.at(-8);
    if (bow.state !== 'down' && late) { yaw -= late.x * 3.2; pitch -= late.y * 3.2; }
    const down = ease((at - 3.3) / 0.4);
    return filmed(archer({ turn: turn * Math.min(1, t / 0.4), up: ease(at / 0.6) - down, draw: ease((at - 1.2) / 0.6) * (1 - ease((at - 3.2) / 0.2)), yaw, pitch }), shake);
  };
}

describe('Bullseye', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('scores by where the arrow lands', () => {
    expect(ringScore(0, 0)).toBe(10); expect(ringScore(FACE * 0.55, 0)).toBe(5); expect(ringScore(0, FACE * 0.97)).toBe(1); expect(ringScore(FACE * 1.1, 0)).toBe(0); expect(ringScore(FACE * 0.13, 0)).toBe(9); expect(ringScore(FACE * 0.13, 0, true)).toBe(10);
    for (let x = 0; x < 3; x += 0.05) expect(ringScore(x, 0, true)).toBeGreaterThanOrEqual(ringScore(x, 0));
  });
  it('has no wind in Kids mode, and more in Pro', () => {
    const most = (kids: boolean, pro: boolean) => { const r = seeded(4); return Math.max(...Array.from({ length: 200 }, () => Math.abs(windFor(r, kids, pro)))); };
    expect(most(true, false)).toBe(0); expect(most(false, false)).toBe(3); expect(most(false, true)).toBe(5);
    expect(blown(3, 40)).toBeGreaterThan(blown(3, 18) * 3); expect(blown(3, 40)).toBeLessThan(FACE * 1.3);
  });
  it('runs different animals past, and always one golden stag', () => {
    for (const [kids, pro] of [[true, false], [false, false], [false, true]]) for (let seed = 1; seed < 12; seed++) {
      const run = drive(seeded(seed), 60, kids, pro); expect(run.length).toBeGreaterThan(15); expect(run.filter((r) => r.kind === 'stag')).toHaveLength(1); expect(new Set(run.map((r) => r.kind)).size).toBeGreaterThan(4);
      if (kids) expect(run.every((r) => r.track < 2)).toBe(true);
    }
    expect(drive(seeded(3), 45, false, false)).toEqual(drive(seeded(3), 45, false, false));
  });
  it('plays nine arrows from the keyboard, and a good aim beats a bad one', () => {
    const scores = [0, 0.12, 0.5].map((off) => {
      mode('target'); const p = arcade(archery); let last = -9;
      p.go(120, ({ bodies, t }) => { const d = dead(p.game as unknown as Inside); bodies[0].point = { x: d.x / 0.42 + off, y: d.y / 0.3 }; if (t - last > 3) { last = t; bodies[0].throw('right'); } });
      expect(p.scores).toHaveLength(1); p.close(); return p.scores![0];
    });
    expect(scores[0]).toBeGreaterThan(80); expect(scores[1]).toBeLessThan(scores[0]); expect(scores[2]).toBeLessThan(20);
  });
  it('has three people shoot three arrows each, at every distance', () => {
    mode('target'); const p = arcade(archery, { players: 3, turns: true }); let last = -9;
    p.go(400, ({ bodies, t }) => { if (t - last > 3) { last = t; bodies[0].throw('right'); } });
    expect(p.calls).toEqual([1, 2, 0, 1, 2, 0, 1, 2]); expect(p.scores).toHaveLength(3); p.close();
  });
  it('sends arrows where the mouse is, on everybody’s turn', () => {
    mode('target'); const p = arcade(archery, { players: 2, turns: true }), aims = new Map<object, number>(); let last = -9;
    p.go(300, ({ game, bodies, t }) => {
      bodies[0].point = { x: 0.5, y: 0 }; for (const q of (game as unknown as { shots: { aim: { x: number } }[] }).shots) aims.set(q, q.aim.x);
      if (t - last > 3) { last = t; bodies[0].throw('right'); }
    });
    expect(aims.size).toBe(18); for (const x of aims.values()) expect(x).toBeGreaterThan(0.1); p.close();
  });
  it('gives everyone who takes turns the same animals and the same time', () => {
    mode('hunt'); const p = arcade(archery, { players: 2, turns: true }); let last = -9;
    p.go(200, ({ bodies, t }) => { if (t - last > 1.2) { last = t; bodies[0].throw('right'); } });
    expect(p.calls).toEqual([1]); expect(p.t).toBeGreaterThan(88); expect(p.t).toBeLessThan(94); expect(p.scores).toHaveLength(2); p.close();
  });
  it('can be hunted from the keyboard, and shared by two side by side', () => {
    mode('hunt'); const p = arcade(archery, { players: 2 }); const last = [-9, -9];
    p.go(90, ({ bodies, t }) => {
      const g = p.game as unknown as Inside;
      bodies.forEach((b, i) => {
        // Point a little ahead of whichever is nearest the middle.
        const at = [...g.beasts].filter((q) => Math.abs(q.x) < 9).sort((q, r) => Math.abs(q.x) - Math.abs(r.x))[0]; if (!at) return;
        const far = TRACKS[at.r.track].far + EYE.z, y = at.group.position.y + (at.r.kind === 'duck' ? 0 : ANIMALS[at.r.kind].y), slope = (2.3 - EYE.y) / (EYE.z + 30), lead = at.r.way * at.r.speed * 1.2;
        b.point = { x: (at.x + lead - g.people[i].lane) / far / GAIN.hunt / 0.42, y: ((y - EYE.y) / far - slope) / GAIN.hunt / 0.3 }; if (t - last[i] > 1.5 + i * 0.3) { last[i] = t; b.throw('right'); }
      });
    });
    expect(p.scores).toHaveLength(2); expect(p.scores![0] + p.scores![1]).toBeGreaterThan(60); p.close();
  });
  it('lets a person in front of one camera hit what they aim at, however they stand', () => {
    const got = [0, 0.75, 1.1].map((turn) => [31, 577].map((seed) => {
      mode('target'); const lm = shooter(() => p, turn, seed, 0.012), p: ReturnType<typeof arcade> = arcade(archery, { film: (t) => lm(t) }); p.go(120); p.close(); return p.scores?.[0] ?? -1;
    }));
    for (const s of got.flat()) expect(s, JSON.stringify(got)).toBeGreaterThan(55);
  });
});
