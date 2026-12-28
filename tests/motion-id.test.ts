import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Meter, USUAL, type Sizes } from '../src/motion/measure';
import { ageNow, enhanced, isYoung, newId, people, personal, recognise, refine, unlike, type MotionId, type Moves } from '../src/motion/motion-id';
import { Roster } from '../src/motion/roster';
import { Probe, Scan, TIMES } from '../src/motion/scan';
import { MotionTracker } from '../src/motion/tracker';
import { TwoViews } from '../src/motion/two-views';
import { LM } from '../src/motion/types';
import { readHeight, tellHeight } from '../src/ui/height';
import { ADULT, CHILD, dice, figure, playing, shoot, type Build, type Stand } from './room';
import { room, Session } from './session';

const DAY = 864e5;
const person = (name: string, more: Partial<MotionId> = {}): MotionId => ({ ...newId({ name, age: null, height: null, hand: null }), ...more });
/** Someone like `base`, but nobody in particular. People differ by about this much. */
const somebody = (base: Build, r: () => number): Build => Object.fromEntries(Object.entries(base).map(([k, v]) => [k, v * (1 + 0.055 * (r() + r() + r() + r()) / Math.sqrt(4 / 3))])) as unknown as Build;
const SCAN = (t: number): Stand => { const a = { up: t < 2 ? 0.1 : 1.5, ahead: 0.05, bend: 0.06 }; return { left: a, right: a }; };
const POINTING = (t: number): Stand => ({ x: 0.15 * Math.sin(t), turn: 0.1 * Math.sin(t * 0.7), right: { up: 1.2 + 0.7 * Math.sin(t), ahead: 0.4, bend: 0.4 } });
/** Films someone in a room of their own with one camera, and calls `each` with every reading. */
function filmed(b: Build, seed: number, how: (t: number) => Stand, seconds: number, each: (lm: ReturnType<typeof shoot>, aspect: number, t: number) => void) {
  const { main, bias, rand } = room(seed);
  for (let i = 0; i < seconds * 30; i++) each(shoot(figure(b, how(i / 30)), main, { rand, bias: bias[0] }), main.aspect, i / 30);
}
const measure = (b: Build, seed: number, how = SCAN) => { const m = new Meter(); filmed(b, seed, how, how === SCAN ? 4 : 6, (lm, aspect) => m.see(lm, aspect)); return m.sizes(); };
const real = (b: Build): Partial<Sizes> => ({ shoulders: b.shoulders / b.torso, hips: b.hips / b.torso, upper: b.upper / b.torso, fore: b.fore / b.torso, thigh: b.thigh / b.torso, shin: b.shin / b.torso });

beforeEach(() => { people.list = []; });

describe('measuring a body', () => {
  it.each([['an adult', ADULT], ['a small child', CHILD]])('finds the proportions of %s, with one camera or two', (_, b) => {
    const one = measure(b, 3), two = new Session(room(3), { build: b }).play(9), m = new Meter();
    for (let i = 0; i < 90; i++) { const { lm, depth } = two.film(figure(b, SCAN(i / 45))); m.see(lm, two.room.main.aspect, depth); }
    for (const [part, size] of Object.entries(real(b)) as [keyof Sizes, number][]) { expect(Math.abs(one[part]! - size), part).toBeLessThan(0.14); expect(Math.abs(m.sizes()[part]! - size), part).toBeLessThan(0.08); }
  });

  it('measures nothing it can’t see, and nobody who is side-on', () => {
    const m = new Meter(), { main } = room(1);
    for (let i = 0; i < 60; i++) m.see(shoot(figure(ADULT), main, { hidden: [LM.lKnee, LM.rKnee, LM.lAnkle, LM.rAnkle] }), main.aspect);
    expect(m.sizes().thigh).toBeUndefined(); expect(m.sizes().upper).toBeDefined();
    m.reset();
    for (let i = 0; i < 60; i++) m.see(shoot(figure(ADULT, { turn: 1.4 }), main), main.aspect);
    expect(m.sizes()).toEqual({});
  });
});

