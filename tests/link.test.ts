import encodeQR from 'qr';
import { decodeQR } from 'qr/decode.js';
import { describe, expect, it } from 'vitest';
import { CodeError, pack, read, repliesTo, reply, unpack, write, type Details } from '../src/link/code';
import { Clock, packReading, unpackReading } from '../src/link/wire';

const NAME = '250a1294-4782-4ead-9222-f21591d5bc4d.local';
const print = Array.from({ length: 32 }, (_, i) => ((i * 37 + 11) % 256).toString(16).padStart(2, '0').toUpperCase()).join(':');
const sdp = (hosts: string[]) => ['v=0', 'o=- 83 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0', 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
  ...hosts.map((h, i) => `a=candidate:${i}633 1 udp 2113937151 ${h} typ host generation 0 network-cost 999`),
  'a=ice-ufrag:6+OD', 'a=ice-pwd:x+2bU7b0eZfKk6K97x6/AkdK', 'a=ice-options:trickle', `a=fingerprint:sha-256 ${print}`, 'a=setup:actpass', 'a=mid:0', 'a=sctp-port:5000', ''].join('\r\n');

describe('pairing codes', () => {
  it('carries everything the other browser needs, whatever kind of address it has', () => {
    const d = read(sdp(['192.168.1.20 47304', `${NAME} 58396`]));
    expect(d.hosts).toEqual([{ address: '192.168.1.20', port: 47304 }, { address: NAME, port: 58396 }]);
    expect(unpack('offer', pack('offer', d))).toEqual(d);
    expect(read(write('offer', d))).toEqual(d);
    expect(write('answer', d)).toContain('a=setup:active');
  });

  it('stays small enough to read through a webcam, and works in a link', () => {
    const code = pack('answer', read(sdp(['192.168.1.20 47304', '10.0.0.7 1', `${NAME} 58396`, '10.0.0.8 2'])));
    expect(code).toMatch(/^[\w.-]+$/); expect(code.length).toBeLessThan(135);
    const raw = encodeQR(code, 'raw', { ecc: 'low', border: 3 }), size = raw.length * 4, data = new Uint8Array(size * size * 4).fill(255);
    raw.forEach((row, y) => row.forEach((dark, x) => { if (dark) for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) data.fill(0, ((y * 4 + j) * size + x * 4 + i) * 4, ((y * 4 + j) * size + x * 4 + i) * 4 + 3); }));
    expect(decodeQR({ width: size, height: size, data })).toBe(code);
  });

  it('only ever points at the same network', () => {
    expect(read(sdp(['8.8.8.8 5000', '172.40.0.1 5000', '127.0.0.1 9'])).hosts).toEqual([]);
    const away: Details = { ...read(sdp([])), hosts: [{ address: '203.0.113.9', port: 4000 }] };
    expect(() => unpack('offer', pack('offer', away))).toThrow(CodeError);
  });

  it('doesn’t take an answer meant for an earlier code', () => {
    const d = read(sdp(['10.0.0.7 5000'])), now = pack('offer', d), before = pack('offer', { ...d, fingerprint: d.fingerprint.map((b) => b ^ 85) }), answer = pack('answer', d);
    expect(repliesTo(now, reply(now, answer))).toBe(answer);
    const problem = (text: string) => { try { return repliesTo(now, text); } catch (e) { return (e as CodeError).problem; } };
    expect(problem(reply(before, answer))).toBe('other');
    expect(problem('https://example.com')).toBe('other');
    expect(problem(reply(before, answer).replace('1a', '2a'))).toBe('version');
  });

  it('turns away other codes', () => {
    const good = pack('offer', read(sdp(['10.0.0.7 5000'])));
    const problem = (kind: 'offer' | 'answer', code: string) => { try { unpack(kind, code); return 'none'; } catch (e) { return e instanceof CodeError ? e.problem : String(e); } };
    expect(problem('offer', good)).toBe('none');
    for (const bad of ['', 'https://example.com/menu', good.slice(0, -4), `${good}AAAA`, good.replace('.', '')]) expect(problem('offer', bad), bad).toBe('other');
    expect(problem('answer', good)).toBe('other');
    expect(problem('offer', `9${good.slice(1)}`)).toBe('version');
  });
});

describe('readings from the phone', () => {
  it('arrive as they were sent', () => {
    const lm = Array.from({ length: 33 }, (_, i) => ({ x: i / 64, y: 1 - i / 64, z: -i / 128, visibility: 0.5 }));
    const other = lm.map((l) => ({ ...l, x: l.x / 2 }));
    for (const bodies of [[], [lm], [lm, other]]) expect(unpackReading(packReading({ t: 123456.75, aspect: 0.5625, bodies }))).toEqual({ t: 123456.75, aspect: 0.5625, bodies });
    // Passers-by stay behind.
    expect(unpackReading(packReading({ t: 5, aspect: 0.5625, bodies: [lm, other, lm] }))!.bodies).toEqual([lm, other]);
  });
  it('are dropped when they make no sense', () => {
    expect(unpackReading(new ArrayBuffer(3))).toBeNull();
    expect(unpackReading(packReading({ t: NaN, aspect: 1, bodies: [] }))).toBeNull();
    expect(unpackReading(packReading({ t: 1, aspect: 0, bodies: [] }))).toBeNull();
  });
});

describe('telling the time on the phone', () => {
  it('finds the difference between two clocks through uneven Wi-Fi', () => {
    const clock = new Clock();
    for (let i = 0; i < 30; i++) { const sent = 1000 + i * 100, there = 3 + (i * 7) % 40, back = 3 + (i * 13) % 60; clock.answered(sent, sent + there + 50_000, sent + there + back); }
    expect(Math.abs(clock.here(60_000) - 10_000)).toBeLessThan(10);
  });
  it('starts over when the phone’s clock has jumped', () => {
    const clock = new Clock();
    for (let i = 0; i < 20; i++) clock.answered(i * 100, i * 100 + 52_000, i * 100 + 4);
    clock.answered(9000, 9000 + 30_000, 9012);
    expect(Math.abs(clock.here(40_000) - 10_000)).toBeLessThan(10);
  });
});
