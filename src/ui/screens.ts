import { Round, type App, type Screen } from '../app';
import { audio } from '../engine/audio';
import type { Kit } from '../engine/kits';
import { GAMES, HOME, MORE } from '../games';
import { onThemeEditor } from '../games/runner/editor';
import { ThemePreview } from '../games/runner';
import { COLORS, deleteTheme, isCustom, saveTheme, SCENERY, SHAPES, type Scenery, type Shape, type Theme } from '../games/runner/themes';
import { MOST_TURNS, playable, seatsFor } from '../games/seats';
import type { GameInfo } from '../games/types';
import { parseCommand, type Command } from './voice-commands';
import { CameraError, PROBLEMS } from '../motion/camera';
import { LightCoach } from '../motion/light';
import { prewarmPoseAssets } from '../motion/pose-engine';
import { people } from '../motion/motion-id';
import type { MotionTracker } from '../motion/tracker';
import type { SideCamera } from '../motion/side-camera';
import { LM, type MotionEvent } from '../motion/types';
import { bestScore, LEVELS, recordScore, settings, updateSettings, type Level } from '../settings';
import { allowed, startsItself, stopAsking } from './allow';
import { Court } from './court';
import { $, el, esc } from './dom';
import { moveIcon, type MoveIcon } from './icons';
import { PeoplePages } from './people';
import { onPress } from './press';
import { openSettings } from './settings-dialog';
import { SetupPages } from './setup';
import { openSideCamera, sideNews } from './side-dialog';
import { SideButton } from './side-tip';
import { drawSide, SplitView } from './split-view';
import { sayTo, type Said } from './spoken';
import { drawView } from './view';

const thumb = (id: string) => new URL(`thumbs/${id}.webp`, document.baseURI).href;
const KEYS_ONE = [['← →', 'Step left or right'], ['↑ or Space', 'Jump'], ['↓', 'Duck'], ['Mouse', 'Right hand (hold Shift for both)'], ['Click', 'Throw, punch or swing (Shift-click for left)'], ['Q E', 'Raise left or right arm'], ['Z C', 'Hold left or right arm out'], ['X', 'Clap'], ['R', 'Run in place']];
const KEYS_TWO = [['Player 1', 'A D step, W jump, S duck, mouse for hands, F G punch or swing, Q E Z C arms, X clap, R run'], ['Player 2', '← → step, ↑ jump, ↓ duck, K L punch or swing, U O M . arms, N clap, P run']];

/** The buttons a spoken command presses, in order of preference. The first one on the screen wins. */
const SPOKEN: Record<string, string[]> = {
  play: ['play', 'again', 'resume'], again: ['again', 'restart', 'play'], resume: ['resume'],
  back: ['back', 'home', 'quit', 'cancel'], recenter: ['recenter', 'centre'], done: ['done'],
};
const LEVEL_LINES: Record<Level, string> = { kids: 'Kids mode: gentler games with extra time', standard: 'Games you play with your whole body', pro: 'Pro mode: faster, busier, and no hints' };

