import { bodyCentre, bodyWidth, samePerson } from './assign';
import { Follow, type Plan } from './follow';
import type { RawLandmark } from './types';

/** A vertical slice of the camera picture, in fractions of its width. */
export interface Region { x: number; w: number }

/** Each half reaches past the middle, so an outstretched arm or a step inwards stays in it. */
const REACH = 0.6;
const WHOLE: readonly Region[] = [{ x: 0, w: REACH }, { x: 1 - REACH, w: REACH }];

/**
 * Splits the picture so each of two players gets a body tracker of their own.
 *
 * MediaPipe only smooths its readings when it looks for one person, and it searches a
 * shrunken copy of whatever picture it is given. Asked for two people at once it was ten
 * times shakier, and often missed a small child standing beside an adult.
 */
export class SideBySide {
  readonly regions: Region[] = WHOLE.map((r) => ({ ...r }));
  /** Keeps each half on its own player when other people are in it. */
  readonly follow = [0.3, 0.7].map((home) => Object.assign(new Follow(), { home }));

  /**
   * Takes what each half found and returns the people in whole-picture coordinates.
   * @param cut the halves that picture was cut into, if they have moved since.
   * @param plans what each half was asked to do with that picture, taken at time `t`.
   */
  merge(found: readonly (RawLandmark[] | null | undefined)[], cut: readonly (Region | null)[] = this.regions, plans?: readonly Plan[], t = 0): RawLandmark[][] {
    let people: (RawLandmark[] | null | undefined)[] = this.regions.map((now, i) => {
      const r = cut[i] ?? now;
      const p = found[i];
      return p && p.length >= 33 ? p.map((l) => ({ ...l, x: r.x + l.x * r.w, z: (l.z ?? 0) * r.w })) : null;
    });
    const [a, b] = people;
    // Both halves locked on to one person near the middle: the half they stand in keeps them.
    if (a && b && samePerson(a, b)) people[bodyCentre(a).x < 0.5 ? 1 : 0] = null;

    // From here a half that could not say whether its player is there has undefined.
    if (plans) people = people.map((p, i) => this.follow[i].take(p, plans[i], t, this.follow[1 - i]));

    this.regions.forEach((_, i) => {
      const own = people[i], other = people[1 - i];
      if (own === undefined || other === undefined) return;
      if (!own) this.regions[i] = other ? beside(i, other) : { ...WHOLE[i] };
      else if (this.cramped(i, own)) this.regions[i] = { ...WHOLE[i] };
    });
    return people.filter((p) => !!p);
  }

  /** A half that was narrowed to find its player opens up again before it cuts their arm off. */
  private cramped(i: number, own: RawLandmark[]) {
    const r = this.regions[i], edge = i ? r.x : r.x + r.w;
    return r.w < REACH - 0.001 && Math.abs(edge - bodyCentre(own).x) < bodyWidth(own) * 1.6;
  }
}

/** The part of a half that leaves out the person the other half is following. */
function beside(i: number, other: RawLandmark[]): Region {
  const x = bodyCentre(other).x, gap = bodyWidth(other) * 1.1;
  if (i === 0) return { x: 0, w: Math.min(REACH, Math.max(0.35, x - gap)) };
  const from = Math.max(1 - REACH, Math.min(0.65, x + gap));
  return { x: from, w: 1 - from };
}
