import { describe, expect, it } from 'vitest';
import { Lead } from '../src/motion/lead';
import { VirtualBody } from '../src/motion/virtual-body';

/** Someone standing in the picture. A bigger `unit` is a taller person, or the same person closer. */
const person = (x: number, unit: number) => new VirtualBody(x, unit).step(0.03);
/** Runs the same picture for a while, 30 readings a second, and says who Player 1 is at the end. */
const watch = (lead: Lead, left: number | null, right: number | null, from: number, seconds: number, hold = false) => {
  let who = lead.index;
  for (let t = from; t < from + seconds; t += 1 / 30) who = lead.update([left ? person(0.27, left) : null, right ? person(0.73, right) : null], t, hold);
  return who;
};

describe('choosing Player 1', () => {
  it('is the taller of two people, whichever side they stand on', () => {
    expect(watch(new Lead(), 0.2, 0.12, 0, 1)).toBe(0);
    expect(watch(new Lead(), 0.12, 0.2, 0, 1)).toBe(1);
  });

  it('is whoever is there when there is only one', () => {
    expect(watch(new Lead(), null, 0.15, 0, 1)).toBe(1);
  });

  it('stays the same person when the other one is about as big, or bigger for a moment', () => {
    const lead = new Lead();
    watch(lead, 0.2, 0.16, 0, 2);
    expect(watch(lead, 0.2, 0.21, 2, 3)).toBe(0);
    expect(watch(lead, 0.2, 0.3, 5, 0.6)).toBe(0);
    expect(watch(lead, 0.2, 0.16, 5.6, 2)).toBe(0);
  });

  it('changes hands when someone clearly taller arrives and stays', () => {
    const lead = new Lead();
    watch(lead, 0.14, null, 0, 2);
    expect(lead.index).toBe(0);
    expect(watch(lead, 0.14, 0.2, 2, 0.5)).toBe(0);
    expect(watch(lead, 0.14, 0.2, 2.5, 2)).toBe(1);
  });

  it('passes to the other player once Player 1 has walked off', () => {
    const lead = new Lead();
    watch(lead, 0.2, 0.12, 0, 2);
    expect(watch(lead, null, 0.12, 2, 1)).toBe(0);
    expect(watch(lead, null, 0.12, 3, 2)).toBe(1);
  });

  it('never changes in the middle of a round', () => {
    const lead = new Lead();
    watch(lead, 0.14, 0.12, 0, 2);
    expect(watch(lead, 0.14, 0.25, 2, 5, true)).toBe(0);
    expect(watch(lead, null, 0.25, 7, 5, true)).toBe(0);
  });
});
