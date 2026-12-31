/**
 * The lane and its ten pins, as plain numbers with no graphics, so tests can bowl too.
 * x is right and z is towards the player. The foul line is at 0 and the pins stand at -22.
 */
export const LANE = { half: 1.6, head: -22, back: -26.2, ball: 0.34, pin: 0.185, tall: 1.3 };
const ACROSS = 0.92, DEEP = 0.8;
export const SPOTS: readonly (readonly [number, number])[] = [0, 1, 2, 3].flatMap((row) => Array.from({ length: row + 1 }, (_, i) => [(i - row / 2) * ACROSS, LANE.head - row * DEEP] as const));

export interface Pin {
  x: number; z: number; vx: number; vz: number;
  /** Whether it is on the lane, and whether it has been knocked over. */
  on: boolean; down: boolean;
  /** How far it has tipped, 0 to 1, and which way. */
  tip: number; dx: number; dz: number;
}
export interface Ball { x: number; z: number; vx: number; vz: number; hook: number; speed: number; r: number; gutter: boolean }
export interface Roll {
  /** Where it crosses the foul line, and how far it drifts sideways for each unit forwards. */
  x: number; slope: number;
  /** Curve, -1 to 1. */
  hook: number;
  speed: number;
  bumpers?: boolean;
  /** Radius. A bigger ball is easier to hit with. */
  size?: number;
  /** Whether the pins knock each other over more easily than real ones. */
  lively?: boolean;
}

const STEP = 1 / 240, HEAVY = 4.3, BOUNCE = 0.72;
/**
 * How much of its push a falling pin passes on through its head, and how fast it has to be going to knock another over.
 * At full strength one good hit clears the rack from anywhere near the middle. At this one, the head pin alone leaves a
 * split, and only the pocket on either side of it can strike. A child's pins pass on more.
 */
const PASSED = 0.58, LIVELY = 0.9, SOFTEST = 1;

export class Rack {
  readonly pins: Pin[] = SPOTS.map(([x, z]) => ({ x, z, vx: 0, vz: 0, on: true, down: false, tip: 0, dx: 0, dz: -1 }));
  ball: Ball | null = null;
  private bumpers = false;
  private passed = PASSED;
  private left = 0;
  private quiet = 0;
  /** Pins hit since this was last read, for the sound. */
  knocks = 0;

  get standing() { return this.pins.filter((p) => p.on && !p.down).length; }
  /** True once the ball is through and everything has come to rest. */
  get settled() { return this.quiet > 0.35; }

  reset(jitter: () => number = () => 0) {
    this.pins.forEach((p, i) => Object.assign(p, { x: SPOTS[i][0] + jitter() * 0.012, z: SPOTS[i][1] + jitter() * 0.012, vx: 0, vz: 0, on: true, down: false, tip: 0 }));
    this.ball = null; this.quiet = 0;
  }
  /** Clears the fallen pins away and stands the others up where they belong. */
  sweep() {
    for (const [i, p] of this.pins.entries()) { if (p.down) p.on = false; else { p.x = SPOTS[i][0]; p.z = SPOTS[i][1]; p.vx = p.vz = 0; } }
    this.ball = null; this.quiet = 0;
  }
  roll(r: Roll) {
    this.bumpers = !!r.bumpers; this.passed = r.lively ? LIVELY : PASSED; this.quiet = 0; this.left = 0;
    this.ball = { x: r.x, z: 0, vx: r.slope * r.speed, vz: -r.speed, hook: r.hook, speed: r.speed, r: r.size ?? LANE.ball, gutter: false };
  }

  step(dt: number) {
    for (this.left += dt; this.left >= STEP; this.left -= STEP) this.tick();
  }

