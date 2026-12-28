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
    this.name.textContent = state === 'off' ? 'Add a second camera' : 'Second camera';
    this.how.innerHTML = state === 'off' ? HOW : `<b>${{ on: 'It’s on', checking: 'Checking it…', quiet: 'It isn’t answering' }[state]}</b><p>${sideNews(this.app)}</p><p>Press to see its view and where it is, or to turn it off.</p>`;
  }
  /** For Escape, wherever the keyboard happens to be. */
  close() { this.open(false); }
  private open(yes: boolean) { clearTimeout(this.timer); this.root.classList.toggle('open', yes); }
}

const HOW = `<b>Add a second camera</b><p>A phone off to one side sees the arm you throw, bat or swing with. The games then follow it in 3D.</p>
  <ol><li>Press this button to get a code, and scan it with your phone.</li><li>Tap <b>Start camera</b> on the phone. Use the same Wi-Fi as this computer.</li><li>Hold the phone’s own code up to this computer’s camera.</li><li>Stand the phone 2 to 3 metres (7 to 10 feet) from you, waist to chest high, in the place that suits the game. The games work out where it is by watching you move.</li></ol>
  <div class="side-plan">${plan(90)}<span><b>Straight out to your throwing side</b> for Touchdown, Big Swing, Strike Alley, Bullseye and Tee Time, playing one at a time.</span></div>
  <div class="side-plan">${plan(45)}<span><b>Halfway to the screen</b> for all the other games, and for every game with two players side by side. It follows you both.</span></div><p>Another webcam plugged into this computer works too.</p>`;
