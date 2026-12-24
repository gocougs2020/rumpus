import { describe, expect, it } from 'vitest';
import { bodyCentre } from '../src/motion/assign';
import { Follow, type Plan } from '../src/motion/follow';
import { SideBySide } from '../src/motion/side-by-side';
import type { RawLandmark } from '../src/motion/types';
import { VirtualBody } from '../src/motion/virtual-body';

type Who = { x: number; unit?: number };
const body = ({ x, unit = 0.16 }: Who) => new VirtualBody(x, unit).step(0.03);
const middle = (p: RawLandmark[] | null | undefined) => (p ? bodyCentre(p).x : NaN);
const painted = (p: RawLandmark[], plan: Plan) => plan.hide.some((b) => { const c = bodyCentre(p); return c.x > b.x && c.x < b.x + b.w && c.y > b.y && c.y < b.y + b.h; });

/**
 * A stand-in for the real tracker. It stays on whoever it is following until it is shown
 * nothing or they are gone, and then takes the first person in the list it can see.
 */
class Camera {
  holding: Who | null = null;
  constructor(public people: Who[], public from = 0, public to = 1) {}
  read(plan: Plan): RawLandmark[] | null {
    if (plan.kind === 'blank') { this.holding = null; return null; }
    if (!this.holding || !this.people.includes(this.holding)) {
      this.holding = this.people.find((w) => w.x >= this.from && w.x <= this.to && !painted(body(w), plan)) ?? null;
    }
    return this.holding && body(this.holding);
  }
}
/** Plays `seconds` of pictures and returns where the player was reported in each. */
function play(f: Follow, camera: Camera, from: number, seconds: number, each: (t: number) => void = () => {}) {
  const seen: number[] = [];
  for (let t = from; t < from + seconds; t += 1 / 30) {
    each(t);
    // Pictures that arrive while the tracker is busy are planned for too, and then dropped unread.
    f.plan(t - 0.02); f.plan(t - 0.01);
    const plan = f.plan(t);
    f.sent(plan, t);
    const player = f.take(camera.read(plan), plan, t);
    if (player) seen.push(+middle(player).toFixed(2));
  }
  return seen;
}

describe('staying on one player among other people', () => {
  it('moves from a bystander at the edge to the player in the middle', () => {
    const edge = { x: 0.1, unit: 0.1 }, player = { x: 0.5 };
    const seen = play(new Follow(), new Camera([edge, player]), 0, 2);
    expect(seen[0]).toBe(0.1);
    expect(seen.slice(-30).every((x) => x === 0.5)).toBe(true);
  });

  it('leaves a player alone for somebody further from the middle or further away', () => {
    const player = { x: 0.45 }, f = new Follow();
    expect(new Set(play(f, new Camera([player, { x: 0.85 }, { x: 0.55, unit: 0.07 }]), 0, 6))).toEqual(new Set([0.45]));
  });

  it('never reports a bystander the tracker jumps to, and gets the player back', () => {
    const player = { x: 0.5 }, other = { x: 0.8, unit: 0.12 }, camera = new Camera([player]), f = new Follow();
    play(f, camera, 0, 3);
    // Somebody walks in, and a fast move makes the tracker lose the player and find them instead.
    camera.people = [other, player];
    camera.holding = null;
    const seen = play(f, camera, 3, 2);
    expect(new Set(seen)).toEqual(new Set([0.5]));
    expect(seen.length).toBeGreaterThan(50);
    // From then on the bystander is painted out, so losing the player again costs nothing.
    camera.holding = null;
    expect(new Set(play(f, camera, 5, 1))).toEqual(new Set([0.5]));
  });

  it('follows a player who jumps, ducks and changes lane', () => {
    const b = new VirtualBody(0.5, 0.16), f = new Follow();
    let missed = 0;
    for (let i = 0; i < 300; i++) {
      const t = i / 30;
      if (i % 40 === 5) b.jump();
      b.duck = i % 90 > 60; b.lane = ([0, -1, 0, 1] as const)[Math.floor(i / 30) % 4];
      const plan = f.plan(t);
      f.sent(plan, t);
      if (plan.kind === 'look' && !f.take(b.step(1 / 30), plan, t)) missed++; else if (plan.kind !== 'look') f.take(null, plan, t);
    }
    expect(missed).toBe(0);
  });

  it('takes whoever is left once the player has gone', () => {
    const player = { x: 0.5 }, other = { x: 0.8, unit: 0.12 }, camera = new Camera([player, other]), f = new Follow();
    play(f, camera, 0, 3);
    camera.people = [other];
    expect(play(f, camera, 3, 3).at(-1)).toBe(0.8);
  });

  it('stops hiding a bystander\'s spot when the player walks into it', () => {
    const player = { x: 0.5 }, other = { x: 0.8 }, camera = new Camera([other, player]), f = new Follow();
    play(f, camera, 0, 2);
    camera.people = [player];
    const seen = play(f, camera, 2, 3, (t) => { player.x = Math.min(0.8, 0.5 + (t - 2) * 0.2); });
    expect(seen.at(-1)).toBe(0.8);
    expect(seen.length).toBeGreaterThan(80);
  });
});

describe('two players among other people', () => {
  it('does not give a player up for somebody standing between the two of them', () => {
    const f = Object.assign(new Follow(), { home: 0.3 }), player = { x: 0.3 };
    // Nearly as close to the camera, and nearer the middle of the picture than either player.
    expect(new Set(play(f, new Camera([player, { x: 0.5, unit: 0.14 }], 0, 0.6), 0, 6))).toEqual(new Set([0.3]));
  });

  it('keeps the two nearest the middle, each in their own half', () => {
    const s = new SideBySide(), a = { x: 0.3 }, b = { x: 0.7 };
    const cameras = [new Camera([{ x: 0.05, unit: 0.1 }, a]), new Camera([{ x: 0.95, unit: 0.1 }, b])];
    let people: RawLandmark[][] = [];
    for (let t = 0; t < 3; t += 1 / 30) {
      const cut = s.regions.map((r) => ({ ...r })), plans = s.follow.map((f) => f.plan(t));
      s.follow.forEach((f, i) => f.sent(plans[i], t));
      // Each tracker sees its own half, and reports in fractions of it.
      const found = cameras.map((c, i) => {
        c.from = cut[i].x; c.to = cut[i].x + cut[i].w;
        // The stand-in works in whole-picture positions, so only what it finds needs converting.
        return c.read(plans[i])?.map((l) => ({ ...l, x: (l.x - cut[i].x) / cut[i].w })) ?? null;
      });
      people = s.merge(found, cut, plans, t);
    }
    expect(people.map((p) => +middle(p).toFixed(2))).toEqual([0.3, 0.7]);
  });
});
