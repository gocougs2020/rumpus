import { afterEach, describe, expect, it, vi } from 'vitest';
import { Bow, REACH } from '../src/games/archery/bow';
import { bowling } from '../src/games/bowling';
import { buckets } from '../src/games/buckets';
import { beaten, CLOSE, crisp, cutting, Juke, offOpen, sharp } from '../src/games/buckets/rules';
import { Footing, pivot } from '../src/games/footing';
import { glider } from '../src/games/glider';
import { golf } from '../src/games/golf';
import { SPELLS, spells } from '../src/games/spells';
import { Strokes } from '../src/games/stroke';
import { RoomHands, type RoomHand } from '../src/motion/hands-apart';
import { MotionInput, type SecondUse } from '../src/motion/input';
import { LM, type Side } from '../src/motion/types';
import type { Depth } from '../src/motion/two-views';
import { VirtualBody } from '../src/motion/virtual-body';
import { arcade, type Played } from './arcade';

const still = { left: { fromX: -0.4, fromY: -1, visible: true }, right: { fromX: 0.4, fromY: -1, visible: true } };

describe('aiming with the feet', () => {
  it('holds the aim where they stood before the swing, however much the swing sways them', () => {
    const f = new Footing(), dt = 1 / 30; let x = 0;
    for (let t = 0; t < 1.5; t += dt) x = f.update(Math.min(0.6, t), still, dt);
    expect(x).toBeCloseTo(0.6); expect(f.held).toBe(false);
    // The body rocks a little before the arm is seen to go, and the whole way through.
    for (let t = 0; t < 0.2; t += dt) f.update(0.6 + t, still, dt);
    for (let t = 0; t < 0.6; t += dt) { x = f.update(0.8 + t, { ...still, right: { fromX: 0.4, fromY: -1 + t * 4, visible: true } }, dt); if (t > 0.1) { expect(f.held).toBe(true); expect(x).toBeLessThan(0.68); } }
    // And it lets go again once they have settled.
    for (let t = 0; t < 1; t += dt) x = f.update(-0.5, still, dt);
    expect(x).toBeCloseTo(-0.5); expect(f.held).toBe(false);
  });
  it('turns the shot the other way, like walking round the ball, and is straight in the middle', () => {
    expect(pivot(0.8, 0.4)).toBeLessThan(-0.1); expect(pivot(-0.8, 0.4)).toBeCloseTo(-pivot(0.8, 0.4)); expect(pivot(0.15, 0.4)).toBeCloseTo(0); expect(pivot(9, 0.4)).toBeCloseTo(pivot(2, 0.4));
  });
  it('sends a golf ball left for a step to the right', () => {
    const aim = (stand: number) => { const p = arcade(golf); p.go(5, ({ bodies }) => { bodies[0].stand = stand; }); const it = (p.game as unknown as { links: { ahead: number; aim: number }[] } & Record<string, unknown>); const l = Object.values(it).flatMap((v) => (Array.isArray(v) ? v : [])).find((v) => v && typeof v === 'object' && 'ahead' in v) as { ahead: number; aim: number }; p.close(); return l.aim - l.ahead; };
    expect(aim(1)).toBeLessThan(-0.1); expect(aim(-1)).toBeGreaterThan(0.1); expect(aim(0)).toBeCloseTo(0);
  });
  it('lines a bowler up where they step', () => {
    const at = (lane: -1 | 0 | 1) => { const p = arcade(bowling); p.go(3, ({ bodies }) => { bodies[0].lane = lane; }); const l = Object.values(p.game as unknown as Record<string, unknown>).flatMap((v) => (Array.isArray(v) ? v : [])).find((v) => v && typeof v === 'object' && 'feet' in v) as { x: number }; p.close(); return l.x; };
    expect(at(1)).toBeGreaterThan(0.5); expect(at(-1)).toBeLessThan(-0.5); expect(Math.abs(at(0))).toBeLessThan(0.1);
  });
});

/** What two cameras made of a moment, as far as the hands go. */
const depth = (o: Partial<Depth> = {}) => ({ high: { left: 0, right: 0 }, guessed: { left: false, right: false }, hidden: { left: false, right: false }, across: { x: 0, z: 1 }, early: false, late: [], view: null, ...o }) as Depth;
const bones = (l: number[], r: number[]) => new Map([[LM.lWrist, { x: l[0], y: l[1], z: l[2] }], [LM.rWrist, { x: r[0], y: r[1], z: r[2] }]]);

