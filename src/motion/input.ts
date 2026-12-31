import { KITS, type Kit } from '../engine/kits';
import { settings, updateSettings, type Settings } from '../settings';
import { PlayerAssigner } from './assign';
import { Camera } from './camera';
import { feed, type SecondUse } from './feed';
import { RoomHands } from './hands-apart';
import { Lead } from './lead';
import type { Sizes } from './measure';
import { isGrown, isYoung, personal } from './motion-id';
import { PoseEngine } from './pose-engine';
import { Roster } from './roster';
import { SideCamera } from './side-camera';
import { SideViews } from './side-views';
import { MotionTracker } from './tracker';
import type { RawLandmark } from './types';
import { VirtualBody } from './virtual-body';

export type Mode = 'off' | 'camera' | 'keys';
export { rename, type SecondUse } from './feed';

/** Owns the camera, the body tracking and the keyboard stand-in, and hands games one tracker per player. */
export class MotionInput {
  mode: Mode = 'off';
  readonly camera = new Camera();
  readonly engine = new PoseEngine();
  /** An optional second camera, which gives everyone depth. */
  readonly side = new SideCamera();
  readonly views = new SideViews();
  trackers: MotionTracker[] = [];
  /** Who is playing, as far as it knows. */
  readonly roster = new Roster();
  onLost: () => void = () => {};
  /** Every reading as it arrives, before anything is made of it, for the training studio to record. `t` is when its picture was taken, in seconds. */
  onReading: ((from: 'main' | 'side', bodies: RawLandmark[][], aspect: number, t: number) => void) | null = null;
  /** Keep everyone as they are: set for the length of a round, so nobody changes colour or name half-way. */
  get holdLead() { return this.roster.hold; }
  set holdLead(yes: boolean) { this.roster.hold = yes; }
  private leader = new Lead();
  assigner = new PlayerAssigner(1);
  private bodies: VirtualBody[] = [];
  private keys = new Set<string>();
  private mouse = { x: 0, y: 0, live: false, moved: false, shift: false };
  private loaded = '';
  private attempt = 0;
  private beside = false;
  private starting: Promise<unknown> = Promise.resolve();

  constructor() {
    this.roster.onChange = () => this.greet();
    this.setPlayers(settings.players);
    this.placeSide({});
    this.camera.onEnded = () => {
      this.mode = 'off'; this.engine.stop();
      // A second camera on this computer has nothing to help, and tracking it would only keep the fans going.
      if (this.side.kind === 'local') this.side.off();
      this.onLost();
    };
    this.engine.onPoses = (poses, t) => {
      if (this.mode !== 'camera') return;
      const use = this.side.on ? this.second : null, { aspect } = this.camera;
      this.onReading?.('main', poses, aspect, t);
      const { read, seen } = feed(this, poses, aspect, t, { use, live: this.side.live, flip: settings.flip });
      read.forEach(({ lm, depth }, i) => {
        if (use === 'full') this.roster.see(i, lm, aspect, depth, t); else this.roster.see(i, seen[i], aspect, null, t);
      });
      if (this.players > 1) this.leader.update(seen, t, this.holdLead);
    };
    this.side.onPose = (bodies, aspect, t) => { this.onReading?.('side', bodies, aspect, t); if (this.second) this.views.see(bodies, aspect, t); };
    addEventListener('keydown', (e) => { if (this.mode === 'keys' && !typing(e)) this.key(e); });
    addEventListener('keyup', (e) => { this.keys.delete(e.code); if (['Space', 'KeyF', 'KeyG'].includes(e.code)) this.swingClub(0, false); if (['KeyK', 'KeyL'].includes(e.code)) this.swingClub(1, false); });
    addEventListener('blur', () => { this.keys.clear(); this.swingClub(0, false); this.swingClub(1, false); });
    addEventListener('pointerup', () => this.swingClub(0, false));
    addEventListener('pointermove', (e) => { this.mouse = { x: e.clientX / innerWidth, y: e.clientY / innerHeight, live: true, moved: true, shift: e.shiftKey }; });
    addEventListener('pointerdown', (e) => { this.aimKeys(); if (this.mode === 'keys' && !(e.target as Element).closest?.('button,a,input,select,dialog')) { this.swingClub(0, true); this.bodies[0]?.throw(e.shiftKey || e.button === 2 ? 'left' : 'right'); } });
  }

