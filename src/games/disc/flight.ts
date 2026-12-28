import { byLevel } from '../level';
import { offLine, pinOf, surfaceAt, treeAt, type Hole, type Surface, type Tree, type Wind } from '../links/hole';

export interface DiscKind { name: string; /** How far anyone's usual throw sends it. */ far: number; /** How far aside it ends up, as a share of how far it goes. */ fade: number; /** How high it rises above the hand. */ high: number; /** How far it slides once it lands, as a share of how far it went. */ slide: number }
export const DISCS: DiscKind[] = [{ name: 'Putter', far: 26, fade: 0.04, high: 1.4, slide: 0.03 }, { name: 'Midrange', far: 44, fade: 0.13, high: 2.6, slide: 0.05 }, { name: 'Driver', far: 66, fade: 0.2, high: 3.2, slide: 0.07 }];
/** The chains, up from the ground. */
export const CHAINS: [number, number] = [0.9, 3.3];
/** Close enough to drop it in, and close enough to be a putt. */
export const GIVEN = 1.8, CIRCLE = 13;
/** Where a disc leaves the hand. */
const HAND = 2;
/** How far a putt would go if the basket weren't there, so that a soft one still reaches it. */
const PAST = 1.35;
export const basket = (kids: boolean, pro: boolean) => byLevel(kids, pro, 1.5, 1.1, 0.8);

export interface Plan { disc: DiscKind; aim: number; /** How far the usual throw goes. */ far: number; putt: boolean }
/** How far aside a throw ends up at the end, to the right if more than nothing. `curl` is 1 for a throw that bends right and -1 for one that bends left. */
export const aside = (d: DiscKind, far: number, curl: number) => curl * d.fade * far;

/** What to throw from here, and which way. The throw is for a usual one, so nobody has to judge how hard. */
export function advise(h: Hole, x: number, z: number, curl: number): Plan {
  const pin = pinOf(h), toPin = Math.hypot(pin[0] - x, pin[1] - z);
  if (toPin <= CIRCLE) return { disc: { ...DISCS[0], fade: 0, high: 0.9 }, aim: Math.atan2(pin[0] - x, z - pin[1]), far: toPin * PAST, putt: true };
  const most = DISCS[2].far; let to = pin;
  if (toPin > most || bends(h, x, z, pin)) for (const p of h.path.slice(1, -1)) if (Math.hypot(p[0] - pin[0], p[1] - pin[1]) < toPin - 8 && Math.hypot(p[0] - x, p[1] - z) > 9) { to = p; break; }
  const long = Math.hypot(to[0] - x, to[1] - z), disc = DISCS.find((d) => d.far * 1.02 >= long) ?? DISCS[2], run = 1 + disc.slide;
  // To end up there, aim off by as much as it will bend.
  const far = Math.min(disc.far, long) / Math.hypot(1, disc.fade) / run;
  return { disc, aim: Math.atan2(to[0] - x, z - to[1]) - Math.atan(disc.fade * curl), far, putt: false };
}
function bends(h: Hole, x: number, z: number, to: [number, number]) { for (let k = 0.1; k < 0.95; k += 0.05) if (offLine(h, x + (to[0] - x) * k, z + (to[1] - z) * k) > h.width + 3) return true; return false; }

/** Where a throw is, `k` of the way through its flight: along the aim, off to the right of it, and up. It bends most at the end, as a disc slows down. */
export const path = (d: DiscKind, far: number, curl: number, k: number) => ({ along: far * k, right: aside(d, far, curl) * k ** 2.4, up: HAND * (1 - k ** 3) + d.high * (0.5 + far / 60) * 4 * k * (1 - k) });

export type Phase = 'still' | 'air' | 'falling' | 'sliding' | 'in' | 'wet';
/** A disc, from the hand to wherever it stops. Nothing here draws anything. */
export class Disc {
  x = 0; z = 0; y = 0; phase: Phase = 'still';
  /** Which way it leans, from -1 to 1. */
  lean = 0;
  /** Set for one frame, when something happened that can be heard or seen. */
  event: 'tree' | 'land' | 'in' | 'rim' | null = null;
  private from = { x: 0, z: 0 }; private k = 0; private time = 1; private d = DISCS[0]; private far = 0; private curl = 1; private aim = 0; private v = 0; private vx = 0; private vz = 0; private hit = false; private fall = 0; private hard = 1;

