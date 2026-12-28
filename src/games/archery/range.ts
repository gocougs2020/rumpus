import { byLevel } from '../level';

/** How far the arrow turns for each torso length the front wrist moves: a little for the targets, and a lot in the woods. */
export const GAIN = { target: 0.5, hunt: 0.95 };
/** How fast an arrow goes, in metres a second. */
export const SPEED = 75;
/** Where you look from: just behind the archer's shoulder. */
export const EYE = { y: 3.1, z: 6.6 };

// Targets

/** Radius of the face, and how far away it is for each three arrows. */
export const FACE = 2, DISTANCES = [18, 28, 40], ARROWS = 3;
/** Sideways push on an arrow: metres at the target for each point of wind. */
export const blown = (wind: number, distance: number) => wind * 0.16 * (distance / 18) ** 2;
/** From -5 to 5, where right is positive. There is none in Kids mode. */
export function windFor(rand: () => number, kids: boolean, pro: boolean) { const most = byLevel(kids, pro, 0, 3, 5); return Math.round((rand() * 2 - 1) * most) || 0; }
/** Ten rings, and 0 for a miss. Kids get the next ring in for one that was close to it. */
export function ringScore(x: number, y: number, kids = false) {
  const far = Math.hypot(x, y) / FACE * 10 - (kids ? 0.6 : 0.1);
  return far > 10 ? 0 : Math.min(10, 10 - Math.floor(Math.max(0, far)));
}

// Hunting

export type Kind = 'rabbit' | 'duck' | 'deer' | 'boar' | 'fox' | 'stag';
/** `size` is half its length and half its height, in metres, and `y` is how high its middle is. */
export const ANIMALS: Record<Kind, { points: number; speed: number; size: [number, number]; y: number; name: string }> = {
  deer: { points: 10, speed: 3.4, size: [1.5, 1.45], y: 1.6, name: 'Deer' },
  boar: { points: 10, speed: 3.8, size: [1.4, 0.9], y: 1, name: 'Boar' },
  fox: { points: 20, speed: 5.6, size: [1.25, 0.7], y: 0.8, name: 'Fox' },
  rabbit: { points: 25, speed: 4.6, size: [0.8, 0.85], y: 0.85, name: 'Rabbit' },
  duck: { points: 25, speed: 6.4, size: [0.95, 0.65], y: 7, name: 'Duck' },
  stag: { points: 50, speed: 7, size: [1.7, 1.8], y: 1.9, name: 'Golden stag' },
};
/** How far away the three tracks through the woods are, and what they multiply the points by. */
export const TRACKS = [{ far: 20, times: 1 }, { far: 30, times: 2 }, { far: 42, times: 3 }];
export const huntTime = (turns: boolean) => (turns ? 45 : 60);
/** How much bigger than it looks an animal is to an arrow. */
export const generous = (kids: boolean, pro: boolean) => byLevel(kids, pro, 1.75, 1.35, 1.1);

export interface Runner { at: number; kind: Kind; track: number; way: 1 | -1; speed: number; /** It stops for a look round on the way. */ stops: boolean }
/** Everything that will run past, in order. It is worked out before anyone starts, so people who take turns face the same animals. */
export function drive(rand: () => number, seconds: number, kids: boolean, pro: boolean): Runner[] {
  const out: Runner[] = [], every = byLevel(kids, pro, 2.5, 1.9, 1.5), pace = byLevel(kids, pro, 0.62, 1, 1.4);
  let last: Kind | null = null;
  for (let at = 0.3; at < seconds - 3; at += every * (0.75 + rand() * 0.5)) {
    const roll = rand(); let kind: Kind = roll < 0.28 ? 'deer' : roll < 0.48 ? 'boar' : roll < 0.66 ? 'fox' : roll < 0.83 ? 'rabbit' : 'duck';
    if (kind === last) kind = kind === 'deer' ? 'fox' : 'deer';
    last = kind;
    const near = rand(), track = kids ? (near < 0.7 ? 0 : 1) : near < 0.4 ? 0 : near < 0.75 ? 1 : 2;
    out.push({ at, kind, track, way: rand() < 0.5 ? -1 : 1, speed: ANIMALS[kind].speed * pace * (0.85 + rand() * 0.3), stops: kind !== 'duck' && rand() < byLevel(kids, pro, 0.75, 0.5, 0.25) });
  }
  // One golden stag, in the second half.
  const late = out.filter((r) => r.at > seconds * 0.5 && r.at < seconds - 7), stag = late[Math.floor(rand() * late.length)];
  if (stag) { stag.kind = 'stag'; stag.track = 1; stag.stops = false; stag.speed = ANIMALS.stag.speed * pace; }
  return out;
}

/** Where an arrow is `t` seconds after it left, for an aim in torso lengths. Metres from the eye: right, up and away. `level` is the slope from the eye to the middle of the picture. */
export function flight(aim: { x: number; y: number }, gain: number, level: number, t: number, wind = 0) {
  const away = SPEED * t;
  return { x: aim.x * gain * away + blown(wind, away - EYE.z), y: (level + aim.y * gain) * away, away };
}