describe('hands measured by a second camera', () => {
  it('says where they are and how fast they come forward, but only while it can see them', () => {
    const h = new RoomHands(); let got: Record<Side, RoomHand | null> | null = null;
    for (let i = 0; i < 20; i++) got = h.see(bones([0, 0, 0], [0.4, 0, i * 0.1]), depth(), i / 30);
    expect(got!.right!.z).toBeGreaterThan(1.6); expect(got!.right!.vz).toBeGreaterThan(2.5); expect(got!.left!.vz).toBeCloseTo(0);
    got = h.see(bones([0, 0, 0], [0.4, 0, 2]), depth({ guessed: { left: false, right: true } }), 0.7); expect(got!.right).toBeNull(); expect(got!.left).not.toBeNull();
    expect(h.see(bones([0, 0, 0], [0.4, 0, 2]), null, 0.75)).toBeNull();
    // Coming back is a fresh start and not a leap.
    expect(h.see(bones([0, 0, 0], [0.4, 0, -2]), depth(), 1.5)!.right!.vz).toBe(0);
  });
  const nock = (bow: Bow, apart: (t: number) => number | null, seconds: number) => {
    let loose = 0; const log: string[] = [];
    for (let i = 0; i < seconds * 30; i++) {
      // Straight at the camera in front, so that one hardly sees the string come back.
      const z = apart(i / 30), room = (at: number): RoomHand | null => (z === null ? null : { x: 0, y: 0.3, z: at, vz: 0 });
      if (bow.update({ left: { fromX: 0, fromY: 0.3, visible: true, room: room(0.9) }, right: { fromX: 0.06, fromY: 0.3, visible: true, room: room(0.9 - (z ?? 0)) } }, 1 / 30, 1) === 'loose') loose++;
      log.push(bow.state);
    }
    return { loose, log };
  };
  it('draws the bow as far as the wrists really are apart, and aims with the front one in the main picture', () => {
    const half = new Bow(); nock(half, () => 0.05, 1); nock(half, () => REACH * 0.5, 0.2); expect(half.state).toBe('drawing'); expect(half.pull).toBeGreaterThan(0.25); expect(half.pull).toBeLessThan(0.75);
    const full = new Bow(); nock(full, () => 0.05, 1); nock(full, () => REACH * 1.05, 0.2); expect(full.state).toBe('drawn'); expect(full.front).toBe('left');
  });
  it('keeps hold of the string while the second camera loses a hand for a moment', () => {
    const bow = new Bow(); nock(bow, () => 0.05, 1); nock(bow, () => REACH * 1.05, 0.2); const { log } = nock(bow, () => null, 0.3); expect(new Set(log)).toEqual(new Set(['drawn']));
  });
  const racket = (room: boolean) => {
    // The arm is taken back quickly, waits, and then comes through.
    const s = new Strokes(4.5), out: { at: number; ago: number }[] = [], ease = (k: number) => { const q = Math.min(1, Math.max(0, k)); return q * q * (3 - 2 * q); }, dt = 1 / 60;
    let last = 0;
    for (let i = 0; i < 150; i++) {
      const t = i * dt, x = 0.2 + 1.1 * ease((t - 0.5) / 0.3) - 2 * ease((t - 1.3) / 0.35), z = 0.2 - 1.2 * ease((t - 0.5) / 0.3) + 2.2 * ease((t - 1.36) / 0.35), vz = (z - last) / dt; last = z;
      const k = s.update({ left: { fromX: -0.4, fromY: -0.9, speed: 0, visible: true }, right: { fromX: x, fromY: 0, speed: 0, visible: true, room: room ? { x, y: 0, z, vz } : null } }, dt); if (k) out.push({ at: t - k.ago, ago: k.ago });
    }
    return out;
  };
  it('tells a racket being taken back from one coming through, and when it came through', () => {
    // One camera can't tell, as both cross the picture just as fast.
    expect(racket(false)).toHaveLength(2);
    const two = racket(true); expect(two).toHaveLength(1); expect(Math.abs(two[0].at - 1.535)).toBeLessThan(0.05);
  });
});

