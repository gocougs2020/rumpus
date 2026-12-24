import type { RawLandmark } from '../motion/types';
import { Peer } from './peer';
import { Clock, unpackReading } from './wire';

/** Where the phone's page is when Wobblebops runs on this computer: phones only lend their camera to a secure address. */
const PUBLIC = 'https://wobblebops.vercel.app/';
export const phonePage = (code: string) => `${new URL('phone.html', location.protocol === 'https:' ? document.baseURI : PUBLIC).href}#${code}`;

/** The computer's end of the connection to a phone that is acting as a second camera. */
export class PhoneLink {
  onOpen: () => void = () => {};
  onLost: () => void = () => {};
  /** `t` is when the phone took the picture, in milliseconds on this computer's clock. */
  onReading: (lm: RawLandmark[] | null, aspect: number, t: number) => void = () => {};
  /** A small picture to show in the corner. Only sent after `look`. */
  onPicture: (picture: ImageBitmap) => void = () => {};
  private peer = new Peer();
  private clock = new Clock();
  private timer = 0;
  private resting = false;
  private looked = -1e9;
  private opening = false;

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
    peer.onPicture = (data) => {
      // Pictures that arrive while one is being unpacked are skipped. So is anything too big to be one.
      if (this.opening || data.byteLength > 200_000) return;
      this.opening = true;
      createImageBitmap(new Blob([data], { type: 'image/jpeg' })).then((p) => this.onPicture(p), () => { /* cut short on the way */ }).finally(() => { this.opening = false; });
    };
  }
  /** Tells the phone to stop looking for a body, or to start again at once. It stays connected either way. */
  rest(yes: boolean) { this.resting = yes; clearTimeout(this.timer); if (this.open) this.ask(8); }
  /** Asks for pictures. The phone stops sending them a moment after nobody asks, so call this for as long as they are shown. */
  look() {
    const now = performance.now();
    if (now - this.looked < 500) return;
    this.looked = now; this.peer.send({ look: 1 });
  }
  get open() { return this.peer.open; }
  offer() { return this.peer.offer(); }
  accept(code: string) { return this.peer.accept(code); }
  close() { clearTimeout(this.timer); this.peer.close(); }

  /** Asks the phone the time: quickly to begin with, then once a second. Whether to rest goes along, as any one message can get lost. */
  private ask(quick: number) {
    this.peer.send({ ask: performance.now(), rest: this.resting });
    this.timer = window.setTimeout(() => this.ask(quick - 1), quick > 0 ? 60 : 1000);
  }
}
