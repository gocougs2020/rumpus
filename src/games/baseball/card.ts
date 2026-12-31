import { el, esc } from '../../ui/dom';

export interface Board { inning: string; on: readonly boolean[]; balls: number; strikes: number; outs: number; runs: readonly { name: string; css: string; runs: number }[] }
/** The scoreboard: who is on base, how many are out, the count, and the runs. */
export class Scoreboard {
  private root: HTMLElement;
  private shown = '';
  /** @param side which half of a split screen it belongs to, or `one` in the middle. */
  constructor(into: HTMLElement, side: number | 'one') { this.root = el(`<div class="ball-card" data-side="${side}" role="group" aria-label="Scoreboard"></div>`); into.append(this.root); }
  show(b: Board) {
    const now = JSON.stringify(b); if (now === this.shown) return; this.shown = now;
    const names = ['first', 'second', 'third'].filter((_, i) => b.on[i]), dots = (n: number, of: number) => Array.from({ length: of }, (_, i) => `<i${i < n ? ' class="on"' : ''}></i>`).join('');
    const row = (what: string, n: number, of: number) => `<div data-what="${what}"><dt>${what}</dt><dd aria-label="${n}">${dots(n, of)}</dd></div>`;
    this.root.innerHTML = `<ul>${b.runs.map((r) => `<li style="--kit:${r.css}"><span>${esc(r.name)}</span><b>${r.runs}</b></li>`).join('')}</ul>
      <svg viewBox="0 0 64 45" role="img" aria-label="${names.length ? `Runners on ${names.join(' and ')}` : 'Nobody on base'}">${[[50, 31], [32, 13], [14, 31]].map(([x, y], i) => `<rect x="${x - 8}" y="${y - 8}" width="16" height="16" rx="2" transform="rotate(45 ${x} ${y})"${b.on[i] ? ' class="on"' : ''}/>`).join('')}</svg>
      <dl>${row('Balls', b.balls, 3)}${row('Strikes', b.strikes, 2)}${row('Outs', b.outs, 2)}</dl><p>${esc(b.inning)}</p>`;
  }
  set hidden(on: boolean) { this.root.hidden = on; }
  dispose() { this.root.remove(); }
}