describe('what a second camera is used for', () => {
  afterEach(() => vi.unstubAllGlobals());
  /** Plays a few pictures through everything that reads a camera, with a second one that is always seen a moment late or not at all. */
  function run(second: SecondUse) {
    vi.stubGlobal('addEventListener', () => {}); vi.stubGlobal('document', new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'visibilityState' ? 'visible' : () => ({ style: {}, getContext: () => null, addEventListener() {}, setAttribute() {} })) })); vi.stubGlobal('window', globalThis);
    const input = new MotionInput(), side = input.side as unknown as { kind: string; at: number; onPose: (b: unknown[], aspect: number, t: number) => void }; input.mode = 'camera'; input.second = second;
    const sent = input.trackers.map((m) => { const seen: { depth: unknown; lm: unknown }[] = [], real = m.ingest.bind(m); m.ingest = (lm, aspect, t, d = null) => { seen.push({ depth: d, lm }); return real(lm, aspect, t, d); }; return seen; });
    const joined = vi.spyOn(input.views, 'join'), told = vi.spyOn(input.views, 'see'), a = new VirtualBody(), b = new VirtualBody();
    side.kind = 'phone'; joined.mockImplementation((bodies) => bodies.map((lm) => ({ lm: lm && lm.map((p) => ({ ...p, z: 9 })), depth: depth() })));
    for (let i = 0; i < 20; i++) { side.at = performance.now(); const t = i / 30; side.onPose([b.step(1 / 30)], 9 / 16, t); input.engine.onPoses([a.step(1 / 30)!], t); }
    return { sent: sent[0], joined: joined.mock.calls.length, told: told.mock.calls.length, input };
  }
  it('is all of it in the throwing games, only the hands in three others, and nothing at all in the rest', () => {
    const full = run('full'); expect(full.sent.length).toBe(20); expect(full.joined).toBe(20); expect(full.sent.every((s) => s.depth)).toBe(true);
    const hands = run('hands'); expect(hands.joined).toBe(20);
    // The body, the feet and the aim are the main camera's own.
    expect(hands.sent.every((s) => s.depth === null && (s.lm as { z: number }[]).every((p) => p.z !== 9))).toBe(true);
    const none = run(null); expect(none.sent.length).toBe(20); expect(none.joined).toBe(0); expect(none.told).toBe(0); expect(none.sent.every((s) => s.depth === null)).toBe(true);
  });
  it('forgets where the hands were in the room once a reading comes without them, as on the keyboard', () => {
    const { input } = run('hands'), [m] = input.trackers, b = new VirtualBody(), at = { x: 0, y: 0, z: 1, vz: 0 }; m.place({ left: at, right: at }); expect(m.hands.right.room).not.toBeNull();
    m.ingest(b.step(1 / 30), b.aspect, 5); expect(m.hands.left.room).toBeNull(); expect(m.hands.right.room).toBeNull();
    // Nobody in the picture is no measurement either.
    m.place({ left: at, right: at }); m.ingest(null, b.aspect, 5.1); expect(m.hands.right.room).toBeNull();
  });
  it('only says it is helping where all of it is used', () => { expect(run('full').input.helped).toBe(true); expect(run('hands').input.helped).toBe(false); expect(run(null).input.helped).toBe(false); });
});

