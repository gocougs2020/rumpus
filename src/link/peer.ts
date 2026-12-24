import { pack, read, repliesTo, reply, unpack, write } from './code';

/**
 * One end of a direct connection between the computer and the phone. No server is involved and
 * none is asked for help finding a route, so both have to be on the same network.
 */
export class Peer {
  onOpen: () => void = () => {};
  /** The connection ended or never came to be. Called once, and not after `close`. */
  onLost: () => void = () => {};
  onData: (data: ArrayBuffer) => void = () => {};
  /** A small picture from the other end's camera. */
  onPicture: (data: ArrayBuffer) => void = () => {};
  onNote: (note: Record<string, unknown>) => void = () => {};
  open = false;
  private pc = new RTCPeerConnection({ iceServers: [] });
  private channel: RTCDataChannel;
  /** Pictures have their own lane, so a big one never holds up the small readings that the game needs. */
  private pictures: RTCDataChannel;
  private over = false;
  private offered = '';

  constructor() {
    // A reading that got lost is old news, so nothing is sent twice or kept in line.
    this.channel = this.pc.createDataChannel('body', { negotiated: true, id: 0, ordered: false, maxRetransmits: 0 });
    this.pictures = this.pc.createDataChannel('pictures', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });
    this.channel.binaryType = this.pictures.binaryType = 'arraybuffer';
    this.pictures.onmessage = ({ data }: MessageEvent<unknown>) => { if (data instanceof ArrayBuffer) this.onPicture(data); };
    this.channel.onopen = () => { if (!this.over) { this.open = true; this.onOpen(); } };
    this.channel.onclose = () => this.lose();
    this.channel.onmessage = ({ data }: MessageEvent<unknown>) => {
      if (data instanceof ArrayBuffer) { this.onData(data); return; }
      let note: unknown;
      try { note = JSON.parse(String(data)); } catch { return; }
      if (note && typeof note === 'object') this.onNote(note as Record<string, unknown>);
    };
    this.pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(this.pc.connectionState)) this.lose(); };
  }

  /** The computer's code, for the phone to scan. */
  async offer() {
    await this.pc.setLocalDescription(await this.pc.createOffer());
    return (this.offered = pack('offer', await this.details()));
  }
  /** The phone's code, for the computer to read. */
  async answer(offer: string) {
    await this.pc.setRemoteDescription({ type: 'offer', sdp: write('offer', unpack('offer', offer)) });
    await this.pc.setLocalDescription(await this.pc.createAnswer());
    return reply(offer, pack('answer', await this.details()));
  }
  async accept(answer: string) { await this.pc.setRemoteDescription({ type: 'answer', sdp: write('answer', unpack('answer', repliesTo(this.offered, answer))) }); }

  send(what: ArrayBuffer | Record<string, unknown>) {
    // Falling behind means bad Wi-Fi. Skip this one and send the next.
    if (this.channel.readyState !== 'open' || this.channel.bufferedAmount > 8000) return;
    if (what instanceof ArrayBuffer) this.channel.send(what); else this.channel.send(JSON.stringify(what));
  }
  /** Whether the last picture has gone, so there is room for another. */
  get clear() { return this.pictures.readyState === 'open' && this.pictures.bufferedAmount === 0; }
  show(picture: ArrayBuffer) { if (this.clear) this.pictures.send(picture); }
  close() { this.over = true; this.open = false; this.channel.close(); this.pc.close(); }

  private lose() { if (this.over) return; this.close(); this.onLost(); }

  /**
   * Waits for the browser to list its addresses. They are all local, so they come at once, but
   * some browsers take seconds to say that was the last of them.
   */
  private async details() {
    await new Promise<void>((done) => {
      const { pc } = this;
      let timer = setTimeout(done, 4000);
      const check = () => {
        if (pc.iceGatheringState === 'complete') { clearTimeout(timer); done(); }
        else if (read(pc.localDescription!.sdp).hosts.length) { clearTimeout(timer); timer = setTimeout(done, 350); }
      };
      pc.addEventListener('icegatheringstatechange', check); pc.addEventListener('icecandidate', check);
      check();
    });
    const found = read(this.pc.localDescription!.sdp);
    if (!found.hosts.length) throw new NoNetwork();
    return found;
  }
}
/** This device isn't on Wi-Fi or a home network. */
export class NoNetwork extends Error {}
