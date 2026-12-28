import type { Kit } from '../engine/avatar';
import { speech } from '../engine/speech';
import type { Level } from '../settings';
import { calm, el, esc } from './dom';
import { moveIcon, type MoveIcon } from './icons';

/** Scores, timer, hearts and call-outs, drawn as HTML over the 3D scene. */
export class Hud {
  readonly root = el('<div class="hud"><div class="hud-top"></div><p class="hud-banner" role="status"></p><div class="hud-pops" aria-hidden="true"></div></div>');
  private top = this.root.children[0] as HTMLElement;
  private banner = this.root.children[1] as HTMLElement;
  private pops = this.root.children[2] as HTMLElement;
  private scores: HTMLElement[] = [];
  private hearts: HTMLElement[] = [];
  private notes: HTMLElement[] = [];
  private prompts: HTMLElement[] = [];
  private clock: HTMLElement;
  private bannerTimer = 0;
  private shown: (string | number)[] = [];

  private cards: HTMLElement[] = [];
  private stance: HTMLElement | null = null;
  private stanceTimer = 0;

  /** @param turns the players take turns, so one of them at a time has the whole screen. */
  constructor(kits: Kit[], private level: Level = 'standard', turns = false) {
    this.clock = el('<div class="hud-clock" hidden></div>');
    kits.forEach((k, i) => {
      const card = el(`<div class="hud-player" style="--kit:${k.css}"><span class="hud-name">${kits.length > 1 || k.name !== 'Player 1' ? esc(k.name) : 'Score'}</span><b class="hud-score">0</b><span class="hud-hearts"></span><span class="hud-note"></span></div>`);
      this.scores[i] = card.children[1] as HTMLElement; this.hearts[i] = card.children[2] as HTMLElement; this.notes[i] = card.children[3] as HTMLElement;
      this.cards[i] = card; this.top.append(card);
      if (i === 0) this.top.append(this.clock);
    });
    if (turns) { this.root.dataset.turns = String(kits.length); this.up(0); }
    if (level !== 'standard') this.root.append(el(`<span class="hud-level" data-level="${level}">${level === 'kids' ? 'Kids mode' : 'Pro mode'}</span>`));
    this.root.dataset.players = turns ? '1' : String(kits.length);
  }

  /** Marks whose turn it is. Nobody else has a hint up any more, however their turn ended. */
  up(i: number) {
    this.prompts.forEach((p, k) => { if (k !== i) p?.classList.remove('on', 'go'); });
    this.cards.forEach((c, k) => { c.classList.toggle('up', k === i); if (k === i) c.setAttribute('aria-current', 'true'); else c.removeAttribute('aria-current'); });
  }
  /** What to call a player, once they have been recognised. */
  name(i: number, name: string) { this.cards[i].children[0].textContent = name; }
  /** How to stand, with a picture of it. It goes away by itself, and '' takes it away now. It isn't a hint, so Pro sees it too. */
  stand(i: number, text: string, picture: MoveIcon = 'turned', seconds = 7) {
    const s = (this.stance ??= this.root.appendChild(el('<p class="stance" role="status"></p>')));
    // The same for both players is said once, in the middle.
    if (text && s.classList.contains('on') && s.textContent === text && s.dataset.player !== String(i)) { s.dataset.player = 'both'; return; }
    clearTimeout(this.stanceTimer);
    s.classList.toggle('on', !!text);
    if (!text) return;
    s.dataset.player = String(i);
    s.innerHTML = `${moveIcon(picture)}<span>${esc(text)}</span>`;
    this.speak(text);
    this.stanceTimer = window.setTimeout(() => s.classList.remove('on'), seconds * 1000);
  }

  score(i: number, n: number) {
    n = Math.round(n);
    if (this.shown[i] === n) return;
    const up = typeof this.shown[i] === 'number' && n > (this.shown[i] as number) + 4;
    this.shown[i] = n; this.scores[i].textContent = n.toLocaleString();
    if (up && !calm()) this.scores[i].animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.22)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: 280 });
  }
  lives(i: number, n: number, max: number) {
    this.hearts[i].innerHTML = Array.from({ length: max }, (_, k) => `<svg viewBox="0 0 24 22" class="${k < n ? '' : 'lost'}"><path d="M12 21C5 15 1 11 1 6.5A5.5 5.5 0 0 1 12 4a5.5 5.5 0 0 1 11 2.500C23 11 19 15 12 21z"/></svg>`).join('');
    this.hearts[i].setAttribute('aria-label', `${n} of ${max} hearts left`); this.hearts[i].setAttribute('role', 'img');
  }
  /** Small line under a player's score, such as a streak. */
  note(i: number, text: string) { if (this.notes[i].textContent !== text) this.notes[i].textContent = text; }
  /** What this player should do next, along the bottom of their part of the screen. '' takes it away. */
  prompt(i: number, text: string, tone: '' | 'go' = '') {
    // A hint is what Pro does without. Anything that has to be known is said some other way.
    if (this.level === 'pro') return;
    const p = (this.prompts[i] ??= this.root.appendChild(el(`<p class="prompt" data-player="${i}"></p>`)));
    // The words stay while it fades out.
    if (text && p.textContent !== text) p.textContent = text;
    p.classList.toggle('on', !!text); p.classList.toggle('go', tone === 'go');
  }
  time(seconds: number) {
    const s = Math.max(0, Math.ceil(seconds)), text = String(s);
    if (this.clock.textContent === text) return;
    this.clock.hidden = false; this.clock.textContent = text;
    this.clock.classList.toggle('low', s <= 10);
  }
  /** Big instruction in the middle of the screen. */
  say(text: string, seconds = 1.4) {
    this.speak(text);
    clearTimeout(this.bannerTimer);
    this.banner.textContent = text; this.banner.classList.add('on');
    if (!calm()) {
      this.banner.animate?.(
        [{ transform: 'scale(.5)', opacity: 0 }, { transform: 'scale(1.04)', opacity: 1, offset: 0.3 }, { transform: 'scale(1)', opacity: 1 }],
        { duration: 450, easing: 'cubic-bezier(.2, 1.5, .4, 1)' },
      );
    }
    this.bannerTimer = window.setTimeout(() => this.banner.classList.remove('on'), seconds * 1000);
  }
  /** In Kids mode an instruction is said out loud as well, for players who can't read it yet. */
  speak(text: string) { if (this.level === 'kids') speech.say(text); }
  /** Floating text at a screen position. */
  pop(text: string, at: { x: number; y: number }, color = '#fff', big = false) {
    const p = el(`<b class="hud-pop${big ? ' big' : ''}"></b>`);
    p.textContent = text; p.style.cssText = `left:${at.x}px;top:${at.y}px;color:${color}`;
    this.pops.append(p);
    setTimeout(() => p.remove(), 950);
  }
  clearBanner() { clearTimeout(this.bannerTimer); this.banner.classList.remove('on'); }
}
