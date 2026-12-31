import * as THREE from 'three';
import { SONGS } from '../../engine/audio';
import { Avatar, type Kit } from '../../engine/avatar';
import { Particles } from '../../engine/particles';
import { gradient, lights } from '../../engine/stage';
import { load, save } from '../../settings';
import { esc } from '../../ui/dom';
import { Groove } from '../aim';
import type { Game, GameContext, GameInfo } from '../types';
import { Catching } from './catcher';
import { Derby, longest, SECONDS } from './derby';
import { Duel, type Person } from './duel';
import { makeBaseball, makeBat, RIVAL } from './people';
import { pitchingArm, PitchWatch } from './pitch';

type Mode = 'both' | 'derby' | 'bat' | 'pitch' | 'catch';
const MODES: { id: Mode; name: string; sub: string }[] = [
  { id: 'both', name: 'Full game', sub: 'Bat until three outs, then pitch and field' },
  { id: 'derby', name: 'Derby', sub: `Home run derby: ${SECONDS} seconds to hit as many as you can over the wall. Gold balls at the end count double` },
  { id: 'bat', name: 'Bat', sub: 'Bat until three outs, every inning' },
  { id: 'pitch', name: 'Pitch', sub: 'Pitch and field for three outs, every inning' },
  { id: 'catch', name: 'Catch', sub: '15 pitches to catch' },
];
const currentMode = (): Mode => { const m = load<string>('baseballMode', 'both'); return m === 'derby' || m === 'bat' || m === 'pitch' || m === 'catch' ? m : 'both'; };
/** How many innings a game is. In each one both sides bat until three are out. Only batting or only pitching goes twice as fast, so there are twice as many. */
const INNINGS = [1, 2, 3];
const innings = () => { const n = load<number>('baseballInnings', 1); return INNINGS.includes(n) ? n : 1; };

/** The harder kind of catching, with wild pitches and marks for good hands. */
const fullCatch = () => load<boolean>('baseballFullCatch', false) === true;

const APART = 190, WIN = 100;
const SUN: [number, number, number] = [-10, 22, 12];

class Baseball implements Game {
  private fx: Particles;
  private duels: Duel[] = [];
  private catchers: Catching[] = [];
  private people: Person[];
  private over = false;
  private sun: THREE.DirectionalLight;

  constructor(private ctx: GameContext) {
    const { stage, players, hud, audio, turns } = ctx, s = stage.scene, mode = currentMode(), two = players.length > 1 && !turns;
    s.background = gradient('#3f8fd8', '#a9d8f2', '#fdf0d4'); s.fog = new THREE.Fog('#cfe6ef', 75, 170);
    this.sun = lights(s, { sky: '#fff6e4', ground: '#7a9a58', sun: '#ffe9c2', from: SUN, range: 24, fill: 1.9, power: 2.3 }).sun;
    this.sun.target.position.set(0, 0, -8); this.sun.shadow.camera.far = 80;
    this.fx = new Particles(s, 480);
    const person = (player: number, kit: Kit, number: string): Person => {
      // Until they have swung or thrown, go by which hand they said they use.
      const hand = players[player]?.motion.personal?.hand ?? 'right';
      return {
        player, kit, avatar: new Avatar(s, kit, -1, number), bat: makeBat(), ball: makeBaseball(0.2), score: 0, runs: 0,
        side: hand === 'left' ? -1 : 1, when: new Groove(0.05, 0.14), level: new Groove(0, 0.25), reach: new Groove(0.8, 0.3), stood: 0, holds: hand, last: { to: 0, at: -9 }, hand, arm: { left: pitchingArm('left'), right: pitchingArm('right') }, watch: new PitchWatch(),
      };
    };
    if (mode === 'catch') {
      this.people = []; this.catchers = players.map((p, i) => new Catching(ctx, this.fx, i, p.kit, i * APART, ctx.pro || fullCatch()));
      this.setViews();
      audio.music(SONGS.ballpark); hud.say('Glove up!', 1.8);
      return;
    }
    this.people = players.map((p, i) => person(i, p.kit, p.kit.number));
    const rival = () => person(-1, RIVAL, '9'), halves = innings() * 2, trade = mode === 'both';
    if (two && mode === 'both') this.duels = [new Duel(ctx, this.fx, 0, this.people[0], this.people[1], halves, true)];
    else if (mode === 'derby') this.duels = this.people.map((p, i) => new Duel(ctx, this.fx, i * APART, p, rival(), 1, false, two ? i : 'one', new Derby()));
    else this.duels = this.people.map((p, i) => new Duel(ctx, this.fx, i * APART, mode === 'pitch' ? rival() : p, mode === 'pitch' ? p : rival(), halves, trade, two ? i : 'one'));
    this.setViews();
    audio.music(SONGS.ballpark);
    hud.say(mode === 'derby' ? 'Home run derby!' : two || mode === 'both' ? 'Play ball!' : mode === 'bat' ? 'Batter up!' : 'Get three outs!', 1.6);
  }

