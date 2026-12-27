import { describe, expect, it } from 'vitest';
import { judgeLight, LightCoach, measure, type Light } from '../src/motion/light';

const good: Light = { room: 120, player: 100, glare: 0, fps: 30 };
/** A 64 by 36 picture: one brightness for the player's box and one for the rest. */
const box = { x0: 0.4, x1: 0.6, y0: 0.2, y1: 0.8 };
function picture(around: number, player: number) {
  const px = new Uint8ClampedArray(64 * 36 * 4);
  for (let y = 0; y < 36; y++) for (let x = 0; x < 64; x++) {
    const u = (x + 0.5) / 64, v = (y + 0.5) / 36, own = u > 0.4 && u < 0.6 && v > 0.2 && v < 0.8;
    px.fill(own ? player : around, (y * 64 + x) * 4, (y * 64 + x) * 4 + 4);
  }
  return px;
}
const seen = (around: number, player: number, fps = 30) => judgeLight({ ...measure(picture(around, player), 64, 36, box), fps });

describe('the lighting coach', () => {
  it('has nothing to say about an ordinary room', () => { expect(judgeLight(good)).toBeNull(); expect(seen(130, 110)).toBeNull(); });
  it('notices a dark room', () => expect(seen(25, 30)).toBe('dark'));
  it('notices a bright window behind a player in shadow', () => expect(seen(252, 30)).toBe('behind'));
  it('leaves dark skin and dark clothes in a well-lit room alone', () => {
    for (const wall of [100, 160, 200, 235]) expect(seen(wall, 18), `wall ${wall}`).toBeNull();
  });
  it('leaves a bright wall alone when the player is well lit', () => expect(seen(252, 120)).toBeNull());
  it('blames the light for a slow camera only when the picture is dim', () => {
    expect(judgeLight({ ...good, room: 80, fps: 14 })).toBe('slow');
    expect(judgeLight({ ...good, room: 150, fps: 14 })).toBeNull();
    expect(judgeLight({ ...good, room: 80, fps: 0 })).toBeNull();
  });
  it('works with nobody in the picture', () => {
    expect(measure(picture(25, 25), 64, 36, null).player).toBeNull();
    expect(judgeLight({ ...good, player: null, glare: 0.5 })).toBeNull();
  });
  it('waits for a change to last, and does not flicker at the edge', () => {
    const c = new LightCoach(), at = (room: number, t: number) => { c.take({ ...good, room }, t); return c.problem; };
    expect(at(30, 0)).toBeNull(); expect(at(120, 0.5)).toBeNull(); expect(at(30, 1)).toBeNull(); expect(at(30, 1.5)).toBeNull();
    expect(at(30, 2)).toBe('dark');
    for (let i = 0; i < 8; i++) expect(at(i % 2 ? 47 : 55, 3 + i / 2)).toBe('dark');
    at(120, 8); at(120, 8.5); expect(at(120, 9)).toBeNull();
  });
});
