import * as THREE from 'three';
import { SONGS } from '../engine/audio';
import { Avatar } from '../engine/avatar';
import { Particles } from '../engine/particles';
import { ball, box, camera, damp, lights, mesh, vinyl } from '../engine/stage';
import type { HandState, Side } from '../motion/types';
import { tier } from './level';
import type { Game, GameContext, GameInfo } from './types';

const LENGTH = 60, STEP = 1.1, REACH = 3.75, HOLDS = 170, APART = 16;

export interface Hold { side: Side; gold: boolean }
/** Which hand each leaf is for. Mostly the other one from last time, and never the same three times running. */
export function vine(rand: () => number, n = HOLDS, pro = false): Hold[] {
  const out: Hold[] = [];
  for (let i = 0; i < n; i++) {
    const last = out[i - 1]?.side ?? 'left', twice = out[i - 2]?.side === last, same = i > (pro ? 1 : 5) && !twice && rand() < (pro ? 0.45 : 0.2);
    out.push({ side: same ? last : last === 'left' ? 'right' : 'left', gold: i > 0 && i % 8 === 7 });
  }
  return out;
}

/** Whether a hand that took hold has been pulled down far enough to climb. */
export const pulled = (h: Pick<HandState, 'fromY' | 'visible'>, kids: boolean) => h.visible && h.fromY < (kids ? 0.42 : 0.28);

interface Climber {
  avatar: Avatar; home: number; at: number; y: number; grip: boolean; score: number; run: number; best: number; top: number;
  glow: THREE.Group; glowMat: THREE.MeshBasicMaterial; cam: THREE.PerspectiveCamera;
  nut: THREE.Group; warn: THREE.Mesh; drop: { x: number; t: number; hit: boolean } | null; next: number;
}

const SKY = ['#8fdcff', '#5aa9f7', '#4a5fd6', '#3a2a8c', '#150d3a'].map((c) => new THREE.Color(c));

class Climb implements Game {
  private fx: Particles;
  private holds: Hold[];
  private people: Climber[];
  private sky = new THREE.Color();
  private over = false;
  private p = new THREE.Vector3();

  constructor(private ctx: GameContext) {
    const { stage, players, audio, rand } = ctx, s = stage.scene, two = players.length > 1;
    this.holds = vine(rand, HOLDS, ctx.pro);
    s.background = this.sky; s.fog = new THREE.Fog('#8fdcff', 45, 120);
    const { sun, rim } = lights(s, { ground: '#a9d98a', from: [5, 9, 11], range: 9 }); s.add(rim.target);
    const grass = mesh(new THREE.CircleGeometry(90, 40), vinyl('#74c965', { roughness: 0.95 }), [0, 0, -10]); grass.rotation.x = -Math.PI / 2; grass.castShadow = false; s.add(grass);
    // A village to leave behind.
    for (const [x, z, c] of [[-9, -14, '#ff9ec4'], [-3, -19, '#ffd02e'], [8, -15, '#ff9a5a'], [15, -20, '#b79bff'], [-17, -20, '#7fd6c2'], [24, -16, '#ff9ec4'], [-25, -17, '#ffd02e']] as const) {
      const roof = mesh(new THREE.ConeGeometry(2.7, 1.9, 4), vinyl('#a83f5b'), [x, 3.9, z]); roof.rotation.y = Math.PI / 4; s.add(box(3.4, 3, 3, vinyl(c), [x, 1.5, z]), roof);
    }
    this.scenery(rand);
    this.fx = new Particles(s, 460);
    this.people = players.map((p, i) => this.plant(new Avatar(s, p.kit, -1), two ? (i ? APART / 2 : -APART / 2) : 0, two));
    // Each half of the screen has its own sky, and its own light, as high up as its climber.
    stage.views = this.people.map((me) => ({ camera: me.cam, before: () => {
      const k = Math.min(0.999, me.y / 95) * (SKY.length - 1), i = Math.floor(k);
      this.sky.copy(SKY[i]).lerp(SKY[i + 1], k - i); (s.fog as THREE.Fog).color.copy(this.sky);
      sun.position.set(me.home + 5, me.y + 11, 11); sun.target.position.set(me.home, me.y + 2, 0);
      rim.position.set(me.home - 5, me.y + 8, -15); rim.target.position.copy(sun.target.position);
    } }));
    audio.music(SONGS.bowl);
    ctx.hud.say('Climb!', 1.4);
  }

