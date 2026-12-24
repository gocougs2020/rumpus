import { describe, expect, it } from 'vitest';
import { batHeight, FENCE, land, meet, ZONE, type Contact } from '../src/games/baseball/hit';

const swing = (more: Partial<Contact> = {}): Contact => ({ off: 0, high: 0, climb: 15, speed: 10, to: -1, kids: false, ...more });
const result = (c: Contact) => { const h = meet(c); return h ? land(h, c.kids).result : 'miss'; };

describe('hitting', () => {
  it('sends a hard swing that is on time over the fence', () => {
    const h = meet(swing())!, l = land(h, false);
    expect(h.clean).toBeGreaterThan(0.9); expect(l.result).toBe('homer'); expect(Math.hypot(l.x, l.z)).toBeGreaterThan(FENCE);
  });
  it('misses when the timing or the height is far out', () => {
    expect(result(swing({ off: 0.4 }))).toBe('miss'); expect(result(swing({ off: -0.4 }))).toBe('miss'); expect(result(swing({ high: 2.5 }))).toBe('miss');
  });
  it('pulls an early swing and pushes a late one, on either side of the plate', () => {
    for (const to of [-1, 1] as const) {
      const early = meet(swing({ off: -0.07, to }))!, late = meet(swing({ off: 0.07, to }))!;
      expect(Math.sign(early.spray - late.spray)).toBe(to);
    }
  });
  it('keeps a downward swing on the ground, and a rising one in the air', () => {
    expect(meet(swing({ climb: -30 }))!.launch).toBeLessThan(meet(swing({ climb: 25 }))!.launch);
    expect(land(meet(swing({ climb: -42 }))!, false).ground).toBe(true);
  });
  it('goes further for a harder swing', () => { expect(meet(swing({ speed: 11 }))!.pace).toBeGreaterThan(meet(swing({ speed: 5 }))!.pace); });
  it('forgives more in Kids mode', () => {
    const near = { off: 0.2, high: 0.5, speed: 5 };
    expect(result(swing({ ...near, kids: true }))).not.toBe('miss');
    for (let off = -0.15; off <= 0.15; off += 0.05) expect(result(swing({ off, speed: 5, kids: true }))).not.toBe('out');
  });
});

describe('the height of the bat', () => {
  it('is high for hands at the head or chest, and low for hands at the waist', () => {
    const top = ZONE.y + ZONE.halfH / 2, bottom = ZONE.y - ZONE.halfH / 2;
    for (const hands of [0.35, 0, -0.2]) expect(batHeight(hands)).toBeGreaterThan(top);
    for (const hands of [-0.85, -1]) expect(batHeight(hands)).toBeLessThan(bottom);
    expect(Math.abs(batHeight(-0.55) - ZONE.y)).toBeLessThan(0.05);
  });
  it('decides whether a high or a low pitch is hit', () => {
    const at = (hands: number, pitch: number) => meet(swing({ high: batHeight(hands) - pitch })), high = ZONE.y + 0.8, low = ZONE.y - 0.8;
    expect(at(-0.1, high)).not.toBeNull(); expect(at(-0.95, high)).toBeNull();
    expect(at(-0.95, low)).not.toBeNull(); expect(at(-0.1, low)).toBeNull();
  });
  it('carries a hard swing further than an ordinary one, however hard', () => { for (let v = 4; v < 20; v++) expect(meet(swing({ speed: v + 1 }))!.pace).toBeGreaterThan(meet(swing({ speed: v }))!.pace); });
});
