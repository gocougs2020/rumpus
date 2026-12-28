import { byLevel } from '../level';
import { offLine, pinOf, surfaceAt, treeAt, type Hole, type Surface, type Tree, type Wind } from '../links/hole';

export interface ClubKind { name: string; /** How far it sends the ball through the air with a full swing. */ carry: number; /** How far it runs after that, as a share of the carry. */ run: number; /** How high it goes, as a share of the carry. */ high: number }
export const CLUBS: ClubKind[] = [
  { name: 'Wedge', carry: 18, run: 0.12, high: 0.34 }, { name: 'Sand wedge', carry: 34, run: 0.05, high: 0.36 }, { name: '9 iron', carry: 48, run: 0.05, high: 0.3 }, { name: '7 iron', carry: 62, run: 0.07, high: 0.25 },
  { name: '5 iron', carry: 76, run: 0.09, high: 0.21 }, { name: '3 wood', carry: 92, run: 0.11, high: 0.18 }, { name: 'Driver', carry: 110, run: 0.13, high: 0.16 },
];
/** A putter for each length of putt, so that none needs a swing too small to see or too big to be careful with. */
const PUTTS = [4, 7, 14, 28];
export const putter = (far: number): ClubKind => ({ name: 'Putter', carry: PUTTS.find((p) => far < p * 0.72) ?? PUTTS[3], run: 0, high: 0 });
/** What the ground takes off a shot played from it. */
export const LIE: Record<Surface, number> = { tee: 1, fairway: 1, green: 1, rough: 0.8, sand: 0.6, water: 1 };
/** How quickly each surface stops a rolling ball. */
const DRAG: Record<Surface, number> = { tee: 6, fairway: 6, green: 2.1, rough: 15, sand: 60, water: 60 };
export const cup = (kids: boolean, pro: boolean) => ({ radius: byLevel(kids, pro, 0.75, 0.48, 0.36), fastest: byLevel(kids, pro, 5.5, 3.7, 2.9) });
/** Close enough to count as in. */
export const GIVEN = 1;

export interface Plan { club: ClubKind; /** Which way, in radians: 0 is straight down the hole and more is to the right. */ aim: number; far: number; /** How much of a full swing it takes. */ power: number; putt: boolean }
/** What a caddie would say: where to aim, with which club, and how hard. */
export function advise(h: Hole, x: number, z: number): Plan {
  const pin = pinOf(h), on = surfaceAt(h, x, z), toPin = Math.hypot(pin[0] - x, pin[1] - z), lie = LIE[on];
  if (on === 'green') { const club = putter(toPin); return { club, aim: Math.atan2(pin[0] - x, z - pin[1]), far: toPin, power: Math.min(1, (toPin + 0.7) / club.carry), putt: true }; }
  // Round a bend, play to it until the pin is in reach.
  let to = pin; const most = CLUBS[CLUBS.length - 1].carry * 1.05 * lie;
  if (toPin > most || blocked(h, x, z, pin)) for (const p of h.path.slice(1, -1)) if (Math.hypot(p[0] - pin[0], p[1] - pin[1]) < toPin - 12 && Math.hypot(p[0] - x, p[1] - z) > 14) { to = p; break; }
  // Play for just short of the pin, which leaves a little putt. Going straight in takes some daring.
  const far = Math.min(most * 1.05, Math.hypot(to[0] - x, to[1] - z) - (to === pin && toPin > 12 ? 2.4 : 0)), club = CLUBS.find((c) => reach(c, 0.94, lie) >= far) ?? CLUBS[CLUBS.length - 1];
  return { club, aim: Math.atan2(to[0] - x, z - to[1]), far, power: Math.min(1, far / reach(club, 1, lie)), putt: false };
}
/** Whether the straight line to a place leaves the hole altogether. */
function blocked(h: Hole, x: number, z: number, to: [number, number]) { for (let k = 0.1; k < 0.95; k += 0.05) if (offLine(h, x + (to[0] - x) * k, z + (to[1] - z) * k) > h.width + 5) return true; return false; }
export const reach = (c: ClubKind, power: number, lie: number) => c.carry * power * lie * (1 + c.run);
/** How far the wind takes a ball that is in the air for this long a carry, for each point of it. */
export const push = (carry: number) => 0.55 * (carry / 60) ** 1.5;

export type Phase = 'still' | 'air' | 'falling' | 'rolling' | 'in' | 'wet';
/** A golf ball, from the club to wherever it stops. Nothing here draws anything. */
export class GolfBall {
  x = 0; z = 0; y = 0; phase: Phase = 'still'; vx = 0; vz = 0;
  /** Set for one frame, when something happened that can be heard or seen. */
  event: 'bounce' | 'tree' | 'sand' | 'wet' | 'in' | 'lip' | null = null;
  private from = { x: 0, z: 0 }; private to = { x: 0, z: 0 };
  private k = 0; private time = 1; private high = 0; private carry = 0; private run = 0; private hop = 0; private hopV = 0; private lipped = false; private sanded = false;