export class Screens {
  private loading = false;
  private hintEl: Element | null = null;
  private onHome = false;
  private light = new LightCoach();
  /** Where people get a Motion ID. */
  private people: PeoplePages;
  /** Where the room and the screen are measured. */
  private setup: SetupPages;
  constructor(private app: App) {
    this.people = new PeoplePages(app, { home: () => this.home(), lab: () => this.lab(), voice: () => this.setVoice(true), camera: () => { this.problem = null; return this.startCamera(); } });
    this.setup = new SetupPages(app, { lab: () => this.lab(), camera: () => { this.problem = null; return this.startCamera(); } });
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
      if (!info || !playable(info)) return false;
      void this.play(info);
      return true;
    }
    if (c.do === 'home') { if (screen.root.matches('.home:not(.more)')) return false; this.home(); return true; }
    if (c.do === 'people') { if (screen.root.matches('.people')) return false; this.people.list(); return true; }
    const pick = c.do === 'players' ? [`players][data-n="${c.n}"`] : c.do === 'level' ? [`level][data-v="${c.level}"`] : SPOKEN[c.do] ?? [];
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
      if (c.do === 'game' && !GAMES.some((g) => g.id === c.id && playable(g))) return false;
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
      const on = await this.app.input.useCamera((f) => this.status(f < 1 ? `Loading body tracking ${Math.round(f * 100)}%` : 'Getting body tracking ready', f));
      try { sessionStorage.removeItem('rumpus:asked'); } catch { /* no storage */ }
      this.loading = false; this.asking = ''; this.status(); return on;
    } catch (e) {
      this.loading = false; this.asking = '';
      // Saying no to a question they didn't ask for is an answer, not a problem.
      if (this.quiet && e instanceof CameraError && e.problem === 'denied') { this.status(); return false; }
      const problem = e instanceof CameraError ? PROBLEMS[e.problem] : { title: 'Body tracking didn’t load', fix: 'Check your internet connection, then try again.' };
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
    if (this.problem && mode === 'off') box.innerHTML = `<div role="alert"><b>${esc(this.problem.title)}</b><p>${esc(this.problem.fix)}</p></div><div class="row"><button class="btn" data-do="camera">Try again</button>${slim ? '' : '<button class="btn quiet" data-do="keys">Use the keyboard</button>'}</div>`;
    // On a game's page the Play button already starts the camera.
    else if (slim) box.innerHTML = '';
    else if (mode === 'off') box.innerHTML = `<p>Your camera turns your body into the controller. Video stays on this device and is never recorded.</p><div class="row"><button class="btn" data-do="camera">Turn on camera</button><button class="btn quiet" data-do="keys">Use the keyboard</button></div>`;
    else if (mode === 'camera') box.innerHTML = `<p class="light-tip" role="status"></p><div class="who-offer" role="status"></div><p class="hint"></p><p class="side-line"></p><div class="row">${box.closest('.lab') ? '' : '<button class="btn small quiet" data-do="recenter" data-hand>Re-centre</button>'}${box.closest('.home') ? '' : `<button class="btn small quiet" data-do="side" data-say="add a second camera|add second camera|second camera">${this.app.input.side.on ? 'Second camera' : 'Add a second camera'}</button>`}<button class="btn small quiet" data-do="off">Turn camera off</button></div>`;
    else box.innerHTML = `<p>Keyboard and mouse are standing in for your body.</p><div class="row"><button class="btn small" data-do="camera">Use the camera</button></div>`;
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
    else if (settings.voice && voice.problem) html = `<b>Voice commands aren’t working</b><p>${esc(voice.problem)}</p><div class="row"><button class="btn small" data-do="voice">Try again</button><button class="btn small quiet" data-do="voiceoff">Play without voice</button></div>`;
    else if (settings.voice) html = voice.hearing ? `<p><i aria-hidden="true"></i><span><b>Listening.</b> Say “play ${esc(name)}”, “pause”, or the name of any button.</span></p><button class="btn small quiet" data-do="voiceoff" data-say="voice off|turn voice off|stop listening">Turn voice off</button>` : `<p>If your browser asks about the microphone: ${esc(stopAsking(undefined, 'microphone'))}</p><button class="btn small quiet" data-do="voiceoff">Turn voice off</button>`;
    else if (!settings.voiceDeclined) html = `<b>Say “play ${esc(name)}” or “pause” from where you stand</b><div class="row"><button class="btn small" data-do="voice" data-hand>Turn on voice</button><button class="btn small quiet" data-do="voicelater" data-hand>Not now</button></div><small>Uses the microphone. Chrome and Edge send what it hears to their speech service to turn it into words.</small>`;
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
    const text = !up ? 'Step back so the camera can see you from head to hips.' : t.some((x) => x.present && x.status !== 'ready') ? 'Hold steady for half a second…' : this.onHome ? `${this.who()}Raise a hand to point at a game, and hold it there to choose.` : `${this.who()}The toy copies everything you do.`;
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
    if (input.players < 2) return name ? `Hi, ${name}! ` : 'That’s you. ';
    return `${name ?? 'Player 1'} is on the ${input.lead ? 'right' : 'left'}, and does the pointing. `;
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
    openSideCamera(this.app, async () => {
      if (this.loading) return 'It’s already starting. Give it a moment.';
      this.problem = null;
      if (await this.startCamera()) return '';
      return this.problem ? `${(this.problem as { title: string }).title}. ${(this.problem as { fix: string }).fix}` : '';
    });
  }

  private playersToggle() {
    return `<div class="seg" role="radiogroup" aria-label="Players">${[1, 2].map((n) => `<button type="button" role="radio" aria-checked="${settings.players === n}" data-do="players" data-n="${n}" data-hand>${n} ${n === 1 ? 'player' : 'players'}</button>`).join('')}</div>`;
  }
  private levelToggle() {
    return `<div class="seg seg-level" role="radiogroup" aria-label="Level">${LEVELS.map((l) => `<button type="button" role="radio" aria-checked="${settings.level === l.id}" data-do="level" data-v="${l.id}" title="${l.name}: ${l.about}" data-hand>${l.name}</button>`).join('')}</div>`;
  }
  /** The same choice on the page of a game with turns, which more people can take part in. */
  private whoToggle(info: GameInfo) {
    const { view, turns } = seatsFor(info);
    const choice = (n: number, take: number, text: string, on: boolean, say = '') => `<button type="button" role="radio" aria-checked="${on}" data-do="players" data-n="${n}" data-turns="${take}"${say ? ` data-say="${say}"` : ''} data-hand>${text}</button>`;
    const some = Array.from({ length: MOST_TURNS - 1 }, (_, i) => i + 2);
    return `<div class="who"><div class="seg" role="radiogroup" aria-label="Players">${choice(1, 1, '1 player', view === 1 && turns === 1)}${info.solo ? '' : choice(2, 1, '2 side by side', view === 2, '2 side by side|2 players')}${some.map((n) => choice(n, n, `${n} taking turns`, turns === n, `${n} taking turns|${n} players`)).join('')}</div>${turns > 1 ? '<p class="note">One of you plays at a time, and the game calls the next one up. Everyone else keeps out of the picture.</p>' : ''}</div>`;
  }
  private setPlayers(b: HTMLElement) {
    const n = Number(b.dataset.n), turns = Number(b.dataset.turns ?? 1);
    // How many share the picture in other games is left alone by a game where they take turns.
    updateSettings(turns > 1 ? { turns } : { turns: 1, players: n as 1 | 2 });
  }
  /** Follows as many people as this game has in front of the camera, or as many as were chosen when there is no game. */
  private seat(info?: GameInfo) { this.app.input.setPlayers(info ? seatsFor(info).view : settings.players); }
  private setLevel(level: Level) { updateSettings({ level }); this.app.input.tune(); }

  /** A game's card. One that two can't share stays where it is, greyed out, so the page doesn't jump about. */
  private card(g: GameInfo) {
    return `<li><button class="game" data-do="game" data-id="${g.id}" data-say="${esc(g.title)}" data-hand${playable(g) ? '' : ' disabled'} style="--c:${g.color};--i:${g.ink}"><img src="${thumb(g.id)}" alt="" width="640" height="400"><span><b>${esc(g.title)}</b><small>${playable(g) ? esc(g.tagline) : 'For one player. Choose 1 player to play it'}</small></span>${g.better ? '<em class="better">Better with 2 cameras</em>' : ''}</button></li>`;
  }

  home(problem?: 'missing') {
    if (problem) this.problem = { title: 'The camera was disconnected', fix: 'Plug it back in, then turn it on again.' };
    // Hands are easiest to follow out at the sides, so the middle of the screen is left for the toy.
    this.app.input.holdLead = false; this.seat();
    // The last card opens the rest of the games. Its picture is made of theirs.
    const more = `<li><button class="game more-card" data-do="more" data-say="more games|more" data-hand><i class="mosaic" aria-hidden="true">${MORE.map((g) => `<img src="${thumb(g.id)}" alt="" width="640" height="400">`).join('')}</i><span><b>More games</b><small>${esc(MORE[1].title)}, ${esc(MORE[0].title)} and ${MORE.length - 2} others</small></span></button></li>`;
    const half = Math.ceil((HOME.length + 1) / 2);
    const root = el(`<section class="home tri">
      <div class="col left"><header class="lead"><h1>Wobblebops</h1><p>${LEVEL_LINES[settings.level]}</p></header>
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
      players: (b) => { this.setPlayers(b); this.home(); },
      level: (b) => { this.setLevel(b.dataset.v as Level); this.home(); },
      game: (b) => this.game(GAMES.find((g) => g.id === b.dataset.id)!),
      more: () => this.more(),
      lab: () => this.lab(),
      settings: () => openSettings(this.app, () => this.home(), () => this.secondCamera()),
    });
    this.app.show({ root, pointing: true, update: (dt, t) => { court.update(dt, t); second.update(); this.hint(); }, key: (e) => { if (e.code === 'Escape') second.close(); } });
    this.status();
  }

  /** The second page of games. */
  more() {
    this.app.input.holdLead = false; this.seat();
    // The camera panel is under the right-hand ones, so there are fewer of them.
    const half = Math.ceil((MORE.length + 2) / 4) * 2;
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
      players: (b) => { this.setPlayers(b); this.more(); },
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
    const best = bestScore(info.id), can = playable(info);
    const root = el(`<section class="detail tri" style="--c:${info.color};--i:${info.ink}">
      <div class="col left sheet">
        <button class="btn quiet back" data-do="back" data-hand>${MORE.includes(info) ? 'More games' : 'All games'}</button>
        <div class="pic"><img src="${thumb(info.id)}" alt="" width="640" height="400"></div>
        <div class="about"><h1>${esc(info.title)}</h1><p>${esc(info.tagline)}.</p>
          <div class="one-camera"></div>
          <ul class="moves">${info.moves.map((m) => `<li>${moveIcon(m.icon)}<span>${esc(m.text)}</span></li>`).join('')}</ul>
          ${info.space ? `<p class="space">${esc(info.space)}</p>` : ''}
          <p class="meta">${esc(info.length)}. ${info.split ? 'Two players get half the screen each' : 'Two players share one view'}${settings.level === 'standard' ? '' : `. ${LEVELS.find((l) => l.id === settings.level)!.name}: ${LEVELS.find((l) => l.id === settings.level)!.about}`}${best ? `. Your best: ${best.toLocaleString()}` : ''}</p>
        </div>
      </div>
      <div class="mid"></div>
      <div class="col right sheet">
        <button class="btn big" data-do="play" data-hand autofocus${can ? '' : ' disabled aria-describedby="solo-note"'}>Play</button>
        ${can ? '' : `<p class="solo-note" id="solo-note">${esc(info.title)} is for one player at a time. Choose 1 player to play it.</p>`}
        <div class="options"></div>
        <div class="start">${this.levelToggle()}${info.turns ? this.whoToggle(info) : this.playersToggle()}<button class="btn small quiet" data-do="keyplay"${can ? '' : ' disabled'}>Play with keyboard</button></div>
        <div class="status"></div>
      </div></section>`);
    const court = new Court(this.app.stage, this.app.input, 0);
    const options = $('.options', root);
    const draw = () => { info.options?.(options, draw); };
    draw(); if (!info.options) options.remove();
    this.click(root, {
      ...this.camActions(),
      back: () => this.list(info),
      players: (b) => { this.setPlayers(b); this.game(info); },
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
    const { input } = this.app, helped = input.helped, add = !!info.better && input.mode !== 'camera', key = `${helped}${add}`;
    if ((!info.better && !info.stance) || note.dataset.key === key) return;
    note.dataset.key = key;
    const how = info.stance ? `${info.better ? 'You can play with one. ' : ''}${esc(info.stance)}` : '';
    note.innerHTML = helped ? (info.better ? '<p><b>Second camera on</b></p>' : '') : `${moveIcon('turned')}<div>${info.better ? '<b>Better with a second camera</b>' : '<b>How to stand</b>'}${how ? `<p>${how}</p>` : ''}${add ? '<button class="btn small quiet" type="button" data-do="side" data-say="add a second camera|add second camera|second camera" data-hand>Add a second camera</button>' : ''}</div>`;
  }

  private async play(info: GameInfo) {
    if (!playable(info)) return;
    this.seat(info);
    if (this.app.input.mode === 'off') { this.problem = null; const go = ++this.going; if (!(await this.startCamera()) || go !== this.going) return; }
    this.ready(info);
  }
  /** Goes up each time Play is pressed, so that only the last press starts a game once the camera is on. */
  private going = 0;

  /**
   * Waits until everyone stands in the middle of what each camera sees, measures how they stand
   * while they hold still, and then counts in. Every round starts from a fresh measurement.
   */
  private ready(info: GameInfo) {
    const { input } = this.app, cam = input.mode === 'camera', keys = input.players === 2 ? KEYS_TWO : KEYS_ONE;
    // Player 1 is still being worked out while people walk in. The round fixes it when it starts.
    input.holdLead = false;
    const kit = (i: number) => input.kit(i);
    const root = el(`<section class="ready"><canvas class="view" aria-hidden="true"></canvas>
      <button class="btn quiet back" data-do="back" data-hand>Back</button>
      <div class="side-inset" hidden><canvas aria-hidden="true"></canvas><b>Second camera</b></div>
      <p class="light-tip" role="status"></p>
      <div class="cues">${input.trackers.map((_, i) => `<div class="cue" style="--kit:${kit(i).css}">${input.players > 1 || input.named(i) ? `<small>${esc(kit(i).name)}</small>` : ''}<p role="status">Step into view</p><div class="bar"><i></i></div></div>`).join('')}</div>
      ${cam ? '' : `<div class="keys"><h2>Keyboard controls</h2><dl>${keys.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></div>`}
      <b class="count" aria-live="assertive"></b></section>`);
    this.click(root, { back: () => this.game(info) });
    const view = $<HTMLCanvasElement>('.view', root), count = $('.count', root), lamp = $('.light-tip', root), inset = $('.side-inset', root), insetView = $<HTMLCanvasElement>('canvas', inset);
    const cueEls = [...root.querySelectorAll('.cue')].map((el) => ({ root: el, text: $('p', el), bar: $<HTMLElement>('i', el) }));
    const startCount = cam ? 2.4 : 3.2;
    // `placed` is true from the moment everyone is in the middle: only then does standing still count.
    let left = startCount, shown = 0, lockedChime = false, placed = !cam, sideWait = 0;
    input.recalibrate();
    // A little longer than usual, so the measurement is of someone standing, not of someone arriving.
    if (cam) for (const t of input.trackers) t.settleTime = 0.9;
    this.app.show({
      root,
      pointing: cam,
      leave: () => input.tune(),
      update: (dt) => {
        drawView(view, input, cam);
        const tip = this.light.tip(input);
        if (lamp.textContent !== tip) lamp.textContent = tip;
        const helped = cam && input.side.on && (input.views.auto || !!input.views.side);
        inset.hidden = !helped;
        if (helped) drawSide(insetView, input, 'contain');
        // Once they have been placed, a small shuffle doesn't send them back to the start.
        const where = input.trackers.map((t, i) => (cam ? placing(t, i, input.players, placed) : t.present ? '' : 'Step into view'));
        let beside = helped ? sidePlacing(input.side, input.players, placed) : '';
        // A second camera that is pointing at the wall shouldn't stop anyone playing.
        sideWait = beside && where.every((w) => !w) ? sideWait + dt : 0;
        if (sideWait > 12) beside = '';
        const centred = where.every((w) => !w) && !beside;
        if (cam && centred !== placed) { placed = centred; input.recalibrate(); }
        const all = centred && input.trackers.every((t) => t.present && t.status === 'ready');
        input.trackers.forEach((t, i) => {
          const still = centred && t.status === 'ready', name = cueEls[i].root.querySelector('small');
          if (name && name.textContent !== kit(i).name) { name.textContent = kit(i).name; (cueEls[i].root as HTMLElement).style.setProperty('--kit', kit(i).css); }
          const text = where[i] || beside || (still ? seesEnough(t, info.needs) : 'Hold still…'), c = cueEls[i];
          if (c.text.textContent !== text) c.text.textContent = text;
          c.bar.style.transform = `scaleX(${still ? 1 : centred ? t.progress : 0})`;
          c.root.classList.toggle('ok', still);
        });
        inset.classList.toggle('ok', helped && !sidePlacing(input.side, input.players, placed));
        if (!all) { left = startCount; shown = 0; lockedChime = false; count.textContent = ''; return; }
        if (!lockedChime) { lockedChime = true; audio.play('good'); }
        left -= dt;
        const n = Math.ceil(left);
        if (n !== shown && n > 0 && n <= 3) { shown = n; count.textContent = String(n); audio.play('tick'); count.classList.remove('beat'); void count.offsetWidth; count.classList.add('beat'); }
        if (left <= 0) this.round(info);
      },
      key: (e) => { if (e.code === 'Escape') this.game(info); },
    });
  }

  private round(info: GameInfo) {
    this.app.show(new Round(this.app, info, { again: () => this.ready(info), home: () => this.list(info), results: (s, note, kits) => this.results(info, s, note, kits) }));
  }

  private results(info: GameInfo, scores: number[], note: string, kits: Kit[]) {
    // Everyone who took turns was followed by the same tracker, so it can't say who did what.
    const { input } = this.app, kit = (i: number) => kits[i], turns = scores.length > input.players;
    const two = scores.length > 1, top = Math.max(...scores), winner = two ? (scores.filter((s) => s === top).length > 1 ? -1 : scores.indexOf(top)) : 0;
    const record = recordScore(info.id, top);
    const title = two ? (winner < 0 ? 'It’s a tie!' : `${esc(kit(winner).name)} wins!`) : record ? 'New best score!' : `Nice moves${input.named(0) ? `, ${esc(input.named(0))}` : ''}!`;
    const card = (s: number, i: number) => {
      const m = turns ? null : this.app.input.trackers[i].stats, rows = !m ? [] : ([['Jumps', m.jumps], ['Ducks', m.ducks], ['Sidesteps', m.dodges], ['Throws and punches', m.throws], ['Steps on the spot', m.steps]] as const).filter(([, n]) => n > 0);
      return `<div class="score" style="--kit:${kit(i).css}">${two ? `<small>${esc(kit(i).name)}</small>` : ''}<b>${s.toLocaleString()}</b>${rows.length ? `<dl>${rows.map(([k, n]) => `<div><dt>${k}</dt><dd>${n}</dd></div>`).join('')}</dl>` : ''}</div>`;
    };
    const root = el(`<section class="results tri">
      <div class="col left"><div class="panel"><h1>${title}</h1><p>${esc(note)}${!record && !two ? `. Your best is ${bestScore(info.id).toLocaleString()}` : ''}</p><div class="scores"${scores.length > 2 ? ' data-many' : ''}>${scores.map(card).join('')}</div></div></div>
      <div class="mid"></div>
      <div class="col right"><div class="panel choose"><button class="btn big" data-do="again" data-hand autofocus>Play again</button><button class="btn big quiet" data-do="home" data-hand>Another game</button>
        ${this.app.input.mode === 'camera' ? '<p class="tip">Or raise both hands to play again</p>' : ''}</div></div></section>`);
    const court = new Court(this.app.stage, this.app.input, 0, 9.4, turns ? Math.min(0, winner) : winner);
    input.holdLead = false;
    audio.play('win');
    this.click(root, { again: () => this.ready(info), home: () => this.list(info) });
    this.app.show({ root, pointing: true, update: (dt, t) => { court.update(dt, t); if (t > 1.5 && input.trackers[input.lead].did('handsUp')) this.ready(info); } });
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
    const root = el(`<section class="lab"><header><button class="btn small quiet" data-do="back" data-hand>All games</button><h1>Motion lab</h1><p>Try each move and watch it light up. If one is hard to trigger, raise the sensitivity.</p><div class="row lab-setup"><button class="btn small" data-do="people" data-say="motion ID|motion idea|who am I|players" data-hand>Motion ID</button><button class="btn small quiet" data-do="room" data-hand>${measured ? 'Measure my space again' : 'Measure my space'}</button>${measured ? '<button class="btn small quiet" data-do="forget" data-hand>Forget my space</button>' : ''}<button class="btn small quiet" data-do="timing" data-hand>Match my screen</button></div></header>
      <div class="lab-view"><div class="lab-cams"></div><div class="status"></div></div>
      <ul class="lab-moves">${list.map(([id, icon, name]) => `<li data-move="${id}">${moveIcon(icon)}<span>${name}</span><b>0</b></li>`).join('')}</ul>
      <div class="lab-tune"><label for="lab-sense">Sensitivity</label><input id="lab-sense" type="range" min="0.6" max="1.6" step="0.1" value="${settings.sensitivity}"><button class="btn small quiet" data-do="centre" data-hand>Re-centre me</button><p class="lab-swing" role="status">Swing an arm as if you were bowling, pitching or batting to see how it reads.</p><p class="lab-stats" aria-hidden="true"></p></div></section>`);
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
        const nextStats = input.mode === 'camera' ? `Seeing ${see}. The camera sends ${Math.round(input.engine.cameraFps)} pictures a second. ${Math.round(input.engine.fps)} readings a second, ${Math.round(input.engine.ms)} ms each (${input.engine.delegate}).${input.side.live ? ` Second camera: ${Math.round(input.side.fps)} a second${input.trackers.some((_, i) => input.views.joined(i)) ? ', in use' : ''}.` : ''}` : '';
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
      <label class="field" for="th-treat">Collect an emoji instead of coins<input id="th-treat" name="treat" maxlength="8" placeholder="For example 🍕" autocomplete="off"></label>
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
  const sure = s.sure ? ` The cameras are ${Math.round(Math.min(s.sure.direction, s.sure.velocity, s.sure.timing) * 100)}% sure.` : '';
  if (s.release) {
    const { yaw, up, speed } = s.release, turn = Math.round(Math.abs(yaw)), rise = Math.round(Math.abs(up));
    return `${s.hand === 'left' ? 'Left arm' : 'Right arm'}, ${s.style === 'under' ? 'underarm' : 'overarm'}, measured by both cameras: ${turn < 3 ? 'straight at the screen' : `${turn}° to the ${yaw > 0 ? 'right' : 'left'}`}, ${rise < 3 ? 'level' : `${rise}° ${up > 0 ? 'up' : 'down'}`}, ${path}, speed ${speed.toFixed(1)}.${sure}`;
  }
  const who = s.both ? 'Both hands' : s.hand === 'left' ? 'Left arm' : 'Right arm';
  return `${who}, ${{ under: 'underarm', over: 'overarm', side: 'sideways' }[s.style]}: ${way}, ${path}, speed ${s.speed.toFixed(1)}.${s.bat ? ` The end of a bat would go ${s.bat.barrel.toFixed(0)}.` : ''}${sure}`;
}

/**
 * What a player should do to stand well in the main camera's picture, or '' when they do.
 * @param loose they were well placed a moment ago, so allow a little more.
 */
function placing(t: MotionTracker, i: number, players: number, loose: boolean) {
  if (!t.present) return players > 1 ? `Stand on the ${i ? 'right' : 'left'} side` : 'Step into the play zone';
  const nose = t.points[LM.nose], ls = t.points[LM.lShoulder], rs = t.points[LM.rShoulder];
  const cx = (ls.x + rs.x) * 0.5, sw = Math.hypot(ls.x - rs.x, ls.y - rs.y);
  if (nose.y < 0.06 || sw > 0.38) return 'Step back a little bit';
  if (sw < 0.045) return 'Step a little closer';
  const middle = players > 1 ? (i ? 0.73 : 0.27) : 0.5, reach = (players > 1 ? 0.15 : 0.17) + (loose ? 0.07 : 0);
  if (Math.abs(cx - middle) > reach) return players > 1 ? `Step to the middle of the ${i ? 'right' : 'left'} box` : 'Step to the middle of the box';
  // A small child can stand anywhere and still be cut off by a camera that points over their head.
  if (nose.y > 0.55 && t.framing !== 'full') return 'Tilt the camera down a little';
  return '';
}

/** What to say to someone who is ready. More of them in the picture would help some games, but isn't worth holding anyone up for. */
function seesEnough(t: MotionTracker, needs: GameInfo['needs']) {
  const order = ['none', 'shoulders', 'hips', 'knees', 'full'], sees = order.indexOf(t.framing);
  if (needs && sees < order.indexOf(needs)) return `Ready! Step back to show your ${{ hips: 'hips', knees: 'knees', full: 'feet' }[needs]}`;
  return sees < 2 ? 'Ready! Step back if you can' : 'All set!';
}

/** The same for the second camera, which has to see everyone too before it can help. */
function sidePlacing(side: SideCamera, players: number, loose: boolean) {
  // If it has gone quiet the main camera carries on alone.
  if (!side.live) return '';
  if (players > 1 && side.bodies.length === 1) return 'Let the second camera see you both';
  if (!side.bodies.length) return sideSees(undefined, players, loose);
  return side.bodies.map((b) => sideSees(b, players, loose)).find(Boolean) ?? '';
}
function sideSees(b: SideCamera['bodies'][number] | undefined, players: number, loose: boolean) {
  const seen = (n: number) => !!b && (b[n].visibility ?? 1) > 0.4;
  if (!b || !(seen(LM.lShoulder) || seen(LM.rShoulder))) return 'Step where the second camera can see you';
  const cx = (b[LM.lShoulder].x + b[LM.rShoulder].x) / 2, edge = players > 1 ? (loose ? 0.05 : 0.09) : loose ? 0.14 : 0.22;
  if (cx < edge || cx > 1 - edge) return players > 1 ? 'Move so the second camera sees you both' : 'Move to the middle of the second camera’s view';
  if (b[LM.nose].y < 0.03) return 'Step back from the second camera';
  if (!(seen(LM.lHip) || seen(LM.rHip)) || Math.max(b[LM.lHip].y, b[LM.rHip].y) > 0.98) return 'Let the second camera see down to your hips';
  return '';
}
