import * as THREE from 'three';
import { SONGS } from '../engine/audio';
import { Avatar } from '../engine/avatar';
import { Particles } from '../engine/particles';
import { ball, box, camera, gradient, lights, mesh, paint, tube, vinyl } from '../engine/stage';
import { BONES, JOINTS, type JointName } from '../motion/skeleton';
import { sweepBodyAgainstTarget, type Part } from './sweep';
import { tier } from './level';
import type { Game, GameContext, GameInfo } from './types';

const LENGTH = 60, FROM = new THREE.Vector3(0, 1.4, -27), R = 0.42, GOAL_W = 8.6, GOAL_H = 4.9;

/** Everything a shot can be stopped with. */
const PARTS: Part[] = BONES.map(([a, b]) => ({ a, b, thick: b === 'lHand' || b === 'rHand' ? 0.36 : a === 'neck' ? 0.5 : 0.3 }));

interface Shot { o: THREE.Mesh; mark: THREE.Group; ring: THREE.Mesh; to: THREE.Vector3; t: number; time: number; bend: number; who: number; gold: boolean; done: boolean; v: THREE.Vector3; age: number }

class Goalie implements Game {
  private fx: Particles; private shots: Shot[] = []; private next = 1; private over = false; private saves = 0; private barrel: THREE.Group;
  private people: { avatar: Avatar; home: number; score: number; streak: number; x: number; was: Record<'lHand' | 'rHand', THREE.Vector3 | null> }[];
  private crowd: THREE.InstancedMesh;
  private cheer = 0;
  private past = new THREE.Vector3();
  private spots = Object.fromEntries(JOINTS.map((j) => [j, new THREE.Vector3()])) as Record<JointName, THREE.Vector3>;
  private skin = paint(256, 128, (g) => { g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 128); g.fillStyle = '#1b1840'; for (let i = 0; i < 12; i++) { g.beginPath(); g.arc(((i * 47) % 256), 18 + ((i * 41) % 96), 13, 0, 7); g.fill(); } });
  private ballGeo!: THREE.SphereGeometry;
  private dotGeo!: THREE.RingGeometry;
  private ringGeo!: THREE.RingGeometry;
  private ballMat!: THREE.MeshStandardMaterial;
  private goldMat!: THREE.MeshStandardMaterial;
  private markMat!: THREE.MeshBasicMaterial;
  private goldMarkMat!: THREE.MeshBasicMaterial;

  constructor(private ctx: GameContext) {
    const { stage, players, kids } = ctx, s = stage.scene, two = players.length > 1;
    const share = <T extends { userData: Record<string, unknown> }>(x: T) => { x.userData.shared = true; return x; };
    this.skin.userData.shared = true;
    this.ballGeo = share(new THREE.SphereGeometry(R * (kids ? 1.1 : 1), 20, 14));
    this.dotGeo = share(new THREE.RingGeometry(R * 0.85, R * 1.12, 28));
    this.ringGeo = share(new THREE.RingGeometry(0.93, 1.02, 36));
    this.ballMat = share(vinyl('#ffffff', { map: this.skin, roughness: 0.28 }));
    this.goldMat = share(vinyl('#ffd02e', { emissive: '#ffb300', emissiveIntensity: 0.4, roughness: 0.2 }));
    this.markMat = share(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, depthTest: false }));
    this.goldMarkMat = share(new THREE.MeshBasicMaterial({ color: '#ffd02e', transparent: true, opacity: 0.9, depthTest: false }));
    s.background = gradient('#2446e0', '#7fb2ff', '#cfe6ff'); s.fog = new THREE.Fog('#a9ccff', 50, 110);
    lights(s, { ground: '#7fc06a', from: [7, 14, 6], range: 17 });
    const pitch = mesh(new THREE.PlaneGeometry(120, 90), vinyl('#ffffff', { roughness: 0.92, map: paint(512, 512, (g, w, h) => { for (let i = 0; i < 10; i++) { g.fillStyle = i % 2 ? '#3fae54' : '#4bbd60'; g.fillRect(0, (i * h) / 10, w, h / 10 + 1); } }) }), [0, 0, -38]); pitch.rotation.x = -Math.PI / 2; pitch.castShadow = false; s.add(pitch);
    const line = new THREE.MeshBasicMaterial({ color: '#f4fff2' });
    s.add(mesh(new THREE.PlaneGeometry(60, 0.2), line, [0, 0.02, 0.2], false), mesh(new THREE.PlaneGeometry(26, 0.2), line, [0, 0.02, -11], false), mesh(new THREE.RingGeometry(5, 5.2, 50), line, [0, 0.02, -27], false));
    s.children.slice(-3).forEach((l) => { l.rotation.x = -Math.PI / 2; });
    // A crowd of coloured heads beyond the pitch that jumps to cheer on saves.
    this.crowd = new THREE.InstancedMesh(new THREE.SphereGeometry(0.62, 10, 8), vinyl('#ffffff'), 330);
    const m = new THREE.Matrix4(), c = new THREE.Color(), kit = ['#ff7a1a', '#ffd02e', '#ff9ec4', '#ffffff', '#2446e0', '#12a58d'];
    for (let i = 0; i < 330; i++) { const row = Math.floor(i / 55); m.makeTranslation(((i % 55) - 27) * 1.35 + (row % 2) * 0.6, 1.9 + row * 1.25, -50 - row * 1.6); this.crowd.setMatrixAt(i, m); this.crowd.setColorAt(i, c.set(kit[(i * 7 + row * 3) % 6])); }
    s.add(this.crowd, box(80, 1.7, 0.6, vinyl('#ff7a1a'), [0, 0.85, -47.5]));
    for (let r = 0; r < 6; r++) s.add(box(80, 1.2, 1.7, vinyl('#1c2f8f'), [0, 0.6 + r * 1.25, -50 - r * 1.6]));
    this.barrel = new THREE.Group(); this.barrel.position.set(0, 1.4, -27.6);
    const pipe = tube(0.62, 2.4, vinyl('#ff5a93'), [0, 0, 0.5]); pipe.rotation.x = Math.PI / 2; const lip = mesh(new THREE.TorusGeometry(0.66, 0.16, 10, 26), vinyl('#ffd02e'), [0, 0, 1.7]);
    this.barrel.add(pipe, lip, ball(0.85, vinyl('#ff5a93'), [0, 0, -0.6])); s.add(this.barrel, box(2.2, 0.9, 1.6, vinyl('#1b1840'), [0, 0.45, -28]));
    this.fx = new Particles(s);

    const netTex = paint(128, 128, (g) => {
      g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 4;
      for (let i = 0; i <= 128; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 128); g.moveTo(0, i); g.lineTo(128, i); g.stroke(); }
    });
    netTex.wrapS = netTex.wrapT = THREE.RepeatWrapping; netTex.repeat.set(5, 2);
    const roofNetMat = new THREE.MeshBasicMaterial({ map: netTex, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false });
    const backNetMat = new THREE.MeshBasicMaterial({ map: netTex, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false });
    const sideNetTex = netTex.clone(); sideNetTex.needsUpdate = true; sideNetTex.repeat.set(2, 3);
    const sideNetMat = new THREE.MeshBasicMaterial({ map: sideNetTex, transparent: true, opacity: 0.44, side: THREE.DoubleSide, depthWrite: false });

    this.people = players.map((p, i) => {
      const home = two ? (i ? 4.9 : -4.9) : 0, post = vinyl('#ffffff', { roughness: 0.25 }), backPost = vinyl('#dce7f5', { roughness: 0.35 }), depth = 2.2;
      for (const x of [-1, 1]) {
        const px = home + (x * GOAL_W) / 2;
        s.add(tube(0.13, GOAL_H, post, [px, GOAL_H / 2, 0.4]));
        // Back corner stanchion posts and top side rails frame the 3D goal box cleanly.
        s.add(tube(0.065, GOAL_H, backPost, [px, GOAL_H / 2, 0.4 + depth]));
        const topRail = tube(0.065, depth, backPost, [px, GOAL_H, 0.4 + depth / 2]);
        topRail.rotation.x = Math.PI / 2; s.add(topRail);
        const sideNet = mesh(new THREE.PlaneGeometry(depth, GOAL_H), sideNetMat, [px, GOAL_H / 2, 0.4 + depth / 2], false);
        sideNet.rotation.y = Math.PI / 2; s.add(sideNet);
      }
      const bar = tube(0.13, GOAL_W + 0.26, post, [home, GOAL_H, 0.4]); bar.rotation.z = Math.PI / 2; s.add(bar);
      const backBar = tube(0.065, GOAL_W + 0.13, backPost, [home, GOAL_H, 0.4 + depth]); backBar.rotation.z = Math.PI / 2; s.add(backBar);
      const topNet = mesh(new THREE.PlaneGeometry(GOAL_W, depth), roofNetMat, [home, GOAL_H, 0.4 + depth / 2], false);
      topNet.rotation.x = Math.PI / 2; s.add(topNet);
      const backNet = mesh(new THREE.PlaneGeometry(GOAL_W, GOAL_H), backNetMat, [home, GOAL_H / 2, 0.4 + depth], false);
      s.add(backNet);
      return { avatar: new Avatar(s, p.kit, -1), home, score: 0, streak: 0, x: home, was: { lHand: null, rHand: null } };
    });
    stage.views = [{ camera: two ? camera(56, [0, 4.6, 12.5], [0, 2.1, -6]) : camera(52, [0, 4, 8.8], [0, 2.1, -8]) }];
    ctx.audio.music(SONGS.match);
  }

  private fire(who: number, heat: number) {
    const { rand, stage, audio, kids, pro } = this.ctx, gold = rand() < (kids ? 0.18 : 0.12), home = this.people[who].home;
    const to = new THREE.Vector3(home + (rand() * 2 - 1) * (GOAL_W / 2 - (kids ? 1.45 : 1.1)), 0.65 + rand() * (GOAL_H - (kids ? 1.85 : 1.5)), 0);
    const o = mesh(this.ballGeo, gold ? this.goldMat : this.ballMat, [FROM.x, FROM.y, FROM.z]);
    // In Pro there's nothing to say where it's going. It has to be read off the cannon and the ball.
    const mark = new THREE.Group(), mat = gold ? this.goldMarkMat : this.markMat;
    const dot = mesh(this.dotGeo, mat, [0, 0, 0], false), ring = mesh(this.ringGeo, mat, [0, 0, 0], false);
    dot.renderOrder = ring.renderOrder = 4; mark.add(dot, ring); mark.position.copy(to); mark.visible = !pro; stage.scene.add(o, mark);
    this.shots.push({ o, mark, ring, to, t: 0, time: tier(this.ctx, 2.25 - heat * 0.45, 1.65 - heat * 0.6, 1.3 - heat * 0.4), bend: pro || heat > 0.35 ? (rand() - 0.5) * tier(this.ctx, 3, 7, 10) : 0, who, gold, done: false, v: new THREE.Vector3(), age: 0 });
    this.barrel.lookAt(to.x, to.y + 1, 0); audio.play('throw', -5);
    this.fx.burst({ x: 0, y: 1.6, z: -25.5 }, { colors: ['#fff', '#ffd02e'], count: 8, speed: 5, size: 0.3 });
  }

  dispose() {
    for (const g of [this.ballGeo, this.dotGeo, this.ringGeo]) g.dispose();
    for (const m of [this.ballMat, this.goldMat, this.markMat, this.goldMarkMat]) m.dispose();
    this.skin.dispose();
  }

  update(dt: number, t: number) {
    const { players, hud, audio, stage, rand, kids, pro } = this.ctx, left = LENGTH - t, heat = t / LENGTH;
    hud.time(left); this.next -= dt;
    if (this.cheer > 0) {
      this.cheer = Math.max(0, this.cheer - dt);
      this.crowd.position.y = Math.abs(Math.sin(t * 14)) * 0.45 * Math.min(1, this.cheer * 2);
    } else this.crowd.position.y = Math.sin(t * 2.5) * 0.05;

    if (this.next <= 0 && left > 2) {
      players.forEach((_, i) => { if (players.length === 1 || rand() < 0.72) this.fire(i, heat); });
      this.next = tier(this.ctx, 2.1 - heat * 0.4, 1.75 - heat * 0.55, 0.95 - heat * 0.35) + rand() * tier(this.ctx, 0.35, 0.35, 0.2);
      // Two close together. In Pro they come in threes and fours as well.
      if (!kids && (pro ? rand() < 0.3 + heat * 0.25 : heat > 0.45 && rand() < 0.25)) this.next = pro ? 0.24 : 0.55;
    }
    this.people.forEach((me, i) => {
      const m = players[i].motion;
      me.x = me.home + m.across(2.3, 3);
      me.avatar.group.position.x = me.x; me.avatar.update(m.pose, dt, { x: 0 });
      hud.score(i, me.score); hud.note(i, me.streak > 2 ? `${me.streak} saves in a row` : '');
    });
    const earlyK = kids ? 0.82 : 0.93;
    const lateK = kids ? 1.14 : 1.0;
    for (const s of this.shots) {
      if (s.done) { s.age += dt; s.v.y -= 16 * dt; s.o.position.addScaledVector(s.v, dt); if (s.o.position.y < R) { s.o.position.y = R; s.v.y = Math.abs(s.v.y) * 0.5; } continue; }
      s.t += dt / s.time; const k = Math.min(1, s.t);
      s.o.position.lerpVectors(FROM, s.to, k); s.o.position.x += Math.sin(k * Math.PI) * s.bend; s.o.position.y += Math.sin(k * Math.PI) * 1.5; s.o.rotation.x += dt * 11;
      // It carries on past them while the camera has its say.
      if (s.t > 1) s.o.position.addScaledVector(this.past.subVectors(s.to, FROM), s.t - 1);
      s.ring.scale.setScalar(Math.max(R, (1 - k) * 2.3 + R));
      // Early & late save grace window absorbs camera lag and rewards young players' timing.
      const close = s.t > earlyK, me = this.people[s.who];
      if (close && this.touches(me, s.to, kids ? 0.34 : 0)) {
        s.done = true; stage.scene.remove(s.mark); me.streak++; this.saves++; this.cheer = 0.9;
        const pts = (s.gold ? 30 : 10) + Math.min(10, me.streak - 1); me.score += pts;
        s.v.set((s.to.x - me.x) * 3 + (rand() - 0.5) * 5, 7 + rand() * 4, -15); audio.play('save'); if (s.gold) audio.play('perfect');
        this.fx.burst(s.to, { colors: ['#fff', '#ffd02e'], count: 20, speed: 7 });
        this.fx.ring(s.to, s.gold ? '#ffd02e' : '#ffffff', 2.2);
        hud.pop(`Save! +${pts}`, stage.toScreen(s.to), players[s.who].kit.css, s.gold);
      // A hand that got there in time is seen a moment later, so wait for it before calling a goal.
      } else if (s.t >= lateK + Math.min(0.2, players[s.who].motion.late) / s.time) {
        s.done = true; stage.scene.remove(s.mark); me.streak = 0; s.v.set(0, 0.5, 7); audio.play('goal'); hud.pop('Goal', stage.toScreen(s.to), '#fff');
      }
    }
    for (const me of this.people) for (const h of ['lHand', 'rHand'] as const) me.was[h] = me.avatar.at(h, me.was[h] ?? new THREE.Vector3());
    this.shots = this.shots.filter((s) => s.age < 1.3 || (stage.scene.remove(s.o), false));
    this.fx.update(dt);
    if (left <= 0 && !this.over) { this.over = true; this.ctx.finish(this.people.map((p) => p.score), `${this.saves} saves`); }
  }

  private touches(me: Goalie['people'][number], p: THREE.Vector3, extra = 0) {
    for (const j of JOINTS) me.avatar.at(j, this.spots[j]);
    const hands = (['lHand', 'rHand'] as const).map((h) => ({ path: { from: me.was[h] ?? this.spots[h], to: this.spots[h] }, thick: 0.55 }));
    return sweepBodyAgainstTarget(this.spots, PARTS, p, R + extra, hands);
  }
}

export const goalie: GameInfo = {
  id: 'goalie', title: 'Super Save', tagline: 'Block every shot with whatever you’ve got', color: '#4bbd60', ink: '#052610', length: '60 seconds',
  moves: [{ icon: 'reach', text: 'Reach a hand to the white ring' }, { icon: 'side', text: 'Step sideways to cover the corners' }, { icon: 'duck', text: 'Get low for ground shots' }],
  create: (ctx) => new Goalie(ctx),
};
