import { Round, type App, type Screen } from '../app';
import { audio } from '../engine/audio';
import { KITS, type Kit } from '../engine/kits';
import { GAMES, HOME, MORE } from '../games';
import { onThemeEditor } from '../games/runner/editor';
import { ThemePreview } from '../games/runner';
import { COLORS, deleteTheme, isCustom, saveTheme, SCENERY, SHAPES, type Scenery, type Shape, type Theme } from '../games/runner/themes';
import { callThem, castOf, MANY, MOST_TURNS, seatsFor } from '../games/seats';
import type { GameInfo } from '../games/types';
import { parseCommand, type Command } from './voice-commands';
import { CameraError, PROBLEMS } from '../motion/camera';
import { LightCoach } from '../motion/light';
import { prewarmPoseAssets } from '../motion/pose-engine';
import { people } from '../motion/motion-id';
import type { MotionTracker } from '../motion/tracker';
import type { MotionEvent } from '../motion/types';
import { bestScore, LEVELS, recordScore, settings, updateSettings, type Level } from '../settings';
import { allowed, startsItself, stopAsking } from './allow';
import { Court } from './court';
import { $, el, esc } from './dom';
import { Framing } from './framing';
import { moveIcon, type MoveIcon } from './icons';
import { PeoplePages } from './people';
import { onPress } from './press';
import { openSettings } from './settings-dialog';
import { SetupPages } from './setup';
import { openSideCamera, sideNews } from './side-dialog';
import { SideButton } from './side-tip';
import { SplitView } from './split-view';
import { sayTo, type Said } from './spoken';
import { StudioPages } from './studio';

const thumb = (id: string) => new URL(`thumbs/${id}.webp`, document.baseURI).href;

const COUNTED = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
/** The buttons a spoken command presses, in order of preference. The first one on the screen wins. */
const SPOKEN: Record<string, string[]> = {
  play: ['play', 'again', 'resume'], again: ['again', 'restart', 'play'], resume: ['resume'],
  back: ['back', 'menu', 'home', 'quit', 'cancel'], menu: ['menu'], recenter: ['recenter', 'centre'], done: ['done'],
};
/** How far a rotation has got in a game that everyone plays a whole round of: whose go it is, what everyone is called, and the scores so far. */
interface Relay { who: number; kits: Kit[]; scores: number[]; news: string }

export class Screens {
  private loading = false;
  private hintEl: Element | null = null;
  private onHome = false;
  private light = new LightCoach();
  /** Where people get a Motion ID. */
  private people: PeoplePages;
  /** Where the room and the screen are measured. */
  private setup: SetupPages;
  /** Where a developer records moves for the games to learn from. */
  private studio: StudioPages;
  constructor(private app: App) {
    this.people = new PeoplePages(app, { home: () => this.home(), lab: () => this.lab(), voice: () => this.setVoice(true), camera: () => { this.problem = null; return this.startCamera(); } });
    this.setup = new SetupPages(app, { lab: () => this.lab(), camera: () => { this.problem = null; return this.startCamera(); } });
    this.studio = new StudioPages(app, { home: () => this.home(), camera: () => this.cameraOrWhy(), second: () => this.secondCamera() });
    onThemeEditor((theme, isNew) => this.themeEditor(theme, isNew));
    app.input.onLost = () => this.home('missing');
    app.input.side.onChange = () => { if (!this.loading) this.status(); };
    void this.autostart();
    const heard = el('<p class="heard" role="status"></p>');
    let timer = 0;
    document.body.append(heard);
    // Showing what was heard lets the player see why something just happened.
    const show = (text: string, seconds: number) => {
      heard.textContent = text; heard.classList.add('on');
      // A dialog covers everything outside it, so this goes inside the one that is open.
      (document.querySelector('dialog[open]') ?? document.body).append(heard);
      clearTimeout(timer); timer = window.setTimeout(() => { heard.classList.remove('on'); document.body.append(heard); }, seconds * 1000);
    };
    app.voice.onHeard = (ways) => {
      for (const way of ways) {
        // The name of a button first, said by itself. Then anything the page can write down, then the
        // commands, then a name inside a sentence. Last, a short answer to what the page has asked.
        const asked = () => { const c = parseCommand(way, GAMES); return !!c && this.command(c); };
        const tell = (bare: boolean) => !document.querySelector('dialog[open]') && !!app.current?.dictate?.(way, bare);
        let which = this.say(way, true);
        if (!which.done && !which.ask && !tell(false) && !asked()) { which = this.say(way, false); if (!which.done && !which.ask && !tell(true)) continue; }
        if (which.ask) show(`Say ${which.ask.slice(0, 4).map((n) => `“${n}”`).join(' or ')}`, 4);
        else { audio.play('tap'); show(`“${way.trim()}”`, 1.8); }
        return true;
      }
      return false;
    };
    app.voice.onChange = () => this.voiceOffer();
    if (settings.voice) {
      app.voice.set(true);
      // A browser that wants a click before it will listen gets one soon enough.
      const retry = () => { removeEventListener('pointerdown', retry); removeEventListener('keydown', retry); if (settings.voice && !app.voice.listening) app.voice.set(true); };
      addEventListener('pointerdown', retry); addEventListener('keydown', retry);
    }
    // Quietly cache the pose model in the background on good connections so pressing Play is instant.
    setTimeout(() => prewarmPoseAssets(settings.detail), 1200);
  }

  /** Presses the button, or sets the setting, whose name was said. A dialog that is open is the only thing listening. */
  private say(heard: string, whole: boolean): Said {
    const screen = this.app.current, dialog = document.querySelector('dialog[open]');
    if (!dialog && (!screen || screen.spoken === false)) return { done: false };
    return sayTo(dialog ?? screen!.root, heard, whole);
  }

