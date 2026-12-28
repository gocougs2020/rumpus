import * as THREE from 'three';
import { SONGS } from '../engine/audio';
import { Avatar, type Kit } from '../engine/avatar';
import { Particles } from '../engine/particles';
import { ball, box, camera, damp, gradient, lights, mesh, paint, tube, vinyl } from '../engine/stage';
import { restPose, type Pose } from '../motion/skeleton';
import type { Side } from '../motion/types';
import { Pump, pumpDepth } from './moves';
import { byLevel, tier } from './level';
import type { Game, GameContext, GameInfo } from './types';

const LENGTH = 90, R = 0.38, RIM = { y: 6, z: -12.4, r: 0.78 }, SPOT = -4.6;
/** Where a pass arrives, from the middle of the player: an easy reach out to the side. */
const CATCH = { x: 1.42, y: 2.5 };
const GREEN = '#2fd08a';

export type Shot = 'swish' | 'good' | 'miss';
/**
 * How well a jump shot was timed.
 * @param off seconds between leaving the floor and the light turning full green; negative is early.
 */
export function judgeShot(off: number, kids: boolean, pro = false): Shot {
  const by = Math.abs(off);
  return by <= byLevel(kids, pro, 0.26, 0.15, 0.1) ? 'swish' : by <= byLevel(kids, pro, 0.55, 0.36, 0.2) ? 'good' : 'miss';
}
/** How long the ring takes to close on the hoop. */
export const sweep = (kids: boolean, pro = false) => byLevel(kids, pro, 2.5, 2, 1.25);
/** Seconds from the nearest green light, for a jump this far into the shooting. Before the green is negative. */
export function offGreen(t: number, kids: boolean, pro = false) {
  const s = sweep(kids, pro), p = t % s;
  // The very start of the first sweep has no green behind it.
  return p > s / 2 || t < s ? p - s : p;
}
/** How many dribbles it takes to get near enough to shoot. */
export const dribbles = (kids: boolean, pro = false) => byLevel(kids, pro, 3, 4, 5);

type Phase = 'pass' | 'dribble' | 'shoot' | 'flight' | 'lost';
interface Baller {
  avatar: Avatar; mates: Record<Side, Avatar>; home: number; z: number; phase: Phase; t: number; side: Side;
  ball: THREE.Mesh; mark: THREE.Mesh; markMat: THREE.MeshBasicMaterial;
  ring: THREE.Mesh; ringMat: THREE.MeshBasicMaterial; board: THREE.MeshStandardMaterial; net: THREE.Mesh;
  pumps: Record<Side, Pump>; hand: Side; bounce: number; count: number;
  jump: number; off: number; from: THREE.Vector3; to: THREE.Vector3; shot: Shot; v: THREE.Vector3; landed: boolean;
  score: number; streak: number; made: number; shots: number; pose: Pose;
}

class Basketball implements Game {
  private fx: Particles;
  private people: Baller[];
  private cam: THREE.PerspectiveCamera;
  private crowd: THREE.InstancedMesh;
  private cheer = 0;
  private over = false;
  private p = new THREE.Vector3();
  private q = new THREE.Vector3();

