import * as THREE from 'three';
import { Avatar, demoPose, KITS } from '../engine/avatar';
import { Particles } from '../engine/particles';
import { ball, camera, gradient, lights, mesh, paint, vinyl, type Stage } from '../engine/stage';
import type { MotionInput } from '../motion/input';
import { restPose } from '../motion/skeleton';
import { calm } from './dom';

/** The painted court behind the menus, where the toy copies you. */
export class Court {
  private avatars: Avatar[]; private pose = restPose(); private fx: Particles; private cam: THREE.PerspectiveCamera; private party = 0; private live: boolean[];
  private floaters: { o: THREE.Object3D; baseY: number; phase: number }[] = [];
  /** @param place where the players stand across the screen, -1..1, on wide screens. */
  constructor(private stage: Stage, private input: MotionInput, private place: number, private back = 9.4, winner = -1) {
    stage.clear();
    const s = stage.scene;
    s.background = gradient('#1936c7', '#2b52f0', '#5a80ff');
    s.fog = new THREE.Fog('#2b52f0', 22, 58);
    lights(s, { sky: '#ffffff', ground: '#ff9a5a', rim: '#ffd9f2', from: [-4, 11, 8], range: 13, fill: 2.1, power: 1.9 });
    const floor = mesh(new THREE.PlaneGeometry(60, 30), vinyl('#ffffff', { roughness: 0.58, map: paint(2048, 1024, (g, w, h) => {
      const circle = (x: number, y: number, r: number, c: string) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
      g.fillStyle = '#ff7a1a'; g.fillRect(0, 0, w, h);
      circle(620, 560, 330, '#ff9ec4'); circle(1720, 760, 420, '#ffd02e');
      g.fillStyle = '#12a58d'; g.beginPath(); g.moveTo(980, 1024); g.lineTo(1300, 300); g.lineTo(1560, 1024); g.fill();
      circle(1290, 860, 150, '#ff9ec4'); circle(150, 940, 230, '#ffd02e');
      g.strokeStyle = '#ffffff'; g.lineWidth = 9;
      g.beginPath(); g.arc(620, 560, 200, 0, 7); g.stroke(); g.beginPath(); g.moveTo(0, 560); g.lineTo(w, 560); g.moveTo(1720, 0); g.lineTo(1720, h); g.moveTo(0, 330); g.lineTo(w, 330); g.stroke();
      g.beginPath(); g.arc(1720, 560, 300, 0, 7); g.stroke();
    }) }), [6.8, 0, -1.4]);
    floor.rotation.x = -Math.PI / 2; floor.castShadow = false; s.add(floor);
    // Soft geometric vinyl accents floating in the background add playful depth.
    const accents: [number, number, number, string, 'ball' | 'ring'][] = [
      [-9.5, 4.8, -11, '#ffd02e', 'ring'],
      [-2.5, 5.8, -14, '#ff9ec4', 'ball'],
      [7.5, 5.2, -13, '#12a58d', 'ring'],
      [12.5, 4.1, -11, '#ff7a1a', 'ball'],
    ];
    accents.forEach(([ax, ay, az, col, kind], idx) => {
      const o = kind === 'ring'
        ? mesh(new THREE.TorusGeometry(0.95, 0.24, 12, 28), vinyl(col, { roughness: 0.35 }), [ax, ay, az], false)
        : ball(0.75, vinyl(col, { roughness: 0.32 }), [ax, ay, az], 20);
      o.rotation.set(0.3 * idx, 0.5 * idx, 0.2);
      s.add(o);
      this.floaters.push({ o, baseY: ay, phase: idx * 1.6 });
    });
    // One toy for Player 1 and one for Player 2. Each stands where its player does.
    this.avatars = input.trackers.map((_, i) => new Avatar(s, KITS[i], 1));
    this.live = this.avatars.map(() => false);
    this.fx = new Particles(s, 260);
    this.cam = camera(40, [0, 2.9, back], [0, 1.95, 0]);
    stage.views = [{ camera: this.cam }];
    if (winner >= 0) this.party = 2.6;
  }

  update(dt: number, t: number) {
    const aspect = this.stage.width / this.stage.height, wide = this.stage.width >= 900;
    const n = this.avatars.length, back = this.back * (n > 1 && this.place < -0.6 ? 1.35 : 1), half = back * Math.tan((20 * Math.PI) / 180) * aspect;
    // On a phone the toy stands above the cards instead of beside them.
    this.cam.position.set(0, wide ? 2.9 : 2.2, wide ? back : this.back * 1.9);
    this.cam.lookAt(0, wide ? 1.95 : 0, 0);
    const x = wide ? half * this.place : 0;
    if (!calm()) {
      for (const f of this.floaters) {
        f.o.position.y = f.baseY + Math.sin(t * 1.2 + f.phase) * 0.35;
        f.o.rotation.y += dt * 0.35;
      }
    }
    this.avatars.forEach((a, rank) => {
      const i = n > 1 && this.input.lead === 1 ? 1 - rank : rank;
      const m = this.input.trackers[i], live = !!m && m.present && m.status === 'ready';
      const spread = n > 1 ? (i - 0.5) * 2.3 : 0;
      a.group.position.x = x + spread;
      this.live[i] = live;
      if (live) a.update(m.pose, dt, { x: THREE.MathUtils.clamp(m.pose.x, -1, 1) * (n > 1 ? 0.5 : 0.8) });
      else a.update(calm() ? this.pose : demoPose(this.pose, t + i * 5), dt, {}, true);
    });
    if (this.party > 0 && !calm()) {
      this.party -= dt;
      if (Math.random() < dt * 9) this.fx.burst({ x: x + (Math.random() - 0.5) * 6, y: 4 + Math.random() * 1.5, z: 0 }, { colors: ['#ffd02e', '#ff9ec4', '#ffffff', '#ff7a1a', '#12a58d'], count: 16, speed: 4, gravity: 5, life: 1.4, size: 0.12 });
    }
    this.fx.update(dt);
  }
}
