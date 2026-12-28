import * as THREE from 'three';
import { SONGS } from '../engine/audio';
import { Avatar } from '../engine/avatar';
import { Particles } from '../engine/particles';
import { ball, box, camera, discard, gradient, lights, mesh, paint, pick, tube, vinyl, gloss } from '../engine/stage';
import type { JointName } from '../motion/skeleton';
import { sweepHandAgainstSphere } from './sweep';
import { tier } from './level';
import type { Game, GameContext, GameInfo } from './types';

const LENGTH = 60, R = 0.66, TOP = 7.4;
const COLORS = ['#ff5a93', '#38c8ff', '#8f6bff', '#ff7a1a', '#2fd08a'];
/** Anything a balloon can be bumped with. */
const TOUCH: readonly JointName[] = ['lHand', 'rHand', 'head'];

interface Balloon { o: THREE.Group; x: number; y: number; vx: number; vy: number; gold: boolean; color: string; rest: number; born: number; was: { x: number; y: number } }

/** Balloons drift down slowly, so there is always time to get a hand under one. */
class Bop implements Game {
  private fx: Particles;
  private people: { avatar: Avatar; home: number; score: number; run: number; best: number; bops: number; was: Record<string, THREE.Vector3> }[];
  private balloons: Balloon[] = [];
  private next = 0.6;
  /** How long until the wind next gets up. */
  private gust = 5;
  private wall: number;
  private over = false;
  private p = new THREE.Vector3();
  private label = new THREE.Vector3();