describe('Buckets: getting past a defender', () => {
  /** Walks someone through these places across the court, a step at a time, with a defender who follows `lag` seconds behind. */
  function juke(stops: [at: number, x: number][], { lag = 0.2 as number | null, kids = false, pro = false } = {}) {
    const j = new Juke(), dt = 1 / 30, got: (1 | -1)[] = []; let x = stops[0][1], def = x;
    for (let t = 0; t < stops.at(-1)![0] + 0.6; t += dt) {
      const to = stops.filter(([at]) => at <= t).at(-1)![1]; x += Math.max(-dt * 5, Math.min(dt * 5, to - x)); if (lag) def += (x - def) * (1 - Math.exp(-dt / lag));
      const went = j.read(x, def, dt, kids, pro); if (went) got.push(went);
    }
    return got;
  }
  it('counts a step one way and a quick cut back, on every level', () => {
    for (const o of [{ kids: true }, {}, { pro: true }]) { expect(juke([[0, 0], [1, 1], [1.4, -0.8]], o)).toEqual([-1]); expect(juke([[0, 0], [1, -1], [1.4, 0.8]], o)).toEqual([1]); }
  });
  it('doesn’t count one step, a slow wander, swaying, or a defender who never fell for it', () => {
    expect(juke([[0, 0], [1, 1.5]])).toEqual([]); expect(juke([[0, 0], [1, 1], [3, -1]])).toEqual([]);
    expect(juke([[0, 0], [0.5, 0.3], [0.8, -0.3], [1.1, 0.3], [1.4, -0.3]])).toEqual([]); expect(juke([[0, 0], [1, 1], [1.4, -0.8]], { lag: null })).toEqual([]);
  });
  it('gives a moment’s peace between one and the next', () => { expect(juke([[0, 0], [1, 1], [1.4, -1], [1.9, 1], [2.4, -1]])).toHaveLength(1); });
  interface Seen { phase: string; t: number; z: number; count: number; drive: number; far: boolean; atk: { i: number }; def: { lost: number; x: number } }
  const look = (p: Played) => p.game as unknown as Seen;
  it('drives all the way in without a dribble, with nobody in the way', () => {
    const tries = [1, 2, 3, 4].map((seed) => {
      const p = arcade(buckets, { seed }); let near = 0, went = 0, off = 0;
      p.go(60, () => {
        const g = look(p), b = p.bodies[0]; b.left = null; b.right = { x: 0.6, y: -0.45 }; b.lane = 0; if (g.atk.i !== 0) return;
        if (g.phase === 'feed') { const s = (p.game as unknown as { side: Side }).side; b[s] = { x: s === 'left' ? -1.6 : 1.6, y: 0.1 }; }
        if (g.phase === 'live') { b.lane = g.t < 0.4 ? 0 : g.t < 1 ? 1 : -1; if (g.drive > 0) { went++; if (g.def.lost > 0) off++; near = Math.min(near, g.z); } }
      });
      const shook = p.pops.filter((s) => s.includes('Shook them off')).length; p.close(); return { near, went, off, shook };
    });
    expect(tries.some((k) => k.shook > 0)).toBe(true); for (const k of tries) { expect(k.off).toBe(k.went); if (k.shook) expect(k.near).toBeLessThan(-3.5); }
  });
  it('gives time in Pro to see green and still pass on it', () => {
    // From the first moment of green: a person takes this long to see it and get an arm out, and a camera this long to notice.
    for (const [kids, pro] of [[true, false], [false, false], [false, true]]) for (const side of ['left', 'right'] as const) {
      const every = cutting(kids, pro), first = Array.from({ length: 600 }, (_, i) => every + (i / 600) * every).find((t) => crisp(offOpen(t, side, kids, pro), kids, pro) && !crisp(offOpen(t - 0.02, side, kids, pro), kids, pro))!;
      let last = first; while (sharp(last, side, 0.1, kids, pro)) last += 0.01;
      expect(last - first, `${kids} ${pro}`).toBeGreaterThan(0.95);
      // And it is still wrong to throw when they are covered.
      expect(sharp(first + every / 2 + 0.2, side, 0.1, kids, pro)).toBe(false);
    }
    expect(beaten(false, true)).toBeLessThan(beaten(false)); expect(CLOSE).toBeGreaterThan(1);
  });
});

describe('Monster Magic', () => {
  it('has a word for every sign, and gives Pro time to look it up', () => {
    const words = Object.values(SPELLS).map((s) => s.say); expect(new Set(words).size).toBe(8);
    const reach = (level: { pro?: boolean; kids?: boolean }) => { const p = arcade(spells, level); let at = 0; p.go(20, () => { const g = p.game as unknown as { people: { line: { z: number }[] }[] }; if (!at && g.people[0].line[0]?.z > -4) at = p.t; }); p.close(); return at; };
    const pro = reach({ pro: true }), standard = reach({}); expect(pro).toBeGreaterThan(4); expect(pro).toBeLessThan(standard);
  });
});

describe('Sky Rings', () => {
  it('can be flown through nearly every ring by tilting the arms alone, on every level', () => {
    interface Ring { x: number; y: number; z: number; done: boolean }
    for (const level of [{ kids: true }, {}, { pro: true }]) {
      const p = arcade(glider, level); let past = 0; const seen = new Set<Ring>();
      p.go(70, ({ game, bodies: [b] }) => {
        const { rings } = game as unknown as { rings: Ring[] }; for (const r of rings) if (r.done) seen.add(r); past = seen.size;
        const r = rings.find((q) => !q.done), tilt = r ? Math.sign(r.x) * (0.07 + (Math.abs(r.x) / 7) * 0.4) : 0, up = r ? ((r.y - 5.5) / 3.5) * 0.65 + 0.05 : 0;
        b.left = { x: -1.2 * Math.cos(tilt), y: 1.2 * Math.sin(tilt) + up }; b.right = { x: 1.2 * Math.cos(tilt), y: -1.2 * Math.sin(tilt) + up };
      });
      expect(past).toBeGreaterThan(20); expect(parseInt(p.note), JSON.stringify(level)).toBeGreaterThanOrEqual(past * 0.9); p.close();
    }
  });
});