  /** Does what a player asked for out loud. Returns false if it means nothing on this screen. */
  command(c: Command): boolean {
    const screen = this.app.current, dialog = document.querySelector<HTMLDialogElement>('dialog[open]');
    if (dialog) return this.dialogCommand(dialog, c);
    if (!screen) return false;
    const did = screen.command?.(c);
    if (did !== undefined) return did;
    if (c.do === 'game') {
      const info = GAMES.find((g) => g.id === c.id);
      if (!info) return false;
      void this.play(info);
      return true;
    }
    if (c.do === 'home') { if (screen.root.matches('.home:not(.more)')) return false; this.home(); return true; }
    if (c.do === 'people') { if (screen.root.matches('.people')) return false; this.people.list(); return true; }
    // Saying how many there are saves counting up to it.
    if (c.do === 'players' && c.n >= MANY && screen.root.querySelector('[data-do=players]')) updateSettings({ turns: Math.min(MOST_TURNS, c.n) });
    const pick = c.do === 'players' ? [`players][data-n="${Math.min(MANY, c.n)}"`] : c.do === 'level' ? [`level][data-v="${c.level}"`] : SPOKEN[c.do] ?? [];
    for (const what of pick) {
      const b = [...screen.root.querySelectorAll<HTMLElement>(`[data-do=${what}]`)].find((x) => !x.closest('[hidden]') && !(x as HTMLButtonElement).disabled);
      if (b) { b.click(); return true; }
    }
    // These two make sense on any page, whether or not it has a button for them.
    if (c.do === 'level') { this.setLevel(c.level); return true; }
    if (c.do === 'recenter' && this.app.input.mode === 'camera') return this.app.input.recenterNow();
    return false;
  }
  /** What a command does while a dialog is open: it closes the dialog first, if it is about something behind it. */
  private dialogCommand(dialog: HTMLDialogElement, c: Command): boolean {
    if (c.do === 'level') {
      const list = dialog.querySelector<HTMLSelectElement>('#set-level');
      if (list) { list.value = c.level; list.dispatchEvent(new Event('change', { bubbles: true })); } else this.setLevel(c.level);
      return true;
    }
    if (c.do === 'recenter') return this.app.input.mode === 'camera' && this.app.input.recenterNow();
    if (c.do === 'home' || c.do === 'people' || c.do === 'game') {
      if (c.do === 'game' && !GAMES.some((g) => g.id === c.id)) return false;
      // What the dialog does when it closes comes first.
      dialog.addEventListener('close', () => { this.command(c); }, { once: true });
    } else if (c.do !== 'back' && c.do !== 'done') return false;
    dialog.close();
    return true;
  }

  private click = onPress;

  /** Turns the camera on by itself for someone who had it on the last time they were here. */
  private async autostart() {
    let asked = false;
    try { asked = sessionStorage.getItem('rumpus:asked') === '1'; sessionStorage.removeItem('rumpus:asked'); } catch { /* no storage */ }
    if (!asked && !settings.camera) return;
    const state = await allowed('camera');
    if (startsItself(true, state)) await this.startCamera(true);
    // Without this it looks as if it had been forgotten.
    else if (this.app.input.mode === 'off' && !this.loading) { this.problem = PROBLEMS.denied; this.status(); }
  }

  /** @returns true once the camera and the tracking are running. */
  private startCamera(quiet = false): Promise<boolean> {
    if (this.app.input.mode === 'camera') return Promise.resolve(true);
    // It may already be starting by itself, and is only quiet about what went wrong until someone asks for it.
    if (!quiet) this.quiet = false;
    if (!this.loading) { this.quiet = quiet; this.starting = this.openCamera(quiet); }
    return this.starting;
  }
  private starting = Promise.resolve(false);
  private quiet = false;
  private async openCamera(quiet: boolean) {
    this.loading = true;
    // Some hosts reload the page after the person allows the camera; remember we asked.
    try { if (!quiet) sessionStorage.setItem('rumpus:asked', '1'); } catch { /* no storage */ }
    this.status('Starting the camera', 0);
    // While the browser's own question is up is the moment to say which answer lasts.
    void allowed('camera').then((state) => { if (!this.loading || state === 'granted' || state === 'denied') return; this.asking = stopAsking(); this.status('Starting the camera', 0); });
    try {
      const on = await this.app.input.useCamera((f) => this.status(f < 1 ? `Loading ${Math.round(f * 100)}%` : 'Nearly ready', f));
      try { sessionStorage.removeItem('rumpus:asked'); } catch { /* no storage */ }
      this.loading = false; this.asking = ''; this.status(); return on;
    } catch (e) {
      this.loading = false; this.asking = '';
      // Saying no to a question they didn't ask for is an answer, not a problem.
      if (this.quiet && e instanceof CameraError && e.problem === 'denied') { this.status(); return false; }
      const problem = e instanceof CameraError ? PROBLEMS[e.problem] : { title: 'Body tracking didn’t load', fix: 'Check your internet, then try again.' };
      if (!(e instanceof CameraError)) console.error(e);
      this.problem = problem; this.status(); return false;
    }
  }
  private problem: { title: string; fix: string } | null = null;
  /** How to make the answer last, while the browser is asking about the camera. */
  private asking = '';