  constructor(private hole: Hole, private trees: readonly Tree[], private wind: Wind, private slope: [number, number], private hold: ReturnType<typeof cup>) {}

  hit(club: ClubKind, power: number, aim: number, lie: number) {
    this.lipped = this.sanded = false; this.y = this.hop = this.hopV = 0;
    if (!club.high) { const v = Math.sqrt(2 * DRAG.green * club.carry * power); this.vx = Math.sin(aim) * v; this.vz = -Math.cos(aim) * v; this.phase = 'rolling'; return; }
    this.carry = club.carry * power * lie; this.run = club.run; this.high = this.carry * club.high; this.time = 0.75 + Math.sqrt(this.high) * 0.42; this.k = 0; this.phase = 'air';
    this.from = { x: this.x, z: this.z };
    const blow = push(this.carry); this.to = { x: this.x + Math.sin(aim) * this.carry + this.wind.x * blow, z: this.z - Math.cos(aim) * this.carry + this.wind.z * blow };
  }
  get on() { return surfaceAt(this.hole, this.x, this.z); }

  step(dt: number) {
    this.event = null;
    for (let left = dt; left > 1e-6 && !['still', 'in', 'wet'].includes(this.phase); left -= 1 / 120) this.move(Math.min(left, 1 / 120));
  }
  private move(dt: number) {
    if (this.phase === 'air') {
      this.k = Math.min(1, this.k + dt / this.time);
      this.x = this.from.x + (this.to.x - this.from.x) * this.k; this.z = this.from.z + (this.to.z - this.from.z) * this.k; this.y = 4 * this.high * this.k * (1 - this.k);
      if (this.k > 0.06 && treeAt(this.trees, this.x, this.y, this.z)) { this.phase = 'falling'; this.hopV = 0; this.event = 'tree'; return; }
      if (this.k >= 1) this.land();
      return;
    }
    if (this.phase === 'falling') { this.hopV -= 26 * dt; this.y += this.hopV * dt; if (this.y <= 0) { this.y = 0; this.vx = this.vz = 0; this.carry = this.run = 0; this.land(); } return; }
    // Rolling, with a few small hops at first.
    if (this.hop > 0) { this.hopV -= 30 * dt; this.y += this.hopV * dt; if (this.y <= 0) { this.y = 0; this.hop--; this.hopV *= -0.45; if (this.hop > 0) this.event = 'bounce'; else this.hopV = 0; } }
    const on = this.on, v = Math.hypot(this.vx, this.vz);
    if (on === 'water' && this.y < 0.1) { this.phase = 'wet'; this.event = 'wet'; return; }
    if (on === 'sand' && v > 1 && this.y < 0.1 && !this.sanded) { this.sanded = true; this.event = 'sand'; }
    const [px, pz] = pinOf(this.hole), near = Math.hypot(this.x - px, this.z - pz);
    if (this.hole.green && near < this.hold.radius && this.y < 0.4) {
      if (v < this.hold.fastest) { this.phase = 'in'; this.x = px; this.z = pz; this.y = 0; this.vx = this.vz = 0; this.event = 'in'; return; }
      if (!this.lipped) { this.lipped = true; this.event = 'lip'; }
    }
    if (on === 'green') { this.vx += this.slope[0] * dt; this.vz += this.slope[1] * dt; }
    const slow = this.y > 0.1 ? 0 : DRAG[on] * dt, now = Math.hypot(this.vx, this.vz);
    if (now <= slow || now < 0.05) { if (this.y <= 0) { this.vx = this.vz = 0; this.phase = 'still'; } return; }
    this.vx *= (now - slow) / now; this.vz *= (now - slow) / now; this.x += this.vx * dt; this.z += this.vz * dt;
    if (this.y < 5 && treeAt(this.trees, this.x, this.y, this.z)) { this.vx *= -0.3; this.vz *= -0.3; this.x += this.vx * dt * 4; this.z += this.vz * dt * 4; this.event = 'tree'; }
  }
  private land() {
    const on = this.on; this.y = 0;
    if (on === 'water') { this.phase = 'wet'; this.event = 'wet'; return; }
    this.phase = 'rolling';
    if (on === 'sand') { this.vx = this.vz = 0; this.sanded = true; this.event = 'sand'; return; }
    // It runs as far as the club says on short grass, a little less on a green, and hardly at all in the rough.
    const dx = this.to.x - this.from.x, dz = this.to.z - this.from.z, d = Math.hypot(dx, dz) || 1, far = this.carry * this.run * (on === 'rough' ? 0.35 : 1), v = Math.sqrt(2 * DRAG[on] * far);
    this.vx = (dx / d) * v; this.vz = (dz / d) * v; if (this.carry > 6) { this.hop = 3; this.hopV = Math.min(7, 2 + this.high * 0.25); this.y = 0.01; }
    this.event = 'bounce';
  }
}
