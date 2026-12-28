import { describe, expect, it } from 'vitest';
import { GAMES, HOME, MORE } from '../src/games';
import { dribbles, judgeShot, offGreen, sweep } from '../src/games/basketball';
import { pulled, vine } from '../src/games/climb';
import { drift, river, stroke } from '../src/games/kayak';
import { Pump, pumpDepth } from '../src/games/moves';
import { cleared, ropeAngle, ropePlan } from '../src/games/rope';
import { cast, SPELLS, weakness, type Spell } from '../src/games/spells';
import { seeded } from '../src/engine/stage';
import { History } from '../src/motion/history';
import { MotionTracker } from '../src/motion/tracker';
import { VirtualBody } from '../src/motion/virtual-body';
import { parseCommand } from '../src/ui/voice-commands';

const FPS = 30;
/** Someone in front of a camera: stands still for two seconds, then does what `act` says. */
function perform(seconds: number, act: (b: VirtualBody, t: number) => void, watch: (m: MotionTracker, t: number, dt: number) => void, kids = false) {
  const b = new VirtualBody(), m = new MotionTracker(), dt = 1 / FPS; m.kidsMode = kids;
  for (let i = 0; i < (seconds + 2) * FPS; i++) {
    const now = i * dt, t = now - 2;
    if (t >= 0) act(b, t);
    m.ingest(b.step(dt), b.aspect, now); m.tick(now, dt); m.drain();
    if (t >= 0) watch(m, t, dt);
  }
}

describe('the two pages of games', () => {
  it('has Powder Run where Squeeze was, and Squeeze first on the second page', () => {
    expect(HOME.map((g) => g.id).slice(0, 6)).toEqual(['runner', 'slice', 'ski', 'goalie', 'boxer', 'bop']);
    expect(HOME).toHaveLength(11);
    expect(MORE.map((g) => g.id)).toEqual(['wall', 'basketball', 'rope', 'climb', 'kayak', 'spells', 'archery', 'golf', 'disc', 'tennis']);
    expect(new Set(GAMES.map((g) => g.id)).size).toBe(GAMES.length);
  });
  it('can start every game by name, whichever page it is on', () => {
    for (const g of GAMES) expect(parseCommand(`play ${g.title}`, GAMES), g.title).toEqual({ do: 'game', id: g.id });
    expect(parseCommand('play basketball', GAMES)).toEqual({ do: 'game', id: 'basketball' });
    for (const [name, id] of [['golf', 'golf'], ['disc golf', 'disc'], ['disk golf', 'disc'], ['frisbee', 'disc'], ['archery', 'archery'], ['tennis', 'tennis'], ['bowling', 'bowling'], ['bowl', 'bowling']]) expect(parseCommand(`play ${name}`, GAMES), name).toEqual({ do: 'game', id });
    expect(parseCommand('play jump rope', GAMES)).toEqual({ do: 'game', id: 'rope' });
  });
});

describe('pushing a hand down', () => {
  const count = (seconds: number, act: (b: VirtualBody, t: number) => void, kids = false) => {
    const pumps = { left: new Pump(), right: new Pump() }, n = { left: 0, right: 0 };
    perform(seconds, act, (m, _, dt) => { for (const s of ['left', 'right'] as const) if (pumps[s].read(m.hands[s], dt, pumpDepth(kids))) n[s]++; }, kids);
    return n;
  };
  it('counts each dribble once, with the hand that did it', () => {
    // Twice a second for four seconds, the hand moving about 40 cm.
    const n = count(4, (b, t) => { b.right = { x: 0.6, y: -0.55 + 0.32 * Math.cos(t * Math.PI * 4) }; });
    expect(n.right).toBeGreaterThanOrEqual(7); expect(n.right).toBeLessThanOrEqual(9);
    expect(n.left).toBe(0);
  });
  it('tells the sides of a paddle apart', () => {
    const n = count(4, (b, t) => { const y = 0.35 * Math.sin(t * Math.PI * 2); b.left = { x: -0.7, y: -0.4 + y }; b.right = { x: 0.7, y: -0.4 - y }; });
    for (const s of ['left', 'right'] as const) { expect(n[s]).toBeGreaterThanOrEqual(3); expect(n[s]).toBeLessThanOrEqual(5); }
  });
  it('is not set off by standing, jumping, ducking or slowly lowering an arm', () => {
    expect(count(3, () => {})).toEqual({ left: 0, right: 0 });
    expect(count(4, (b, t) => { b.right = { x: 0.7, y: 0.3 - t * 0.2 }; }).right).toBe(0);
    expect(count(4, (b, t) => { if (t % 1 < 0.04) b.jump(); })).toEqual({ left: 0, right: 0 });
    expect(count(4, (b, t) => { b.duck = t % 1.4 < 0.7; })).toEqual({ left: 0, right: 0 });
  });
});