  get players() { return this.trackers.length; }
  /** A second camera is helping. One that is only being checked is taken at its word. */
  get connected() { return this.side.on && this.side.state !== 'quiet'; }
  /** The same, and whatever is on the screen uses all that it sees. How to stand for one camera doesn't matter then. */
  get helped() { return this.connected && this.second === 'full'; }
  /** What the screen or the game that is up uses a second camera for. */
  get second() { return this.use; }
  set second(use: SecondUse) {
    if (use === this.use) return;
    this.use = use; this.hands.forEach((h) => h.reset());
    // One on this computer takes time from the main camera's tracking, so it doesn't run for nothing.
    this.side.rest(!use);
  }
  private use: SecondUse = 'full';
  readonly hands = [new RoomHands(), new RoomHands()];
  /**
   * Which tracker is Player 1's. With two players in front of the camera it is the bigger of
   * them, wherever they stand, and only they can point at buttons. Trackers stay in the order
   * people stand in, left then right.
   */
  get lead() { return this.players > 1 && this.mode === 'camera' ? this.leader.index : 0; }
  /** 0 if this tracker is Player 1's, 1 if it is Player 2's. */
  rank(tracker: number) { return this.players > 1 && tracker !== this.lead ? 1 : 0; }

  /** What to call whoever this tracker follows, or null when it doesn't know them. */
  named(tracker: number) { return this.mode === 'camera' ? this.roster.at(tracker)?.name ?? null : null; }
  /** The colours a player plays in, and their name. */
  kit(tracker: number): Kit { const kit = KITS[this.rank(tracker)], name = this.named(tracker); return name ? { ...kit, name } : kit; }

  setPlayers(n: number) {
    this.side.setPeople(n); this.views.setPlayers(n);
    if (this.trackers.length === n) return;
    this.trackers = Array.from({ length: n }, () => new MotionTracker());
    this.assigner = new PlayerAssigner(n);
    this.leader.reset();
    this.bodies = Array.from({ length: n }, (_, i) => new VirtualBody(n === 1 ? 0.5 : 0.27 + i * 0.46, n === 1 ? 0.19 : 0.16));
    if (this.loaded) this.engine.setPeople(n);
    this.roster.sit(n);
  }
  /** Where the second camera stands: measured, or which side the player says it is on and how far round. */
  placeSide(place: Partial<Pick<Settings, 'sideMeasure' | 'sidePlace' | 'sideAngle'>>) {
    updateSettings(place);
    // `tell` takes 0 to mean that it should find out.
    if (settings.sideMeasure) this.views.tell(0);
    else { this.views.tell(settings.sidePlace, settings.sideAngle); for (const v of this.views.all) v.auto = false; }
  }
  tune() { for (const [i, t] of this.trackers.entries()) { t.sensitivity = settings.sensitivity; t.kidsMode = settings.level === 'kids' || isYoung(this.roster.at(i)); t.grown = isGrown(this.roster.at(i)); t.autoRecenter = this.mode !== 'keys'; t.settleTime = this.mode === 'keys' ? 0.15 : 0.55; t.moves = settings.moves; t.screenLag = settings.screenLag; t.room = this.mode === 'camera' ? settings.rooms[this.players > 1 ? 2 : 1][i] ?? null : null; } }

  /** Someone was recognised, or left. Their trackers go by their own body and moves from here on. */
  private greet() {
    this.trackers.forEach((t, i) => { const who = this.roster.at(i); t.personal = who && personal(who); });
    this.trackers.forEach((_, i) => {
      const sizes = this.roster.seats[i]?.who?.sizes;
      // Told only when it's news, or it would forget what it has learned about a stranger's arms.
      if (sizes !== this.told[i]) this.views.all[i].know(sizes?.upper && sizes.fore ? [sizes.upper, sizes.fore] : null, sizes?.thigh && sizes.shin ? [sizes.thigh, sizes.shin] : null);
      this.told[i] = sizes;
    });
    this.tune();
    this.onWho();
  }
  private told: (Partial<Sizes> | undefined)[] = [];
  /** Who is playing has changed. */
  onWho: () => void = () => {};

