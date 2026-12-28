import { audio } from './engine/audio';
import { seeded, Stage } from './engine/stage';
import { KITS, type Kit } from './engine/kits';
import { seatsFor } from './games/seats';
import type { Game, GameInfo, Turns } from './games/types';
import { MotionInput } from './motion/input';
import { settings } from './settings';
import { $, el } from './ui/dom';
import { HandCursor } from './ui/hand-cursor';
import { Voice } from './ui/voice';
import type { Command } from './ui/voice-commands';
import { Hud } from './ui/hud';
import { SplitView } from './ui/split-view';

/** One full-screen state: home, a game's page, the framing check, a round, results. */
export interface Screen {
  root: HTMLElement;
  /** Buttons can be pressed by pointing a hand. */
  pointing?: boolean;
  update?(dt: number, t: number): void;
  key?(e: KeyboardEvent): void;
  /** A spoken command. Says whether it did anything, or nothing at all to leave it to the buttons on the screen. */
  command?(c: Command): boolean | undefined;
  /** False while the names of the buttons on the screen are not to be listened for. */
  spoken?: boolean;
  /**
   * Something said that isn't the name of a button, for a page that can be filled in out loud. Says whether it was used.
   * @param bare nothing else on the page made sense of it either, so a short answer can be taken for one.
   */
  dictate?(heard: string, bare: boolean): boolean;
  leave?(): void;
}

export class App {
  readonly stage = new Stage($<HTMLCanvasElement>('#stage'));
  readonly input = new MotionInput();
  readonly cursor = new HandCursor();
  readonly voice = new Voice();
  private ui = $('#ui');
  private screen: Screen | null = null;
  private last = performance.now();
  private since = 0;

  constructor() {
    addEventListener('keydown', (e) => { audio.unlock(); this.screen?.key?.(e); });
    addEventListener('pointerdown', () => audio.unlock());
    requestAnimationFrame((t) => this.frame(t));
  }

  get current() { return this.screen; }

  show(s: Screen) {
    this.screen?.leave?.();
    // A new screen starts at the top. The same one drawn again, after choosing 2 players say, stays where it was.
    const same = this.screen?.root.className === s.root.className, at = this.ui.scrollTop;
    this.ui.replaceChildren(s.root);
    this.ui.scrollTop = same ? at : 0;
    this.screen = s; this.since = 0;
    this.cursor.rest();
    // Move focus with the screen, so keyboards and screen readers follow.
    const first = s.root.querySelector<HTMLElement>('[autofocus],h1,h2');
    if (first) { if (!first.matches('button,a,input')) first.tabIndex = -1; first.focus({ preventScroll: true }); }
  }

  private frame(ms: number) {
    requestAnimationFrame((t) => this.frame(t));
    const real = (ms - this.last) / 1000, dt = Math.min(0.05, Math.max(0.001, real));
    this.last = ms; this.since += dt;
    this.input.frame(performance.now() / 1000, dt);
    this.screen?.update?.(dt, this.since);
    const modalOpen = document.body.lastElementChild?.tagName === 'DIALOG' && (document.body.lastElementChild as HTMLDialogElement).open;
    this.cursor.update(this.input, !!this.screen?.pointing && !modalOpen, dt);
    this.stage.render(real);
  }
}

const COUNT = 3;
/** Someone stepping up isn't asked for their raised hands straight away, as the last person's may still be up. In seconds. */
const STEP_UP = 1.2;