describe('Buckets', () => {
  it('scores a jump on the green light highest, and is kinder in Kids mode', () => {
    expect(judgeShot(0.05, false)).toBe('swish'); expect(judgeShot(-0.3, false)).toBe('good'); expect(judgeShot(0.6, false)).toBe('miss');
    expect(judgeShot(0.2, false)).toBe('good'); expect(judgeShot(0.2, true)).toBe('swish');
    expect(dribbles(true)).toBeLessThan(dribbles(false));
  });
  it('measures from the nearest green light', () => {
    const s = sweep(false);
    expect(offGreen(0.1, false)).toBeCloseTo(0.1 - s);
    expect(offGreen(s - 0.2, false)).toBeCloseTo(-0.2); expect(offGreen(s + 0.2, false)).toBeCloseTo(0.2); expect(offGreen(2 * s - 0.1, false)).toBeCloseTo(-0.1);
  });
  it('sees both hands up during a jump, whichever comes first', () => {
    for (const lead of [0.5, -0.12]) {
      let jumped = -9, shot = 0;
      perform(2, (b, t) => {
        if (t > 1 - lead) { b.left = { x: -0.4, y: 1.4 }; b.right = { x: 0.4, y: 1.4 }; }
        if (t >= 1 && t < 1.04) b.jump();
      }, (m, t) => { if (m.did('jump')) jumped = t; if (t - jumped < 0.45 && m.hands.left.raised && m.hands.right.raised) { shot++; jumped = -9; } });
      expect(shot, `hands ${lead > 0 ? 'before' : 'after'}`).toBe(1);
    }
  });
});

describe('Jump Rope Jam', () => {
  it('goes from jumping to ducking and back without ever stopping', () => {
    for (const [kids, pro] of [[false, false], [true, false], [false, true]]) for (let seed = 1; seed < 30; seed++) {
      const plan = ropePlan(seeded(seed), kids, 60, pro);
      expect(plan[0].kind).toBe('jump'); expect(plan.some((p) => p.kind === 'duck')).toBe(true);
      // Each turn runs into the next, and there is always time to land before getting down.
      plan.slice(1).forEach((p, i) => { expect(p.t - plan[i].t).toBeCloseTo((p.turn + plan[i].turn) / 2); expect(p.t - plan[i].t).toBeGreaterThan(pro ? 0.8 : 1); expect(p.t - plan[i].t).toBeLessThan(2.3); });
      for (let t = plan[0].t; t < plan[plan.length - 1].t; t += 0.05) if (Math.abs(ropeAngle(plan, t) - Math.PI) < 1e-9) throw new Error(`The rope waited at ${t}`);
      expect(plan[plan.length - 1].t).toBeLessThan(60);
    }
  });
  it('has the rope at the bottom exactly when it is judged, and at the top before it starts', () => {
    const plan = ropePlan(seeded(4), false);
    for (const p of plan) { expect(Math.cos(ropeAngle(plan, p.t - 0.001))).toBeCloseTo(1, 2); expect(Math.cos(ropeAngle(plan, p.t + 0.001))).toBeCloseTo(1, 2); }
    expect(ropeAngle(plan, 0)).toBeCloseTo(Math.PI);
    // It comes down in front of the players, where they can see it.
    expect(Math.sin(ropeAngle(plan, plan[0].t - plan[0].turn / 4))).toBeGreaterThan(0.9);
  });
  it('wants people off the ground as it passes', () => {
    // In the air from 9.4 to 9.75, and then down low from 12 on.
    const h = new History(), m = { wasJumpingAt: (a: number, b = a) => h.during('jump', a, b), wasDuckingAt: (a: number, b = a) => h.during('duck', a, b) };
    h.start('jump', 9.4); h.end('jump', 9.75); h.start('duck', 12);
    expect(cleared(m, 'jump', 9.6, false)).toBe(true); expect(cleared(m, 'jump', 10, false)).toBe(false); expect(cleared(m, 'jump', 10, true)).toBe(true);
    expect(cleared(m, 'duck', 9.6, true)).toBe(false); expect(cleared(m, 'duck', 11, false)).toBe(false); expect(cleared(m, 'duck', 12.5, false)).toBe(true);
  });
});

