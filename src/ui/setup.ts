import type { App } from '../app';
import { audio } from '../engine/audio';
import { speech } from '../engine/speech';
import { BEAT, BeatTest } from '../motion/beat';
import { RoomFinder, type RoomStep } from '../motion/room';
import { settings, updateSettings } from '../settings';
import { $, el, esc } from './dom';
import { moveIcon, type MoveIcon } from './icons';
import { onPress } from './press';
import { drawView } from './view';

const SAYS: Record<RoomStep, { icon: MoveIcon; title: string; how: string }> = {
  middle: { icon: 'wide', title: 'Stand in the middle', how: 'Stand where you’d like to play from.' },
  left: { icon: 'side', title: 'Step left', how: 'Go as far left as you comfortably can, and stop there.' },
  right: { icon: 'side', title: 'Step right', how: 'Now as far right as you comfortably can, and stop there.' },
};
const ms = (s: number) => `${Math.round(s * 1000)} ms`;

/** The two things that are worth measuring once in each room: how much space there is, and how late the screen is. */
export class SetupPages {
  /** @param go where to go next. `camera` turns the camera on, and is false if it couldn't. */
  constructor(private app: App, private go: { lab: () => void; camera: () => Promise<boolean> }) {}

  /** Finds out how far each player can step, so the edges of their space are the edges of the game. */
  async room() {
    const { input } = this.app;
    if (input.mode !== 'camera') {
      // The camera can take a while. If it doesn't start, Motion lab says why. If they have gone somewhere else, leave them there.
      const from = this.app.current;
      if (!(await this.go.camera()) || this.app.current !== from) return;
    }
    input.holdLead = true; input.recalibrate();
    const finders = input.trackers.map(() => new RoomFinder()), key = input.players > 1 ? 2 : 1;
    for (const t of input.trackers) { t.room = null; t.lateralAutoRecenter = false; }
    const root = el(`<section class="ready scan"><canvas class="view" aria-hidden="true"></canvas>
      <button class="btn quiet back" data-do="back" data-hand>Stop</button>
      <div class="scan-step" role="status"><i></i><div><b></b><p></p></div></div>
      <div class="cues">${input.trackers.map((_, i) => `<div class="cue"><small>${esc(input.kit(i).name)}</small><p role="status">Step into view</p><div class="bar"><i></i></div></div>`).join('')}</div></section>`);
    const view = $<HTMLCanvasElement>('.view', root), card = $('.scan-step', root), cues = [...root.querySelectorAll('.cue')];
    let shown: RoomStep | null = null, over = false;
    onPress(root, { back: () => this.go.lab() });
    this.app.show({
      root, pointing: true,
      leave: () => { input.holdLead = false; for (const t of input.trackers) t.lateralAutoRecenter = true; input.tune(); },
      update: (dt) => {
        if (over) return;
        drawView(view, input);
        input.trackers.forEach((t, i) => {
          const f = finders[i], ready = t.present && t.status === 'ready', step = f.step;
          if (f.update(ready ? t.aside : null, dt)) audio.play(f.step ? 'good' : 'win');
          const say = !f.step ? 'Got it!' : !t.present ? 'Step into view' : t.status !== 'ready' ? 'Hold still…' : f.progress > 0 ? 'Stay there…' : SAYS[f.step].title, p = $('p', cues[i]);
          if (p.textContent !== say) p.textContent = say;
          $<HTMLElement>('.bar i', cues[i]).style.transform = `scaleX(${f.step ? f.progress : 1})`;
          cues[i].classList.toggle('ok', !f.step || (f.progress > 0 && f.step === step));
        });
        // The big card is for whoever still has furthest to go.
        const order: (RoomStep | null)[] = ['middle', 'left', 'right', null], step = order.find((s) => finders.some((f) => f.step === s)) ?? null;
        if (!step) {
          over = true;
          updateSettings({ rooms: { ...settings.rooms, [key]: finders.map((f) => f.room) } });
          this.go.lab();
          return;
        }
        if (step !== shown) {
          shown = step; const s = SAYS[step];
          $('i', card).innerHTML = moveIcon(s.icon); $('b', card).textContent = s.title; $('p', card).textContent = s.how;
          if (settings.level === 'kids') speech.say(s.how);
        }
      },
      key: (e) => { if (e.code === 'Escape') this.go.lab(); },
    });
  }