/** Runs one round: counts in, updates the game, and pauses if someone walks off. */
export class Round implements Screen {
  root = el('<section class="play" aria-label="Game"></section>');
  pointing = false;
  /** A round in full swing doesn't listen for its buttons' names, so that talk in the room can't press them. */
  get spoken() { return this.paused || !!this.calling; }
  private hud: Hud;
  private game: Game;
  private time = 0;
  private count = 0;
  private away = 0;
  private paused = false;
  private done = false;
  private ended = 0;
  private result: { scores: number[]; note: string } | null = null;
  private pip = el('<div class="pip" title="Click to re-centre"><b></b></div>');
  private pipView = new SplitView();
  private pipLabel: HTMLElement;
  private soundCue: HTMLButtonElement;
  private move = 0;
  private lastRecenterSeen: number[];
  private kits: Kit[];
  /** The next person is on their way to the camera: whose turn it is, for how long they have been awaited, and whether they have said they are there. */
  private calling: { who: number; for: number; there: boolean } | null = null;
  /** How the next person should stand. It waits until they are there to read it. */
  private advice: (() => void) | null = null;
  private turns: (Turns & { up: number }) | null = null;
  private callUp = el(`<div class="turn-call" role="dialog" aria-labelledby="turn-call-who" aria-live="assertive" hidden><div class="panel"><h2 id="turn-call-who"></h2><p></p><button class="btn big" type="button" data-hand data-do="there" data-say="I’m ready|I am ready|ready|go">I’m ready</button></div></div>`);
  // The buttons sit out at the sides, where a raised hand is easy for the camera to follow.
  private menu = el(`<div class="pause tri" hidden><div class="col left"><button class="btn big quiet" data-hand data-do="restart">Start over</button><button class="btn big quiet" data-hand data-do="quit">Choose another game</button></div>
    <div class="mid"><div class="panel"><h2>Paused</h2><p class="pause-why"></p></div></div>
    <div class="col right"><button class="btn big" data-hand data-do="resume">Keep playing</button><button class="btn big quiet" data-hand data-do="recenter">Re-centre me</button></div></div>`);
  private onHide = () => { if (document.hidden) this.pause('The game waited while you were away.'); };

  constructor(private app: App, private info: GameInfo, private go: { again: () => void; home: () => void; results: (scores: number[], note: string, kits: Kit[]) => void }) {
    // Whoever is Player 1 now stays Player 1 until the round is over.
    app.input.holdLead = true;
    // Players are in the order they stand in. Player 1's colours go to whoever Player 1 is.
    const { turns } = seatsFor(info), kits = this.kits = app.input.trackers.map((_, i) => app.input.kit(i));
    for (let i = 1; i < turns; i++) kits.push(KITS[i]);
    if (turns > 1) { this.turns = { up: 0, call: (who) => this.call(who) }; this.root.classList.add('turns'); }
    this.hud = new Hud(kits, settings.level, turns > 1);
    this.pip.prepend(this.pipView.root);
    this.pipLabel = this.pip.lastElementChild as HTMLElement;
    this.lastRecenterSeen = app.input.trackers.map((t) => t.recenteredAt);
    const controls = el('<div class="play-controls"></div>');
    const stop = el('<button class="btn small quiet pause-btn" aria-label="Pause">Pause</button>');
    stop.addEventListener('click', () => this.pause(''));
    controls.append(stop);
    if (app.input.mode === 'camera') {
      const rec = el('<button class="btn small quiet recenter-btn" aria-label="Re-centre camera tracking" title="Snap tracking to your current spot (C)">Re-centre</button>');
      rec.addEventListener('click', () => this.recenter());
      controls.append(rec);
      this.pip.classList.add('clickable');
      this.pip.addEventListener('click', () => this.recenter());
    }
    this.soundCue = el<HTMLButtonElement>('<button class="btn small sound-cue" type="button" hidden>Click or press a key for sound</button>');
    this.soundCue.addEventListener('click', () => { audio.unlock(); this.soundCue.hidden = true; });
    controls.append(this.soundCue);
    if (app.input.players > 1) this.root.classList.add('two');
    if (info.split && app.input.players > 1) this.root.append(el('<div class="split"></div>'));
    this.root.append(this.hud.root, this.pip, controls, this.callUp, this.menu);
    this.callUp.addEventListener('click', (e) => { if ((e.target as Element).closest('[data-do=there]')) this.there(); });
    this.pip.hidden = !settings.preview;
    this.menu.addEventListener('click', (e) => {
      const what = (e.target as Element).closest<HTMLElement>('[data-do]')?.dataset.do;
      if (what === 'resume') this.resume();
      if (what === 'recenter') { this.recenter(); this.resume(); }
      if (what === 'restart') this.go.again();
      if (what === 'quit') this.go.home();
    });
    app.stage.clear();
    app.input.tune();
    app.input.trackers.forEach((t, i) => {
      t.resetStats();
      // Keep held left/right lanes fixed during active gameplay instead of drifting lane 0 onto them.
      t.lateralAutoRecenter = false;
      app.input.keySwing(i, 'punch');
    });
    const seed = Math.floor(Math.random() * 1e9);
    this.game = info.create({
      stage: app.stage, hud: this.hud, audio, rand: seeded(seed), kids: settings.level === 'kids', pro: settings.level === 'pro',
      // Everyone taking turns is followed by the one tracker.
      players: kits.map((kit, index) => ({ index, kit, motion: app.input.trackers[turns > 1 ? 0 : index] })), turns: this.turns,
      keySwing: (player, style) => app.input.keySwing(turns > 1 ? 0 : player, style),
      stand: (player, how, picture) => { if (app.input.mode !== 'camera' || app.input.helped) return; const show = () => this.hud.stand(player, how, picture); if (this.calling) this.advice = show; else show(); },
      finish: (scores, note = '') => { if (!this.result) { this.result = { scores: scores.map(Math.round), note }; this.ended = 1.3; } },
    });
    audio.play('go');
    this.soundCue.hidden = !audio.locked;
    document.addEventListener('visibilitychange', this.onHide);
  }

