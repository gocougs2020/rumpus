import { byLevel } from '../level';
import { FENCE, GRAVITY, OFF, wallAt, type Hit } from './hit';

/**
 * A ball in play, as plain numbers with no graphics, so tests can play too: where the ball goes, who runs where, who
 * fields it, and who is out. x is to the right of the batter's view and z is out into the field.
 */
export interface Spot { x: number; z: number }
/** Home, first, second and third. Running is counted round them, so 1 is first and 4 is home again. */
export const BASES: readonly Spot[] = [{ x: 0, z: 0 }, { x: 19, z: 19 }, { x: 0, z: 38 }, { x: -19, z: 19 }];
export const NAMES = ['home', 'first', 'second', 'third', 'home'];
/** Where a runner is, `s` bases from home. */
export function along(s: number): Spot { const i = Math.min(3, Math.floor(s)), k = s - i, a = BASES[i], b = BASES[(i + 1) % 4]; return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k }; }

/** Everybody in the field, in this order, and where they stand. */
export const FIELD = ['first base', 'second base', 'shortstop', 'third base', 'left field', 'center field', 'right field', 'pitcher', 'catcher'] as const;
export const POSTS: readonly Spot[] = [[16, 23], [8, 30], [-8, 30], [-16, 23], [-25, 45], [0, 53], [25, 45], [0, 16], [0, -1.6]].map(([x, z]) => ({ x, z }));
const PITCHER = 7, CATCHER = 8;
/** Who goes to each base for a throw, the first of them who isn't after the ball. */
const COVERS: readonly (readonly number[])[] = [[CATCHER, PITCHER], [0, PITCHER], [1, 2], [3, 2]];

const gap = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);
const STEP = 1 / 60;

/** The ball at one moment: `y` is how high, and `hops` how often it has been down. */
export interface Moment extends Spot { y: number; hops: number }
/** Where a ball goes if nobody touches it, a moment at a time. */
export class Track {
  readonly at: Moment[] = [];
  /** When it first comes down, and when it goes over the wall. Infinity is never. */
  readonly lands: number = Infinity;
  readonly gone: number = Infinity;
  constructor(from: { x: number; y: number; z: number; vx: number; vy: number; vz: number }, seconds = 12) {
    let { x, y, z, vx, vy, vz } = from, hops = 0;
    for (let t = 0; t < seconds; t += STEP) {
      this.at.push({ x, y, z, hops });
      if (this.gone < Infinity) { vy -= GRAVITY * STEP; x += vx * STEP; y = Math.max(0.2, y + vy * STEP); z += vz * STEP; continue; }
      vy -= GRAVITY * STEP; x += vx * STEP; y += vy * STEP; z += vz * STEP;
      if (y <= 0.24 && vy < 0) {
        if (!hops) this.lands = t + STEP;
        y = 0.24;
        // A hop takes some of the speed out of it, and then it rolls until the grass stops it.
        if (vy < -1.6) { hops++; vy *= -0.42; vx *= 0.8; vz *= 0.8; } else { hops = Math.max(1, hops); vy = 0; const v = Math.hypot(vx, vz), k = v > 0.05 ? Math.max(0, 1 - (6.5 * STEP) / v) : 0; vx *= k; vz *= k; }
      }
      const r = Math.hypot(x, z);
      const wall = r >= FENCE && z > 0 ? wallAt((Math.atan2(x, z) * 180) / Math.PI) : Infinity;
      if (r >= wall) {
        if (y > 3.5 && !hops) { this.gone = t; continue; }
        // Off the wall and back into the field.
        const nx = x / r, nz = z / r, out = vx * nx + vz * nz; x = nx * wall; z = nz * wall; if (out > 0) { vx -= 1.45 * out * nx; vz -= 1.45 * out * nz; vx *= 0.7; vz *= 0.7; }
      }
    }
  }
  static of(h: Hit, x = 0) { const up = (h.launch * Math.PI) / 180, side = (h.spray * Math.PI) / 180, flat = h.pace * Math.cos(up); return new Track({ x, y: OFF, z: 0.3, vx: Math.sin(side) * flat, vy: h.pace * Math.sin(up), vz: Math.cos(side) * flat }); }
  when(t: number): Moment { return this.at[Math.min(this.at.length - 1, Math.max(0, Math.round(t / STEP)))]; }
  speed(t: number) { const a = this.when(t), b = this.when(t + 0.1); return gap(a, b) / 0.1; }
}

