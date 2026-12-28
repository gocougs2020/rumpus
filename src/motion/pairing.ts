import { meetAt, type Rig, type Spot } from './calibration';
import { clamp } from './skeleton';
import { LM, type RawLandmark } from './types';

type Body = RawLandmark[] | null;
type Couple<T> = [T, T];
/** Where the second camera stands, as far as anyone knows. `side` is 0 while nobody does. */
export interface Place { side: -1 | 0 | 1; angle: number; rig: Rig | null }

/** Readings further apart than this, in seconds, aren't of the same moment. */
const APART = 0.07;
/** How clear it has to be before the second camera is used, and before a choice is changed. */
const CLEAR = 0.2, CHANGE = 0.35;
/** Two rays to one spot on a body miss each other by about this much, in picture heights. A hip has a front and a side. */
const MISS = 0.022;
/** Nobody's rays miss by this many times that. */
const FAR = 5;

/** What is compared about a body, in picture heights from the middle of its picture, y up. */
interface Look { x: number; y: number; unit: number; wide: number; /** How high the wrists and elbows are above the shoulders, in torso lengths, left then right. Null when they can't be seen. */ arms: ([number, number] | null)[]; marks: (Spot | null)[] }
function lookAt(p: RawLandmark[], aspect: number): Look {
  const at = (i: number) => ({ x: (p[i].x - 0.5) * aspect, y: 0.5 - p[i].y, v: p[i].visibility ?? 1 });
  const mid = (i: number, j: number): Spot => { const a = at(i), b = at(j); return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, v: Math.min(a.v, b.v) }; };
  const s = mid(LM.lShoulder, LM.rShoulder), h = mid(LM.lHip, LM.rHip), unit = Math.max(0.03, Math.hypot(s.x - h.x, s.y - h.y)), clear = (q: Spot) => (q.v > 0.5 ? q : null);
  const arms = [[LM.lWrist, LM.lElbow], [LM.rWrist, LM.rElbow]].map(([w, e]): [number, number] | null => { const a = at(w), b = at(e); return Math.min(a.v, b.v) > 0.5 ? [(a.y - s.y) / unit, (b.y - s.y) / unit] : null; });
  return { x: s.x, y: s.y, unit, wide: Math.hypot(at(LM.lShoulder).x - at(LM.rShoulder).x, at(LM.lShoulder).y - at(LM.rShoulder).y), arms, marks: [clear(at(LM.nose)), clear(s), clear(h), clear(mid(LM.lAnkle, LM.rAnkle))] };
}

/** How differently two bodies hold their arms, in torso lengths. From the side left and right are often mixed up, so either way round will do. */
function unlike(a: Look, b: Look): number | null {
  const [al, ar] = a.arms, [bl, br] = b.arms;
  if (!al || !ar || !bl || !br) return null;
  const off = (p: [number, number], q: [number, number]) => Math.abs(p[0] - q[0]) + 0.5 * Math.abs(p[1] - q[1]);
  return Math.min(2, Math.min(off(al, bl) + off(ar, br), off(al, br) + off(ar, bl)) / 2);
}
/** How badly the rays to one body in each picture miss each other, from 0 to `FAR`. */
function miss(rig: Rig, a: Look, b: Look): number | null {
  let sum = 0, n = 0;
  a.marks.forEach((p, i) => {
    const q = b.marks[i];
    if (!p || !q) return;
    const m = meetAt(rig, p, q);
    // Behind a camera is no place for a player.
    sum += m.i < 1 || m.j < 1 ? FAR ** 2 : Math.min(FAR ** 2, (m.miss / MISS) ** 2); n++;
  });
  return n ? Math.sqrt(sum / n) : null;
}

/**
 * Tells which of two people in the second camera's picture is which player.
 *
 * Neither picture says who is who. But the two of them move differently, they stand in the same order
 * from left to right as long as that camera isn't too far round, whoever is on its side of the room looks
 * bigger to it, and once the cameras have been measured the lines of sight to one person have to cross.
 * All of that is weighed together over a second or so. Until it is clear, or while what is seen speaks
 * against it, a player gets nothing from the second camera, as somebody else's arms are worse than none.
 */
export class Pairing {
  /** Which body each player has: 1 when they are in the order they are in, -1 when they are the other way round, and 0 until it is known. */
  way: -1 | 0 | 1 = 0;
  /** The choice was changed, so what was learned from the wrong body has to go. */
  onChange: () => void = () => {};
  private lean = 0;
  private weight = 0;
  private lastT = 0;
  private fronts: { t: number; looks: Couple<Look | null> }[] = [];

  reset() { this.way = 0; this.lean = this.weight = 0; this.fronts = []; }