  /** Shows whoever is playing, each in their own ballpark unless they face each other. The sun comes along, since shadows only reach so far. */
  private setViews() {
    const { turns, stage, players } = this.ctx, { sun } = this, all: (Duel | Catching)[] = this.catchers.length ? this.catchers : this.duels, on = turns ? [turns.up] : players.map((p) => p.index);
    all.forEach((d, i) => { d.shown = on.includes(i); });
    stage.views = on.map((i) => { const d = all[i] ?? all[0]; return { camera: d.viewOf(i), before: () => { sun.position.x = SUN[0] + d.at; sun.target.position.x = d.at; } }; });
  }
  /** When a go is over, the next person who still has one is called up. */
  private takeTurns(all: (Duel | Catching)[]) {
    const { turns } = this.ctx;
    if (!turns) return;
    const n = all.length, { state } = all[turns.up];
    if (state !== 'waiting' && state !== 'done') return;
    const next = all.map((_, k) => (turns.up + 1 + k) % n).find((i) => all[i].state !== 'done');
    if (next === undefined) return;
    turns.call(next); all[next].begin(); this.setViews();
  }

  update(dt: number, t: number) {
    const { turns } = this.ctx, on = <T,>(all: T[]) => (turns ? all.slice(turns.up, turns.up + 1) : all);
    for (const d of on(this.duels)) {
      d.update(dt, t);
      if (d.swapped) { d.swapped = false; this.setViews(); this.ctx.audio.play('whistle'); this.ctx.hud.say(d.trade && this.people.length > 1 && !turns ? 'Switch sides!' : !d.trade ? 'Three more outs!' : d.pitcher.player >= 0 ? 'Your turn to pitch!' : 'Batter up!', 1.7); }
    }
    for (const c of on(this.catchers)) c.update(dt, t);
    this.takeTurns(this.catchers.length ? this.catchers : this.duels);
    this.fx.update(dt);
    if (this.catchers.length) {
      if (this.over || !this.catchers.every((c) => c.state === 'done')) return;
      this.over = true;
      const sum = (k: 'caught' | 'nabbed') => this.catchers.reduce((n, c) => n + c[k], 0), caught = sum('caught'), nabbed = sum('nabbed');
      this.ctx.finish(this.catchers.map((c) => c.score), `${caught} pitch${caught === 1 ? '' : 'es'} caught${nabbed ? `, and ${nabbed} runner${nabbed === 1 ? '' : 's'} thrown out` : ''}`);
      return;
    }
    if (!this.over && this.duels.every((d) => d.state === 'done')) {
      this.over = true;
      const mode = currentMode(), sum = (k: 'hits' | 'outs') => this.duels.reduce((n, d) => n + d[k], 0), runs = (n: number) => `${n} run${n === 1 ? '' : 's'}`, hits = sum('hits'), outs = sum('outs');
      let note = mode === 'bat' ? `${hits} hit${hits === 1 ? '' : 's'}, ${runs(this.people.reduce((n, p) => n + p.runs, 0))}` : `${outs} batter${outs === 1 ? '' : 's'} out`;
      if (mode === 'derby') {
        const all = this.duels.map((d) => d.derby!), extra = longest(all), homers = (n: number) => `${n} home run${n === 1 ? '' : 's'}`, far = Math.max(...all.map((d) => d.longest));
        this.people.forEach((p, i) => { p.score += extra[i]; });
        note = all.length === 1 ? `${homers(all[0].homers)}${far ? `, the longest ${far} ft` : ''}` : far ? `Longest: ${this.people.filter((_, i) => all[i].longest === far).map((p) => p.kit.name).join(' and ')}, ${far} ft` : 'Nobody cleared the wall';
      }
      if (mode === 'both') {
        // Whoever has more runs has won the game, however well the other one pitched.
        for (const { batter: a, pitcher: b } of this.duels) { const [won, lost] = a.runs >= b.runs ? [a, b] : [b, a]; if (won.runs > lost.runs) won.score = Math.max(won.score + WIN, lost.score + 10); }
        const [d] = this.duels, [a, b] = [d.batter, d.pitcher].sort((x, y) => y.runs - x.runs);
        note = this.duels.length > 1 ? `${hits} hit${hits === 1 ? '' : 's'}, ${note}` : a.runs === b.runs ? `${runs(a.runs)} each` : `${a.kit.name} won ${a.runs} to ${b.runs}`;
      } else if (mode === 'pitch') note += `, ${runs(this.duels.reduce((n, d) => n + d.batter.runs, 0))} let in`;
      this.ctx.finish(this.people.map((p) => p.score), note);
    }
  }
  dispose() { for (const d of this.duels) d.dispose(); }
}