  /** Resolves to false if the player chose something else while it was starting. */
  useCamera(onProgress: (fraction: number) => void): Promise<boolean> {
    const attempt = ++this.attempt, before = this.starting;
    // One start at a time, so two quick changes in Settings can't trip over each other.
    const start = before.catch(() => {}).then(() => this.startCamera(attempt, onProgress));
    this.starting = start;
    return start;
  }
  private async startCamera(attempt: number, onProgress: (fraction: number) => void) {
    const stale = () => attempt !== this.attempt;
    if (stale()) return false;
    try {
      // Ask for the camera first: the permission prompt should follow the click.
      // The tracker reads one player from a picture 640 pixels wide, so a camera that is quicker at that size loses nothing.
      // Two players share the picture, and a small child needs all of it.
      await this.camera.start(settings.cameraId, 'user', false, this.players > 1 ? 1280 : 640);
      const { detail } = settings;
      if (!stale() && this.loaded !== detail) {
        this.loaded = '';
        await this.engine.init(detail, this.players, onProgress);
        this.loaded = detail;
        // The number of players may have changed while it loaded.
        this.engine.setPeople(this.players);
      }
    } catch (e) {
      if (!stale()) this.off();
      throw e;
    }
    if (stale()) { this.camera.stop(); return false; }
    this.engine.start(this.camera.video);
    this.mode = 'camera';
    updateSettings({ camera: true });
    this.tune();
    for (const t of this.trackers) t.forgetView();
    this.recalibrate();
    this.views.forgetRig();
    const { sideCameraId } = settings;
    if (this.side.id && this.side.id === this.camera.id) this.side.off();
    // It's an extra, so playing doesn't wait for it, and if it's unplugged there's one camera like before.
    if (sideCameraId && !this.side.on && sideCameraId !== this.camera.id) void this.side.useLocal(sideCameraId, settings.detail).catch(() => {});
    return true;
  }
  useKeys() { this.off(); this.mode = 'keys'; this.tune(); }
  off() {
    this.attempt++;
    this.camera.stop(); this.engine.stop();
    if (this.side.kind !== 'phone') this.side.off();
    this.mode = 'off';
    this.assigner.reset(); this.leader.reset();
    this.recalibrate();
    for (const t of this.trackers) t.present = false;
    this.roster.sit(this.players);
  }
  recalibrate() { this.assigner.reset(); this.trackers.forEach((t) => t.recalibrate()); }
  /** Instantly recenters every visible player onto their current spot without interrupting play. */
  recenterNow(): boolean { return this.trackers.map((t) => t.recenterNow()).some(Boolean); }

  /** Makes a player's throw keys do this game's own swing, so it plays from the keyboard too. */
  keySwing(player: number, style: VirtualBody['style']) { const b = this.bodies[player]; if (!b) return; b.style = style; b.settle(); }
  /** Holding the key or the button takes a golf club back, and letting go swings it through. */
  private swingClub(player: number, back: boolean) { const b = this.bodies[player]; if (b?.style !== 'club' && b?.style !== 'shot') return; if (back) b.holding = true; else b.release(); }
  /** With one player, the mouse aims the swing. */
  private aimKeys() {
    const [b] = this.bodies, { live, x, y } = this.mouse;
    if (b) b.aim = !live || this.players > 1 ? 0 : b.style === 'side' ? (0.5 - y) * 50 : (x - 0.5) * 40;
  }

  private key(e: KeyboardEvent) {
    this.aimKeys();
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(e.code);
    const two = this.players === 2;
    // Someone holding up a glove or flying does it all with their arms, so their keys do nothing here. The other player's still do.
    const [a, b] = [0, 1].map((i) => { const q = this.bodies[i]; return q?.style === 'catch' || q?.style === 'wings' ? undefined : q; });
    if (['KeyF', 'KeyG'].includes(e.code)) this.swingClub(0, true);
    if (two && ['KeyK', 'KeyL'].includes(e.code)) this.swingClub(1, true);
    // Drawing a bow and swinging a club have the space bar too, since nobody jumps while they do it.
    if (!two && e.code === 'Space' && (a?.style === 'bow' || a?.style === 'club' || a?.style === 'disc' || a?.style === 'shot')) { this.swingClub(0, true); a.throw('right'); return; }
    if (e.code === 'KeyW' || (!two && ['ArrowUp', 'Space'].includes(e.code))) a?.jump();
    if (two && e.code === 'ArrowUp') b?.jump();
    if (e.code === 'KeyF') a?.throw('left');
    if (e.code === 'KeyG') a?.throw('right');
    if (two && e.code === 'KeyK') b?.throw('left');
    if (two && e.code === 'KeyL') b?.throw('right');
  }

