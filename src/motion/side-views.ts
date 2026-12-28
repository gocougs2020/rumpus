import type { Rig } from './calibration';
import { PlayerAssigner } from './assign';
import { Pairing } from './pairing';
import { TwoViews, type Depth } from './two-views';
import type { RawLandmark } from './types';

type Body = RawLandmark[] | null;
/** So that right is on the right, as in a mirror. */
export const mirror = <T extends { x: number }>(p: T[]) => p.map((l) => ({ ...l, x: 1 - l.x }));
export interface Joined { lm: Body; depth: Depth | null }

/**
 * What the second camera adds for everyone who is playing: one `TwoViews` for each of them.
 *
 * With two players its picture has two people in it, so first it has to be known who is who. There is
 * only one second camera, though, so whichever of them it is measured with first, the other uses that too.
 */
export class SideViews {
  readonly all: [TwoViews, TwoViews] = [new TwoViews(), new TwoViews()];
  readonly pairing = new Pairing();
  private players = 1;
  /** Keeps the two people in the second camera's picture apart from one reading to the next. */
  private assigner = new PlayerAssigner(2);
  /** Which player the cameras were measured with. Distances are in that one's torso lengths. */
  owner: 0 | 1 = 0;
  private matched: Body[] = [];

  constructor() {
    this.pairing.onChange = () => { for (const v of this.all) { if (!v.rig) v.calibrator.reset(); v.reset(); } };
    this.all.forEach((v, i) => { v.onLost = () => { const other = this.all[1 - i]; if (this.players > 1 && other.rig) other.forgetRig(); }; });
  }

  /** The first player's, which also stands for where the second camera is. */
  get first() { return this.all[0]; }
  /** Where the cameras were measured to be, or null while that isn't known. */
  get rig(): Rig | null { return this.first.rig; }
  get side() { return this.first.side; }
  get auto() { return this.first.auto; }
  /** How much has been seen of what it needs to measure where the cameras are, from 0 to 1. */
  get progress() { return Math.max(...this.all.slice(0, this.players).map((v) => v.calibrator.progress)); }
  /** Both cameras are being used for this player. */
  joined(player: number) { return this.all[player]?.joined ?? false; }

  setPlayers(n: number) {
    if (n === this.players) return;
    this.players = n; this.pairing.reset(); this.assigner.reset();
    const [a, b] = this.all;
    // The cameras haven't gone anywhere, only the number of people in front of them has changed.
    if (n > 1) { a.reset(); b.reset(); if (a.rig) b.borrow(a.rig); this.owner = 0; } else { a.following = false; b.forgetRig(); }
  }
  /** Says where the second camera stands, or with 0 goes back to finding out. */
  tell(side: -1 | 0 | 1, angle = 90) { for (const v of this.all) v.tell(side, angle); this.owner = 0; }
  forgetRig() { for (const v of this.all) v.forgetRig(); this.pairing.reset(); this.assigner.reset(); }

  /** Gets on with working out where the cameras are, for up to `ms` milliseconds. Call it once a frame. */
  settleRig(ms: number) {
    if (this.players < 2) { if (this.first.settleRig(ms)) this.owner = 0; return; }
    if (this.rig) { this.share(this.owner, ms); return; }
    // Whoever moves about more gets there first.
    for (const i of [0, 1] as const) if (this.share(i, ms / 2)) return;
  }
  private share(i: 0 | 1, ms: number) {
    const own = this.all[i], other = this.all[1 - i];
    if (!own.settleRig(ms)) return false;
    this.owner = i; other.borrow(own.rig!);
    return true;
  }

  /** What the second camera saw, not mirrored. `t` is when that was. */
  see(bodies: RawLandmark[][], aspect: number, t: number) {
    const own = bodies.map(mirror);
    if (this.players < 2) { this.first.see(own[0] ?? null, aspect, t); this.matched = bodies.slice(0, 1); return; }
    this.assigner.aspect = aspect;
    // Someone who stands side-on to it is still worth having.
    const [a, b] = this.assigner.assign(own, t, true), { side, angle, rig } = this.first;
    const found = this.pairing.match([a, b], aspect, t, { side, angle, rig });
    this.matched = found.map((p) => (p ? bodies[own.indexOf(p)] : null));
    found.forEach((p, i) => this.all[i].see(p, aspect, t));
  }

  /** Which player a body in the second camera's picture was taken for, or null. */
  whose(body: RawLandmark[]): number | null { const i = this.matched.indexOf(body); return i < 0 ? null : i; }

  /** Improves what the main camera saw of each player. */
  join(seen: Body[], aspect: number, t: number): Joined[] {
    if (this.players > 1) this.pairing.front([seen[0] ?? null, seen[1] ?? null], aspect, t);
    return seen.map((lm, i) => this.all[i].join(lm, aspect, t));
  }
}
