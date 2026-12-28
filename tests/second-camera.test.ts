import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { packReading } from '../src/link/wire';
import { SideCamera } from '../src/motion/side-camera';
import { pickLabel } from '../src/ui/voice-commands';

/** One end of a connection, with the other end played by the test. */
class Lane { readyState = 'connecting'; bufferedAmount = 0; binaryType = ''; sent: unknown[] = []; onopen = () => {}; onclose = () => {}; onmessage: (e: { data: unknown }) => void = () => {}; constructor(readonly id: number) {} send(d: unknown) { this.sent.push(d); } close() { this.readyState = 'closed'; } }
let lanes: Lane[] = [];
const print = Array.from({ length: 32 }, (_, i) => (i + 16).toString(16).toUpperCase()).join(':');
const sdp = ['v=0', 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'a=candidate:1 1 udp 2113937151 192.168.1.20 47304 typ host', 'a=ice-ufrag:6+OD', 'a=ice-pwd:x+2bU7b0eZfKk6K97x6/AkdK', `a=fingerprint:sha-256 ${print}`, 'a=setup:actpass', ''].join('\r\n');
class Connection {
  iceGatheringState = 'complete'; connectionState = 'new'; localDescription = { sdp }; onconnectionstatechange = () => {};
  createDataChannel(_: string, { id }: { id: number }) { const l = new Lane(id); lanes.push(l); return l; }
  createOffer() { return Promise.resolve({ sdp }); }
  setLocalDescription() { return Promise.resolve(); }
  addEventListener() {}
  close() { this.connectionState = 'closed'; }
}

describe('a phone as the second camera', () => {
  beforeEach(() => { lanes = []; vi.useFakeTimers(); vi.stubGlobal('RTCPeerConnection', Connection); vi.stubGlobal('window', globalThis); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  const connect = async (side: SideCamera) => {
    await side.invite();
    const [body] = lanes; body.readyState = 'open'; body.onopen();
    body.onmessage({ data: JSON.stringify({ asked: performance.now(), at: performance.now() }) });
    const notes = () => body.sent.map((s) => JSON.parse(String(s)) as { people?: number; look?: number });
    return { body, notes, reading: (n = 0) => body.onmessage({ data: packReading({ t: performance.now(), aspect: 9 / 16, bodies: Array.from({ length: n }, () => standing) }) }) };
  };
  const standing = Array.from({ length: 33 }, (_, i) => ({ x: 0.5, y: i / 64, z: 0, visibility: 0.5 }));

  it('is told to follow two people when two play, without connecting again', async () => {
    const side = new SideCamera(), seen = vi.fn(); side.onPose = seen;
    const { body, notes, reading } = await connect(side);
    expect(notes().at(-1)!.people).toBe(1);
    reading(1); expect(side.state).toBe('on'); expect(side.bodies).toHaveLength(1);

    side.setPeople(2);
    expect(notes().at(-1)!.people).toBe(2); expect(side.state).toBe('on'); expect(body.readyState).toBe('open');
    reading(2); expect(side.bodies).toHaveLength(2); expect(seen.mock.lastCall![0]).toHaveLength(2);
    // The note could get lost on the way, so it is repeated.
    const before = notes().length; vi.advanceTimersByTime(2500); expect(notes().length).toBeGreaterThan(before); expect(notes().at(-1)!.people).toBe(2);

    // One that still had two people in it when there was one again.
    side.setPeople(1); reading(2); expect(notes().at(-1)!.people).toBe(1); expect(side.bodies).toHaveLength(1);
  });

  it('follows two from the start if it is connected with two players chosen', async () => {
    const side = new SideCamera(); side.setPeople(2);
    const { notes } = await connect(side); expect(notes()[0].people).toBe(2);
  });

  it('says so when it doesn’t answer', async () => {
    const side = new SideCamera(), { reading } = await connect(side); expect(side.state).toBe('checking');
    vi.advanceTimersByTime(3500); expect(side.state).toBe('quiet');
    reading(); expect(side.state).toBe('on'); vi.advanceTimersByTime(2000); expect(side.state).toBe('quiet');
  });

  it('only asks for pictures while they are being shown', async () => {
    const side = new SideCamera(), { notes, reading } = await connect(side), looks = () => notes().filter((n) => n.look).length;
    reading(); vi.advanceTimersByTime(3000); expect(looks()).toBe(0);
    for (let i = 0; i < 10; i++) { side.look(); vi.advanceTimersByTime(100); }
    expect(looks()).toBe(2);
  });
});

it('hears people ask for a second camera in their own words', () => {
  const names = ['1 player', '2 players', 'Standard', 'Kids', 'Motion lab', 'add a second camera', 'add second camera', 'second camera', 'Settings', 'Turn camera off'];
  for (const said of ['add a second camera', 'Add second camera', 'please add a second camera', 'second camera']) expect(names[pickLabel(said, names)]).toMatch(/second camera/);
});