  private tick() {
    const b = this.ball;
    let moving = false;
    if (b && b.z > LANE.back - 1) {
      moving = true;
      // The curve bites late, as it does on a real lane: oil first, then grip.
      if (!b.gutter && b.z > LANE.head + 0.6) b.vx += b.hook * 4.4 * (b.z / LANE.head) * (b.speed / 16) * STEP;
      b.x += b.vx * STEP; b.z += b.vz * STEP;
      const edge = this.bumpers ? LANE.half - b.r : LANE.half;
      if (!b.gutter && Math.abs(b.x) > edge) {
        if (this.bumpers) { b.x = Math.sign(b.x) * edge; b.vx *= -0.75; b.hook *= 0.3; } else { b.gutter = true; b.vx = 0; }
      }
      if (b.gutter) b.x += (Math.sign(b.x) * (LANE.half + 0.36) - b.x) * 0.1;
      else for (const p of this.pins) if (p.on) this.ballHits(b, p);
    }
    for (const p of this.pins) {
      if (!p.on) continue;
      if (p.down) p.tip = Math.min(1, p.tip + STEP * 4.5);
      const speed = Math.hypot(p.vx, p.vz);
      if (speed < 0.05) { p.vx = p.vz = 0; continue; }
      moving = true;
      const slow = Math.max(0, 1 - (7 * STEP) / speed);
      p.vx *= slow; p.vz *= slow; p.x += p.vx * STEP; p.z += p.vz * STEP;
      // The padded walls beside the pins send some of them back across.
      const wall = LANE.half + 0.5;
      if (Math.abs(p.x) > wall) { p.x = Math.sign(p.x) * wall; p.vx *= -0.55; }
      if (p.z < LANE.back) { p.on = false; p.down = true; }
    }
    for (let i = 0; i < 10; i++) for (let j = i + 1; j < 10; j++) this.pinsMeet(this.pins[i], this.pins[j]);
    this.quiet = moving ? 0 : this.quiet + STEP;
  }

  private knock(p: Pin, nx: number, nz: number) {
    if (!p.down) { p.down = true; p.dx = nx; p.dz = nz; this.knocks++; }
  }

  private ballHits(b: Ball, p: Pin) {
    // A pin lying down is low and light: the ball rolls over it.
    if (p.tip > 0.7) return;
    const dx = p.x - b.x, dz = p.z - b.z, d = Math.hypot(dx, dz), reach = b.r + LANE.pin;
    if (d >= reach || d === 0) return;
    const nx = dx / d, nz = dz / d, closing = (b.vx - p.vx) * nx + (b.vz - p.vz) * nz;
    p.x = b.x + nx * reach; p.z = b.z + nz * reach;
    if (closing <= 0) return;
    const push = ((1 + BOUNCE) * closing) / (1 + 1 / HEAVY);
    p.vx += push * nx; p.vz += push * nz; b.vx -= (push / HEAVY) * nx; b.vz -= (push / HEAVY) * nz;
    this.knock(p, nx, nz);
  }

  private pinsMeet(a: Pin, b: Pin) {
    if (!a.on || !b.on || (a.down && b.down && a.tip > 0.5 && b.tip > 0.5)) return;
    // A falling pin reaches as far as its head, which is how one takes out its neighbours.
    for (const [p, q] of [[a, b], [b, a]] as const) {
      if (p.tip < 0.15) continue;
      const reach = LANE.tall * 0.85 * Math.sin((p.tip * Math.PI) / 2);
      this.touch(p, q, p.x + p.dx * reach, p.z + p.dz * reach, LANE.pin * 1.6, this.passed);
    }
    this.touch(a, b, a.x, a.z, LANE.pin * 2);
  }

  private touch(p: Pin, q: Pin, x: number, z: number, reach: number, passed = 1) {
    const dx = q.x - x, dz = q.z - z, d = Math.hypot(dx, dz);
    if (d >= reach || d === 0) return;
    const nx = dx / d, nz = dz / d, closing = (p.vx - q.vx) * nx + (p.vz - q.vz) * nz;
    if (closing <= SOFTEST) return;
    const push = ((1 + BOUNCE) * closing * passed) / 2;
    p.vx -= push * nx; p.vz -= push * nz; q.vx += push * nx; q.vz += push * nz;
    this.knock(q, nx, nz); this.knock(p, -nx, -nz);
  }
}

/** Bowls one ball to the end and says how many pins fell. */
export function bowl(rack: Rack, r: Roll) {
  const before = rack.standing;
  rack.roll(r);
  for (let t = 0; t < 8 && !rack.settled; t += 1 / 60) rack.step(1 / 60);
  return before - rack.standing;
}
