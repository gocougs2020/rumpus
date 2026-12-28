import type { App } from '../app';
import { audio } from '../engine/audio';
import type { Kit } from '../engine/kits';
import { speech } from '../engine/speech';
import { callThem, castOf } from '../games/seats';
import type { GameInfo } from '../games/types';
import { LightCoach } from '../motion/light';
import type { SideCamera } from '../motion/side-camera';
import type { MotionTracker } from '../motion/tracker';
import { LM } from '../motion/types';
import { settings } from '../settings';
import { readDetails } from './dictate';
import { $, el, esc } from './dom';
import { drawSide } from './split-view';
import { drawView } from './view';

const KEYS_ONE = [['← →', 'Step left or right'], ['↑ or Space', 'Jump'], ['↓', 'Duck'], ['Mouse', 'Right hand (hold Shift for both)'], ['Click', 'Throw, punch or swing (Shift-click for left)'], ['Q E', 'Raise left or right arm'], ['Z C', 'Hold left or right arm out'], ['X', 'Clap'], ['R', 'Run in place']];
const KEYS_TWO = [['Player 1', 'A D step, W jump, S duck, mouse for hands, F G punch or swing, Q E Z C arms, X clap, R run'], ['Player 2', '← → step, ↑ jump, ↓ duck, K L punch or swing, U O M . arms, N clap, P run']];
/** Someone stepping up isn't asked for their raised hands straight away, as the last person's may still be up. In seconds. */
const STEP_UP = 1.2;

export interface Framed {
  /** Which of the people taking turns this is, or null when nobody does. */
  who: number | null;
  /** They have to come to the camera first, so it waits until they say they are there. */
  call: boolean;
  /** Something to tell everyone meanwhile, such as how the last person did. */
  news?: string;
}

/**
 * The picture of the players before they play. It waits until everyone stands in the middle of what each
 * camera sees, measures how they stand while they hold still, and then counts them in, with the picture
 * and their skeletons in view all along. Every round and every turn starts from a fresh measurement.
 */
export class Framing {
  readonly root: HTMLElement;
  /** The next person hasn't said they are there yet. */
  waiting: boolean;
  private light = new LightCoach();
  private view: HTMLCanvasElement;
  private inset: HTMLElement;
  private count: HTMLElement;
  private lamp: HTMLElement;
  private card: HTMLElement | null = null;
  private cues: { root: HTMLElement; text: HTMLElement; bar: HTMLElement; name: Element | null }[];
  private cam: boolean;
  private start: number;
  private left: number;
  private shown = 0;
  private chimed = false;
  /** True from the moment everyone is in the middle: only then does standing still count. */
  private placed: boolean;
  private sideWait = 0;
  private waited = 0;