  private stepKeys(now: number, dt: number) {
    const has = (...c: string[]) => c.some((k) => this.keys.has(k)), two = this.players === 2;
    this.bodies.forEach((b, i) => {
      const [l, r, d] = i === 0 ? (two ? [['KeyA'], ['KeyD'], ['KeyS']] : [['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight'], ['KeyS', 'ArrowDown']]) : [['ArrowLeft'], ['ArrowRight'], ['ArrowDown']];
      b.lane = has(...l) === has(...r) ? 0 : has(...l) ? -1 : 1;
      b.duck = has(...d);
      b.run = has(i === 0 ? 'KeyR' : 'KeyP');
      const up = (s: number) => ({ x: s * 0.55, y: 1.25 }), out = (s: number) => ({ x: s * 1.6, y: 0 });
      if (i === 0) {
        // The pointer is the right hand; hold Shift and the left hand mirrors it.
        const m = this.mouse.live ? { x: (this.mouse.x - 0.5) * 3.2, y: 1.35 - this.mouse.y * 2.1 } : null;
        b.right = has('KeyE') ? up(1) : has('KeyC') ? out(1) : m;
        b.left = has('KeyQ') ? up(-1) : has('KeyZ') ? out(-1) : this.mouse.shift && m ? { x: -m.x, y: m.y } : null;
      } else {
        b.left = has('KeyU') ? up(-1) : has('KeyM') ? out(-1) : null;
        b.right = has('KeyO') ? up(1) : has('Period') ? out(1) : null;
      }
      // A clap brings both hands together in front.
      if (has(i === 0 ? 'KeyX' : 'KeyN')) { b.left = { x: b.lane * 0.95 - 0.04, y: -0.35 }; b.right = { x: b.lane * 0.95 + 0.04, y: -0.35 }; }
      if (b.style === 'bow') {
        // The mouse points the bow. So do the arrows, or the letters, a little at a time.
        const up = i === 0 ? (two ? ['KeyW'] : ['KeyW', 'ArrowUp']) : ['ArrowUp'], step = dt * 0.9, keep = (v: number) => Math.min(1, Math.max(-1, v));
        if (i === 0 && this.mouse.live && this.mouse.moved) { b.point = { x: keep((this.mouse.x - 0.5) * 2.4), y: keep((0.5 - this.mouse.y) * 2.4) }; this.mouse.moved = false; }
        b.point = { x: keep(b.point.x + (Number(has(...r)) - Number(has(...l))) * step), y: keep(b.point.y + (Number(has(...up)) - Number(has(...d))) * step) };
        b.lane = 0; b.duck = false;
      }
      // A golf ball or a disc is aimed a little at a time, as feet can and a key can't.
      if (b.style === 'club' || b.style === 'disc' || b.style === 'shot') { b.stand = Math.min(1.3, Math.max(-1.3, b.stand + b.lane * dt * 0.8)); b.lane = 0; }
      if (b.style === 'wings') {
        // The keys tip the wings and raise or lower them, and so does the mouse.
        const u = i === 0 ? (two ? ['KeyW'] : ['KeyW', 'ArrowUp', 'Space']) : ['ArrowUp'], y = Number(has(...u)) - Number(has(...d)), mouse = i === 0 && this.mouse.live && !b.lane && !y, keep = (v: number) => Math.min(1, Math.max(-1, v));
        b.flyWith(mouse ? keep((this.mouse.x - 0.5) * 2.2) : b.lane, mouse ? keep((0.5 - this.mouse.y) * 2.4) : y); b.lane = 0; b.duck = false;
      }
      if (b.style === 'catch') {
        // The glove follows the mouse, or the arrows: sideways, up and down to a square of the grid.
        const keys = i === 0 ? { l, r, d, u: two ? ['KeyW'] : ['KeyW', 'ArrowUp', 'Space'] } : { l, r, d, u: ['ArrowUp'] }, x = Number(has(...keys.r)) - Number(has(...keys.l)), y = Number(has(...keys.u)) - Number(has(...keys.d));
        const mouse = i === 0 && this.mouse.live && !x && !y;
        // Shift stretches a square further, for a wild one.
        const far = has(i === 0 ? 'ShiftLeft' : 'ShiftRight', ...(two ? [] : ['ShiftRight'])) ? 1.5 : 1;
        b.lane = 0; b.crouchWith(mouse ? (this.mouse.x - 0.5) * 3.4 : x * far, mouse ? (0.52 - this.mouse.y) * 3.2 : y * far);
      }
      this.trackers[i].ingest(b.step(dt), b.aspect, now);
    });
  }

  /** Once per rendered frame, before the game updates. */
  frame(now: number, dt: number) {
    if (this.mode === 'keys') this.stepKeys(now, dt);
    // One that was taken away won't come back in quite the same place.
    if (this.beside && !this.side.on) this.views.forgetRig();
    this.beside = this.side.on;
    if (this.beside && this.second && this.mode === 'camera') this.views.settleRig(1.5);
    for (const t of this.trackers) { t.tick(now, dt); t.drain(); }
  }
}

const typing = (e: KeyboardEvent) => (e.target as Element).matches?.('input,select,textarea') ?? false;