export interface Runner { id: number; /** Where they began, from 0 at the plate to 3. */ start: number; /** How far round they are, and the base they are heading for. */ s: number; to: number; out: boolean; home: boolean; /** Seconds before they set off. */ wait: number }
export interface Fielder extends Spot { /** Where they are heading. */ to: Spot; /** Seconds before they move. */ wait: number; moving: boolean }

/** Something that happened, for the game to show and tell. */
export type Call =
  | { kind: 'fielded'; by: number } | { kind: 'caught'; by: number } | { kind: 'missed'; by: number; fly: boolean } | { kind: 'foul' } | { kind: 'homer'; runs: number }
  | { kind: 'thrown'; to: number; own: boolean } | { kind: 'took'; base: number; by: number } | { kind: 'out'; base: number; runner: number; force: boolean } | { kind: 'safe'; base: number; runner: number } | { kind: 'run'; runner: number };

export interface Rules {
  kids: boolean; pro: boolean; rand: () => number;
  /** A person is fielding. They choose where to throw, and it is up to them to get to the ball. */
  person: boolean;
  /** The batting side is a person's, so the runners go for a little less and the fielders are kinder to a child. */
  batting: boolean;
  /** A home run derby: nobody runs and nobody fields, so all there is to see is where the ball comes down. */
  derby?: boolean;
}

/** How soon a computer lets go after it has the ball, and how much longer the runners think a person needs. */
const TRANSFER = 0.45, PIVOT = 0.2, PERSON = 0.6;
/** An outfielder has to come up throwing, from a long way out. */
const DEEP = 0.45;
/** How far a fielder can stretch for a ball, and how high. */
const GRAB = 0.9, HIGH = 2.9;
/** Closer to the base than this when the ball gets there is safe, in bases. */
const THERE = 0.012;

export class Play {
  readonly runners: Runner[];
  readonly fielders: Fielder[];
  track: Track;
  t = 0;
  /** When the ball now on its way began, on the play's clock. */
  private since = 0;
  /** Who is going for the ball, when and where they get to it, and whether that is before it lands. */
  chaser = 0; meets = Infinity; spot: Spot = { x: 0, z: 0 }; fly = false;
  /** Who has the ball, or nobody. */
  holder: number | null = null;
  ball: Moment;
  /** A throw on its way. */
  private thrown: { from: Spot; high: number; base: number; to: number; /** They ran there with it. */ own: boolean; t: number; time: number } | null = null;
  private held = 0;
  private quiet = 0;
  /** Whoever has it took it from a throw, already on their feet and facing the right way. */
  private turned = false;
  private slow: Record<number, number> = {};
  private erred = false;
  private batterOut = false;
  outs = 0; runs = 0;
  readonly foul: boolean; readonly homer: boolean;
  done = false;
  /** How hard the hit was to field: 1 is a ball that needs a good one. The game says whether a person had it. */
  ready = false;
  private readonly feet: number; private readonly legs: number; private readonly arm: number; private readonly start: number;

  /** @param on whether first, second and third have somebody on them. @param before how many are out already. */
  constructor(readonly hit: Hit, on: readonly boolean[], private before: number, private rules: Rules, x = 0) {
    const { kids, pro, batting, person } = rules;
    this.feet = person ? 6.6 : byLevel(kids, pro, 4.8, 6, 6.8); this.arm = person ? 34 : byLevel(kids, pro, 24, 33, 36); this.start = person ? 0.35 : byLevel(kids, pro, 0.6, 0.42, 0.34);
    // Seconds from one base to the next.
    this.legs = 1 / (person && !batting ? byLevel(kids, pro, 3.3, 2.8, 2.55) : byLevel(kids, pro, 2.3, 2.62, 2.6));
    this.track = Track.of(hit, x); this.ball = this.track.when(0);
    this.foul = Math.abs(hit.spray) > 45; this.homer = !this.foul && this.track.gone < Infinity;
    this.fielders = POSTS.map((p) => ({ ...p, to: { ...p }, wait: this.start, moving: false }));
    this.runners = [{ id: 0, start: 0, s: 0, to: 1, out: false, home: false, wait: 0.72 }];
    on.forEach((yes, i) => { if (yes) this.runners.push({ id: i + 1, start: i + 1, s: i + 1, to: i + 1, out: false, home: false, wait: 0.05 }); });
    if (rules.derby) { this.runners[0].wait = Infinity; return; }
    if (this.foul) return;
    if (this.homer) { for (const r of this.runners) r.to = 4; return; }
    this.chase(); this.send(false);
  }