describe('knowing who someone is', () => {
  it('knows a family apart, never uses the wrong name, and doesn’t take many guests for family', () => {
    const r = dice(77); let right = 0, wrong = 0, asked = 0, guests = 0;
    for (let f = 0; f < 16; f++) {
      const family = [somebody(ADULT, r), somebody(ADULT, r), somebody(CHILD, r)], ids = family.map((b, i) => person(`n${i}`, { sizes: measure(b, f * 7 + i + 1) }));
      family.forEach((b, i) => {
        const got = recognise(measure(b, f * 7 + i + 400, POINTING), ids);
        if (got?.sure) { if (got.who === ids[i]) right++; else wrong++; } else if (got) { asked++; expect(got.who).toContain(ids[i]); }
      });
      if (recognise(measure(somebody(ADULT, r), f + 900, POINTING), ids)?.sure) guests++;
    }
    expect(wrong).toBe(0); expect(right).toBeGreaterThan(28); expect(right + asked).toBeGreaterThan(44); expect(guests).toBeLessThan(5);
  }, 20_000);

  it('asks when two people are built alike, and says nothing on too little', () => {
    const twin = { ...USUAL }, a = person('Ann', { sizes: twin }), b = person('Bea', { sizes: { ...twin, neck: 0.43 } });
    expect(recognise(twin, [a, b])).toEqual({ sure: false, who: [a, b] });
    expect(recognise({ shoulders: 0.74, hips: 0.46 }, [a])).toBeNull(); expect(recognise(twin, [])).toBeNull();
    expect(unlike(twin, twin)).toBe(0);
  });

  it('follows a child who grows without letting one odd day undo it', () => {
    const now = refine({ thigh: 0.66 }, 300, { thigh: 0.8, shin: 0.7 }, 50);
    expect(now.thigh).toBeCloseTo(0.68, 2); expect(now.shin).toBe(0.7);
  });

  it('counts birthdays by itself', () => {
    const p = person('Sam', { age: 7, aged: 0 });
    expect(ageNow(p, 100 * DAY)).toBe(7); expect(ageNow(p, 800 * DAY)).toBe(9);
    expect(isYoung(person('Kim', { age: 6 }))).toBe(true); expect(isYoung(person('Kim', { age: 9 }))).toBe(false); expect(isYoung(person('Kim'))).toBe(false); expect(isYoung(null)).toBe(false);
  });
});

describe('who is standing where', () => {
  const meet = (roster: Roster, b: Build, seconds = 5, from = 0, seat = 0) => filmed(b, 12, POINTING, seconds, (lm, aspect, t) => roster.see(seat, lm, aspect, null, from + t));
  // The camera at home stays where it is between the scan and the games.
  const family = () => { const [mum, kid] = [person('Mum', { sizes: measure(ADULT, 12), readings: 400 }), person('Kid', { sizes: measure(CHILD, 12), readings: 400 })]; people.list = [mum, kid]; return { mum, kid }; };

  it('greets people as they walk up, and forgets them when they go', () => {
    const { mum, kid } = family(), roster = new Roster(); let told = 0;
    roster.sit(1); roster.onChange = () => told++;
    meet(roster, ADULT); expect(roster.at(0)).toBe(mum); expect(told).toBe(1);
    for (let t = 5; t < 9; t += 0.1) roster.see(0, null, 1, null, t);
    expect(roster.at(0)).toBeNull();
    meet(roster, CHILD, 5, 10); expect(roster.at(0)).toBe(kid);
  });

  it('keeps everyone who they are for the length of a round', () => {
    const { mum } = family(), roster = new Roster(); roster.sit(1); meet(roster, ADULT); roster.hold = true;
    for (let t = 5; t < 20; t += 0.1) roster.see(0, null, 1, null, t);
    meet(roster, CHILD, 5, 20); expect(roster.at(0)).toBe(mum);
  });

  it('believes someone who says who they are, and nobody can be in two places', () => {
    const { mum, kid } = family(), roster = new Roster(); roster.sit(2);
    roster.say(0, kid); meet(roster, ADULT); expect(roster.at(0)).toBe(kid);
    roster.say(1, kid); expect(roster.at(0)).toBeNull(); expect(roster.at(1)).toBe(kid);
    roster.say(0, mum); roster.say(0, null); meet(roster, ADULT, 5, 10); expect(roster.at(0)).toBeNull();
  });

  it('gets to know them better as they play, but only a little at a time', () => {
    const { mum } = family(), was = mum.sizes.shin!, roster = new Roster(); mum.sizes = { ...mum.sizes, shin: was + 0.08 }; roster.sit(1);
    meet(roster, ADULT, 8);
    expect(mum.readings).toBe(450); expect(mum.sizes.shin!).toBeLessThan(was + 0.08); expect(mum.sizes.shin!).toBeGreaterThan(was + 0.04);
  });
});

