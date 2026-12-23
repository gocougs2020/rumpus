import type { RawLandmark } from '../motion/types';
import { Peer } from './peer';
import { Clock, unpackReading } from './wire';

/** Where the phone's page is when Rumpus runs on this computer: phones only lend their camera to a secure address. */
const PUBLIC = 'https://rumpus-two.vercel.app/';
export const phonePage = (code: string) => `${new URL('phone.html', location.protocol === 'https:' ? document.baseURI : PUBLIC).href}#${code}`;

/** The computer's end of the connection to a phone that is acting as a second camera. */
export class PhoneLink {
  onOpen: () => void = () => {};
  onLost: () => void = () => {};
  /** `t` is when the phone took the picture, in milliseconds on this computer's clock. */
  onReading: (lm: RawLandmark[] | null, aspect: number, t: number) => void = () => {};
  private peer = new Peer();
  private clock = new Clock();
  private timer = 0;

  constructor() {
    const { peer, clock } = this;
    peer.onOpen = () => { this.ask(8); this.onOpen(); };
    peer.onLost = () => { clearTimeout(this.timer); this.onLost(); };
    peer.onNote = (n) => {
      if (n.bye) { this.close(); this.onLost(); }
      if (typeof n.asked === 'number' && typeof n.at === 'number') clock.answered(n.asked, n.at, performance.now());
    };
    peer.onData = (data) => {
      const r = unpackReading(data);
      // Until the clocks have been compared there's no telling when this was.
      if (r && clock.known) this.onReading(r.lm, r.aspect, Math.min(clock.here(r.t), performance.now()));
    };
  }
  get open() { return this.peer.open; }
  offer() { return this.peer.offer(); }
  accept(code: string) { return this.peer.accept(code); }
  close() { clearTimeout(this.timer); this.peer.close(); }

  /** Asks the phone the time: quickly to begin with, then once a second. */
  private ask(quick: number) {
    this.peer.send({ ask: performance.now() });
    this.timer = window.setTimeout(() => this.ask(quick - 1), quick > 0 ? 60 : 1000);
  }
}