  /** Runners still going, furthest round first. */
  private get live() { return this.runners.filter((r) => !r.out && !r.home).sort((a, b) => b.s - a.s); }
  /** They have to make way for whoever is behind them, and touching the next base is enough to put them out. */
  forced(r: Runner) {
    if (r.s >= r.start + 1) return false;
    if (r.start === 0) return true;
    if (this.batterOut) return false;
    for (let b = r.start - 1; b >= 0; b--) { const q = this.runners.find((k) => k.start === b); if (!q || q.out) return false; }
    return true;
  }
  /** Which bases have somebody on them, once it is over. */
  get bases(): boolean[] { return [1, 2, 3].map((b) => this.runners.some((r) => !r.out && !r.home && Math.round(r.s) === b)); }
  /** How far the batter got: 0 is out. */
  get reached() { const b = this.runners[0]; return b.out ? 0 : b.home ? 4 : Math.round(b.s); }
  /** Nobody else was put out to let them, and no one dropped it, so it goes down as a hit. */
  get clean() { return this.reached > 0 && !this.erred && this.outs === 0; }

  /** Finds who can get to the ball soonest, and sends the others where they are needed. */
  private chase(not = -1) {
    const from = this.t - this.since; let best = { by: 0, at: Infinity };
    this.fielders.forEach((f, i) => {
      if (i === not) return;
      const slow = this.slow[i] ?? 0;
      for (let t = from; t < 11.5; t += STEP * 2) {
        const b = this.track.when(t), need = Math.max(0, gap(f, b) - GRAB) / this.feet + Math.max(slow, f.wait);
        if (b.y < HIGH && b.z > -3 && t - from >= need) { if (t < best.at) best = { by: i, at: t }; break; }
      }
    });
    if (best.at === Infinity) best = { by: this.nearest(this.track.when(11)), at: 11 };
    const b = this.track.when(best.at);
    this.chaser = best.by; this.meets = this.since + best.at; this.spot = { x: b.x, z: b.z }; this.fly = b.hops === 0;
    this.fielders.forEach((f, i) => { f.to = i === best.by ? this.spot : { x: f.x + (this.spot.x - f.x) * 0.12, z: f.z + (this.spot.z - f.z) * 0.12 }; });
    for (const base of [0, 1, 2, 3]) { const f = this.fielders[this.cover(base)]; f.to = BASES[base]; if (f.wait > 0.15) f.wait = 0.15; }
  }
  private nearest(b: Spot) { return this.fielders.reduce((n, f, i) => (gap(f, b) < gap(this.fielders[n], b) ? i : n), 0); }
  /** Who takes a throw to a base: the nearest of those whose job it is. */
  cover(base: number) { const b = BASES[base % 4], free = COVERS[base % 4].filter((i) => i !== this.chaser && i !== this.holder); return free.length ? free.reduce((a, i) => (gap(this.fielders[i], b) < gap(this.fielders[a], b) ? i : a)) : this.chaser; }

  /** How long a throw from here to a base takes. A very long one has to bounce on its way. */
  private throwTime(from: Spot, base: number, speed = this.arm) { const far = gap(from, BASES[base % 4]); return 0.12 + far / speed + Math.max(0, far - 34) * 0.035; }
  /** How long until whoever has the ball could have it at a base, and whether it is quicker to run there with it than to throw. */
  private timeTo(base: number, speed = 1) {
    const f = this.fielders[this.holder!], b = BASES[base % 4], c = this.fielders[this.cover(base)];
    // It can't be caught there before there is somebody to catch it.
    const own = gap(f, b) / (this.feet * 1.2), far = this.rules.person && !this.turned && this.holder! >= 4 && this.holder! <= 6 ? DEEP : 0, time = far + Math.max(this.throwTime(f, base, this.arm * speed), gap(c, b) / (this.feet * 1.15) + 0.05);
    return own < time ? { time: own, own: true } : { time, own: false };
  }
  /** About when the ball could be at a base, in seconds from now, as a runner sees it. */
  private defended(base: number) {
    const slow = TRANSFER + (this.rules.person ? PERSON : this.chaser >= 4 && this.chaser <= 6 ? DEEP : 0);
    if (this.thrown) return Math.max(0, this.thrown.time - this.thrown.t) + (this.thrown.base === base % 4 ? 0 : slow + this.throwTime(BASES[this.thrown.base], base));
    if (this.holder !== null) return Math.max(0.1, slow - this.held) + this.timeTo(base).time;
    return Math.max(0, this.meets - this.t) + slow + this.throwTime(this.spot, base);
  }
  /** Tells everybody on base whether to go. @param loose the ball has got away from somebody. */
  private send(loose: boolean) {
    const caught = this.fly && !loose && this.before < 2, through = loose || this.chaser >= 4 && this.chaser <= 6;
    for (const r of this.live) {
      if (r.to > r.s || r.start === 0) continue;
      if (caught) continue;
      if (this.forced(r) || this.before === 2 || (through && !this.fly) || (r.start === 2 && this.spot.x > 4)) this.on(r, true);
      else if (this.fly && through) this.on(r, true);
    }
  }
  /** Sends a runner on a base, if there is room there and it isn't foolish. @returns whether they went. */
  private on(r: Runner, sure = false): boolean {
    const next = Math.round(r.s) + 1; if (next > 4) return false;
    if (this.runners.some((q) => q !== r && !q.out && !q.home && next < 4 && q.start > r.start && q.to === next && q.s <= next)) return false;
    if (!sure) {
      const { kids, pro, batting } = this.rules, margin = batting ? byLevel(kids, pro, 0.5, 0.25, 0.2) : byLevel(kids, pro, 0.7, 0.25, 0.1);
      if (this.defended(next) < (next - r.s) / this.legs + margin) return false;
    }
    r.to = next; return true;
  }