  /** Clouds on the way up, then stars and planets. */
  private scenery(rand: () => number) {
    const s = this.ctx.stage.scene, puff = vinyl('#ffffff', { roughness: 0.9 });
    const clouds = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 9), puff, 150), m = new THREE.Matrix4(), q = new THREE.Quaternion();
    for (let i = 0; i < 30; i++) {
      const x = (rand() * 2 - 1) * 34, y = 13 + i * 2.6, z = -9 - rand() * 20;
      for (let k = 0; k < 5; k++) { const r = 1 + rand() * 1.5; clouds.setMatrixAt(i * 5 + k, m.compose(this.p.set(x + (k - 2) * 1.5, y + rand() * 0.7, z), q, new THREE.Vector3(r * 1.25, r * 0.8, r))); }
    }
    clouds.frustumCulled = false; s.add(clouds);
    const stars = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.16), new THREE.MeshBasicMaterial({ color: '#fff6c9', fog: false }), 260);
    for (let i = 0; i < 260; i++) stars.setMatrixAt(i, m.makeTranslation((rand() * 2 - 1) * 60, 62 + rand() * 130, -26 - rand() * 14));
    stars.frustumCulled = false; s.add(stars);
    for (const [x, y, r, c] of [[-9, 84, 2.6, '#ff9ec4'], [10, 101, 3.4, '#ffd02e'], [-11, 122, 3, '#7fd6c2']] as const) {
      const hoop = mesh(new THREE.TorusGeometry(r * 1.6, r * 0.13, 8, 44), vinyl('#fff6e6', { fog: false }), [x, y, -20], false); hoop.rotation.set(1.25, 0.3, 0);
      s.add(ball(r, vinyl(c, { fog: false }), [x, y, -20], 26), hoop);
    }
  }

  /** One beanstalk, with a leaf for every hold. */
  private plant(avatar: Avatar, home: number, two: boolean): Climber {
    const s = this.ctx.stage.scene, tall = HOLDS * STEP + REACH + 8, bends = Array.from({ length: 60 }, (_, i) => new THREE.Vector3(home + Math.sin(i * 1.3) * 0.22, (i / 59) * tall - 0.5, -0.95 + Math.cos(i * 1.7) * 0.12));
    s.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bends), 420, 0.36, 9), vinyl('#3fa650', { roughness: 0.6 })));
    const leaves = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 8), vinyl('#ffffff', { roughness: 0.5 }), HOLDS), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), size = new THREE.Vector3(0.62, 0.13, 0.42), c = new THREE.Color();
    this.holds.forEach((h, i) => {
      const x = h.side === 'left' ? -1 : 1;
      leaves.setMatrixAt(i, m.compose(this.p.set(home + x * 0.86, REACH + i * STEP, -0.7), q.setFromEuler(e.set(0.35, 0, x * 0.3)), size)); leaves.setColorAt(i, c.set(h.gold ? '#ffd02e' : i % 2 ? '#7ed957' : '#5ecb5a'));
    });
    leaves.frustumCulled = false; leaves.castShadow = true; s.add(leaves);
    const glowMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95, depthTest: false, side: THREE.DoubleSide }), glow = new THREE.Group();
    const ring = mesh(new THREE.RingGeometry(0.62, 0.76, 36), glowMat, [0, 0, 0], false), arrow = mesh(new THREE.ConeGeometry(0.2, 0.36, 3), glowMat, [0, 1.15, 0], false);
    ring.renderOrder = arrow.renderOrder = 6; glow.add(ring, arrow); s.add(glow);
    const nut = new THREE.Group(); nut.add(ball(0.5, vinyl('#c98742'), [0, 0, 0], 16)); const cap = ball(0.53, vinyl('#7a4a22'), [0, 0.2, 0], 16); cap.scale.y = 0.6; nut.add(cap); nut.visible = false;
    const warn = mesh(new THREE.PlaneGeometry(1.7, 11), new THREE.MeshBasicMaterial({ color: '#ff4f5e', transparent: true, opacity: 0.35, depthWrite: false }), [0, 0, 0.4], false); warn.visible = false;
    s.add(nut, warn);
    avatar.group.position.x = home; avatar.riding = true;
    return { avatar, home, at: 0, y: 0, grip: false, score: 0, run: 0, best: 0, top: 0, glow, glowMat, cam: camera(two ? 60 : 50, [home, 4.6, 10.4], [home, 3.1, 0]), nut, warn, drop: null, next: this.ctx.pro ? 4 : 9 };
  }

  update(dt: number, t: number) {
    const { players, hud, audio, stage, kids, rand } = this.ctx;
    hud.time(LENGTH - t);
    // Time is up: people can still move about, but nothing more is asked of them or counted.
    if (this.over) { this.people.forEach((me, i) => me.avatar.update(players[i].motion.pose, dt, { x: 0 })); this.fx.update(dt); return; }
    this.people.forEach((me, i) => {
      const m = players[i].motion, hold = this.holds[me.at], hand = m.hands[hold.side], view = this.people.length > 1 ? i : 0;
      me.y = damp(me.y, me.at * STEP, 9, dt);
      const x = me.home + m.across(1.7, 2.2);
      me.avatar.group.position.set(x, me.y, 0); me.avatar.update(m.pose, dt, { x: 0 });
      me.cam.position.y = me.y + 4.6; me.cam.position.x = damp(me.cam.position.x, me.home + (x - me.home) * 0.25, 5, dt);
      const at = this.p.set(me.home + (hold.side === 'left' ? -0.86 : 0.86), REACH + me.at * STEP, 0);
      me.glow.position.copy(at); me.glow.children[1].position.y = me.grip ? -1.1 : 1.15 + Math.sin(t * 7) * 0.12; me.glow.children[1].rotation.z = Math.PI;
      me.glowMat.color.set(me.grip ? '#2fd08a' : hold.gold ? '#ffd02e' : '#ffffff');
      hud.prompt(i, me.grip ? 'Now pull down!' : hold.side === 'left' ? '← Left hand up' : 'Right hand up →', me.grip ? 'go' : '');

      if (!me.grip && hand.raised) { me.grip = true; audio.play('tap'); }
      else if (me.grip && pulled(hand, kids) && me.at < HOLDS - 1) {
        me.grip = false; me.at++; me.run++; me.best = Math.max(me.best, me.run); me.top = Math.max(me.top, me.at);
        const pts = hold.gold ? 50 : 10; me.score += pts; audio.play(hold.gold ? 'perfect' : 'coin', hold.gold ? 0 : me.run % 12);
        this.fx.burst(at, { colors: hold.gold ? ['#ffd02e', '#ffffff'] : ['#7ed957', '#ffffff'], count: hold.gold ? 28 : 9, speed: 5 });
        if (hold.gold) hud.pop(`Golden leaf! +${pts}`, stage.toScreen(at, view), '#ffd02e', true);
      }
      this.acorn(me, i, x, dt, t, rand);
      hud.score(i, me.score); hud.note(i, `${me.at} m up`);
    });
    this.fx.update(dt);
    if (t >= LENGTH) {
      this.over = true; players.forEach((_, i) => hud.prompt(i, ''));
      this.ctx.finish(this.people.map((p) => p.score), `${Math.max(...this.people.map((p) => p.top))} metres up`);
    }
  }

  /** Every so often an acorn comes down where the player is hanging. A red stripe shows where. */
  private acorn(me: Climber, i: number, x: number, dt: number, t: number, rand: () => number) {
    const { hud, audio, stage, kids, pro } = this.ctx, view = this.people.length > 1 ? i : 0, warn = tier(this.ctx, 2.4, 1.6, 0.95);
    if (!me.drop) {
      if (t < me.next || t > LENGTH - 4) return;
      me.drop = { x, t: 0, hit: false }; audio.play('whistle');
      // In Pro the whistle is all the warning there is.
      if (!pro) hud.pop('Acorn! Step aside', stage.toScreen(this.p.set(x, me.y + 5, 0), view), '#fff', true); hud.speak('Step aside');
    }
    const d = me.drop; d.t += dt;
    // It passes the player's head when the warning runs out.
    me.warn.visible = !pro && d.t < warn; me.warn.position.set(d.x, me.y + 4, 0.4); (me.warn.material as THREE.MeshBasicMaterial).opacity = 0.22 + Math.sin(d.t * 14) * 0.12;
    const fall = d.t - warn; me.nut.visible = fall > -0.6; me.nut.position.set(d.x, me.y + 3.1 - fall * 14, 0.5); me.nut.rotation.z += dt * 6;
    // By the time the camera has shown it, they had this long to get out of the way.
    const seen = fall - Math.min(0.2, this.ctx.players[i].motion.late);
    if (!d.hit && seen > 0 && seen < 0.15 && Math.abs(x - d.x) < (kids ? 0.6 : 0.8)) {
      d.hit = true; me.run = 0; me.grip = false; me.at = Math.max(0, me.at - tier(this.ctx, 1, 2, 5)); me.avatar.flash('#ff3b2f', 0.5); audio.play('hit');
      hud.pop('Bonk! You slipped', stage.toScreen(this.p.set(x, me.y + 4.4, 0), view), '#fff', true);
      this.fx.burst({ x, y: me.y + 3, z: 0.5 }, { colors: ['#c98742', '#ffffff'], count: 20, speed: 7 });
    }
    if (fall > 0.9) {
      if (!d.hit) { me.score += 20; audio.play('good'); hud.pop('Dodged! +20', stage.toScreen(this.p.set(x, me.y + 4.4, 0), view), '#fff'); }
      me.drop = null; me.nut.visible = me.warn.visible = false; me.next = t + tier(this.ctx, 9 + rand() * 4, 6.5 + rand() * 4, 1.6 + rand() * 1.8);
    }
  }
}

export const climb: GameInfo = {
  id: 'climb', title: 'Beanstalk', tagline: 'Climb hand over hand, up past the clouds', color: '#7ed957', ink: '#0d2a08', length: '60 seconds', split: true,
  moves: [{ icon: 'climb', text: 'Reach up with the hand by the glowing leaf' }, { icon: 'dribble', text: 'Pull it down to climb' }, { icon: 'side', text: 'Step aside when an acorn falls' }],
  create: (ctx) => new Climb(ctx),
};