describe('a scan', () => {
  const hand = (x: number, y: number, speed = 0) => ({ ...new MotionTracker().hands.left, visible: true, fromX: x, fromY: y, speed });
  const as = (l: [number, number], r: [number, number], more = {}) => ({ present: true, framing: 'full', lift: 0, crouch: 0, offset: 0, hands: { left: hand(...l), right: hand(...r) }, ...more });
  const down = as([-0.4, -0.95], [0.4, -0.95]), wide = as([-1.4, 0], [1.4, 0]);

  it('asks for each pose in turn and waits until it is held', () => {
    const scan = new Scan(new Meter(), true, false);
    expect(scan.step).toBe('stand'); expect(scan.advice({ ...down, present: false })).toBe('Step into view'); expect(scan.advice({ ...down, framing: 'hips' })).toMatch(/feet/); expect(scan.advice(wide)).toMatch(/by your sides/);
    for (let i = 0; i < 60; i++) scan.update(wide, 1 / 30);
    expect(scan.step).toBe('stand');
    for (let i = 0; i < 60; i++) scan.update(down, 1 / 30);
    expect(scan.step).toBe('wide'); expect(scan.advice(wide)).toBe('');
    for (let i = 0; i < 60; i++) scan.update(wide, 1 / 30);
    expect(scan.step).toBeNull();
  });

  it('makes do without the feet in a small room', () => {
    const scan = new Scan(new Meter(), true, false), cut = { ...down, framing: 'hips' };
    for (let i = 0; i < 30 * 9; i++) scan.update(cut, 1 / 30);
    expect(scan.step).toBe('wide');
  });

  it('learns how big their moves are from the middle one of a few', () => {
    const probe = new Probe('jump');
    for (const top of [0.22, 0.9, 0.25]) for (let i = 0; i <= 20; i++) probe.see({ ...down, lift: top * Math.sin((Math.PI * i) / 20) }, 1 / 30);
    expect(probe.peaks).toHaveLength(TIMES); expect(probe.size).toBeCloseTo(0.25, 2);
    // Standing up from a jump isn't a duck, and a wobble is nothing.
    const duck = new Probe('duck'); for (let i = 0; i < 90; i++) duck.see({ ...down, crouch: 0.1 + 0.05 * Math.sin(i) }, 1 / 30);
    expect(duck.peaks).toHaveLength(0);
  });
});

describe('fitting the games to someone', () => {
  const small: Moves = { jump: 0.24, duck: 0.4, step: 0.9, throw: 5 };
  /** Someone stands still for a second and then hops this high, in torso lengths. */
  const hops = (high: number, who: MotionId | null) => {
    const m = new MotionTracker(), { main } = room(2); let jumps = 0; m.personal = who && personal(who);
    for (let i = 0; i < 120; i++) { const t = i / 30; m.ingest(shoot(figure(CHILD, { hop: t > 2 && t < 2.45 ? high * CHILD.torso * Math.sin((Math.PI * (t - 2)) / 0.45) : 0 }), main), main.aspect, t); m.tick(t, 1 / 30); m.drain(); jumps += m.events.filter((e) => e.type === 'jump').length; }
    return jumps;
  };

  it('counts the small jumps of someone who jumps that small, and not a wobble', () => {
    const who = person('Kid', { sizes: real(CHILD), moves: small });
    expect(enhanced(who)).toBe(true);
    expect(hops(0.14, null)).toBe(0); expect(hops(0.14, who)).toBe(1); expect(hops(0.07, who)).toBe(0);
    // Skipping the ducks in a scan doesn't throw away the jumps.
    expect(hops(0.14, person('Kid', { sizes: real(CHILD), moves: { jump: small.jump } }))).toBe(1);
    // Someone who leaps has to do more than bob, but never more than an ordinary jump.
    expect(personal(person('Big', { moves: { ...small, jump: 0.9 } })).jump).toBe(1.25); expect(personal(person('New')).jump).toBeNull(); expect(personal(person('New')).step).toBe(1);
  });

  it('knows their arms from the first moment, and still does after they step out', () => {
    const views = new TwoViews(), bones = () => (views as unknown as { bones: number[] }).bones;
    views.know([0.5, 0.44]); expect(bones()).toEqual([0.5, 0.44]); views.reset(); expect(bones()).toEqual([0.5, 0.44]);
    views.know(null); expect(bones()).toEqual((new TwoViews() as unknown as { bones: number[] }).bones);
  });
});

it('keeps only what makes sense from what was saved', async () => {
  const kept = new Map([['rumpus:people', JSON.stringify([{ id: 'ok1', name: '  Sam   Smith-Longname Junior ', age: 400, sizes: { shin: 9, nose: 1 }, moves: { jump: 'high' } }, { id: '"><img>', name: 'Bad' }, { name: 'No id' }, null, 7])]]);
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) }); vi.resetModules();
  const { people: again } = await import('../src/motion/motion-id'); vi.unstubAllGlobals();
  expect(again.list).toHaveLength(1);
  const [p] = again.list; expect(p.name).toBe('Sam Smith-Longna'); expect(p.age).toBe(120); expect(p.sizes.shin).toBeCloseTo(1.2); expect(Object.keys(p.sizes)).toEqual(['shin']); expect(p.moves).toEqual({});
});

it('feeds the camera measurement too, since a scan shows both cameras a whole body', () => {
  const s = new Session(room(2)); for (let i = 0; i < 240; i++) s.film(figure(ADULT, i < 120 ? SCAN(i / 30) : playing(i / 30, { wander: 0.4 })));
  expect(s.views.rig).not.toBeNull();
});

it('reads heights the way people write them', () => {
  for (const [text, cm] of [['134', 134], ['134 cm', 134], ['1.34 m', 134], ['1,34', 134], ['4\'5"', 135], ['4 ft 5', 135], ['5’11', 180], ['6 feet', 183]] as const) expect(readHeight(text), text).toBe(cm);
  for (const text of ['', 'tall', '12', '900', '-5']) expect(readHeight(text), text).toBeNull();
  expect(tellHeight(135)).toBe('135 cm (4 ft 5)');
});
