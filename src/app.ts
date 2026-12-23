import { audio } from './engine/audio';
import { KITS } from './engine/avatar';
import { seeded, Stage } from './engine/stage';
import type { Game, GameInfo } from './games/types';
import { MotionInput } from './motion/input';
import { settings } from './settings';
import { $, el } from './ui/dom';
import { HandCursor } from './ui/hand-cursor';
import { Hud } from './ui/hud';
import { drawView } from './ui/view';

/** One full-screen state: home, a game's page, the framing check, a round, results. */
export interface Screen {
  root: HTMLElement;
  /** Buttons can be pressed by pointing a hand. */
  pointing?: boolean;
  update?(dt: number, t: number): void;
  key?(e: KeyboardEvent): void;
  leave?(): void;
}

export class App {
  readonly stage = new Stage($<HTMLCanvasElement>('#stage'));
  readonly input = new MotionInput();
  readonly cursor = new HandCursor();
  private ui = $('#ui');
  private screen: Screen | null = null;
  private last = performance.now();
  private since = 0;

  constructor() {
    addEventListener('keydown', (e) => { audio.unlock(); this.screen?.key?.(e); });
    addEventListener('pointerdown', () => audio.unlock());
    requestAnimationFrame((t) => this.frame(t));
  }

  show(s: Screen) {
    this.screen?.leave?.();
    this.ui.replaceChildren(s.root);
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
    this.cursor.update(this.input, !!this.screen?.pointing && !document.querySelector('dialog[open]'), dt);
    this.stage.render(real);
  }
}

const COUNT = 3;

/** Runs one round: counts in, updates the game, and pauses if someone walks off. */
export class Round implements Screen {
  root = el('<section class="play" aria-label="Game"></section>');
  pointing = false;
  private hud: Hud;
  private game: Game;
  private time = 0;
  private count = 0;
  private away = 0;
  private paused = false;
  private done = false;
  private ended = 0;
  private result: { scores: number[]; note: string } | null = null;
  private pip = el('<div class="pip"><canvas></canvas><b></b></div>');
  private move = 0;
  private menu = el(`<div class="pause" hidden><div class="panel"><h2>Paused</h2><p class="pause-why"></p><div class="row"><button class="btn" data-hand data-do="resume">Keep playing</button><button class="btn quiet" data-hand data-do="restart">Start over</button><button class="btn quiet" data-hand data-do="quit">Choose another game</button></div></div></div>`);
  private onHide = () => { if (document.hidden) this.pause('The game waited while you were away.'); };

  constructor(private app: App, private info: GameInfo, private go: { again: () => void; home: () => void; results: (scores: number[], note: string) => void }) {
    this.hud = new Hud(KITS.slice(0, app.input.players), settings.kidsMode);
    const stop = el('<button class="btn small quiet pause-btn" aria-label="Pause">Pause</button>');
    stop.addEventListener('click', () => this.pause(''));
    if (app.input.players > 1) this.root.classList.add('two');
    if (info.split && app.input.players > 1) this.root.append(el('<div class="split"></div>'));
    this.root.append(this.hud.root, this.pip, stop, this.menu);
    this.pip.hidden = !settings.preview;
    this.menu.addEventListener('click', (e) => {
      const what = (e.target as Element).closest<HTMLElement>('[data-do]')?.dataset.do;
      if (what === 'resume') this.resume(); if (what === 'restart') this.go.again(); if (what === 'quit') this.go.home();
    });
    app.stage.clear();
    app.input.tune();
    app.input.trackers.forEach((t) => t.resetStats());
    const seed = Math.floor(Math.random() * 1e9);
    this.game = info.create({
      stage: app.stage, hud: this.hud, audio, rand: seeded(seed), kids: settings.kidsMode,
      players: app.input.trackers.map((motion, index) => ({ index, kit: KITS[index], motion })),
      finish: (scores, note = '') => { if (!this.result) { this.result = { scores: scores.map(Math.round), note }; this.ended = 1.3; } },
    });
    audio.play('go');
    document.addEventListener('visibilitychange', this.onHide);
  }

  update(dt: number) {
    const { input } = this.app;
    if (settings.preview) this.drawPip(dt);
    if (this.done) return;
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
      if (this.away > 1) { input.trackers.forEach((t) => { if (!t.present) t.recalibrate(); }); this.pause('Step back into view and stand still. The game carries on by itself.', true); return; }
    } else this.away = 0;
    this.time += dt;
    this.game.update(dt, this.time);
    if (this.result && (this.ended -= dt) <= 0) { this.done = true; audio.stopMusic(); this.go.results(this.result.scores, this.result.note); }
  }

  private drawPip(dt: number) {
    drawView(this.pip.firstElementChild as HTMLCanvasElement, this.app.input);
    const label = this.pip.lastElementChild as HTMLElement, names: string[] = [];
    for (const t of this.app.input.trackers) for (const e of t.events) {
      if (e.type === 'jump') names.push(e.direction < 0 ? 'Jump left' : e.direction > 0 ? 'Jump right' : 'Jump');
      if (e.type === 'duck') names.push('Duck'); if (e.type === 'throw' && this.info.throwing) names.push(this.info.throwing);
      if (e.type === 'lane') names.push(e.direction < 0 ? 'Left' : 'Right'); if (e.type === 'handsUp') names.push('Hands up');
    }
    if (names.length) { label.textContent = names[names.length - 1]; this.move = 0.7; }
    this.move -= dt; label.classList.toggle('on', this.move > 0);
  }

  pause(why: string, away = false) {
    if (this.paused || this.done || this.result) return;
    this.paused = true; this.pointing = !away; if (!away) this.away = 0;
    audio.pause(); this.app.cursor.rest();
    $('.pause-why', this.menu).textContent = why; $('h2', this.menu).textContent = away ? 'Where did you go?' : 'Paused';
    this.menu.hidden = false; $('[data-do=resume]', this.menu).focus({ preventScroll: true });
  }
  private resume() {
    this.paused = false; this.pointing = false; this.away = 0; this.menu.hidden = true;
    this.count = COUNT; this.hud.say(String(COUNT), 0.9);
  }
  key(e: KeyboardEvent) { if (e.code === 'Escape') { if (this.paused) this.resume(); else this.pause(''); } }
  leave() {
    document.removeEventListener('visibilitychange', this.onHide);
    this.done = true; this.game.dispose?.(); audio.stopMusic(); audio.resume();
  }
}
