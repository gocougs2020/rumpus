import * as THREE from 'three';
import { SONGS } from '../engine/audio';
import { Avatar } from '../engine/avatar';
import { Particles } from '../engine/particles';
import { ball, box, camera, gradient, lights, mesh, paint, tube, vinyl } from '../engine/stage';
import { BONES } from '../motion/skeleton';
import type { Game, GameContext, GameInfo } from './types';

const LENGTH = 60, FROM = new THREE.Vector3(0, 1.4, -27), R = 0.42, GOAL_W = 8.6, GOAL_H = 4.9;

interface Shot { o: THREE.Mesh; mark: THREE.Group; ring: THREE.Mesh; to: THREE.Vector3; t: number; time: number; bend: number; who: number; gold: boolean; done: boolean; v: THREE.Vector3; age: number }

class Goalie implements Game {
  private fx: Particles; private shots: Shot[] = []; private next = 1; private over = false; private saves = 0; private barrel: THREE.Group;
  private people: { avatar: Avatar; home: number; score: number; streak: number; x: number }[];
  private skin = paint(256, 128, (g) => { g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 128); g.fillStyle = '#1b1840'; for (let i = 0; i < 12; i++) { g.beginPath(); g.arc(((i * 47) % 256), 18 + ((i * 41) % 96), 13, 0, 7); g.fill(); } });

  constructor(private ctx: GameContext) {
    const { stage, players } = ctx, s = stage.scene, two = players.length > 1;
    s.background = gradient('#2446e0', '#7fb2ff', '#cfe6ff'); s.fog = new THREE.Fog('#a9ccff', 50, 110);
    lights(s, { ground: '#7fc06a', from: [7, 14, 6], range: 17 });
    const pitch = mesh(new THREE.PlaneGeometry(120, 90), vinyl('#ffffff', { roughness: 1, map: paint(512, 512, (g, w, h) => { for (let i = 0; i < 10; i++) { g.fillStyle = i % 2 ? '#3fae54' : '#4bbd60'; g.fillRect(0, (i * h) / 10, w, h / 10 + 1); } }) }), [0, 0, -38]); pitch.rotation.x = -Math.PI / 2; pitch.castShadow = false; s.add(pitch);
    const line = new THREE.MeshBasicMaterial({ color: '#f4fff2' });
    s.add(mesh(new THREE.PlaneGeometry(60, 0.2), line, [0, 0.02, 0.2], false), mesh(new THREE.PlaneGeometry(26, 0.2), line, [0, 0.02, -11], false), mesh(new THREE.RingGeometry(5, 5.2, 50), line, [0, 0.02, -27], false));
    s.children.slice(-3).forEach((l) => { l.rotation.x = -Math.PI / 2; });
    // A crowd of coloured heads beyond the pitch.
    const crowd = new THREE.InstancedMesh(new THREE.SphereGeometry(0.62, 10, 8), vinyl('#ffffff'), 330), m = new THREE.Matrix4(), c = new THREE.Color(), kit = ['#ff7a1a', '#ffd02e', '#ff9ec4', '#ffffff', '#2446e0', '#12a58d'];
    for (let i = 0; i < 330; i++) { const row = Math.floor(i / 55); m.makeTranslation(((i % 55) - 27) * 1.35 + (row % 2) * 0.6, 1.9 + row * 1.25, -50 - row * 1.6); crowd.setMatrixAt(i, m); crowd.setColorAt(i, c.set(kit[(i * 7 + row * 3) % 6])); }
    s.add(crowd, box(80, 1.7, 0.6, vinyl('#ff7a1a'), [0, 0.85, -47.5]));
    for (let r = 0; r < 6; r++) s.add(box(80, 1.2, 1.7, vinyl('#1c2f8f'), [0, 0.6 + r * 1.25, -50 - r * 1.6]));
    this.barrel = new THREE.Group(); this.barrel.position.set(0, 1.4, -27.6);
    const pipe = tube(0.62, 2.4, vinyl('#ff5a93'), [0, 0, 0.5]); pipe.rotation.x = Math.PI / 2; const lip = mesh(new THREE.TorusGeometry(0.66, 0.16, 10, 26), vinyl('#ffd02e'), [0, 0, 1.7]);
    this.barrel.add(pipe, lip, ball(0.85, vinyl('#ff5a93'), [0, 0, -0.6])); s.add(this.barrel, box(2.2, 0.9, 1.6, vinyl('#1b1840'), [0, 0.45, -28]));
    this.fx = new Particles(s);
    this.people = players.map((p, i) => {
      const home = two ? (i ? 4.9 : -4.9) : 0, post = vinyl('#ffffff');
      for (const x of [-1, 1]) s.add(tube(0.13, GOAL_H, post, [home + (x * GOAL_W) / 2, GOAL_H / 2, 0.4]));
      const bar = tube(0.13, GOAL_W + 0.26, post, [home, GOAL_H, 0.4]); bar.rotation.z = Math.PI / 2; s.add(bar);
      return { avatar: new Avatar(s, p.kit, -1, String(i + 1)), home, score: 0, streak: 0, x: home };
    });
    stage.views = [{ camera: two ? camera(56, [0, 4.6, 12.5], [0, 2.1, -6]) : camera(52, [0, 4, 8.8], [0, 2.1, -8]) }];
    ctx.audio.music(SONGS.match);
  }

  private fire(who: number, heat: number) {
    const { rand, stage, audio } = this.ctx, gold = rand() < 0.12, home = this.people[who].home;
    const to = new THREE.Vector3(home + (rand() * 2 - 1) * (GOAL_W / 2 - 1.1), 0.6 + rand() * (GOAL_H - 1.5), 0);
    const o = mesh(new THREE.SphereGeometry(R, 22, 16), vinyl(gold ? '#ffd02e' : '#ffffff', gold ? { emissive: '#ffb300', emissiveIntensity: 0.4 } : { map: this.skin }), [FROM.x, FROM.y, FROM.z]);
    const mark = new THREE.Group(), mat = new THREE.MeshBasicMaterial({ color: gold ? '#ffd02e' : '#ffffff', transparent: true, opacity: 0.9, depthTest: false });
    const dot = mesh(new THREE.RingGeometry(R * 0.85, R * 1.12, 32), mat, [0, 0, 0], false), ring = mesh(new THREE.RingGeometry(0.93, 1.02, 40), mat, [0, 0, 0], false);
    dot.renderOrder = ring.renderOrder = 4; mark.add(dot, ring); mark.position.copy(to); stage.scene.add(o, mark);
    this.shots.push({ o, mark, ring, to, t: 0, time: 1.65 - heat * 0.6, bend: heat > 0.35 ? (rand() - 0.5) * 7 : 0, who, gold, done: false, v: new THREE.Vector3(), age: 0 });
    this.barrel.lookAt(to.x, to.y + 1, 0); audio.play('throw', -5);
    this.fx.burst({ x: 0, y: 1.6, z: -25.5 }, { colors: ['#fff', '#ffd02e'], count: 8, speed: 5, size: 0.3 });
  }

  update(dt: number, t: number) {
    const { players, hud, audio, stage, rand } = this.ctx, left = LENGTH - t, heat = t / LENGTH;
    hud.time(left); this.next -= dt;
    if (this.next <= 0 && left > 2) {
      players.forEach((_, i) => { if (players.length === 1 || rand() < 0.72) this.fire(i, heat); });
      this.next = 1.75 - heat * 0.55 + rand() * 0.35;
      if (heat > 0.45 && rand() < 0.25) this.next = 0.55;
    }
    this.people.forEach((me, i) => {
      const m = players[i].motion;
      me.x = me.home + THREE.MathUtils.clamp(m.pose.x * 2.3, -3, 3);
      me.avatar.group.position.x = me.x; me.avatar.update(m.pose, dt, { x: 0 });
      hud.score(i, me.score); hud.note(i, me.streak > 2 ? `${me.streak} saves in a row` : '');
    });
    for (const s of this.shots) {
      if (s.done) { s.age += dt; s.v.y -= 16 * dt; s.o.position.addScaledVector(s.v, dt); if (s.o.position.y < R) { s.o.position.y = R; s.v.y = Math.abs(s.v.y) * 0.5; } continue; }
      s.t += dt / s.time; const k = Math.min(1, s.t);
      s.o.position.lerpVectors(FROM, s.to, k); s.o.position.x += Math.sin(k * Math.PI) * s.bend; s.o.position.y += Math.sin(k * Math.PI) * 1.5; s.o.rotation.x += dt * 11;
      s.ring.scale.setScalar(Math.max(R, (1 - k) * 2.3 + R));
      // Reach early, so a hand already in place counts even if tracking lags a little.
      const close = k > 0.93, me = this.people[s.who];
      if (close && this.touches(me.avatar, s.to)) {
        s.done = true; stage.scene.remove(s.mark); me.streak++; this.saves++;
        const pts = (s.gold ? 30 : 10) + Math.min(10, me.streak - 1); me.score += pts;
        s.v.set((s.to.x - me.x) * 3 + (rand() - 0.5) * 5, 7 + rand() * 4, -15); audio.play('save'); if (s.gold) audio.play('perfect');
        this.fx.burst(s.to, { colors: ['#fff', '#ffd02e'], count: 20, speed: 7 }); hud.pop(`Save! +${pts}`, stage.toScreen(s.to), players[s.who].kit.css, s.gold);
      } else if (k >= 1) {
        s.done = true; stage.scene.remove(s.mark); me.streak = 0; s.v.set(0, 0.5, 7); audio.play('goal'); hud.pop('Goal', stage.toScreen(s.to), '#fff');
      }
    }
    this.shots = this.shots.filter((s) => s.age < 1.3 || (stage.scene.remove(s.o), false));
    this.fx.update(dt);
    if (left <= 0 && !this.over) { this.over = true; this.ctx.finish(this.people.map((p) => p.score), `${this.saves} saves`); }
  }

  private touches(a: Avatar, p: THREE.Vector3) {
    const from = new THREE.Vector3(), to = new THREE.Vector3(), near = new THREE.Vector3(), q = p.clone().setZ(0), flat = (v: THREE.Vector3) => v.setZ(0);
    const seg = new THREE.Line3();
    for (const [x, y] of BONES) {
      flat(a.at(x, from)); flat(a.at(y, to)); seg.set(from, to).closestPointToPoint(q, true, near);
      const thick = y === 'lHand' || y === 'rHand' ? 0.36 : x === 'neck' ? 0.5 : 0.3;
      if (near.distanceTo(q) < thick + R) return true;
    }
    return Math.min(flat(a.at('lHand', from)).distanceTo(q), flat(a.at('rHand', to)).distanceTo(q)) < 0.55 + R;
  }
}

export const goalie: GameInfo = {
  id: 'goalie', title: 'Super Save', tagline: 'Block every shot with whatever you’ve got', color: '#4bbd60', ink: '#052610', length: '60 seconds',
  moves: [{ icon: 'reach', text: 'Reach a hand to the white ring' }, { icon: 'side', text: 'Step sideways to cover the corners' }, { icon: 'duck', text: 'Get low for ground shots' }],
  create: (ctx) => new Goalie(ctx),
};
