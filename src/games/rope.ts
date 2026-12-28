import * as THREE from 'three';
import { SONGS } from '../engine/audio';
import { Avatar } from '../engine/avatar';
import { Particles } from '../engine/particles';
import { ball, camera, damp, gradient, lights, mesh, paint, tube, vinyl } from '../engine/stage';
import { restPose } from '../motion/skeleton';
import type { MotionTracker } from '../motion/tracker';
import { byLevel, tier } from './level';
import type { Game, GameContext, GameInfo } from './types';

const LENGTH = 60, BEADS = 57;
const LOW = '#ffd02e', HIGH = '#ff4f8b';

/** One pass of the rope: under the feet, or at head height. `turn` is how long the rope takes to come round. */
export interface Pass { t: number; kind: 'jump' | 'duck'; turn: number }

/**
 * The whole round: a run of jumps, then a few ducks, and so on, getting quicker. The rope never
 * stops turning. Going from one to the other it just swings higher or lower on its way round.
 */
export function ropePlan(rand: () => number, kids: boolean, length = LENGTH, pro = false): Pass[] {
  const out: Pass[] = [];
  let t = 3.4, kind: Pass['kind'] = 'jump', last = 0;
  while (t < length - 0.8) {
    const heat = t / length, turn = byLevel(kids, pro, 1.95 - heat * 0.3, 1.55 - heat * 0.5, 1.2 - heat * 0.35);
    // Pro changes its mind every one, two or three.
    const n = pro ? 1 + Math.floor(rand() * 3) : kind === 'jump' ? 4 + Math.floor(rand() * 3 + heat * 2) : 2 + Math.floor(rand() * 2);
    // Getting up again takes longer than landing.
    const gap = kind === 'jump' ? turn : turn * 1.15;
    // Half of one turn runs straight into half of the next.
    for (let i = 0; i < n; i++, last = gap) { if (last) t += (last + gap) / 2; if (t < length - 0.8) out.push({ t, kind, turn: gap }); }
    kind = kind === 'jump' ? 'duck' : 'jump';
  }
  return out;
}

/** How long before and after the rope passes someone can be in the air, or down low, and be clear of it. */
const early = (kids: boolean, pro: boolean) => byLevel(kids, pro, 0.3, 0.16, 0.12), late = (kids: boolean, pro: boolean) => byLevel(kids, pro, 0.28, 0.16, 0.12);

/** Whether someone was off the ground, or down low, as the rope passed. @param pass when they saw it pass, on the tracker's clock. */
export const cleared = (m: Pick<MotionTracker, 'wasJumpingAt' | 'wasDuckingAt'>, kind: Pass['kind'], pass: number, kids: boolean, pro = false) => (kind === 'jump' ? m.wasJumpingAt(pass - early(kids, pro), pass + late(kids, pro)) : m.wasDuckingAt(pass - early(kids, pro), pass + late(kids, pro)));

/** Where the rope is on its way round, in radians: 0 is the bottom, and it comes down in front of the players. */
export function ropeAngle(plan: readonly Pass[], t: number) {
  const i = plan.findIndex((p) => p.t > t), next = i < 0 ? undefined : plan[i], last = i < 0 ? plan[plan.length - 1] : plan[i - 1];
  // Before the first pass and after the last it waits at the top.
  if (next && next.t - t < next.turn / 2) return (Math.PI * 2 * (next.t - t)) / next.turn;
  if (last && t - last.t < last.turn / 2) return Math.PI * 2 * (1 - (t - last.t) / last.turn);
  return Math.PI;
}

class Rope implements Game {
  private fx: Particles;
  private plan: Pass[];
  private at = 0;
  /** The last pass that was called out. */
  private told = -1;
  private lift = 0;
  private wide: number;
  private beads: THREE.InstancedMesh;
  private turners: Avatar[];
  private turnPose = [restPose(), restPose()];
  private people: { avatar: Avatar; home: number; /** Clear of the rope that is passing. */ ok: boolean; score: number; run: number; best: number; clear: number }[];
  private over = false;
  private tint = new THREE.Color(LOW);
  private white = new THREE.Color('#fffaf0');
  private c = new THREE.Color();
  private m = new THREE.Matrix4();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();