  constructor(private hole: Hole, private trees: readonly Tree[], private wind: Wind, private catches: number) {}
  get on(): Surface { return surfaceAt(this.hole, this.x, this.z); }

  /** @param hard how hard it was thrown, where 1 is as planned. */
  throw(d: DiscKind, far: number, aim: number, curl: number, hard = 1) {
    this.d = d; this.far = far * hard; this.aim = aim; this.curl = curl; this.hard = hard; this.from = { x: this.x, z: this.z }; this.k = 0; this.time = 0.55 + this.far / 30; this.phase = 'air'; this.hit = false; this.fall = 0; this.v = this.far / this.time;
  }
  step(dt: number) {
    this.event = null;
    for (let left = dt; left > 1e-6 && ['air', 'falling', 'sliding'].includes(this.phase); left -= 1 / 120) this.move(Math.min(left, 1 / 120));
  }
  private move(dt: number) {
    const { x, z } = this;
    if (this.phase === 'air') {
      this.k = Math.min(1, this.k + dt / this.time);
      const p = path(this.d, this.far, this.curl, this.k), s = Math.sin(this.aim), c = Math.cos(this.aim), blow = 0.42 * (this.far / 45) ** 1.5 * this.k ** 2;
      this.x = this.from.x + s * p.along + c * p.right + this.wind.x * blow; this.z = this.from.z - c * p.along + s * p.right + this.wind.z * blow; this.y = p.up; this.lean = this.curl * this.k ** 2 * Math.min(1, this.d.fade * 5);
      this.vx = (this.x - x) / dt; this.vz = (this.z - z) / dt;
      if (this.caught(x, z)) return;
      if (this.k > 0.05 && treeAt(this.trees, this.x, this.y, this.z, true)) { this.phase = 'falling'; this.x = x; this.z = z; this.event = 'tree'; return; }
      if (this.k >= 1) this.land(this.d.slide);
    } else if (this.phase === 'falling') { this.fall += 22 * dt; this.y -= this.fall * dt; if (this.y <= 0) { this.vx = this.vz = 0; this.land(0); } }
    else {
      const v = Math.hypot(this.vx, this.vz), slow = this.v * dt;
      if (this.on === 'water') { this.phase = 'wet'; return; }
      if (v <= slow || v < 0.1) { this.phase = 'still'; this.lean = 0; return; }
      this.vx *= (v - slow) / v; this.vz *= (v - slow) / v; this.x += this.vx * dt; this.z += this.vz * dt; this.lean *= 0.96;
    }
  }
  /** Whether it went into the chains on the way from there to here. */
  private caught(x: number, z: number) {
    const [px, pz] = pinOf(this.hole), dx = this.x - x, dz = this.z - z, k = Math.min(1, Math.max(0, ((px - x) * dx + (pz - z) * dz) / (dx * dx + dz * dz || 1)));
    if (this.hit || this.y < CHAINS[0] || this.y > CHAINS[1] || Math.hypot(x + dx * k - px, z + dz * k - pz) > this.catches) return false;
    this.hit = true;
    // Far too hard, and it bounces off the chains and drops.
    if (this.hard > 1.45) { this.event = 'rim'; this.phase = 'falling'; return true; }
    this.x = px; this.z = pz; this.y = 1.3; this.phase = 'in'; this.event = 'in'; return true;
  }
  private land(slide: number) {
    this.y = 0;
    if (this.on === 'water') { this.phase = 'wet'; return; }
    this.event = 'land';
    const v = Math.hypot(this.vx, this.vz), far = this.far * slide * (this.on === 'rough' ? 0.4 : 1); if (v < 0.1 || !far) { this.phase = 'still'; this.lean = 0; return; }
    // Fast enough to slide just that far.
    this.v = 14; const go = Math.sqrt(2 * this.v * far); this.vx *= go / v; this.vz *= go / v; this.phase = 'sliding';
  }
}
