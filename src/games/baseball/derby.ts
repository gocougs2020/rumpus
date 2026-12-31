import { byLevel } from '../level';
import { capped, ZONE, type Hit } from './hit';
import type { Kind } from './pitch';

/** A home run derby, as plain numbers with no graphics, so tests can swing too: as many over the wall as there is time for. */

/** How long a go lasts, and how much of it at the end is played with gold balls, in seconds. */
export const SECONDS = 90, GOLDEN = 30;
/** A gold ball is worth two. The longest hit of the day is worth a little, which settles a tie and nothing else. */
export const WORTH = { homer: 40, golden: 80, longest: 10 };

/** One person's go. */
export class Derby {
  left = SECONDS;
  homers = 0;
  /** The furthest home run so far, in feet. */
  longest = 0;
  get golden() { return this.left <= GOLDEN; }
  get over() { return this.left <= 0; }
  /** @returns what the clock has just come to, if it is worth saying. */
  tick(dt: number): 'golden' | 'time' | null {
    const was = this.left; this.left = Math.max(0, was - dt);
    return was > GOLDEN && this.golden ? 'golden' : was > 0 && this.over ? 'time' : null;
  }
  /** Counts a ball that was hit. @returns what it scores. */
  count(feet: number, homer: boolean, golden: boolean) {
    if (!homer) return 0;
    this.homers++; this.longest = Math.max(this.longest, feet); return golden ? WORTH.golden : WORTH.homer;
  }
}

/** A friendly pitch to hit: over the plate and a little high. In Pro it comes quicker, and not always straight. */
export function serve(rand: () => number, kids: boolean, pro: boolean): { x: number; y: number; time: number; curve: number; name: Kind; mph: number } {
  const wide = byLevel(kids, pro, 0.25, 0.4, 0.65), bends = pro && rand() < 0.3, time = byLevel(kids, pro, 1.35, 1.12, 0.92) + (rand() - 0.5) * byLevel(kids, pro, 0.04, 0.08, 0.14);
  return { x: (rand() * 2 - 1) * wide * ZONE.halfW, y: ZONE.y + 0.15 + (rand() * 2 - 1) * wide * ZONE.halfH, time, curve: bends ? (rand() < 0.5 ? -0.4 : 0.4) : 0, name: bends ? 'Slider' : 'Fastball', mph: Math.round(150 - time * 72) };
}

/** The best way up for a ball that is meant to go a long way, in degrees. */
const BEST = 30;
/** Everybody is swinging for the wall, so a ball is lifted towards the best way up and goes a little harder. It still has to be hit well, and still can't go past the longest. */
export function lofted(h: Hit, kids: boolean, pro: boolean): Hit {
  if (h.part === 'tip') return h;
  const launch = h.launch + (BEST - h.launch) * byLevel(kids, pro, 0.6, 0.45, 0.25);
  return { ...h, launch, pace: capped(h.pace * byLevel(kids, pro, 1.14, 1.1, 1.03), launch) };
}

/** Extra points for whoever hit the longest, by player, when there is more than one of them. */
export function longest(all: readonly Pick<Derby, 'longest'>[]) {
  const most = Math.max(...all.map((d) => d.longest)); return all.map((d) => (all.length > 1 && most > 0 && d.longest === most ? WORTH.longest : 0));
}