  constructor(private app: App, private info: GameInfo, private how: Framed) {
    const { input } = app, cam = this.cam = input.mode === 'camera', keys = input.players === 2 ? KEYS_TWO : KEYS_ONE, { who, call, news } = how;
    this.waiting = call; this.placed = !cam; this.left = this.start = cam ? 2.4 : 3.2;
    // Player 1 is still being worked out while people walk in. The round fixes it when it starts.
    input.holdLead = false;
    // Whoever it is may be recognised, and nothing is left over from the last one.
    if (call) input.roster.sit(1);
    const kits = input.trackers.map((_, i) => this.kit(i));
    this.root = el(`<section class="ready"><canvas class="view" aria-hidden="true"></canvas>
      <button class="btn quiet back" data-do="back" data-hand>Back</button>
      <div class="side-inset" hidden><canvas aria-hidden="true"></canvas><b>Second camera</b></div>
      <p class="light-tip" role="status"></p>
      <div class="cues">${kits.map((k) => `<div class="cue" style="--kit:${k.css}">${kits.length > 1 || who !== null || k.name !== 'Player 1' ? `<small>${esc(k.name)}</small>` : ''}<p role="status">Step into view</p><div class="bar"><i></i></div></div>`).join('')}</div>
      ${cam || call ? '' : `<div class="keys"><h2>Keys</h2><dl>${keys.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></div>`}
      <b class="count${kits.length > 1 ? '' : ' aside'}" aria-live="assertive"></b></section>`);
    this.view = $<HTMLCanvasElement>('.view', this.root); this.inset = $('.side-inset', this.root); this.count = $('.count', this.root); this.lamp = $('.light-tip', this.root);
    this.cues = [...this.root.querySelectorAll<HTMLElement>('.cue')].map((c) => ({ root: c, text: $('p', c), bar: $<HTMLElement>('i', c), name: c.querySelector('small') }));
    if (who !== null && (call || !settings.names[who])) {
      const { name, css } = kits[0];
      this.card = el(`<div class="scan-step step-up" style="--kit:${css}">${news ? `<p class="news">${esc(news)}</p>` : ''}${call ? `<h2 aria-live="assertive" tabindex="-1">${esc(name)}, you’re up!</h2>` : ''}
        ${settings.names[who] ? '' : `<label class="field">Name (optional)<input maxlength="16" autocomplete="off" placeholder="${esc(name)}" data-say="name|my name|player ${who + 1}"></label>${app.voice.listening ? '<small>Or say “I’m Sam”</small>' : ''}`}</div>`);
      this.card.querySelector('input')?.addEventListener('change', (e) => this.called((e.target as HTMLInputElement).value));
      this.root.append(this.card);
    }
    if (call) {
      const go = el(`<button class="btn big scan-skip step-go" type="button" data-hand data-do="there" data-say="I’m ready|I am ready|ready|go">I’m ready</button>`);
      go.addEventListener('click', () => this.there());
      this.root.append(go);
      if (settings.level === 'kids') speech.say(`${kits[0].name}, you’re up!`);
      audio.play('whistle');
    }
    this.measure();
  }

  /** What this player looks like and is called. In a rotation the tracker only knows them as the one person it can see. */
  kit(i: number): Kit {
    const { input } = this.app, { who } = this.how;
    // Until they are there, it is still the last person in the picture.
    return who === null ? input.kit(i) : castOf(who, this.waiting ? null : input.named(i));
  }
  /** The next person says what they are called. */
  private called(name: string) {
    const { who } = this.how;
    if (who === null) return;
    callThem(who, name);
    const now = this.kit(0).name, h = this.card?.querySelector('h2'), field = this.card?.querySelector('input');
    if (h) h.textContent = `${now}, you’re up!`;
    if (field && document.activeElement !== field) field.value = settings.names[who];
  }
  /** Listens for a name. Only one said as a name counts, as there is usually other talk in the room. */
  dictate(heard: string) {
    const name = this.how.who === null ? undefined : readDetails(heard, 'name')?.name;
    if (!name) return false;
    this.called(name);
    const field = this.card?.querySelector('input'); if (field) field.value = name;
    return true;
  }
  /** They say they are standing there, so measure them. */
  there() {
    if (!this.waiting) return;
    this.waiting = false; this.app.cursor.rest(); this.keep();
    this.root.querySelector('.step-go')?.remove(); this.card?.remove(); this.card = null;
    audio.play('good'); this.measure();
  }
  /** Whatever is typed in the box and not finished with is still their name. */
  private keep() { const field = this.card?.querySelector('input'); if (field?.value.trim()) this.called(field.value); }
  private measure() {
    const { input } = this.app;
    input.recalibrate();
    // A little longer than usual, so the measurement is of someone standing, not of someone arriving.
    if (this.cam) for (const t of input.trackers) t.settleTime = 0.9;
  }
  /** Says whether the key was for this. */
  key(e: KeyboardEvent): boolean {
    const typing = (e.target as Element | null)?.matches?.('input') ?? false;
    if (typing && e.code === 'Enter') { (e.target as HTMLElement).blur(); this.there(); return true; }
    if (typing) return e.code !== 'Escape';
    if (!this.waiting || (e.code !== 'Space' && e.code !== 'Enter') || (e.target as Element | null)?.closest?.('button')) return false;
    e.preventDefault(); this.there();
    return true;
  }

  /** @returns true once everyone has been counted in. */
  update(dt: number): boolean {
    const { input } = this.app, { cam, inset } = this;
    drawView(this.view, input, true, this.how.who === null ? undefined : [this.kit(0).css]);
    const tip = this.light.tip(input);
    if (this.lamp.textContent !== tip) this.lamp.textContent = tip;
    const helped = cam && !!this.info.second && input.side.on && (input.views.auto || !!input.views.side);
    inset.hidden = !helped;
    if (helped) drawSide($<HTMLCanvasElement>('canvas', inset), input, 'contain');
    if (this.waiting) {
      this.waited += dt;
      this.cues.forEach((c) => { tell(c.text, cam ? 'Raise both hands to start' : 'Press Space to start'); c.bar.style.transform = 'scaleX(0)'; });
      if (cam && this.waited > STEP_UP && input.trackers[0].did('handsUp')) this.there();
      return false;
    }
    // Once they have been placed, a small shuffle doesn't send them back to the start.
    const where = input.trackers.map((t, i) => (cam ? placing(t, i, input.players, this.placed) : t.present ? '' : 'Step into view'));
    let beside = helped ? sidePlacing(input.side, input.players, this.placed) : '';
    // A second camera that is pointing at the wall shouldn't stop anyone playing.
    this.sideWait = beside && where.every((w) => !w) ? this.sideWait + dt : 0;
    if (this.sideWait > 12) beside = '';
    const centred = where.every((w) => !w) && !beside;
    if (cam && centred !== this.placed) { this.placed = centred; input.recalibrate(); }
    // Someone at the keyboard is still typing their name.
    const typing = !cam && document.activeElement?.matches('input'), all = !typing && centred && input.trackers.every((t) => t.present && t.status === 'ready');
    input.trackers.forEach((t, i) => {
      const still = centred && t.status === 'ready', c = this.cues[i], { name, css } = this.kit(i);
      if (c.name && c.name.textContent !== name) { c.name.textContent = name; c.root.style.setProperty('--kit', css); }
      tell(c.text, where[i] || beside || (still ? seesEnough(t, this.info.needs) : t.handsUp ? 'Arms down' : 'Hold still…'));
      c.bar.style.transform = `scaleX(${still ? 1 : centred ? t.progress : 0})`;
      c.root.classList.toggle('ok', still);
    });
    // Out of the way of the countdown, unless they are in the middle of typing.
    if (this.card) this.card.hidden = all && !this.card.contains(document.activeElement);
    inset.classList.toggle('ok', helped && !sidePlacing(input.side, input.players, this.placed));
    if (!all) { this.left = this.start; this.shown = 0; this.chimed = false; this.count.textContent = ''; return false; }
    if (!this.chimed) { this.chimed = true; audio.play('good'); }
    this.left -= dt;
    const n = Math.ceil(this.left), { count } = this;
    if (n !== this.shown && n > 0 && n <= 3) { this.shown = n; count.textContent = String(n); audio.play('tick'); count.classList.remove('beat'); void count.offsetWidth; count.classList.add('beat'); }
    if (this.left > 0) return false;
    this.keep();
    return true;
  }
}
const tell = (p: HTMLElement, text: string) => { if (p.textContent !== text) p.textContent = text; };

/**
 * What a player should do to stand well in the main camera's picture, or '' when they do.
 * @param loose they were well placed a moment ago, so allow a little more.
 */
function placing(t: MotionTracker, i: number, players: number, loose: boolean) {
  if (!t.present) return players > 1 ? `Stand on the ${i ? 'right' : 'left'} side` : 'Step into the box';
  const nose = t.points[LM.nose], ls = t.points[LM.lShoulder], rs = t.points[LM.rShoulder];
  const cx = (ls.x + rs.x) * 0.5, sw = Math.hypot(ls.x - rs.x, ls.y - rs.y);
  if (nose.y < 0.06 || sw > 0.38) return 'Step back';
  if (sw < 0.045) return 'Step closer';
  const middle = players > 1 ? (i ? 0.73 : 0.27) : 0.5, reach = (players > 1 ? 0.15 : 0.17) + (loose ? 0.07 : 0);
  if (Math.abs(cx - middle) > reach) return players > 1 ? `Middle of the ${i ? 'right' : 'left'} box` : 'Step to the middle';
  // A small child can stand anywhere and still be cut off by a camera that points over their head.
  if (nose.y > 0.55 && t.framing !== 'full') return 'Tilt the camera down';
  return '';
}

/** What to say to someone who is ready. More of them in the picture would help some games, but isn't worth holding anyone up for. */
function seesEnough(t: MotionTracker, needs: GameInfo['needs']) {
  const order = ['none', 'shoulders', 'hips', 'knees', 'full'], sees = order.indexOf(t.framing);
  if (needs && sees < order.indexOf(needs)) return `Ready! Best if I see your ${{ hips: 'hips', knees: 'knees', full: 'feet' }[needs]}`;
  return sees < 2 ? 'Ready! Back a bit if you can' : 'Ready!';
}

/** The same for the second camera, which has to see everyone too before it can help. */
function sidePlacing(side: SideCamera, players: number, loose: boolean) {
  // If it has gone quiet the main camera carries on alone.
  if (!side.live) return '';
  if (players > 1 && side.bodies.length === 1) return 'Both in view of camera 2';
  if (!side.bodies.length) return sideSees(undefined, players, loose);
  return side.bodies.map((b) => sideSees(b, players, loose)).find(Boolean) ?? '';
}
function sideSees(b: SideCamera['bodies'][number] | undefined, players: number, loose: boolean) {
  const seen = (n: number) => !!b && (b[n].visibility ?? 1) > 0.4;
  if (!b || !(seen(LM.lShoulder) || seen(LM.rShoulder))) return 'Step in view of camera 2';
  const cx = (b[LM.lShoulder].x + b[LM.rShoulder].x) / 2, edge = players > 1 ? (loose ? 0.05 : 0.09) : loose ? 0.14 : 0.22;
  if (cx < edge || cx > 1 - edge) return players > 1 ? 'Both in view of camera 2' : 'Middle of camera 2’s view';
  if (b[LM.nose].y < 0.03) return 'Step back from camera 2';
  if (!(seen(LM.lHip) || seen(LM.rHip)) || Math.max(b[LM.lHip].y, b[LM.rHip].y) > 0.98) return 'Show camera 2 your hips';
  return '';
}
