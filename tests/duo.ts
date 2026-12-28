import { mirror, SideViews } from '../src/motion/side-views';
import { MotionTracker } from '../src/motion/tracker';
import { LM, type RawLandmark } from '../src/motion/types';
import { person, type P, type Swing } from './film';
import { ADULT, camera, dice, figure, habits, playing, shoot, type Build, type Cam, type Stand, type V } from './room';

export interface Together { yaw?: number; builds?: [Build, Build]; /** How each of them stands at a moment. Player 1 is on the left. */ moves?: (t: number, player: 0 | 1) => Stand; /** Pictures the second camera is behind by. */ late?: number; /** Which side the players say it is on, and how far round, in place of measuring it. */ told?: [-1 | 1, number]; /** There is no second camera. */ alone?: boolean; /** Whom the main camera can't see. */ lost?: (t: number, player: 0 | 1) => boolean; second?: Partial<Parameters<typeof camera>[0]> }
/** They stand an arm's length apart and play, each in their own time. */
export const beside = (t: number, player: 0 | 1): Stand => { const s = playing(t * (player ? 1.13 : 1) + player * 5.3, { wander: 0.12, turn: 0.35 }); return { ...s, x: (player ? 0.55 : -0.55) + s.x! }; };

/** Two people in front of a main camera and a second one off to one side, which sends both of them in any order. Whoever stands behind the other isn't in its picture. */
export class Duo {
  readonly views = new SideViews(); readonly trackers = [new MotionTracker(), new MotionTracker()]; t = 0;
  readonly main: Cam; readonly second: Cam;
  /** How many of the second camera's bodies went to the right player, to the wrong one, and to nobody. Then how far out the wrists were, in torso lengths, while both cameras were used. */
  right = 0; wrong = 0; unused = 0; off: [number[], number[]] = [[], []];
  /** When it first knew who was who. */
  knew = 0;
  private rand: () => number; private bias: Map<number, V>[]; private sent: { t: number; bodies: (RawLandmark[] | null)[] }[] = [];
  constructor(seed: number, readonly o: Together = {}) {
    const r = this.rand = dice(seed * 31);
    this.main = camera({ far: 3 + r() * 0.3, high: 1.2 + r() * 0.4, aim: 0.95 + r() * 0.1, roll: r() * 2, lens: 1.25 * Math.exp(r() * 0.15) });
    this.second = camera({ yaw: o.yaw ?? 45 + r() * 13, far: 3.2 + r() * 0.4, high: 1 + r() * 0.4, aim: 0.9 + r() * 0.1, roll: r() * 3, off: r() * 3, aspect: 16 / 9, lens: 1.2 * Math.exp(r() * 0.15), ...o.second });
    this.bias = Array.from({ length: 4 }, () => habits(r, 0.012));
    this.views.setPlayers(2); this.views.tell(0);
    if (o.told) { this.views.tell(...o.told); for (const v of this.views.all) v.auto = false; }
  }
  /** One picture from each camera. Gives back what each player's tracker would get. */
  film(special?: { player: 0 | 1; body: Map<number, V>; hidden: number[] }) {
    const { o, main, second, rand, bias, views } = this, t = (this.t += 1 / 30), both = [0, 1] as const;
    const people = both.map((i) => special?.player === i ? special.body : figure(o.builds?.[i] ?? ADULT, (o.moves ?? beside)(t, i)));
    const beside2 = people.map((p, i) => shoot(p, second, { rand, bias: bias[2 + i] })), away = (i: number) => { const n = people[i].get(LM.nose)!; return Math.hypot(n.x - second.at.x, n.z - second.at.z); };
    const middle = (b: RawLandmark[]) => ((b[LM.lShoulder].x + b[LM.rShoulder].x) / 2) * second.aspect, far = away(0) > away(1) ? 0 : 1, near = Math.abs(middle(beside2[0]) - middle(beside2[1])) < 0.1;
    this.sent.push({ t, bodies: beside2.map((b, i) => (near && i === far ? null : b)) });
    const now = this.sent[this.sent.length - 1 - (o.late ?? 0)];
    if (now && !o.alone) {
      const real = now.bodies.map((b) => b && mirror(b)), sent = real.filter((b) => !!b); if (rand() > 0) sent.reverse();
      views.see(sent, second.aspect, now.t);
      real.forEach((b, i) => { if (!b) return; const who = views.whose(b); if (who === null) this.unused++; else { this.knew ||= t; if (who === i) this.right++; else this.wrong++; } });
    }
    if (this.sent.length > 12) this.sent.shift();
    views.settleRig(Infinity);
    const out = views.join(both.map((i) => (o.lost?.(t, i) ? null : shoot(people[i], main, { rand, bias: bias[i], hidden: special?.player === i ? special.hidden : [] }))), main.aspect, t);
    both.forEach((i) => { const k = this.trackers[i]; k.ingest(out[i].lm, main.aspect, t, out[i].depth); k.tick(t, 1 / 30); k.drain(); });
    both.forEach((i) => {
      const v = views.all[i], b = o.builds?.[i] ?? ADULT, at = (n: number) => people[i].get(n)!; if (!v.joined || !out[i].depth) return;
      const mid = { x: (at(LM.lShoulder).x + at(LM.rShoulder).x) / 2, y: (at(LM.lShoulder).y + at(LM.rShoulder).y) / 2, z: (at(LM.lShoulder).z + at(LM.rShoulder).z) / 2 };
      for (const w of [LM.lWrist, LM.rWrist]) { const p = v.skeleton.get(w)!, q = at(w); this.off[i].push(Math.hypot(p.x - (q.x - mid.x) / b.torso, p.y - (q.y - mid.y) / b.torso, p.z - (q.z - mid.z) / b.torso)); }
    });
    return out;
  }
  /** One of them throws while the other carries on, timed as in `strokes.ts`. Gives back every swing that was read, and whose it was. */
  stroke(player: 0 | 1, turn: (t: number) => number, hand: (t: number) => P, hides: (turn: number, hand: P) => number[]) {
    const swings: (Swing & { at: number; player: number })[] = [];
    this.trackers[player].recenterNow();
    for (let i = 0; i < 3.2 * 30; i++) {
      const at = i / 30 - 1.2, body = new Map([...person(turn(at), hand(at))].map(([id, p]) => [id, { ...p, x: p.x + (player ? 0.55 : -0.55) }]));
      this.film({ player, body, hidden: hides(turn(at), hand(at)) });
      this.trackers.forEach((k, who) => { for (const e of k.events) if (e.type === 'swing') swings.push({ ...e, at: at - e.ago, player: who }); });
    }
    return swings;
  }
  play(seconds: number) { const from = this.t; while (this.t - from < seconds) this.film(); return this; }
  /** Starts counting again, once it has got going. */
  clear() { this.right = this.wrong = this.unused = 0; this.off = [[], []]; return this; }
}