  /** Instantly locks tracking center to wherever the player is standing right now. */
  private recenter() {
    if (this.app.input.mode !== 'camera') return;
    const instant = this.app.input.recenterNow();
    this.lastRecenterSeen = this.app.input.trackers.map((t) => t.recenteredAt);
    audio.play('tap');
    this.hud.say(instant ? 'Re-centred!' : 'Stand still to re-centre', 0.85);
    this.pipLabel.textContent = 'Re-centred';
    this.move = 0.9;
  }

  /** Asks the next person to step up. */
  private call(who: number) {
    if (!this.turns || this.calling || this.result || who === this.turns.up) return;
    const { input } = this.app, cam = input.mode === 'camera';
    this.turns.up = who; this.calling = { who, for: 0, there: false };
    this.hud.up(who); this.hud.clearBanner(); this.hud.stand(who, ''); this.advice = null;
    this.callUp.style.setProperty('--kit', this.kits[who].css);
    $('h2', this.callUp).textContent = `${this.kits[who].name}, you’re up!`;
    this.say(cam ? 'Everyone else, step out of the picture. Then stand in the middle and raise both hands.' : 'Take the keyboard and mouse, then press Space.');
    $('button', this.callUp).hidden = false; this.callUp.hidden = false;
    this.hud.speak(`${this.kits[who].name}, you’re up!`);
    this.pointing = cam;
    // Whoever it is may be recognised, and nothing is left over from the last one.
    input.holdLead = false; input.roster.sit(1); input.recalibrate();
    audio.play('whistle');
    if (!cam) $('button', this.callUp).focus({ preventScroll: true });
  }
  private say(text: string) { const p = $('p', this.callUp); if (p.textContent !== text) p.textContent = text; }
  /** They say they are standing there, so measure them. */
  private there() {
    const { calling } = this, { input } = this.app;
    if (!calling || calling.there) return;
    calling.there = true; this.pointing = false; this.app.cursor.rest();
    $('button', this.callUp).hidden = true;
    audio.play('good');
    input.recalibrate();
    if (input.mode === 'camera') for (const t of input.trackers) t.settleTime = 0.9;
  }
  /** Waits for the next person, and then counts them in. */
  private stepUp(dt: number) {
    const { calling } = this, { input } = this.app, [t] = input.trackers;
    if (!calling) return;
    calling.for += dt;
    if (!calling.there) { if (calling.for > STEP_UP && input.mode === 'camera' && t.did('handsUp')) this.there(); return; }
    if (!t.present || t.status !== 'ready') { this.say(t.present ? 'Arms down, and stand still for a moment…' : 'Step back into view.'); return; }
    // Known by name from here on, unless somebody else already goes by it.
    const name = input.named(0);
    if (name && !this.kits.some((k) => k.name === name)) { this.kits[calling.who] = { ...this.kits[calling.who], name }; this.hud.name(calling.who, name); }
    input.holdLead = true; input.tune(); t.lateralAutoRecenter = false;
    this.calling = null; this.callUp.hidden = true; this.away = 0;
    this.advice?.(); this.advice = null;
    this.count = COUNT; this.hud.say(String(COUNT), 0.9);
  }