  constructor(private ctx: GameContext) {
    const { stage, players, audio, rand, kids } = ctx, s = stage.scene, two = players.length > 1;
    this.plan = ropePlan(rand, kids, LENGTH, ctx.pro); this.wide = two ? 6.8 : 5.4;
    s.background = gradient('#5b8def', '#a9d4ff', '#ffe9c9'); s.fog = new THREE.Fog('#d9e9f5', 38, 80);
    lights(s, { ground: '#c9a7ff', from: [5, 14, 8], range: 15 });
    const floor = mesh(new THREE.PlaneGeometry(70, 60), vinyl('#ffffff', { roughness: 0.85, map: paint(1024, 1024, (g, w, h) => {
      g.fillStyle = '#8f7fd6'; g.fillRect(0, 0, w, h);
      // Chalk drawings on a playground: a big sun, and hopscotch down each side.
      g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 5;
      g.beginPath(); g.arc(w / 2, h * 0.7, 66, 0, 7); g.stroke();
      for (let i = 0; i < 12; i++) { const a = (i * Math.PI) / 6; g.beginPath(); g.moveTo(w / 2 + Math.cos(a) * 78, h * 0.7 + Math.sin(a) * 78); g.lineTo(w / 2 + Math.cos(a) * 102, h * 0.7 + Math.sin(a) * 102); g.stroke(); }
      for (const x of [w * 0.3, w * 0.7]) for (let i = 0; i < 9; i++) { g.strokeStyle = ['#ffd02e', '#ff9ec4', '#8ff0d0'][i % 3]; const y = h * 0.86 - i * 36; if (i % 3 === 1) { g.strokeRect(x - 36, y, 36, 34); g.strokeRect(x, y, 36, 34); } else g.strokeRect(x - 18, y, 36, 34); }
    }) }), [0, 0, -12]);
    floor.rotation.x = -Math.PI / 2; floor.castShadow = false; s.add(floor);
    // A row of houses, a hedge and some trees behind the playground.
    const paints = ['#ff9ec4', '#ffd02e', '#7fd6c2', '#ff9a5a', '#b79bff', '#fff0d6'], roof = vinyl('#a83f5b'), pane = vinyl('#fff6d8', { emissive: '#ffdf8a', emissiveIntensity: 0.25 }), leaf = vinyl('#4fb567'), trunk = vinyl('#8a5a34');
    for (let i = -5; i <= 5; i++) {
      const x = i * 6.4, h = 6 + ((i * i * 3) % 5), z = -29;
      const wall = mesh(new THREE.BoxGeometry(5.6, h, 5), vinyl(paints[(i + 10) % 6]), [x, h / 2, z]), top = mesh(new THREE.ConeGeometry(4.5, 2.8, 4), roof, [x, h + 1.4, z]); top.rotation.y = Math.PI / 4;
      s.add(wall, top);
      for (const dx of [-1.4, 1.4]) for (let y = 2.6; y < h - 0.8; y += 2.4) s.add(mesh(new THREE.PlaneGeometry(1.1, 1.3), pane, [x + dx, y, z + 2.52], false));
    }
    for (const [x, z] of [[-13, -17], [-19, -12], [13, -17], [19, -12], [-9, -22], [9, -22]]) s.add(tube(0.32, 2.6, trunk, [x, 1.3, z]), ball(2, leaf, [x, 4.2, z], 12));
    this.fx = new Particles(s);

    this.beads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 10, 8), vinyl('#ffffff', { roughness: 0.35 }), BEADS);
    this.beads.castShadow = true; this.beads.frustumCulled = false; s.add(this.beads);
    this.turners = [-1, 1].map((side) => {
      const a = new Avatar(s, { name: '', number: side < 0 ? 'J' : 'R', body: side < 0 ? '#8fd9c4' : '#ffb38a', shirt: side < 0 ? '#8f4fe0' : '#12a58d', shorts: '#fff6e6', css: '#fff' }, 1);
      a.group.position.set(side * (this.wide + 0.9), 0, 0); a.group.rotation.y = (-side * Math.PI) / 2; return a;
    });
    this.people = players.map((p, i) => ({ avatar: new Avatar(s, p.kit, -1), home: two ? (i ? 2.2 : -2.2) : 0, ok: false, score: 0, run: 0, best: 0, clear: 0 }));
    stage.views = [{ camera: camera(two ? 54 : 50, [0, 4.5, two ? 12.6 : 10.8], [0, 2.5, -2]) }];
    audio.music(SONGS.market);
    ctx.hud.say('Get ready to jump', 1.8);
  }

  update(dt: number, t: number) {
    const { players, stage, hud, audio, kids, pro } = this.ctx, next = this.plan[this.at], after = this.plan[this.at + 1];
    hud.time(LENGTH - t);
    // Time is up: people can still move about, but nothing more is asked of them or counted.
    if (this.over) { this.draw(t); this.people.forEach((me, i) => me.avatar.update(players[i].motion.pose, dt, { x: 0 })); this.fx.update(dt); return; }
    // Raise or lower the rope for the next run as soon as this one is over, while it swings round.
    const high = next?.kind === 'duck' ? 1 : 0;
    this.lift = damp(this.lift, high, tier(this.ctx, 7, 8, 11), dt);
    this.draw(t);
    const first = next && this.plan[this.at - 1]?.kind !== next.kind;
    if (first && this.told !== this.at && next.t - t < 1.7) { this.told = this.at; if (!pro) hud.say(next.kind === 'duck' ? 'Duck!' : 'Jump!', 0.9); }
    // The last of a run says what comes next, because there's no wait for it.
    const change = next && after && after.kind !== next.kind, ask = !next ? '' : next.kind === 'duck' ? (change ? 'Duck, then jump!' : 'Duck under the pink rope') : change ? 'Jump, then duck!' : 'Jump the yellow rope';

    this.people.forEach((me, i) => {
      const m = players[i].motion;
      me.avatar.group.position.x = me.home + THREE.MathUtils.clamp(m.pose.x * 0.9, -1.2, 1.2);
      me.avatar.update(m.pose, dt, { x: 0 });
      m.expect(next?.kind ?? null, next ? Math.max(0, next.t - t) : 0);
      hud.prompt(i, ask, next && next.t - t < 0.32 ? 'go' : '');
      hud.score(i, me.score); hud.note(i, me.run > 2 ? `${me.run} in a row` : '');
    });
    if (next && t - dt < next.t && t >= next.t) { audio.play('step'); if (next.kind === 'jump') this.fx.burst({ x: 0, y: 0.1, z: 0 }, { colors: ['#d9cffb', '#ffffff'], count: 6, speed: 2.5, size: 0.09 }); }
    // Kept as soon as it is seen, so a pause or a re-centre in the middle doesn't lose it.
    if (next && t >= next.t) this.people.forEach((me, i) => { me.ok ||= cleared(players[i].motion, next.kind, players[i].motion.then(t - next.t), kids, pro); });
    // Give the camera time to show what they did as it passed.
    if (next && t >= next.t + late(kids, pro) + Math.min(0.2, Math.max(...players.map((p) => p.motion.late)))) {
      this.at++;
      this.people.forEach((me, i) => {
        const x = me.avatar.group.position.x, at = stage.toScreen(this.a.set(x, 4.5, 0));
        const { ok } = me; me.ok = false;
        if (ok) {
          me.run++; me.clear++; me.best = Math.max(me.best, me.run);
          const pts = 10 + Math.min(10, me.run - 1); me.score += pts;
          audio.play('coin', Math.min(12, me.run));
          const big = me.run % 5 === 0;
          hud.pop(big ? `${me.run} in a row!` : `+${pts}`, at, big ? players[i].kit.css : '#fff', big);
          if (big) { audio.play('perfect'); this.fx.burst({ x, y: 2.4, z: 0.4 }, { colors: ['#ffffff', LOW, HIGH], count: 26, speed: 7 }); }
          this.fx.ring({ x, y: next.kind === 'jump' ? 0.1 : 3, z: 0 }, next.kind === 'jump' ? LOW : HIGH, 1.8, true);
        } else {
          me.run = 0; audio.play('hit'); me.avatar.flash('#ff3b2f', 0.4);
          hud.pop(next.kind === 'jump' ? 'Tripped!' : 'Bonk!', at, '#fff', true);
        }
      });
    }
    this.fx.update(dt);
    if (t >= LENGTH) {
      this.over = true; players.forEach((_, i) => hud.prompt(i, ''));
      const best = Math.max(...this.people.map((p) => p.best));
      this.ctx.finish(this.people.map((p) => p.score), `${best} in a row at best`);
    }
  }

  /** Turns the rope, and the arms of whoever is holding it. */
  private draw(t: number) {
    const angle = ropeAngle(this.plan, t), hold = THREE.MathUtils.lerp(2.15, 4.35, this.lift), bottom = THREE.MathUtils.lerp(0.13, 2.95, this.lift), r = hold - bottom;
    this.turners.forEach((a, i) => {
      const pose = this.turnPose[i], tilt = THREE.MathUtils.lerp(-0.3, 1.15, this.lift) - Math.cos(angle) * 0.22;
      for (const arm of [pose.left, pose.right]) {
        arm.upper = { x: 0, y: Math.sin(tilt - 0.25), f: Math.cos(tilt - 0.25) }; arm.lower = { x: 0, y: Math.sin(tilt + 0.1), f: Math.cos(tilt + 0.1) };
      }
      a.update(pose, 1 / 60);
    });
    this.turners[0].at('rHand', this.a); this.turners[1].at('lHand', this.b);
    this.tint.set(LOW).lerp(this.c.set(HIGH), this.lift);
    for (let i = 0; i < BEADS; i++) {
      const u = i / (BEADS - 1), belly = Math.sin(Math.PI * u) ** 0.7;
      const x = THREE.MathUtils.lerp(this.a.x, this.b.x, u), y = THREE.MathUtils.lerp(this.a.y, this.b.y, u), z = THREE.MathUtils.lerp(this.a.z, this.b.z, u);
      this.m.makeTranslation(x, THREE.MathUtils.lerp(y, hold, belly) - r * belly * Math.cos(angle), z * (1 - belly) - r * belly * Math.sin(angle));
      this.beads.setMatrixAt(i, this.m); this.beads.setColorAt(i, i % 4 === 0 ? this.white : this.tint);
    }
    this.beads.instanceMatrix.needsUpdate = true; if (this.beads.instanceColor) this.beads.instanceColor.needsUpdate = true;
  }
}

export const rope: GameInfo = {
  id: 'rope', needs: 'knees', title: 'Jump Rope Jam', tagline: 'Jump the low rope and duck the high one', color: '#b79bff', ink: '#1d0f45', length: '60 seconds',
  moves: [{ icon: 'jump', text: 'Jump as the yellow rope reaches your feet' }, { icon: 'duck', text: 'Duck when it turns pink and swings high. It never stops turning' }],
  space: 'You’ll be jumping a lot, so pick a floor that doesn’t mind.',
  create: (ctx) => new Rope(ctx),
};