  /** Redraws the camera panel wherever it is on the current screen. */
  private status(text = '', progress = -1) {
    const box = document.querySelector<HTMLElement>('.status');
    this.hintEl = null;
    if (!box) return;
    const { mode } = this.app.input, slim = !!box.closest('.detail');
    const keyplay = document.querySelector<HTMLElement>('[data-do=keyplay]'); if (keyplay) keyplay.hidden = mode === 'keys';
    if (text) { box.innerHTML = `<p class="load" role="status">${esc(text)}</p><div class="bar"><i style="transform:scaleX(${Math.max(0.03, progress)})"></i></div>${this.asking ? `<p class="note">${esc(this.asking)}</p>` : ''}`; if (slim) box.scrollIntoView({ block: 'nearest' }); return; }
    if (this.problem && mode === 'off') box.innerHTML = `<div role="alert"><b>${esc(this.problem.title)}</b><p>${esc(this.problem.fix)}</p></div><div class="row"><button class="btn" data-do="camera">Try again</button>${slim ? '' : '<button class="btn quiet" data-do="keys" data-say="use the keyboard">Use keyboard</button>'}</div>`;
    // On a game's page the Play button already starts the camera.
    else if (slim) box.innerHTML = '';
    else if (mode === 'off') box.innerHTML = `<p>Your body is the controller. Video never leaves this device.</p><div class="row"><button class="btn" data-do="camera">Turn on camera</button><button class="btn quiet" data-do="keys" data-say="use the keyboard">Use keyboard</button></div>`;
    else if (mode === 'camera') box.innerHTML = `<p class="light-tip" role="status"></p><div class="who-offer" role="status"></div><p class="hint"></p><p class="side-line"></p><div class="row">${box.closest('.lab') ? '' : '<button class="btn small quiet" data-do="recenter" data-hand>Re-centre</button>'}${box.closest('.home') ? '' : `<button class="btn small quiet" data-do="side" data-say="add a second camera|add second camera|second camera">${this.app.input.side.on ? 'Second camera' : 'Add camera'}</button>`}<button class="btn small quiet" data-do="off" data-say="turn camera off|turn the camera off">Camera off</button></div>`;
    else box.innerHTML = `<p>Playing with the keyboard.</p><div class="row"><button class="btn small" data-do="camera" data-say="use the camera">Use camera</button></div>`;
    if (mode === 'camera' && !box.closest('.lab')) (box.querySelector('.hint') ?? box)[slim ? 'append' : 'after'](el('<div class="voice-offer" role="status"></div>'));
    this.voiceOffer();
    this.hintEl = box.querySelector('.hint');
    this.onHome = !!box.closest('.home');
  }
  /**
   * Offers voice commands as soon as the camera is on, since that is when players walk away from
   * the keyboard. Once they are on it says what to say, and if they can't work it says why.
   */
  private voiceOffer() {
    const box = document.querySelector<HTMLElement>('.voice-offer'); if (!box) return;
    const { voice } = this.app, name = GAMES[0].title, had = box.contains(document.activeElement);
    let html = '';
    if (!voice.supported) html = '';
    else if (settings.voice && voice.problem) html = `<b>Voice isn’t working</b><p>${esc(voice.problem)}</p><div class="row"><button class="btn small" data-do="voice">Try again</button><button class="btn small quiet" data-do="voiceoff">No thanks</button></div>`;
    else if (settings.voice) html = voice.hearing ? `<p><i aria-hidden="true"></i><span><b>Listening.</b> Say any button.</span></p><button class="btn small quiet" data-do="voiceoff" data-say="voice off|turn voice off|stop listening">Voice off</button>` : `<p>${esc(stopAsking(undefined, 'microphone'))}</p><button class="btn small quiet" data-do="voiceoff">Voice off</button>`;
    else if (!settings.voiceDeclined) html = `<b>Play by voice?</b><p>Say “play ${esc(name)}” or “pause”.</p><div class="row"><button class="btn small" data-do="voice" data-hand>Voice on</button><button class="btn small quiet" data-do="voicelater" data-hand>Not now</button></div><small>Chrome and Edge send what they hear to their speech service.</small>`;
    if (box.innerHTML === html) return;
    box.innerHTML = html; box.dataset.state = settings.voice && voice.hearing ? 'on' : '';
    // The button that was pressed has gone, so the keyboard carries on from what took its place.
    if (had) (box.querySelector<HTMLElement>('button') ?? document.querySelector<HTMLElement>('.status button'))?.focus({ preventScroll: true });
  }
  private setVoice(on: boolean) { updateSettings(on ? { voice: true, voiceDeclined: false } : { voice: false, voiceDeclined: true }); this.app.voice.set(on); }
  private hint() {
    const p = this.hintEl; if (!p) return;
    this.whoOffer();
    const t = this.app.input.trackers, up = t.filter((x) => x.present).length;
    const text = !up ? 'Step back so I can see you.' : t.some((x) => x.present && x.status !== 'ready') ? 'Hold still…' : this.onHome ? `${this.who()}Point at a game and hold.` : this.who().trim();
    if (p.textContent !== text) p.textContent = text;
    const lamp = p.parentElement!.querySelector('.light-tip')!, tip = this.light.tip(this.app.input);
    if (lamp.textContent !== tip) lamp.textContent = tip;
    const side = p.parentElement!.querySelector('.side-line')!, news = sideNews(this.app);
    if (side.textContent !== news) side.textContent = news;
  }
  /** Says which of two people is Player 1, since only they can point at things. */
  private who() {
    const { input } = this.app;
    const name = input.named(input.lead);
    if (input.players < 2) return name ? `Hi, ${name}! ` : '';
    return `${name ?? 'Player 1'}, on the ${input.lead ? 'right' : 'left'}, points. `;
  }
  /**
   * Asks who someone is when their build could be more than one person's. Guessing wrong would
   * give them somebody else's name and fit the games to somebody else's body.
   */
  private whoOffer() {
    const box = document.querySelector<HTMLElement>('.who-offer'); if (!box) return;
    const { input } = this.app, { seats } = input.roster, i = seats.findIndex((s) => !s.who && s.maybe.length), maybe = seats[i]?.maybe ?? [];
    const names = maybe.map((p) => esc(p.name)), key = `${i}:${maybe.map((p) => p.id).join()}`;
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.innerHTML = !names.length ? '' : `<b>${input.players > 1 ? `On the ${i ? 'right' : 'left'}: is` : 'Is'} that ${names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}` : names[0]}?</b>
      <div class="row">${maybe.map((p) => `<button class="btn small" data-do="iam" data-seat="${i}" data-id="${p.id}" data-say="I am ${esc(p.name)}|${esc(p.name)}" data-hand>${esc(p.name)}</button>`).join('')}<button class="btn small quiet" data-do="iam" data-seat="${i}" data-id="" data-hand>Someone else</button></div>`;
  }
  private camActions(): Record<string, (b: HTMLElement) => void> {
    return {
      iam: (b) => this.app.input.roster.say(Number(b.dataset.seat), people.get(b.dataset.id ?? '')),
      people: () => this.people.list(),
      camera: () => { this.problem = null; void this.startCamera(); },
      keys: () => { this.problem = null; this.app.input.useKeys(); this.status(); },
      recenter: () => { this.app.input.recenterNow(); },
      side: () => this.secondCamera(),
      voice: () => this.setVoice(true),
      voiceoff: () => this.setVoice(false),
      voicelater: () => { updateSettings({ voiceDeclined: true }); this.voiceOffer(); },
      off: () => { this.app.input.off(); updateSettings({ camera: false }); this.status(); },
    };
  }

  /** Opens the instructions for the second camera, turning the main one on from there if need be. */
  private secondCamera() {
    openSideCamera(this.app, () => this.cameraOrWhy());
  }
  /** Turns the main camera on. It gives back what went wrong, or '' if nothing did. */
  private async cameraOrWhy() {
    if (this.loading) return 'Starting…';
    this.problem = null;
    if (await this.startCamera()) return '';
    return this.problem ? `${(this.problem as { title: string }).title}. ${(this.problem as { fix: string }).fix}` : '';
  }

  private playersToggle() {
    const { players, turns } = settings, many = turns >= MANY;
    const choice = (n: number, on: boolean, text: string, more = '') => `<button type="button" role="radio" aria-checked="${on}" data-do="players" data-n="${n}"${more} data-hand>${text}</button>`;
    return `<div class="seg" role="radiogroup" aria-label="Players">${choice(1, !many && players === 1, '1 player')}${choice(2, !many && players === 2, '2 players')}${choice(MANY, many, many ? `${turns} players` : `${MANY}+ players`, ' data-say="three or more players|more players|change players"')}</div>`;
  }
  private levelToggle() {
    return `<div class="seg seg-level" role="radiogroup" aria-label="Level">${LEVELS.map((l) => `<button type="button" role="radio" aria-checked="${settings.level === l.id}" data-do="level" data-v="${l.id}" title="${l.name}: ${l.about}" data-hand>${l.name}</button>`).join('')}</div>`;
  }
  /** @param then draws the page they came from again. Three or more go by way of a page of their own, to say how many. */
  private setPlayers(b: HTMLElement, then: () => void) {
    const n = Number(b.dataset.n);
    if (n < MANY) { updateSettings({ turns: 1, players: n as 1 | 2 }); then(); return; }
    updateSettings({ turns: Math.max(MANY, settings.turns) }); this.crowd(then);
  }
  /** How many people are taking turns, and what they are called. */
  private crowd(then: () => void) {
    this.app.input.holdLead = false; this.seat();
    const row = (i: number) => `<label class="crowd-name" style="--kit:${KITS[i].css}"><span>${i + 1}</span><input maxlength="16" autocomplete="off" list="known" placeholder="${KITS[i].name}" aria-label="${KITS[i].name}’s name" data-i="${i}" data-say="player ${i + 1}|player ${COUNTED[i]}"></label>`;
    const root = el(`<section class="crowd tri">
      <div class="col left"><div class="panel"><h1>How many?</h1>
        <div class="stepper"><button class="btn big quiet" type="button" data-do="fewer" aria-label="One less" data-say="minus|subtract|take one away|remove one|one less|fewer|less" data-hand>−</button><output aria-live="polite"></output><button class="btn big quiet" type="button" data-do="more" aria-label="One more" data-say="plus|add|add one|add a player|add player|one more|more" data-hand>+</button></div></div></div>
      <div class="mid"></div>
      <div class="col right"><div class="panel"><h2>Names <small>Optional</small></h2><div class="crowd-names">${KITS.map((_, i) => row(i)).join('')}</div><datalist id="known">${people.list.map((p) => `<option value="${esc(p.name)}">`).join('')}</datalist>
        <button class="btn big" type="button" data-do="done" data-say="done|go back|back" data-hand autofocus>Done</button></div></div></section>`);
    const fields = [...root.querySelectorAll<HTMLInputElement>('input')], shown = $('output', root), fewer = $<HTMLButtonElement>('[data-do=fewer]', root), more = $<HTMLButtonElement>('[data-do=more]', root);
    const set = (n: number) => {
      const turns = Math.min(MOST_TURNS, Math.max(MANY, n));
      updateSettings({ turns }); shown.textContent = String(turns);
      fewer.disabled = turns === MANY; more.disabled = turns === MOST_TURNS;
      fields.forEach((f, i) => { f.parentElement!.hidden = i >= turns; });
    };
    // Set here, not in the page's text, since anyone can type anything.
    fields.forEach((f, i) => { f.value = settings.names[i] ?? ''; f.addEventListener('input', () => callThem(i, f.value)); });
    set(settings.turns);
    const court = new Court(this.app.stage, this.app.input, 0);
    this.click(root, { fewer: () => set(settings.turns - 1), more: () => set(settings.turns + 1), done: then });
    this.app.show({
      root, pointing: true, update: (dt, t) => court.update(dt, t),
      command: (c) => { if (c.do === 'back') { then(); return true; } if (c.do !== 'players') return undefined; if (c.n < MANY) { updateSettings({ turns: 1, players: c.n as 1 | 2 }); then(); } else set(c.n); return true; },
      key: (e) => { if (e.code === 'Escape' || (e.code === 'Enter' && (e.target as Element).matches('input'))) then(); },
    });
  }
  /** Follows as many people as this game has in front of the camera, or as many as share the picture when there is no game. */
  private seat(info?: GameInfo) { this.app.input.setPlayers(seatsFor(info ?? {}).view); }
  private setLevel(level: Level) { updateSettings({ level }); this.app.input.tune(); }

  /** A game's card. */
  private card(g: GameInfo) {
    return `<li><button class="game" data-do="game" data-id="${g.id}" data-say="${esc(g.title)}" data-hand style="--c:${g.color};--i:${g.ink}"><img src="${thumb(g.id)}" alt="" width="640" height="400"><span><b>${esc(g.title)}</b><small>${esc(g.tagline)}</small></span>${g.second ? '<em class="better">2 cameras help</em>' : ''}</button></li>`;
  }

  home(problem?: 'missing') {
    if (problem) this.problem = { title: 'The camera was disconnected', fix: 'Plug it back in.' };
    // Hands are easiest to follow out at the sides, so the middle of the screen is left for the toy.
    this.app.input.holdLead = false; this.seat();
    // The last card opens the rest of the games. Its picture is made of theirs.
    const more = `<li><button class="game more-card" data-do="more" data-say="more games|more" data-hand><i class="mosaic" aria-hidden="true">${MORE.map((g) => `<img src="${thumb(g.id)}" alt="" width="640" height="400">`).join('')}</i><span><b>More games</b><small>${MORE.length} more to play</small></span></button></li>`;
    // The toolbar and the camera panel are on the right, so there are fewer cards there.
    const half = Math.ceil((HOME.length + 2) / 4) * 2;
    const root = el(`<section class="home tri">
      <div class="col left"><header class="lead"><h1>Wobblebops</h1><a class="credit" href="https://logandziuk.com" target="_blank" rel="noopener">Made by Logan</a></header>
        <ul class="games">${HOME.slice(0, half).map((g) => this.card(g)).join('')}</ul></div>
      <div class="mid"></div>
      <div class="col right"><nav class="tools" aria-label="Setup"><div class="tools-row">${this.playersToggle()}${this.levelToggle()}</div><div class="tools-row"><button class="btn small quiet" data-do="lab" data-hand>Motion lab</button><button class="btn small quiet" data-do="settings">Settings</button><claude-share></claude-share></div></nav>
        <ul class="games">${HOME.slice(half).map((g) => this.card(g)).join('')}${more}</ul>
        <div class="status"></div></div>
    </section>`);
    const second = new SideButton(this.app);
    $('[data-do=lab]', root).after(second.root);
    const court = new Court(this.app.stage, this.app.input, 0);
    this.click(root, {
      ...this.camActions(),
      players: (b) => this.setPlayers(b, () => this.home()),
      level: (b) => { this.setLevel(b.dataset.v as Level); this.home(); },
      game: (b) => this.game(GAMES.find((g) => g.id === b.dataset.id)!),
      more: () => this.more(),
      lab: () => this.lab(),
      settings: () => openSettings(this.app, () => this.home(), { second: () => this.secondCamera(), studio: () => void this.studio.open() }),
    });
    this.app.show({ root, pointing: true, update: (dt, t) => { court.update(dt, t); second.update(); this.hint(); }, key: (e) => { if (e.code === 'Escape') second.close(); } });
    this.status();
  }

  /** The second page of games. */
  more() {
    this.app.input.holdLead = false; this.seat();
    // Whole rows of two on the left, and the same number or fewer on the right.
    const half = Math.ceil(MORE.length / 4) * 2;
    const root = el(`<section class="home more tri">
      <div class="col left"><header class="lead"><button class="btn quiet back" data-do="back" data-hand>All games</button><h1>More games</h1></header>
        <ul class="games">${MORE.slice(0, half).map((g) => this.card(g)).join('')}</ul></div>
      <div class="mid"></div>
      <div class="col right"><nav class="tools" aria-label="Setup"><div class="tools-row">${this.playersToggle()}${this.levelToggle()}</div></nav>
        <ul class="games">${MORE.slice(half).map((g) => this.card(g)).join('')}</ul>
        <div class="status"></div></div>
    </section>`);
    const court = new Court(this.app.stage, this.app.input, 0);
    this.click(root, {
      ...this.camActions(),
      back: () => this.home(),
      players: (b) => this.setPlayers(b, () => this.more()),
      level: (b) => { this.setLevel(b.dataset.v as Level); this.more(); },
      game: (b) => this.game(GAMES.find((g) => g.id === b.dataset.id)!),
    });
    this.app.show({ root, pointing: true, update: (dt, t) => { court.update(dt, t); this.hint(); }, key: (e) => { if (e.code === 'Escape') this.home(); } });
    this.status();
  }
  /** Back to whichever page a game was chosen from. */
  private list(info: GameInfo) { if (MORE.includes(info)) this.more(); else this.home(); }

  game(info: GameInfo) {
    this.app.input.holdLead = false; this.seat(info);
    const best = bestScore(info.id);
    const root = el(`<section class="detail tri" style="--c:${info.color};--i:${info.ink}">
      <div class="col left sheet">
        <button class="btn quiet back" data-do="back" data-hand>${MORE.includes(info) ? 'More games' : 'All games'}</button>
        <div class="pic"><img src="${thumb(info.id)}" alt="" width="640" height="400"></div>
        <div class="about"><h1>${esc(info.title)}</h1><p>${esc(info.tagline)}</p>
          <ul class="moves">${info.moves.map((m) => `<li>${moveIcon(m.icon)}<span>${esc(m.text)}</span></li>`).join('')}</ul>
          <div class="one-camera"></div>
          <p class="meta">${[esc(info.length), best ? `Best ${best.toLocaleString()}` : ''].filter(Boolean).join(' · ')}</p>
        </div>
      </div>
      <div class="mid"></div>
      <div class="col right sheet">
        <button class="btn big" data-do="play" data-hand autofocus>Play</button>
        <div class="start">${this.playersToggle()}${this.levelToggle()}<button class="btn small quiet" data-do="keyplay" data-say="play with keyboard">Use keyboard</button></div>
        <div class="options"></div>
        <div class="status"></div>
      </div></section>`);
    const court = new Court(this.app.stage, this.app.input, 0);
    const options = $('.options', root);
    const draw = () => { info.options?.(options, draw); };
    draw(); if (!info.options) options.remove();
    this.click(root, {
      ...this.camActions(),
      back: () => this.list(info),
      players: (b) => this.setPlayers(b, () => this.game(info)),
      level: (b) => { this.setLevel(b.dataset.v as Level); this.game(info); },
      play: () => void this.play(info),
      keyplay: () => { this.app.input.useKeys(); this.ready(info); },
    });
    const note = $('.one-camera', root);
    this.app.show({ root, pointing: true, update: (dt, t) => { court.update(dt, t); this.hint(); this.oneCamera(note, info); }, key: (e) => { if (e.code === 'Escape') this.list(info); } });
    this.oneCamera(note, info);
    this.status();
  }
  /** What to know about playing this game with one camera. It changes as a second one comes and goes. */
  private oneCamera(note: HTMLElement, info: GameInfo) {
    const { input } = this.app, helped = input.connected && info.second === 'full', add = !!info.second && !input.connected && input.mode !== 'camera', key = `${helped}${add}`;
    if ((!info.second && !info.stance) || note.dataset.key === key) return;
    note.dataset.key = key;
    note.innerHTML = helped || !(info.stance || add) ? '' : `${info.stance ? moveIcon('turned') : ''}<div>${info.stance ? `<b>${esc(info.stance)}</b>` : ''}${add ? '<button class="btn small quiet" type="button" data-do="side" data-say="add a second camera|add second camera|second camera" data-hand>Add a second camera</button>' : ''}</div>`;
  }

  private async play(info: GameInfo) {
    this.seat(info);
    if (this.app.input.mode === 'off') { this.problem = null; const go = ++this.going; if (!(await this.startCamera()) || go !== this.going) return; }
    this.ready(info);
  }
  /** Goes up each time Play is pressed, so that only the last press starts a game once the camera is on. */
  private going = 0;

  /**
   * Frames whoever plays next, and counts them in. In a game without turns of its own, everyone in the
   * rotation plays a whole round, and `relay` is how far through them it is.
   */
  private ready(info: GameInfo, relay?: Relay) {
    const { input } = this.app, { turns, relay: many } = seatsFor(info);
    if (many > 1) relay ??= { who: 0, kits: Array.from({ length: many }, (_, i) => castOf(i)), scores: [], news: '' };
    const who = relay?.who ?? 0, framing = new Framing(this.app, info, { who: relay || turns > 1 ? who : null, call: who > 0, news: relay?.news });
    this.click(framing.root, { back: () => this.game(info) });
    this.app.show({
      root: framing.root, pointing: input.mode === 'camera', second: info.second ?? null,
      leave: () => input.tune(),
      update: (dt) => {
        if (!framing.update(dt)) return;
        // Known by name from here on, unless somebody else already goes by it.
        const kit = framing.kit(0);
        if (relay && !relay.kits.some((k, i) => i !== who && k.name === kit.name)) relay.kits[who] = kit;
        this.round(info, relay);
      },
      dictate: (heard) => framing.dictate(heard),
      key: (e) => { if (!framing.key(e) && e.code === 'Escape') this.game(info); },
    });
  }

  private round(info: GameInfo, relay?: Relay) {
    const results = (scores: number[], note: string, kits: Kit[]) => {
      if (!relay) { this.results(info, scores, note, kits); return; }
      const all = [...relay.scores, scores[0]], next = relay.who + 1;
      if (next < relay.kits.length) this.ready(info, { who: next, kits: relay.kits, scores: all, news: `${relay.kits[relay.who].name}: ${scores[0].toLocaleString()}` });
      else this.results(info, all, '', relay.kits);
    };
    this.app.show(new Round(this.app, info, { again: () => this.ready(info), menu: () => this.game(info), home: () => this.list(info), results }, relay?.kits[relay.who]));
  }

  private results(info: GameInfo, scores: number[], note: string, kits: Kit[]) {
    // Everyone who took turns was followed by the same tracker, so it can't say who did what.
    const { input } = this.app, kit = (i: number) => kits[i], turns = scores.length > input.players;
    const two = scores.length > 1, top = Math.max(...scores), winner = two ? (scores.filter((s) => s === top).length > 1 ? -1 : scores.indexOf(top)) : 0;
    const record = recordScore(info.id, top);
    const title = two ? (winner < 0 ? 'It’s a tie!' : `${esc(kit(winner).name)} wins!`) : record ? 'New best score!' : `Nice moves${input.named(0) ? `, ${esc(input.named(0))}` : ''}!`;
    const card = (s: number, i: number) => {
      const m = turns ? null : this.app.input.trackers[i].stats, rows = !m ? [] : ([['Jumps', m.jumps], ['Ducks', m.ducks], ['Sidesteps', m.dodges], ['Throws', m.throws], ['Steps', m.steps]] as const).filter(([, n]) => n > 0);
      return `<div class="score" style="--kit:${kit(i).css}">${two ? `<small>${esc(kit(i).name)}</small>` : ''}<b>${s.toLocaleString()}</b>${rows.length ? `<dl>${rows.map(([k, n]) => `<div><dt>${k}</dt><dd>${n}</dd></div>`).join('')}</dl>` : ''}</div>`;
    };
    const root = el(`<section class="results tri">
      <div class="col left"><div class="panel"><h1>${title}</h1><p>${[esc(note), !record && !two ? `Best ${bestScore(info.id).toLocaleString()}` : ''].filter(Boolean).join(' · ')}</p><div class="scores"${scores.length > 2 ? ' data-many' : ''}>${scores.map(card).join('')}</div></div></div>
      <div class="mid"></div>
      <div class="col right"><div class="panel choose"><button class="btn big" data-do="again" data-hand autofocus>Play again</button><button class="btn big quiet" data-do="menu" data-say="game menu|change players|change level" data-hand>Game menu</button><button class="btn big quiet" data-do="home" data-say="all games|another game" data-hand>All games</button>
        ${this.app.input.mode === 'camera' ? '<p class="tip">Both hands up: play again</p>' : ''}</div></div></section>`);
    const court = new Court(this.app.stage, this.app.input, 0, 9.4, turns ? Math.min(0, winner) : winner);
    input.holdLead = false;
    audio.play('win');
    this.click(root, { again: () => this.ready(info), menu: () => this.game(info), home: () => this.list(info) });
    this.app.show({ root, pointing: true, update: (dt, t) => { court.update(dt, t); if (t > 1.5 && input.trackers[input.lead].did('handsUp')) this.ready(info); }, key: (e) => { if (e.code === 'Escape') this.game(info); } });
  }

  /** Shows every move the tracker can read, live, so people can check their setup. */
  lab() {
    const { input } = this.app;
    input.holdLead = false; this.seat();
    const list: [string, MoveIcon, string, (t: MotionTracker) => boolean][] = [
      ['jump', 'jump', 'Jump', (t) => t.jumping], ['left', 'side', 'Step left', (t) => t.lane === -1], ['right', 'side', 'Step right', (t) => t.lane === 1], ['duck', 'duck', 'Duck', (t) => t.ducking],
      ['up', 'up', 'Both hands up', (t) => t.handsUp], ['wide', 'wide', 'Arms out wide', (t) => t.armsOut], ['throw', 'throw', 'Throw or punch', () => false], ['swing', 'slash', 'Swing an arm', () => false], ['clap', 'clap', 'Clap', () => false], ['run', 'run', 'Run in place', (t) => t.running > 0.15],
    ];
    const measured = settings.rooms[input.players > 1 ? 2 : 1].some(Boolean);
    const root = el(`<section class="lab"><header><button class="btn small quiet" data-do="back" data-hand>All games</button><h1>Motion lab</h1><p>Try each move.</p><div class="row lab-setup"><button class="btn small" data-do="people" data-say="motion ID|motion idea|who am I|players" data-hand>Motion ID</button><button class="btn small quiet" data-do="room" data-say="my space|measure my space" data-hand>My space</button>${measured ? '<button class="btn small quiet" data-do="forget" data-hand>Forget space</button>' : ''}<button class="btn small quiet" data-do="timing" data-say="screen delay|match my screen" data-hand>Screen delay</button></div></header>
      <div class="lab-view"><div class="lab-cams"></div><div class="status"></div></div>
      <ul class="lab-moves">${list.map(([id, icon, name]) => `<li data-move="${id}">${moveIcon(icon)}<span>${name}</span><b>0</b></li>`).join('')}</ul>
      <div class="lab-tune"><label for="lab-sense">Sensitivity</label><input id="lab-sense" type="range" min="0.6" max="1.6" step="0.1" value="${settings.sensitivity}"><button class="btn small quiet" data-do="centre" data-hand>Re-centre</button><p class="lab-swing" role="status">Swing an arm to see how it reads.</p><p class="lab-stats" aria-hidden="true"></p></div></section>`);
    this.click(root, { ...this.camActions(), back: () => this.home(), centre: () => input.recenterNow(), room: () => void this.setup.room(), timing: () => this.setup.timing(), forget: () => { updateSettings({ rooms: { ...settings.rooms, [input.players > 1 ? 2 : 1]: [] } }); input.tune(); this.lab(); } });
    $<HTMLInputElement>('#lab-sense', root).addEventListener('input', (e) => { updateSettings({ sensitivity: Number((e.target as HTMLInputElement).value) }); input.tune(); });
    const court = new Court(this.app.stage, input, -0.02, 11), cams = new SplitView(), stats = $('.lab-stats', root), swing = $('.lab-swing', root);
    $('.lab-cams', root).append(cams.root);
    const moveEls = Object.fromEntries(list.map(([id]) => { const li = $(`[data-move="${id}"]`, root); return [id, { li, count: $('b', li) }]; }));
    const counts: Record<string, number> = {}, glow: Record<string, number> = {};
    const hit = (id: string) => { counts[id] = (counts[id] ?? 0) + 1; glow[id] = 0.45; moveEls[id].count.textContent = String(counts[id]); audio.play('good', Object.keys(counts).length); };
    let running = false;
    this.app.show({
      root, pointing: true, key: (e) => { if (e.code === 'Escape') this.home(); },
      update: (dt, t) => {
        court.update(dt, t); this.hint(); cams.draw(input);
        for (const p of input.trackers) for (const e of p.events) {
          if (e.type === 'jump' || e.type === 'duck' || e.type === 'throw' || e.type === 'clap') hit(e.type);
          if (e.type === 'swing') { hit('swing'); swing.textContent = describeSwing(e); }
          if (e.type === 'lane' && e.lane) hit(e.lane < 0 ? 'left' : 'right');
          if (e.type === 'handsUp') hit('up'); if (e.type === 'armsOut') hit('wide');
        }
        const run = input.trackers.some((p) => p.running > 0.15); if (run && !running) hit('run'); running = run;
        for (const [id, , , held] of list) { glow[id] = Math.max(0, (glow[id] ?? 0) - dt); moveEls[id].li.classList.toggle('on', glow[id] > 0 || input.trackers.some((p) => p.present && held(p))); }
        const see = { none: 'nobody', shoulders: 'head and shoulders', hips: 'down to your hips', knees: 'down to your knees', full: 'your whole body' }[input.trackers[0].framing];
        const nextStats = input.mode === 'camera' ? `Sees ${see} · ${Math.round(input.engine.cameraFps)} fps · ${Math.round(input.engine.fps)} reads/s, ${Math.round(input.engine.ms)} ms (${input.engine.delegate})${input.side.live ? ` · Camera 2: ${Math.round(input.side.fps)} fps${input.trackers.some((_, i) => input.views.joined(i)) ? ', in use' : ''}` : ''}` : '';
        if (stats.textContent !== nextStats) stats.textContent = nextStats;
      },
    });
    this.status();
  }

  themeEditor(theme: Theme, isNew: boolean) {
    const runner = GAMES.find((g) => g.id === 'runner')!, t = { ...theme };
    const options = (list: Record<string, string>, now: string) => Object.entries(list).map(([k, v]) => `<option value="${k}"${k === now ? ' selected' : ''}>${v}</option>`).join('');
    const root = el(`<section class="editor"><form class="panel"><h1>${isNew ? 'New theme' : 'Edit theme'}</h1>
      <label class="field" for="th-name">Name<input id="th-name" name="name" data-say="name|theme name|call it" maxlength="24" required autocomplete="off"></label>
      <div class="colors">${COLORS.map((c) => `<label for="th-${c.key}"><input type="color" id="th-${c.key}" name="${c.key}" value="${t[c.key]}">${c.label}</label>`).join('')}</div>
      <label class="field" for="th-scenery">Scenery<select id="th-scenery" name="scenery">${options(SCENERY, t.scenery)}</select></label>
      <label class="field" for="th-shape">Obstacles<select id="th-shape" name="shape">${options(SHAPES, t.shape)}</select></label>
      <label class="field" for="th-treat">Emoji to collect<input id="th-treat" name="treat" maxlength="8" placeholder="🍕" autocomplete="off"></label>
      <label class="check" for="th-dark"><input type="checkbox" id="th-dark" name="dark"${t.dark ? ' checked' : ''}>Night lighting</label>
      <div class="row"><button class="btn" type="submit">Save theme</button><button class="btn quiet" type="button" data-do="cancel">Cancel</button>${isNew ? '' : '<button class="btn quiet danger" type="button" data-do="delete">Delete</button>'}</div></form></section>`);
    const form = $<HTMLFormElement>('form', root), field = <T extends HTMLElement>(n: string) => $<T>(`[name=${n}]`, form);
    field<HTMLInputElement>('name').value = t.name; field<HTMLInputElement>('treat').value = t.treat;
    let preview: ThemePreview | null = null, timer = 0;
    const draw = () => { preview?.dispose(); this.app.stage.clear(); preview = new ThemePreview(this.app.stage, t); };
    draw();
    form.addEventListener('input', () => {
      for (const c of COLORS) t[c.key] = field<HTMLInputElement>(c.key).value;
      t.name = field<HTMLInputElement>('name').value.trim(); t.treat = field<HTMLInputElement>('treat').value.trim();
      t.scenery = field<HTMLSelectElement>('scenery').value as Scenery; t.shape = field<HTMLSelectElement>('shape').value as Shape; t.dark = field<HTMLInputElement>('dark').checked;
      clearTimeout(timer); timer = window.setTimeout(draw, 120);
    });
    form.addEventListener('submit', (e) => { e.preventDefault(); saveTheme({ ...t, name: t.name || 'My theme' }); this.game(runner); });
    let sure = false;
    this.click(root, { cancel: () => this.game(runner), delete: (b) => { if (sure && isCustom(t.id)) { deleteTheme(t.id); this.game(runner); } else { sure = true; b.textContent = 'Press again to delete'; } } });
    this.app.show({ root, update: (dt) => preview?.update(dt), leave: () => { clearTimeout(timer); preview?.dispose(); }, key: (e) => { if (e.code === 'Escape') this.game(runner); } } satisfies Screen);
  }
}

/** A swing in words, such as "Right arm, underarm: 6° to the left, straight path, speed 8". */
function describeSwing(s: Extract<MotionEvent, { type: 'swing' }>) {
  const off = Math.round(Math.abs(s.angle)), side = s.style === 'side';
  const way = off < 2 ? (side ? 'level' : 'dead straight') : `${off}° ${side ? (s.angle > 0 ? 'upwards' : 'downwards') : s.angle > 0 ? 'to the right' : 'to the left'}`;
  const path = Math.abs(s.bend) < 0.25 ? 'no curve' : `curving ${side ? (s.bend > 0 ? 'up' : 'down') : s.bend > 0 ? 'right' : 'left'}`;
  const sure = s.sure ? ` ${Math.round(Math.min(s.sure.direction, s.sure.velocity, s.sure.timing) * 100)}% sure.` : '';
  if (s.release) {
    const { yaw, up, speed } = s.release, turn = Math.round(Math.abs(yaw)), rise = Math.round(Math.abs(up));
    return `${s.hand === 'left' ? 'Left arm' : 'Right arm'}, ${s.style === 'under' ? 'underarm' : 'overarm'}: ${turn < 3 ? 'straight at the screen' : `${turn}° to the ${yaw > 0 ? 'right' : 'left'}`}, ${rise < 3 ? 'level' : `${rise}° ${up > 0 ? 'up' : 'down'}`}, ${path}, speed ${speed.toFixed(1)}.${sure}`;
  }
  const who = s.both ? 'Both hands' : s.hand === 'left' ? 'Left arm' : 'Right arm';
  return `${who}, ${{ under: 'underarm', over: 'overarm', side: 'sideways' }[s.style]}: ${way}, ${path}, speed ${s.speed.toFixed(1)}.${s.bat ? ` Bat tip ${s.bat.barrel.toFixed(0)}.` : ''}${sure}`;
}
