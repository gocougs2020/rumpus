import type { App } from '../app';
import { el } from './dom';
import { plan, sideNews } from './side-dialog';

/**
 * The second camera's button in the toolbar. Resting a mouse or a hand on it, or reaching it with
 * the keyboard, shows how to add one. Pressing it, or saying its name, starts doing it.
 */
export class SideButton {
  readonly root = el(`<div class="side-tip"><button class="btn small quiet" type="button" data-do="side" data-hand aria-describedby="side-how"
    data-say="add a second camera|add second camera|add a second cam|second camera|add camera|add another camera|second camera instructions"><i aria-hidden="true"></i><span></span></button>
    <div class="side-how" id="side-how" role="tooltip"></div></div>`);
  private button = this.root.querySelector('button')!;
  private name = this.root.querySelector('span')!;
  private how = this.root.querySelector<HTMLElement>('.side-how')!;
  private shown = '';
  private timer = 0;
  private pointed = false;

  constructor(private app: App) {
    const { root, button } = this, open = (wait: number) => { clearTimeout(this.timer); this.timer = window.setTimeout(() => this.open(true), wait); };
    const shut = (wait: number) => { clearTimeout(this.timer); this.timer = window.setTimeout(() => this.open(false), wait); };
    // A touch is a press, not a hover.
    root.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') open(120); });
    root.addEventListener('pointerleave', () => { if (!button.matches(':focus-visible')) shut(180); });
    button.addEventListener('focus', () => { if (button.matches(':focus-visible')) open(0); });
    button.addEventListener('blur', () => shut(0));
    button.addEventListener('click', () => this.open(false));
    this.update();
  }

  /** Once a frame, since a camera can come and go at any time. */
  update() {
    const { side } = this.app.input, { state } = side, key = `${state}${side.lost}${sideNews(this.app)}`;
    const pointed = this.button.classList.contains('pointed');
    if (pointed !== this.pointed) { this.pointed = pointed; this.open(pointed); }
    if (key === this.shown) return;
    this.shown = key;
    this.root.dataset.state = state;
    this.name.textContent = state === 'off' ? 'Add camera' : 'Second camera';
    this.how.innerHTML = state === 'off' ? HOW : `<b>${{ on: 'It’s on', checking: 'Checking it…', quiet: 'Not answering' }[state]}</b><p>${sideNews(this.app)}</p>`;
  }
  /** For Escape, wherever the keyboard happens to be. */
  close() { this.open(false); }
  private open(yes: boolean) { clearTimeout(this.timer); this.root.classList.toggle('open', yes); }
}

const HOW = `<b>Add a second camera</b><p>Your phone sees your arms from the side. Used in Touchdown, Big Swing, Strike Alley, Bullseye, Tee Time and Match Point.</p>
  <div class="side-plan">${plan(90)}<span><b>Straight out</b> for one player</span></div>
  <div class="side-plan">${plan(45)}<span><b>Halfway to the screen</b> for two players</span></div>`;
