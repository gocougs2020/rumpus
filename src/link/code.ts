/**
 * Two browsers can talk directly once each knows the other's address and keys. Normally a
 * server passes those along. Here each one shows them as a QR code, which keeps Wobblebops free of
 * servers, so everything that matters has to fit in a code small enough for a webcam to read.
 */

/** Everything in a WebRTC description that isn't always the same. */
export interface Details { ufrag: string; pwd: string; /** SHA-256 of the certificate. */ fingerprint: Uint8Array; hosts: Host[] }
export interface Host { /** An IPv4 address, or the made-up `.local` name browsers use to hide one. */ address: string; port: number }
export class CodeError extends Error { constructor(public problem: 'other' | 'version') { super(problem); } }

/** Goes up when the two pages would no longer understand each other. */
const VERSION = '1';
export type Kind = 'offer' | 'answer';
const MARK: Record<Kind, string> = { offer: 'o', answer: 'a' };
/** More addresses than this make the code harder to read than they are worth. */
const MOST_HOSTS = 3;

export function pack(kind: Kind, d: Details): string {
  const hosts = d.hosts.slice(0, MOST_HOSTS), bytes: number[] = [...d.fingerprint];
  for (const h of hosts) {
    const name = NAME.exec(h.address);
    if (name) bytes.push(1, ...name[1].replaceAll('-', '').match(/../g)!.map((x) => parseInt(x, 16)));
    else bytes.push(0, ...h.address.split('.').map(Number));
    bytes.push(h.port >> 8, h.port & 255);
  }
  // Both words are made of base64 characters already, so they go in as they are.
  return `${VERSION}${MARK[kind]}${safe(d.ufrag)}.${safe(d.pwd)}.${safe(btoa(String.fromCharCode(...bytes))).replace(/=+$/, '')}`;
}

export function unpack(kind: Kind, code: string): Details {
  const m = /^(\d)([oa])([\w-]{4,256})\.([\w-]{22,256})\.([\w-]{43,400})$/.exec(code);
  if (!m || m[2] !== MARK[kind]) throw new CodeError('other');
  if (m[1] !== VERSION) throw new CodeError('version');
  const bytes = Uint8Array.from(atob(plain(m[5])), (c) => c.charCodeAt(0)), hosts: Host[] = [];
  for (let i = 32; i < bytes.length;) {
    const size = bytes[i] === 1 ? 16 : 4, at = bytes.subarray(i + 1, i + 1 + size), port = (bytes[i + 1 + size] << 8) | bytes[i + 2 + size];
    if (bytes[i] > 1 || i + 3 + size > bytes.length) throw new CodeError('other');
    const address = size === 4 ? at.join('.') : `${[...at].map((b) => b.toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')}.local`;
    // A code only ever points at something on the same network, whoever made it.
    if (near(address)) hosts.push({ address, port });
    i += 3 + size;
  }
  if (!hosts.length) throw new CodeError('other');
  return { ufrag: plain(m[3]), pwd: plain(m[4]), fingerprint: bytes.slice(0, 32), hosts };
}

/**
 * Marks an answer with the offer it is for. A phone left in view keeps showing its answer to the
 * last code, which would never connect to a new one.
 */
export const reply = (offer: string, answer: string) => `${answer}.${tag(offer)}`;
/** @returns the answer without its mark. */
export function repliesTo(offer: string, text: string) {
  const at = text.lastIndexOf('.');
  if (text.slice(at + 1) !== tag(offer)) throw new CodeError(/^\da/.test(text) && text[0] !== VERSION ? 'version' : 'other');
  return text.slice(0, at);
}
const tag = (offer: string) => offer.split('.')[2].slice(0, 5);

/** Picks the details out of what the browser wrote. */
export function read(sdp: string): Details {
  const line = (name: string) => new RegExp(`^a=${name}:(.+?)\\r?$`, 'm').exec(sdp)?.[1] ?? '';
  const print = /^sha-256 ([\dA-F:]{95})$/i.exec(line('fingerprint')), hosts: Host[] = [];
  for (const [, address, port] of sdp.matchAll(/^a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ host/gim)) if (near(address)) hosts.push({ address, port: Number(port) });
  if (!print || !line('ice-ufrag')) throw new Error('This browser describes its connections in a way Wobblebops doesn’t know');
  return { ufrag: line('ice-ufrag'), pwd: line('ice-pwd'), fingerprint: Uint8Array.from(print[1].split(':'), (x) => parseInt(x, 16)), hosts };
}

/** Writes the description back out in full for the other browser. */
export function write(kind: Kind, d: Details): string {
  return [
    'v=0', 'o=- 1 1 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
    ...d.hosts.map((h, i) => `a=candidate:${i + 1} 1 udp ${2122260223 - i * 256} ${h.address} ${h.port} typ host`),
    `a=ice-ufrag:${d.ufrag}`, `a=ice-pwd:${d.pwd}`,
    `a=fingerprint:sha-256 ${[...d.fingerprint].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(':')}`,
    `a=setup:${kind === 'offer' ? 'actpass' : 'active'}`, 'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144', '',
  ].join('\r\n');
}

const NAME = /^([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\.local$/i;
function near(address: string) {
  if (NAME.test(address)) return true;
  const n = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(address), a = Number(n?.[1]), b = Number(n?.[2]);
  return !!n && (a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b < 32) || (a === 169 && b === 254));
}
const safe = (s: string) => s.replaceAll('+', '-').replaceAll('/', '_');
const plain = (s: string) => s.replaceAll('-', '+').replaceAll('_', '/');