  /** The base a throw is on its way to, and who is waiting for it. */
  get throwing(): { base: number; to: number } | null { return this.thrown && { base: this.thrown.base, to: this.thrown.to }; }
  /** When the ball that is loose now came off the bat, or off the glove that dropped it. */
  get began() { return this.since; }
  /** The bases that somebody is running to. */
  get open(): number[] { return [...new Set(this.live.filter((r) => Math.abs(r.s - r.to) > THERE).map((r) => r.to % 4))]; }
  /** Once it is over, a home run keeps going and the runners trot home, for show. */
  coast(dt: number) {
    if (!this.homer && !this.foul && !this.rules.derby) return;
    this.t += dt; this.ball = this.track.when(this.t);
    if (this.homer && !this.rules.derby) for (const r of this.runners) r.s = Math.min(4, r.s + this.legs * 1.15 * dt);
  }

  /** The bases where somebody could still be put out, and how much sooner the ball could be there than they could, in seconds. */
  chances(): { base: number; runner: Runner; spare: number; force: boolean }[] {
    if (this.holder === null) return [];
    return this.live.filter((r) => Math.abs(r.s - r.to) > THERE).map((r) => { const force = this.forced(r); return { base: r.to % 4, runner: r, force, spare: Math.abs(r.to - r.s) / this.legs + Math.max(0, r.wait) - this.timeTo(r.to).time - (force ? 0 : 0.15) }; });
  }
  /** Where the ball should be thrown: for an out if there is one to get, and best of all one that leaves time for another. */
  best(late = 0): number | null {
    const left = 3 - this.before - this.outs, list = this.chances().filter((c) => c.spare > late + 0.04);
    if (!list.length) return null;
    // With one to get, take the surest. Otherwise the one who is furthest round, as long as it isn't close.
    if (left === 1) return list.reduce((a, b) => (b.spare > a.spare ? b : a)).base;
    const good = list.filter((c) => c.spare > late + 0.3), from = good.length ? good : list;
    return from.reduce((a, b) => ((b.base || 4) > (a.base || 4) ? b : a)).base;
  }
  /** Where the furthest runner still going is heading, to stop them there. */
  ahead(): number { const [lead] = this.live; return lead ? Math.min(4, Math.ceil(lead.s + 0.01)) % 4 : 2; }

  /** Whoever has the ball throws it to a base. @param speed how hard, 1 being ordinary. @param gone how long ago it left, if that was noticed late. */
  throwTo(base: number, speed = 1, gone = 0) {
    if (this.holder === null || this.thrown || this.done) return;
    const f = this.fielders[this.holder], { time, own } = this.timeTo(base, speed), to = own ? this.holder : this.cover(base), c = this.fielders[to];
    c.to = BASES[base]; c.wait = 0;
    this.thrown = { from: { x: f.x, z: f.z }, high: 2, base, to, own, t: Math.min(gone, time * 0.6), time }; this.holder = null; this.calls.push({ kind: 'thrown', to: base, own });
  }

  private calls: Call[] = [];
  /** Plays on for a moment, and says what happened in it. */
  step(dt: number): Call[] {
    this.calls = [];
    for (let left = dt; left > 1e-6 && !this.done; left -= STEP) this.tick(Math.min(STEP, left));
    return this.calls;
  }