  /** Finds out how late this screen shows things, from someone clapping, or pressing a key, along with a beat they can see. */
  timing() {
    const { input } = this.app, cam = input.mode === 'camera';
    const root = el(`<section class="beat"><header><button class="btn small quiet" data-do="back" data-hand>Motion lab</button><h1>Match my screen</h1>
        <p>${cam ? 'Clap, press the space bar or tap the ball' : 'Press the space bar, or tap the ball,'} each time the ring closes on it. About ten is enough. There’s no sound, so go by what you see.</p></header>
      <div class="beat-stage" aria-hidden="true"><i class="beat-ring"></i><i class="beat-ball"></i></div>
      <div class="beat-tune"><p role="status">Watch a few first, then join in.</p><div class="bar"><i></i></div>
        <div class="field"><label for="beat-lag">Screen delay</label><input type="range" id="beat-lag" min="0" max="0.3" step="0.01" value="${settings.screenLag}"><span class="ends"><small>None</small><small class="beat-now">${ms(settings.screenLag)}</small><small>A lot</small></span></div>
        <div class="row"><button class="btn small" data-do="done" data-hand>Done</button><button class="btn small quiet" data-do="again" data-hand>Start again</button></div></div></section>`);
    const ring = $<HTMLElement>('.beat-ring', root), ball = $<HTMLElement>('.beat-ball', root), said = $('[role=status]', root), bar = $<HTMLElement>('.bar i', root), range = $<HTMLInputElement>('#beat-lag', root), now = $('.beat-now', root);
    let test = new BeatTest(), start = -1, clock = 0, drawn = 0, tapped = 0;
    const set = (lag: number) => { updateSettings({ screenLag: lag }); range.value = String(lag); now.textContent = ms(lag); };
    const clap = (at: number) => {
      if (!test.clap(at)) return;
      tapped = 0.18; bar.style.transform = `scaleX(${test.progress})`;
      const { lag } = test;
      if (lag !== null) { set(lag); said.textContent = lag < 0.04 ? 'Your screen keeps up well. Nothing to correct.' : `Set to ${ms(lag)}. Games now allow for it.${lag > 0.09 ? ' If this is a TV, turning on its Game Mode makes a bigger difference.' : ''}`; }
      else said.textContent = test.progress < 1 ? 'Keep going…' : 'Those were a bit uneven. Keep going until it settles.';
    };
    const again = () => { test = new BeatTest(); start = -1; bar.style.transform = 'scaleX(0)'; said.textContent = 'Watch a few first, then join in.'; };
    range.addEventListener('input', () => { updateSettings({ screenLag: Number(range.value) }); now.textContent = ms(settings.screenLag); });
    const pressed = (e: Event) => clap(clock + (e.timeStamp - drawn) / 1000);
    $('.beat-stage', root).addEventListener('pointerdown', pressed);
    onPress(root, { back: () => this.go.lab(), done: () => this.go.lab(), again });
    // Nothing else is drawn meanwhile, so the ring is as smooth and as prompt as this computer can make it.
    this.app.stage.clear();
    this.app.show({
      root, pointing: true,
      leave: () => input.tune(),
      update: (dt, t) => {
        if (start < 0) start = t;
        clock = t - start; drawn = performance.now();
        // One circle closes in on another, so the moment can be seen coming.
        const k = (clock % BEAT) / BEAT, hit = Math.max(0, 1 - k * 5);
        ring.style.transform = `scale(${1 + (1 - k) * 2.2})`; ring.style.opacity = String(0.25 + k * 0.75);
        ball.style.transform = `scale(${1 + hit * 0.12})`;
        tapped = Math.max(0, tapped - dt); ball.classList.toggle('on', tapped > 0);
        for (const m of input.trackers) for (const e of m.events) if (e.type === 'clap') clap(clock - (m.now - e.occurredAt));
      },
      key: (e) => {
        if (e.code === 'Escape') this.go.lab();
        if (e.code !== 'Space' || e.repeat) return;
        // On a button, the space bar still presses the button.
        if ((e.target as Element | null)?.closest?.('button')) return;
        e.preventDefault(); pressed(e);
      },
    });
  }
}