  /** What the main camera saw of each player. */
  front(bodies: Couple<Body>, aspect: number, t: number) {
    if (this.fronts.length && t < this.fronts[this.fronts.length - 1].t) this.fronts = [];
    this.fronts.push({ t, looks: bodies.map((b) => b && lookAt(b, aspect)) as Couple<Look | null> });
    if (this.fronts.length > 20) this.fronts.shift();
  }

  /** @returns the body in the second camera's picture that belongs to each player, or null. Both cameras' pictures are mirrored, like the main one's. */
  match(bodies: Couple<Body>, aspect: number, t: number, place: Place): Couple<Body> {
    const now = this.fronts.reduce<{ t: number; looks: Couple<Look | null> } | null>((a, b) => (a && Math.abs(a.t - t) <= Math.abs(b.t - t) ? a : b), null);
    const looks = bodies.map((b) => b && lookAt(b, aspect)) as Couple<Look | null>, fresh = now && Math.abs(now.t - t) < APART ? now.looks : null, dt = clamp(t - this.lastT, 0, 0.2);
    this.lastT = t;
    const said = fresh && weigh(fresh, looks, place);
    if (said !== null) {
      // The first moments count in full, and after that it takes about a second to change its mind.
      const k = Math.max(1 - Math.exp(-dt / (place.rig ? 0.8 : 1.6)), 1 / (1 + this.weight)); this.weight = Math.min(200, this.weight + 1);
      this.lean += (said - this.lean) * k;
    }
    const to = this.lean > 0 ? 1 : -1;
    // A few moments, or one odd reading would decide it.
    if (to !== this.way && this.weight > 8 && Math.abs(this.lean) > (this.way ? CHANGE : CLEAR)) { const was = this.way; this.way = to; if (was) this.onChange(); }
    if (!this.way) return [null, null];
    const of = (p: 0 | 1) => (this.way > 0 ? p : 1 - p);
    return ([0, 1] as const).map((p) => {
      const s = of(p), a = fresh?.[p], b = looks[s];
      // Two people who have just passed each other may have changed places in one picture and not yet in the other.
      if (a && b && place.rig) { const own = miss(place.rig, a, b)!, other = fresh![1 - p] && miss(place.rig, fresh![1 - p]!, b); if (own > 3 && (other === null || other < own * 0.6)) return null; }
      return bodies[s];
    }) as Couple<Body>;
  }
}

/** Which way round one moment speaks for: above 0 for the order they are in, below for the other. Null when it says nothing. */
function weigh(front: Couple<Look | null>, side: Couple<Look | null>, { side: on, angle, rig }: Place): number | null {
  // Both ways round have to be tried on the same number of people, or the one with fewer looks better.
  const whole = front[0] && front[1], both = side[0] && side[1];
  if (!whole && !both || !front.some(Boolean) || !side.some(Boolean)) return null;
  const compare = (how: (a: Look, b: Look) => number | null) => {
    let as = 0, other = 0, n = 0;
    const pairs = whole ? [0, 1].filter((s) => side[s]).map((s) => [[s, s], [1 - s, s]]) : [0, 1].filter((p) => front[p]).map((p) => [[p, p], [p, 1 - p]]);
    for (const [one, two] of pairs) { const x = how(front[one[0]]!, side[one[1]]!), y = how(front[two[0]]!, side[two[1]]!); if (x === null || y === null) continue; as += x; other += y; n++; }
    return n ? (other - as) / n : 0;
  };
  let lean = compare(unlike) * (rig ? 0.8 : 1.4);
  if (rig) lean += clamp(compare((a, b) => miss(rig, a, b)) / 1.5, -1.5, 1.5);
  if (whole && both) {
    // Nobody has said how far round it is, so take it to be where it was asked to be: halfway to the screen.
    const round = ((rig ? Math.abs(rig.yaw) : on ? angle : 45) * Math.PI) / 180, near = rig ? Math.sign(rig.yaw) : on;
    const f = (front[1]!.x - front[0]!.x) / (front[0]!.unit + front[1]!.unit), s = (side[1]!.x - side[0]!.x) / (side[0]!.unit + side[1]!.unit);
    lean += 0.7 * Math.cos(round) * Math.tanh(f * 2) * Math.tanh(s * 2);
    // Whoever stands on its side of the room is nearer to it. How big they are is seen by both cameras, so it cancels out.
    if (near) lean += 0.5 * Math.sin(round) * clamp((near * Math.sign(f) * Math.log((side[1]!.unit / side[0]!.unit) * (front[0]!.unit / front[1]!.unit))) / 0.25, -1, 1);
  }
  return lean;
}