  private tick(dt: number) {
    this.t += dt;
    if (this.foul) { this.ball = this.track.when(this.t); if (this.t > Math.min(1.5, this.track.lands + 0.1)) { this.calls.push({ kind: 'foul' }); this.done = true; } return; }
    if (this.homer) { this.trot(dt); return; }
    if (this.rules.derby) { this.ball = this.track.when(this.t); this.done = this.t > Math.min(4, this.track.lands + 0.3); return; }
    this.move(dt);
    if (this.holder !== null) this.hold(dt); else if (this.thrown) this.pass(dt, this.thrown); else this.loose();
    if (this.done) return;
    this.run(dt);
    const going = this.live.some((r) => Math.abs(r.s - r.to) > 1e-6);
    this.quiet = !going && this.holder !== null ? this.quiet + dt : 0;
    if (this.quiet > 0.3 || this.t > 24) this.settle();
  }
  /** Over the wall: everybody comes home. */
  private trot(dt: number) {
    this.ball = this.track.when(this.t);
    for (const r of this.runners) if (!r.home && (r.wait -= dt) <= 0) { r.s = Math.min(4, r.s + this.legs * 1.15 * dt); }
    if (this.t < this.track.gone + 0.25) return;
    this.runs = this.runners.length; for (const r of this.runners) r.home = true;
    this.calls.push({ kind: 'homer', runs: this.runs }); this.done = true;
  }
  private settle() { for (const r of this.live) { r.s = r.to = Math.min(4, Math.max(r.start === 0 ? 1 : 0, Math.round(r.s))); if (r.s === 4) this.score(r); } this.done = true; }

  private move(dt: number) {
    this.fielders.forEach((f, i) => {
      f.moving = false; if ((f.wait -= dt) > 0) return;
      const slow = this.slow[i] ?? 0; if (slow > 0) { this.slow[i] = slow - dt; return; }
      const far = gap(f, f.to), go = Math.min(far, this.feet * dt * (i === this.chaser ? 1.06 : 1)); if (far < 0.05 || i === this.holder) return;
      f.moving = true; f.x += ((f.to.x - f.x) / far) * go; f.z += ((f.to.z - f.z) / far) * go;
    });
  }

  /** Nobody has it yet. */
  private loose() {
    this.ball = this.track.when(this.t - this.since);
    if (this.t < this.meets) return;
    const f = this.fielders[this.chaser], { person, kids, pro, rand } = this.rules, hard = this.hard;
    if (person && hard) {
      // A camera is a moment behind, so a glove that gets there only just too late still has it.
      if (!this.ready && this.t < this.meets + 0.16) { this.ball = this.track.when(this.meets - this.since); return; }
      if (!this.ready) { this.miss(this.fly); return; }
    } else if (hard && !person && rand() < byLevel(kids, pro, 0.22, 0.035, 0.015) + (gap(f, this.spot) > 0.8 ? 0.05 : 0)) { this.miss(this.fly); return; }
    f.x = this.spot.x; f.z = this.spot.z; this.holder = this.chaser; this.held = 0; this.turned = false; this.ball = { ...this.spot, y: 1.4, hops: 1 };
    if (!this.fly) { this.calls.push({ kind: 'fielded', by: this.chaser }); return; }
    this.calls.push({ kind: 'caught', by: this.chaser }); this.batterOut = true; this.putOut(this.runners[0], 1, true, false);
    if (this.done) return;
    // Anybody who had set off goes back, and anybody still on a base can leave it now.
    for (const r of this.live) { if (r.s > r.start || r.to > r.start) { r.to = r.start; } else this.on(r); }
  }
  /** It isn't simply lying there: it has to be caught, or stopped as it goes by. */
  get hard() { return this.holder === null && !this.thrown && (this.fly || this.track.speed(this.meets - this.since) > 8); }
  private miss(fly: boolean) {
    const at = this.t - this.since, b = this.track.when(at), n = this.track.when(at + 0.05), v = { x: (n.x - b.x) / 0.05, z: (n.z - b.z) / 0.05 }, by = this.chaser;
    this.erred = true; this.calls.push({ kind: 'missed', by, fly });
    // One that is dropped stops by their feet. One that gets by keeps going, a little slower.
    const keep = fly ? 0.12 : 0.72, away = fly ? (this.rules.rand() - 0.5) * 5 : 0;
    this.track = new Track({ x: b.x, y: fly ? 1.4 : 0.6, z: b.z, vx: v.x * keep + away, vy: fly ? 2 : 1, vz: v.z * keep }); this.since = this.t;
    this.slow[by] = fly ? 0.5 : 0.8; this.chase(fly ? -1 : by); this.ready = false; this.send(true);
  }