  constructor(private ctx: GameContext) {
    const { stage, players, audio } = ctx, s = stage.scene, two = players.length > 1;
    this.wall = two ? 8 : 5.4;
    s.background = gradient('#ff9ec4', '#ffd9a8', '#fff3d6');
    lights(s, { sky: '#ffffff', ground: '#ffc38a', from: [4, 13, 9], range: 15 });
    const floor = mesh(new THREE.PlaneGeometry(70, 40), vinyl('#ffffff', { roughness: 0.7, map: paint(512, 512, (g, w, h) => {
      g.fillStyle = '#ffb347'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffa32e';
      for (let y = 0; y < 8; y++) for (let x = y % 2; x < 8; x += 2) g.fillRect((x * w) / 8, (y * h) / 8, w / 8, h / 8);
    }) }), [0, 0, -6]);
    floor.rotation.x = -Math.PI / 2; floor.castShadow = false; s.add(floor);
    // A party wall: paper dots, and a string of flags across the top.
    const back = mesh(new THREE.PlaneGeometry(70, 26), vinyl('#ffffff', { roughness: 0.9, map: paint(1024, 512, (g, w, h) => {
      g.fillStyle = '#7a4fd6'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 90; i++) { g.fillStyle = ['#ffd02e', '#ff9ec4', '#38c8ff', '#ffffff'][i % 4]; g.globalAlpha = 0.55; g.beginPath(); g.arc((i * 137) % w, (i * 89) % h, 6 + (i % 5) * 3, 0, 7); g.fill(); }
    }) }), [0, 11, -12], false);
    s.add(back);
    for (let i = -9; i <= 9; i++) {
      const flag = mesh(new THREE.ConeGeometry(0.6, 1.3, 3), vinyl(COLORS[(i + 9) % COLORS.length]), [i * 1.9, 11.4 - Math.cos(i * 0.17) * 1.4, -8], false);
      flag.rotation.z = Math.PI; s.add(flag);
    }
    for (const x of [-1, 1]) s.add(box(0.5, 20, 0.5, vinyl('#5a36a8'), [x * (this.wall + 1), 10, 0]));
    this.fx = new Particles(s, 360);
    this.people = players.map((p, i) => ({ avatar: new Avatar(s, p.kit, -1), home: two ? (i ? 3.2 : -3.2) : 0, score: 0, run: 0, best: 0, bops: 0, was: {} }));
    stage.views = [{ camera: two ? camera(52, [0, 4, 13.6], [0, 3.7, 0]) : camera(48, [0, 4, 11.4], [0, 3.7, 0]) }];
    audio.music(SONGS.market);
    ctx.hud.say('Keep them off the floor!', 1.8);
  }

  private spawn(t: number) {
    const { rand, stage } = this.ctx, gold = t > 8 && rand() < 0.14, color = gold ? '#ffd02e' : pick(rand, COLORS);
    const o = new THREE.Group(), skin = gloss(color, gold ? { emissive: '#ffb300', emissiveIntensity: 0.4 } : { roughness: 0.16 });
    const body = ball(R, skin, [0, 0, 0], 22); body.scale.set(1, 1.18, 1);
    const knot = mesh(new THREE.ConeGeometry(0.13, 0.2, 8), skin, [0, -R * 1.2, 0], false);
    o.add(body, knot, tube(0.015, 1.5, vinyl('#ffffff'), [0, -R * 1.2 - 0.8, 0]));
    const b: Balloon = { o, x: (rand() * 2 - 1) * (this.wall - 1.6), y: TOP + 1.2, vx: (rand() - 0.5) * 1.2, vy: -1, gold, color, rest: 0, born: t, was: { x: 0, y: TOP + 1.2 } };
    b.was.x = b.x;
    stage.scene.add(o); this.balloons.push(b);
  }

  update(dt: number, t: number) {
    const { players, stage, hud, audio, kids, pro, rand } = this.ctx;
    hud.time(LENGTH - t);
    // One balloon to start, then another every so often.
    const want = Math.min(tier(this.ctx, 3, 4, 7), tier(this.ctx, 1, 1, 3) + Math.floor(t / tier(this.ctx, 11, 11, 8))) + (players.length > 1 ? 1 : 0);
    if (this.balloons.length < want && (this.next -= dt) <= 0 && t < LENGTH - 2) { this.spawn(t); this.next = tier(this.ctx, 1.1, 1.1, 0.5); }
    // In Pro the wind gets up every few seconds and takes them all off somewhere else.
    if (pro && (this.gust -= dt) <= 0) {
      const blow = (rand() < 0.5 ? -1 : 1) * (5 + rand() * 5); this.gust = 3.2 + rand() * 2.6; audio.play('whoosh');
      for (const b of this.balloons) { b.vx += blow * (0.6 + rand() * 0.8); b.vy += (rand() - 0.6) * 3; }
    }

    const fall = tier(this.ctx, 1.5, 2.2, 4);
    for (const b of this.balloons) {
      // Air slows a balloon in every direction, so it never falls fast.
      b.was.x = b.x; b.was.y = b.y;
      b.vy += (-fall - b.vy * 0.95) * dt; b.vx -= b.vx * 0.7 * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.rest -= dt;
      if (Math.abs(b.x) > this.wall - R) { b.x = Math.sign(b.x) * (this.wall - R); b.vx *= -0.7; }
      if (b.y > TOP) { b.y = TOP; b.vy = -Math.abs(b.vy) * 0.4; }
      b.o.position.set(b.x, b.y, 0); b.o.rotation.z = -b.vx * 0.09;
    }

    this.people.forEach((me, i) => {
      const { motion, kit } = players[i];
      me.avatar.group.position.x = me.home + motion.across(2.4, 3.4);
      me.avatar.update(motion.pose, dt, { x: 0 });
      for (const joint of TOUCH) {
        const p = me.avatar.at(joint, this.p), was = (me.was[joint] ??= p.clone());
        const vx = (p.x - was.x) / dt, vy = (p.y - was.y) / dt, reach = R + (joint === 'head' ? 0.55 : 0.42) + (kids ? 0.2 : 0);
        const path = { from: { x: was.x, y: was.y }, to: { x: p.x, y: p.y } }; was.copy(p);
        for (const b of this.balloons) {
          if (b.rest > 0 || sweepHandAgainstSphere(path, { from: b.was, to: b }, reach) === null) continue;
          // Up it goes, harder for a harder hit, and away from where it was touched.
          b.vy = 4.6 + THREE.MathUtils.clamp(vy, 0, 9) * 0.4; b.vx = (b.x - p.x) * 3 + THREE.MathUtils.clamp(vx, -8, 8) * 0.3; b.rest = 0.32;
          me.run++; me.bops++; me.best = Math.max(me.best, me.run);
          const pts = (b.gold ? 30 : 10) + Math.min(10, me.run - 1); me.score += pts;
          audio.play('coin', Math.min(12, me.run));
          this.fx.burst({ x: b.x, y: b.y - R * 0.6, z: 0.4 }, { colors: [b.color, '#ffffff'], count: 7, speed: 3.5, size: 0.1 });
          if (b.gold || me.run % 5 === 0) hud.pop(b.gold ? `Gold! +${pts}` : `${me.run} in a row!`, stage.toScreen(this.label.set(b.x, b.y + 1, 0)), b.gold ? '#ffd02e' : kit.css, b.gold);
        }
      }
      hud.score(i, me.score); hud.note(i, me.run > 2 ? `${me.run} in a row` : '');
    });

    this.balloons = this.balloons.filter((b) => {
      if (b.y > R * 1.1) return true;
      // On the floor: it pops, and whoever was nearest starts counting again.
      const near = this.people.reduce((a, c) => (Math.abs(c.avatar.group.position.x - b.x) < Math.abs(a.avatar.group.position.x - b.x) ? c : a));
      near.run = 0; if (pro) near.score = Math.max(0, near.score - 15);
      audio.play('splat'); this.fx.burst({ x: b.x, y: R, z: 0 }, { colors: [b.color, '#ffffff'], count: 22, speed: 7, size: 0.16 });
      hud.pop('Pop!', stage.toScreen(this.p.set(b.x, 1.6, 0)), '#fff');
      discard(b.o); this.next = 0.7;
      return false;
    });

    this.fx.update(dt);
    if (t >= LENGTH && !this.over) {
      this.over = true;
      const bops = this.people.reduce((n, p) => n + p.bops, 0), best = Math.max(...this.people.map((p) => p.best));
      this.ctx.finish(this.people.map((p) => p.score), `${bops} bops, and ${best} in a row at best`);
    }
  }
}

export const bop: GameInfo = {
  id: 'bop', title: 'Balloon Bop', tagline: 'Keep the balloons off the floor', color: '#ff5a93', ink: '#3a0620', length: '60 seconds',
  moves: [{ icon: 'reach', text: 'Bump a balloon up with a hand, or your head' }, { icon: 'side', text: 'Step sideways to get under the next one' }, { icon: 'jump', text: 'Jump for the high ones. Gold balloons are worth three' }],
  create: (ctx) => new Bop(ctx),
};