  constructor(private ctx: GameContext) {
    const { stage, players, audio, hud, rand } = ctx, s = stage.scene, two = players.length > 1;
    s.background = gradient('#3a1c71', '#d76d77', '#ffaf7b'); s.fog = new THREE.Fog('#e58a78', 40, 90);
    lights(s, { sky: '#fff1e0', ground: '#ff9a5a', sun: '#fff0d0', from: [6, 14, 9], range: 17, fill: 2 });
    const court = mesh(new THREE.PlaneGeometry(44, 34), vinyl('#ffffff', { roughness: 0.6, map: paint(1408, 1088, (g, w, h) => {
      g.fillStyle = '#1f9e9a'; g.fillRect(0, 0, w, h); g.fillStyle = '#e8783a'; g.fillRect(90, 60, w - 180, h - 60);
      // Thirty-two pixels to a unit. The far edge of the floor is z = -20.
      const X = (x: number) => w / 2 + x * 32, Z = (z: number) => (z + 20) * 32;
      g.lineWidth = 7; g.strokeStyle = '#fff6e6';
      for (const x of two ? [-4.6, 4.6] : [0]) {
        g.fillStyle = '#1f9e9a'; g.fillRect(X(x - 2.4), Z(-14), 4.8 * 32, 8 * 32); g.strokeRect(X(x - 2.4), Z(-14), 4.8 * 32, 8 * 32);
        g.beginPath(); g.arc(X(x), Z(-6), 2.4 * 32, 0, Math.PI); g.stroke();
      }
      g.strokeRect(90, Z(-14), w - 180, 40 * 32);
    }) }), [0, 0, -3]);
    court.rotation.x = -Math.PI / 2; court.castShadow = false; s.add(court);
    // Stands at the far end, full of people who jump about when a shot goes in.
    const colors = ['#ff7a1a', '#ffd02e', '#ff9ec4', '#ffffff', '#38c8ff', '#8f6bff'], m = new THREE.Matrix4(), c = new THREE.Color();
    this.crowd = new THREE.InstancedMesh(new THREE.SphereGeometry(0.55, 10, 8), vinyl('#ffffff'), 200);
    for (let i = 0; i < 200; i++) {
      const row = Math.floor(i / 40);
      this.crowd.setMatrixAt(i, m.makeTranslation(((i % 40) - 19.5) * 1.3 + (row % 2) * 0.6, 1.8 + row * 1.15, -23 - row * 1.5));
      this.crowd.setColorAt(i, c.set(colors[(i * 5 + row) % colors.length]));
    }
    s.add(this.crowd);
    for (let r = 0; r < 5; r++) s.add(box(56, 1.15, 1.5, vinyl(r % 2 ? '#54246e' : '#45195c'), [0, 0.55 + r * 1.15, -23 - r * 1.5]));
    this.fx = new Particles(s);

    const skin = paint(256, 128, (g, w, h) => {
      g.fillStyle = '#f07a24'; g.fillRect(0, 0, w, h); g.strokeStyle = '#3a1a10'; g.lineWidth = 5;
      g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); for (const x of [0, 64, 128, 192, 256]) { g.moveTo(x, 0); g.lineTo(x, h); } g.stroke();
    });
    this.people = players.map((p, i) => this.join(p.kit, two ? (i ? 4.6 : -4.6) : 0, two, skin, rand() < 0.5 ? 'left' : 'right'));
    this.cam = camera(two ? 58 : 52, [0, 4.7, two ? 11 : 10.4], [0, 2.8, -7]);
    stage.views = [{ camera: this.cam }];
    audio.music(SONGS.box);
    hud.say('Reach out and catch!', 1.8);
  }

  private join(kit: Kit, home: number, two: boolean, skin: THREE.Texture, side: Side): Baller {
    const s = this.ctx.stage.scene, wide = two ? 2.9 : 5.2, post = vinyl('#2b2350');
    const mate = (at: Side, number: string) => {
      const a = new Avatar(s, { ...kit, body: at === 'left' ? '#8fd9c4' : '#c9a7ff' }, 1, number);
      a.group.position.set(home + (at === 'left' ? -wide : wide), 0, -5.6); return a;
    };
    const board = vinyl('#ffffff', { roughness: 0.3, emissive: GREEN, emissiveIntensity: 0 });
    s.add(tube(0.22, 7, post, [home, 3.5, RIM.z - 2.2]), box(0.25, 0.25, 1.5, post, [home, 6.7, RIM.z - 1.6]), box(4, 2.7, 0.2, board, [home, 7, RIM.z - 0.9]));
    const line = new THREE.MeshBasicMaterial({ color: '#ff4f5e' });
    for (const [w, h, x, y] of [[1.5, 0.1, 0, 7.5], [1.5, 0.1, 0, 6.4], [0.1, 1.2, -0.7, 6.95], [0.1, 1.2, 0.7, 6.95]] as const) s.add(mesh(new THREE.PlaneGeometry(w, h), line, [home + x, y, RIM.z - 0.78], false));
    const rim = mesh(new THREE.TorusGeometry(RIM.r, 0.08, 10, 30), vinyl('#ff4f1a'), [home, RIM.y, RIM.z]); rim.rotation.x = Math.PI / 2; s.add(rim);
    const string = paint(256, 128, (g, w, h) => {
      g.strokeStyle = '#ffffff'; g.lineWidth = 7;
      for (let x = -h; x < w + h; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + h, h); g.moveTo(x + h, 0); g.lineTo(x, h); g.stroke(); }
    });
    const net = mesh(new THREE.CylinderGeometry(RIM.r, RIM.r * 0.6, 1.15, 20, 1, true), new THREE.MeshBasicMaterial({ map: string, transparent: true, side: THREE.DoubleSide, depthWrite: false }), [home, RIM.y - 0.6, RIM.z], false); s.add(net);
    const glow = () => new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, depthTest: false, side: THREE.DoubleSide });
    const ringMat = glow(), ring = mesh(new THREE.RingGeometry(0.9, 1, 44), ringMat, [home, RIM.y, RIM.z + 0.2], false); ring.renderOrder = 5; ring.visible = false;
    const markMat = glow(), mark = mesh(new THREE.RingGeometry(0.88, 1, 36), markMat, [0, 0, 0], false); mark.renderOrder = 5; mark.visible = false;
    const b = ball(R, vinyl('#ffffff', { map: skin, roughness: 0.6 }), [home, 1, -5]);
    s.add(ring, mark, b);
    return {
      avatar: new Avatar(s, kit, -1), mates: { left: mate('left', '7'), right: mate('right', '8') }, home, z: 0, phase: 'pass', t: -0.6, side,
      ball: b, mark, markMat, ring, ringMat, board, net, pumps: { left: new Pump(), right: new Pump() }, hand: 'right', bounce: -1, count: 0,
      jump: -9, off: 0, from: new THREE.Vector3(), to: new THREE.Vector3(), shot: 'miss', v: new THREE.Vector3(), landed: false,
      score: 0, streak: 0, made: 0, shots: 0, pose: restPose(),
    };
  }

  private go(me: Baller, phase: Phase) {
    me.phase = phase; me.t = 0; me.mark.visible = phase === 'pass'; me.ring.visible = phase === 'shoot'; me.jump = -9;
    if (phase !== 'shoot') me.board.emissiveIntensity = 0;
    if (phase === 'dribble') { me.count = 0; me.bounce = -1; }
    if (phase === 'pass') me.side = this.ctx.rand() < 0.5 ? 'left' : 'right';
  }

  update(dt: number, t: number) {
    const { players, hud, kids, pro } = this.ctx, late = t >= LENGTH;
    hud.time(LENGTH - t);
    // Time is up: people can still move about, but nothing more is asked of them or counted.
    if (this.over) { this.people.forEach((me, i) => me.avatar.update(players[i].motion.pose, dt, { x: 0 })); this.fx.update(dt); return; }
    this.cheer = Math.max(0, this.cheer - dt);
    this.crowd.position.y = this.cheer ? Math.abs(Math.sin(t * 13)) * 0.5 * Math.min(1, this.cheer * 2) : Math.sin(t * 2.4) * 0.05;
    let mean = 0;
    this.people.forEach((me, i) => {
      const m = players[i].motion;
      me.t += dt;
      const goal = me.phase === 'pass' || me.phase === 'lost' ? 0 : me.phase === 'dribble' ? (SPOT * me.count) / dribbles(kids, pro) : SPOT;
      me.z = damp(me.z, goal, 5, dt); mean += me.z / this.people.length;
      me.avatar.group.position.set(me.home + THREE.MathUtils.clamp(m.pose.x * 0.9, -0.9, 0.9), 0, me.z);
      me.avatar.update(m.pose, dt, { x: 0 });
      this.teammates(me, dt);
      if (me.phase === 'pass') this.pass(me, i, dt);
      else if (me.phase === 'dribble') this.dribble(me, i, dt);
      else if (me.phase === 'shoot') this.shoot(me, i, dt);
      else if (me.phase === 'flight') this.flight(me, i, dt);
      else { this.drop(me, dt); if (me.t > (pro ? 0.4 : 1)) this.go(me, 'pass'); }
      me.net.scale.y = damp(me.net.scale.y, 1, 7, dt);
      hud.score(i, me.score); hud.note(i, me.streak >= 3 ? 'On fire! Double points' : me.streak > 1 ? `${me.streak} in a row` : '');
      if (me.streak >= 3 && Math.random() < dt * 26) this.fx.burst(me.ball.position, { colors: ['#ffd02e', '#ff4f1a'], count: 2, speed: 1.4, size: 0.12, gravity: -5, life: 0.5 });
    });
    this.cam.position.z = damp(this.cam.position.z, (this.people.length > 1 ? 11 : 10.4) + mean * 0.55, 4, dt);
    this.fx.update(dt);
    // A shot already in the air when time runs out still counts.
    if (late && this.people.every((p) => p.phase !== 'flight')) {
      this.over = true; this.people.forEach((p, i) => { hud.prompt(i, ''); p.mark.visible = p.ring.visible = false; });
      const made = this.people.reduce((n, p) => n + p.made, 0), shots = this.people.reduce((n, p) => n + p.shots, 0);
      this.ctx.finish(this.people.map((p) => p.score), `${made} of ${shots} shots went in`);
    }
  }

  /** The one with the ball holds it out, then pushes it across. The other waits with their hands ready. */
  private teammates(me: Baller, dt: number) {
    for (const side of ['left', 'right'] as const) {
      const a = me.mates[side], has = me.phase === 'pass' && me.side === side, push = has && me.t > this.wind() ? 1 : has ? 0.25 : 0;
      for (const [arm, s] of [[me.pose.left, -1], [me.pose.right, 1]] as const) {
        arm.upper = { x: s * 0.2, y: has ? -0.55 + push * 0.45 : -0.9, f: has ? 0.7 : 0.35 };
        arm.lower = { x: -s * 0.18, y: has ? 0.15 : 0.1, f: 0.95 };
      }
      me.pose.crouch = has ? 0.12 : 0.05;
      a.group.rotation.y = side === 'left' ? 0.5 : -0.5;
      a.update(me.pose, dt, {}, true);
    }
  }
  private wind() { return tier(this.ctx, 1.2, 0.8, 0.35); }

  private pass(me: Baller, i: number, dt: number) {
    const { kids, hud, audio, stage } = this.ctx, wind = this.wind(), fly = tier(this.ctx, 1.05, 0.75, 0.5), k = (me.t - wind) / fly, s = me.side === 'left' ? -1 : 1;
    const x = me.home + s * CATCH.x, held = this.q.copy(me.mates[me.side].at('lHand', this.p)).add(me.mates[me.side].at('rHand', this.p)).multiplyScalar(0.5); held.z += 0.35;
    me.mark.position.set(x, CATCH.y, 0.1); me.mark.scale.setScalar(0.55 + Math.max(0, 1 - Math.max(0, me.t) / (wind + fly)) * 1.4);
    // In Pro there's no ring to show where it's coming.
    if (this.ctx.pro) me.mark.visible = false;
    me.markMat.color.set(k > 0.75 ? GREEN : '#ffffff');
    hud.prompt(i, me.side === 'left' ? '← Catch on your left' : 'Catch on your right →', k > 0.6 ? 'go' : '');
    if (k < 0) { me.ball.position.copy(held); me.from.copy(held); return; }
    if (me.t - dt < wind) audio.play('throw');
    me.ball.position.lerpVectors(me.from, this.p.set(x, CATCH.y, 0), Math.min(k, 1.7)); me.ball.position.y += Math.sin(Math.min(1, k) * Math.PI) * 0.7;
    me.ball.rotation.x += dt * 9;
    if (k < (kids ? 0.8 : 0.88)) return;
    for (const side of [me.side, me.side === 'left' ? 'right' : 'left'] as const) {
      const at = me.avatar.at(side === 'left' ? 'lHand' : 'rHand', this.q);
      if (!this.ctx.players[i].motion.hands[side].visible || Math.hypot(at.x - x, at.y - CATCH.y) > (kids ? 1.05 : 0.82)) continue;
      me.hand = side; audio.play('mitt'); this.fx.ring(me.mark.position, GREEN, 1.7);
      hud.pop('Got it!', stage.toScreen(this.p.set(x, 3.6, 0)), '#fff');
      this.go(me, 'dribble'); return;
    }
    if (k > (kids ? 1.35 : 1.22) + Math.min(0.2, this.ctx.players[i].motion.late) / fly) {
      me.streak = 0; me.v.set(s * 4, 1, 7); audio.play('miss'); hud.pop('Missed the pass', stage.toScreen(this.p.set(x, 3.6, 0)), '#fff');
      this.go(me, 'lost');
    }
  }

  private dribble(me: Baller, i: number, dt: number) {
    const { kids, hud, audio, players } = this.ctx, m = players[i].motion, need = dribbles(kids, this.ctx.pro);
    hud.prompt(i, `Push down to dribble: ${me.count} of ${need}`);
    if (me.bounce >= 0) { me.bounce += dt / (this.ctx.pro ? 0.3 : 0.42); if (me.bounce >= 1) me.bounce = -1; }
    // Read both hands every frame, so neither forgets where it was.
    const pushed = (['left', 'right'] as const).filter((s) => me.pumps[s].read(m.hands[s], dt, pumpDepth(kids)));
    const thrown = m.events.find((e) => e.type === 'throw'), side = pushed[0] ?? (thrown?.type === 'throw' ? thrown.hand : undefined);
    // The ball has to be on its way back up before it can be pushed again.
    if (side && me.count < need && me.t > 0.25 && (me.bounce < 0 || me.bounce > 0.55)) {
      me.hand = side; me.bounce = 0; me.count++; audio.play('mitt');
      if (me.count % 2 === 0) audio.play('step');
    }
    const h = me.avatar.at(me.hand === 'left' ? 'lHand' : 'rHand', this.p), high = Math.max(1, Math.min(2.6, h.y) - 0.35);
    // Down to the floor and back to the hand. In between it stays in front of the hand.
    const y = me.bounce < 0 ? high : R + (high - R) * Math.abs(1 - 2 * me.bounce) ** 1.3;
    me.ball.position.set(damp(me.ball.position.x, h.x, 20, dt), y, h.z - 0.45); me.ball.rotation.x -= dt * 7;
    if (me.count >= need && me.bounce < 0) {
      this.go(me, 'shoot'); hud.speak('Jump and shoot');
    }
  }

  private shoot(me: Baller, i: number, dt: number) {
    const { kids, pro, hud, audio, players } = this.ctx, m = players[i].motion, s = sweep(kids, pro), off = offGreen(me.t, kids, pro), near = judgeShot(off, kids, pro);
    const l = me.avatar.at('lHand', this.p), r = me.avatar.at('rHand', this.q);
    me.ball.position.set((l.x + r.x) / 2, Math.max(1.4, (l.y + r.y) / 2 + 0.15), Math.min(l.z, r.z) - 0.4);
    me.ring.visible = off < 0.4 && !pro; me.ring.scale.setScalar(1.05 + (Math.max(0, -off) / s) * 2.6);
    me.ringMat.color.set(near === 'swish' ? GREEN : near === 'good' ? '#ffd02e' : '#ffffff');
    me.board.emissiveIntensity = near === 'swish' ? 0.75 : 0;
    hud.prompt(i, near === 'swish' ? 'Now!' : 'Jump with your hands up on green', near === 'swish' ? 'go' : '');
    if (off < 0 && off + dt >= 0) audio.play('tick', 5);
    // A jump is noticed a little after the feet leave the floor, and later still through a slow camera. It is judged by when they left.
    const sprung = m.events.find((e) => e.type === 'jump');
    if (sprung) { me.jump = me.t; me.off = offGreen(Math.max(0, me.t - Math.min(0.4, m.then() - sprung.occurredAt)), kids, pro); }
    const up = kids ? m.hands.left.raised || m.hands.right.raised : m.hands.left.raised && m.hands.right.raised;
    if (me.t - me.jump < 0.45 && up) {
      me.shot = judgeShot(me.off, kids, pro); me.shots++;
      me.from.copy(me.ball.position); me.from.y = Math.max(me.from.y, 4.6);
      const wide = me.shot === 'miss' ? (me.off < 0 ? -1 : 1) * RIM.r : me.shot === 'good' ? (me.off < 0 ? -1 : 1) * 0.4 : 0;
      me.to.set(me.home + wide, RIM.y + R * 0.6, RIM.z); audio.play('throw');
      hud.prompt(i, ''); this.go(me, 'flight'); me.landed = false;
      return;
    }
    if (me.jump > 0 && me.t - me.jump >= 0.45) {
      me.jump = -9; hud.pop('Hands up as you jump!', this.ctx.stage.toScreen(this.p.set(me.home, 4.8, me.z)), '#fff');
    }
    // Nobody can hold the ball for ever.
    if (me.t > s * tier(this.ctx, 6, 4, 3) + 0.6) {
      me.streak = 0; audio.play('whistle'); hud.pop('Too slow!', this.ctx.stage.toScreen(this.p.set(me.home, 4.8, me.z)), '#fff', true);
      me.v.set(0, 1, 3); this.go(me, 'lost');
    }
  }

  private flight(me: Baller, i: number, dt: number) {
    const { hud, audio, stage, players } = this.ctx, k = me.t / 0.95;
    if (k < 1) { me.ball.position.lerpVectors(me.from, me.to, k); me.ball.position.y += Math.sin(k * Math.PI) * 3; me.ball.rotation.x += dt * 8; return; }
    if (!me.landed) {
      me.landed = true;
      const at = stage.toScreen(this.p.set(me.home, RIM.y + 1.7, RIM.z)), rim = { x: me.home, y: RIM.y - 0.2, z: RIM.z + 0.4 };
      if (me.shot === 'miss') {
        me.streak = 0; audio.play('hit'); hud.pop(me.off < 0 ? 'Too early' : 'Too late', at, '#fff', true);
        me.v.set(Math.sign(me.to.x - me.home) * 3, 4.5, 4);
      } else {
        const swish = me.shot === 'swish', pts = (swish ? 3 : 2) * (me.streak >= 3 ? 2 : 1);
        me.streak++; me.made++; me.score += pts; this.cheer = 1.2; me.net.scale.y = swish ? 1.45 : 1.25;
        audio.play(swish ? 'perfect' : 'good'); audio.play('step');
        hud.pop(swish ? `Swish! +${pts}` : `It’s in! +${pts}`, at, players[i].kit.css, true);
        this.fx.burst(rim, { colors: ['#ffffff', '#ffd02e', GREEN], count: swish ? 34 : 16, speed: 7 }); this.fx.ring(rim, swish ? GREEN : '#ffd02e', 3);
        if (me.streak === 3) hud.say('On fire!', 1.1);
        me.ball.position.x = me.home; me.v.set(0, -3, 0.6);
      }
    }
    this.drop(me, dt);
    if (k > (this.ctx.pro ? 1.35 : 2)) this.go(me, 'pass');
  }

  /** A loose ball falls and bounces. */
  private drop(me: Baller, dt: number) {
    me.v.y -= 17 * dt; me.ball.position.addScaledVector(me.v, dt);
    if (me.ball.position.y < R) { me.ball.position.y = R; me.v.y = Math.abs(me.v.y) * 0.6; }
  }
}

export const basketball: GameInfo = {
  id: 'basketball', title: 'Buckets', tagline: 'Basketball: catch the pass, dribble, then jump and shoot', color: '#ff8f3f', ink: '#2a0f00', length: '90 seconds',
  moves: [{ icon: 'wide', text: 'Reach left or right to catch the pass' }, { icon: 'dribble', text: 'Push a hand down to dribble to the hoop' }, { icon: 'shoot', text: 'Jump with both hands up when the ring turns green' }],
  space: 'Check above your head: you’ll be jumping with your arms up.',
  create: (ctx) => new Basketball(ctx),
};