  private hold(dt: number) {
    this.held += dt; const f = this.fielders[this.holder!]; this.ball = { x: f.x, z: f.z, y: 1.8, hops: 1 };
    const slow = this.turned ? PIVOT : TRANSFER + (this.chaser >= 4 && this.chaser <= 6 ? DEEP : 0); if (this.rules.person || this.held < slow) return;
    const to = this.best(); if (to !== null) { this.throwTo(to); return; }
    // Nobody to get, so it goes in ahead of the runner, once.
    if (this.live.some((r) => r.to > r.s) && this.held < slow + 0.05 && gap(f, BASES[this.ahead()]) > 6) this.throwTo(this.ahead());
  }
  private pass(dt: number, w: NonNullable<Play['thrown']>) {
    w.t += dt; const k = Math.min(1, w.t / w.time), b = BASES[w.base];
    this.ball = { x: w.from.x + (b.x - w.from.x) * k, z: w.from.z + (b.z - w.from.z) * k, y: w.high + (w.own ? 0 : Math.sin(k * Math.PI) * Math.min(4.5, gap(w.from, b) * 0.09)), hops: 1 };
    if (w.own) { const f = this.fielders[w.to]; f.x = this.ball.x; f.z = this.ball.z; f.moving = true; }
    if (k < 1) return;
    const f = this.fielders[w.to]; f.x = b.x; f.z = b.z; this.holder = w.to; this.chaser = w.to; this.held = 0; this.turned = true; this.thrown = null; this.calls.push({ kind: 'took', base: w.base, by: w.to });
    for (const r of this.live) {
      if (r.to % 4 !== w.base || Math.abs(r.s - r.to) <= THERE) continue;
      const force = this.forced(r) && r.to > r.s;
      // With nobody behind them they can turn round, unless they are nearly there already.
      if (!force && Math.abs(r.to - r.s) > 0.45) { r.to = r.to > r.s ? Math.floor(r.s) : Math.ceil(r.s); if (r.start === 0 && r.to === 0) r.to = 1; else continue; }
      this.putOut(r, w.base, force, true); if (this.done) return;
    }
  }
  private putOut(r: Runner, base: number, force: boolean, tell: boolean) {
    r.out = true; this.outs++; if (r.start === 0) this.batterOut = true;
    if (tell) this.calls.push({ kind: 'out', base, runner: r.id, force });
    if (this.before + this.outs < 3) return;
    // No run counts when the last out is a catch or a force.
    if (force) this.runs = 0;
    this.done = true;
  }

  private run(dt: number) {
    for (const r of this.live) {
      if ((r.wait -= dt) > 0) continue;
      const v = this.legs * dt * this.hurry(r);
      if (r.to < r.s) { r.s = Math.max(r.to, r.s - v); continue; }
      if (r.to > r.s) {
        r.s = Math.min(r.to, r.s + v);
        if (r.s === r.to) { this.reach(r); continue; }
        // Caught in between with the ball on its way there: turn back while there is time.
        const into = r.s - Math.floor(r.s); if (!this.forced(r) && r.s > 1 && into < 0.4 && this.holder !== null && this.defended(r.to) + 0.1 < (r.to - r.s) / this.legs) r.to = Math.floor(r.s);
      }
    }
  }
  /** Set by the game for a batter who runs on the spot: a little quicker than otherwise. */
  boost = 0;
  private hurry(r: Runner) { return r.start === 0 ? 1 + this.boost * 0.12 : 1; }
  private reach(r: Runner) {
    if (r.s >= 4) { this.score(r); return; }
    if (!this.on(r)) this.calls.push({ kind: 'safe', base: r.s, runner: r.id });
  }
  private score(r: Runner) { r.home = true; this.runs++; this.calls.push({ kind: 'run', runner: r.id }); }
}

/** Puts a batter on first after four balls, and moves up anybody who has to make way. @returns the bases now, and any run that brings in. */
export function walk(on: readonly boolean[]): { on: boolean[]; runs: number } {
  const next = [...on]; let b = 0;
  while (b < 3 && next[b]) b++;
  if (b < 3) next[b] = true;
  return { on: next, runs: b === 3 ? 1 : 0 };
}