  update(dt: number) {
    const { input } = this.app;
    this.soundCue.hidden = !audio.locked;
    if (settings.preview) this.drawPip(dt);
    if (this.done) return;
    if (this.calling && !this.paused) { this.stepUp(dt); return; }
    const everyone = input.trackers.every((t) => t.present);
    if (this.paused) {
      // Someone who left is back and standing still: carry on without a button press.
      if (this.away && input.mode === 'camera' && input.trackers.every((t) => t.status === 'ready' && t.present)) this.resume();
      return;
    }
    if (this.count > 0) {
      const before = Math.ceil(this.count); this.count -= dt;
      const now = Math.ceil(this.count);
      if (now !== before && now > 0) { this.hud.say(String(now), 0.9); }
      if (this.count <= 0) { audio.resume(); this.hud.clearBanner(); }
      return;
    }
    if (input.mode === 'camera' && !everyone && !this.result) {
      this.away += dt;
      if (this.away > 1.2) { input.trackers.forEach((t) => { if (!t.present) t.recalibrate(); }); this.pause('Step back into view and stand still. The game carries on by itself.', true); return; }
    } else this.away = 0;
    this.time += dt;
    this.game.update(dt, this.time);
    if (this.result && (this.ended -= dt) <= 0) { this.done = true; audio.stopMusic(); this.go.results(this.result.scores, this.result.note, this.kits); }
  }

  private drawPip(dt: number) {
    this.pipView.draw(this.app.input);
    const names: string[] = [];
    this.app.input.trackers.forEach((t, i) => {
      if (t.recenteredAt > this.lastRecenterSeen[i] + 1.5) {
        this.lastRecenterSeen[i] = t.recenteredAt;
        names.push('Auto-centred');
      }
      for (const e of t.events) {
        if (e.type === 'jump') names.push(e.direction < 0 ? 'Jump left' : e.direction > 0 ? 'Jump right' : 'Jump');
        if (e.type === 'duck') names.push('Duck'); if (e.type === 'throw' && this.info.throwing) names.push(this.info.throwing);
        if (e.type === 'swing' && this.info.swinging) names.push(this.info.swinging);
        if (e.type === 'lane') names.push(e.direction < 0 ? 'Left' : 'Right'); if (e.type === 'handsUp') names.push('Hands up');
      }
    });
    if (names.length) { this.pipLabel.textContent = names[names.length - 1]; this.move = 0.75; }
    this.move -= dt; this.pipLabel.classList.toggle('on', this.move > 0);
  }

  pause(why: string, away = false) {
    if (this.paused || this.done || this.result) return;
    this.paused = true; this.pointing = !away; if (!away) this.away = 0;
    audio.pause(); this.app.cursor.rest();
    $('.pause-why', this.menu).textContent = why; $('h2', this.menu).textContent = away ? 'Where did you go?' : 'Paused';
    $('[data-do=recenter]', this.menu).hidden = this.app.input.mode !== 'camera';
    this.menu.hidden = false; $('[data-do=resume]', this.menu).focus({ preventScroll: true });
  }
  private resume() {
    if (this.app.input.mode === 'camera' && this.app.input.trackers.every((t) => t.present)) {
      this.app.input.recenterNow();
      this.lastRecenterSeen = this.app.input.trackers.map((t) => t.recenteredAt);
    }
    this.paused = false; this.pointing = false; this.away = 0; this.menu.hidden = true;
    // Whoever was on their way still is.
    if (this.calling) { audio.resume(); this.pointing = this.app.input.mode === 'camera' && !this.calling.there; return; }
    this.count = COUNT; this.hud.say(String(COUNT), 0.9);
  }
  command(c: Command) {
    // A round in full swing only listens for these two, so that talk in the room can't end it.
    if (!this.paused) {
      if (c.do === 'recenter') this.recenter();
      else if (c.do === 'pause') this.pause('');
      else if (this.calling && (c.do === 'play' || c.do === 'resume')) this.there();
      else return false;
      return true;
    }
    if (c.do === 'resume' || c.do === 'play') this.resume();
    else if (c.do === 'recenter') { this.recenter(); this.resume(); }
    else if (c.do === 'again') this.go.again();
    else if (c.do === 'back' || c.do === 'home') this.go.home();
    else return c.do === 'game' ? undefined : false;
    return true;
  }
  key(e: KeyboardEvent) {
    if (this.calling && !this.paused && (e.code === 'Space' || e.code === 'Enter')) { e.preventDefault(); this.there(); return; }
    if (e.code === 'Escape') { if (this.paused) this.resume(); else this.pause(''); }
    if ((e.code === 'KeyC' && this.app.input.mode === 'camera') || e.code === 'Digit0') this.recenter();
  }
  leave() {
    document.removeEventListener('visibilitychange', this.onHide);
    this.app.input.trackers.forEach((t, i) => { t.lateralAutoRecenter = true; this.app.input.keySwing(i, 'punch'); });
    // A game may have changed how the players are followed.
    this.app.input.tune();
    this.done = true; this.game.dispose?.(); audio.stopMusic(); audio.resume();
  }
}