function options(el: HTMLElement, refresh: () => void) {
  const now = currentMode();
  el.innerHTML = `<h3>Game</h3><div class="seg" role="radiogroup" aria-label="Baseball game">${MODES.map((m) => `<button type="button" role="radio" aria-checked="${m.id === now}" data-bb-mode="${m.id}" data-hand>${esc(m.name)}</button>`).join('')}</div><p class="note">${esc(MODES.find((m) => m.id === now)!.sub)}</p>`;
  if (now !== 'catch' && now !== 'derby') {
    const n = innings();
    el.insertAdjacentHTML('beforeend', `<h3>Innings</h3><div class="seg" role="radiogroup" aria-label="Innings">${INNINGS.map((i) => `<button type="button" role="radio" aria-checked="${i === n}" data-bb-innings="${i}" data-hand>${now === 'both' ? i : i * 2}</button>`).join('')}</div>`);
    el.querySelectorAll<HTMLButtonElement>('[data-bb-innings]').forEach((b) => b.addEventListener('click', () => { save('baseballInnings', Number(b.dataset.bbInnings)); refresh(); el.querySelector<HTMLElement>('[data-bb-innings][aria-checked=true]')?.focus(); }));
  }
  if (now === 'catch') {
    const full = fullCatch(), choice = (on: boolean, text: string) => `<button type="button" role="radio" aria-checked="${on === full}" data-bb-full="${on}" data-hand>${text}</button>`;
    el.insertAdjacentHTML('beforeend', `<h3>Catching</h3><div class="seg" role="radiogroup" aria-label="Kind of catching">${choice(false, 'Nine squares')}${choice(true, 'Big league')}</div><p class="note">${full ? 'Wild pitches too: slide, stretch or drop' : 'Always one of nine squares'}</p>`);
    el.querySelectorAll<HTMLButtonElement>('[data-bb-full]').forEach((b) => b.addEventListener('click', () => { save('baseballFullCatch', b.dataset.bbFull === 'true'); refresh(); el.querySelector<HTMLElement>('[data-bb-full][aria-checked=true]')?.focus(); }));
  }
  el.querySelectorAll<HTMLButtonElement>('[data-bb-mode]').forEach((b) => b.addEventListener('click', () => { save('baseballMode', b.dataset.bbMode); refresh(); el.querySelector<HTMLElement>('[aria-checked=true]')?.focus(); }));
}

export const baseball: GameInfo = {
  id: 'baseball', title: 'Big Swing', tagline: 'Bat, pitch and field', color: '#efe0bf', ink: '#3a160c', length: 'About 3 minutes', split: true, turns: true, swinging: 'Swing',
  moves: [{ icon: 'bat', text: 'Swing as the ring closes: early pulls it, late pushes it' }, { icon: 'throw', text: 'Pitch overarm as the ring closes on the mitt' }, { icon: 'duck', text: 'Fielding: glove to the ring, step to a base, then throw' }],
  second: 'full', stance: 'To bat or pitch, stand half-turned, front shoulder to the screen',
  create: (ctx) => new Baseball(ctx), options,
};