describe('Beanstalk', () => {
  it('never asks for the same hand three times running', () => {
    for (let seed = 1; seed < 20; seed++) { const v = vine(seeded(seed)); v.slice(2).forEach((h, i) => expect(h.side === v[i].side && h.side === v[i + 1].side).toBe(false)); }
  });
  it('climbs one leaf for each reach and pull', () => {
    let grip = false, up = 0;
    perform(6, (b, t) => { b.right = t % 1.2 < 0.6 ? { x: 0.5, y: 1.3 } : { x: 0.5, y: -0.2 }; }, (m) => {
      const h = m.hands.right;
      if (!grip && h.raised) grip = true; else if (grip && pulled(h, false)) { grip = false; up++; }
    });
    expect(up).toBe(5);
  });
});

describe('Paddle Rush', () => {
  it('always leaves a way through the rocks', () => {
    for (const kids of [false, true]) for (let seed = 1; seed < 30; seed++) {
      const rows = river(seeded(seed), kids);
      for (const r of rows) if (r.kind === 'rocks') { expect(r.lanes.length).toBeGreaterThan(0); expect(r.lanes.length).toBeLessThan(kids ? 2 : 3); }
      rows.slice(1).forEach((r, i) => expect(r.s - rows[i].s).toBeGreaterThan(16));
    }
  });
  it('goes faster for changing sides, and slows to the pace of the river', () => {
    expect(stroke(5, true, false)).toBeGreaterThan(stroke(5, false, false));
    let v = 12; for (let i = 0; i < 600; i++) v = drift(v, 1 / 60);
    expect(v).toBeCloseTo(2.6, 1);
  });
});

describe('Monster Magic', () => {
  it('teaches each spell once, then never asks for the same one twice running', () => {
    const rand = seeded(7); let last: Spell | undefined; const seen: Spell[] = [];
    for (let n = 0; n < 60; n++) { const w = weakness(rand, n, last); expect(w).toHaveLength(n >= 8 && n % 6 === 5 ? 3 : 1); for (const s of w) { expect(s).not.toBe(last); last = s; seen.push(s); } }
    expect(seen.slice(0, 8).sort()).toEqual(Object.keys(SPELLS).sort());
  });
  it('skips the lessons in Pro, and brings more of the big ones', () => {
    const rand = seeded(5), all = Array.from({ length: 60 }, (_, n) => weakness(rand, n, undefined, true));
    expect(all.filter((w) => w.length >= 3)).toHaveLength(20); expect(all.some((w) => w.length === 4)).toBe(true);
  });
  it('reads all eight from a body', () => {
    const got = new Set<Spell>(), acts: [Spell, (b: VirtualBody, t: number) => void][] = [
      ['thunder', (b) => { b.left = { x: -0.55, y: 1.25 }; b.right = { x: 0.55, y: 1.25 }; }],
      ['wind', (b) => { b.left = { x: -1.6, y: 0 }; b.right = { x: 1.6, y: 0 }; }],
      ['fire', (b, t) => { if (t < 0.04) b.throw('right'); }],
      ['quake', (b, t) => { if (t < 0.04) b.jump(); }],
      ['ice', (b, t) => { b.duck = t > 0.1; }],
      ['boom', (b, t) => { const x = t < 0.3 ? 0.6 : 0.04; b.left = { x: -x, y: -0.35 }; b.right = { x, y: -0.35 }; }],
      ['vines', (b) => { b.lane = -1; }],
      ['wave', (b) => { b.lane = 1; }],
    ];
    for (const [spell, act] of acts) { got.clear(); perform(1, act, (m) => cast(m).forEach((s) => got.add(s))); expect([...got], spell).toContain(spell); }
  });
});
