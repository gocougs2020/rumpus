import { describe, expect, it } from 'vitest';
import { ease, film, person } from './film';
import { HANG } from './strokes';
import { MotionTracker } from '../src/motion/tracker';
import { TwoViews } from '../src/motion/two-views';
import { LM, type RawLandmark } from '../src/motion/types';

type Sight = 'clear' | 'poor' | 'gone';
interface Scene { /** Metres to the right. */ x?: (t: number) => number; turn?: (t: number) => number; crouch?: (t: number) => number; run?: (t: number) => boolean; main: (t: number, i: number) => Sight; angle?: number; second?: boolean; secs: number }
/** Films someone moving about while the main camera loses sight of them, and returns the tracker's account of it. */
function follow({ x = () => 0, turn = () => 0, crouch = () => 0, run = () => false, main, angle = 90, second = true, secs }: Scene) {
  let seed = 77, ducks = 0, jumps = 0;
  const noise = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 0.006; };
  const views = new TwoViews(), m = new MotionTracker(), rows: { t: number; present: boolean; offset: number; running: number }[] = [];
  views.side = 1; views.angle = angle; m.lateralAutoRecenter = false;
  for (let i = 0; i < secs * 30; i++) {
    const t = i / 30, body = person(turn(t), HANG, { ...HANG, x: -0.05 }), c = crouch(t), stride = run(t) ? Math.sin(t * 2 * Math.PI * 1.4) * 0.22 : 0;
    for (const [id, p] of body) {
      p.x += x(t); p.y -= id < 25 ? c * 0.35 : id < 27 ? c * 0.12 : 0;
      if (id === LM.lKnee || id === LM.lAnkle) p.y += Math.max(0, stride); if (id === LM.rKnee || id === LM.rAnkle) p.y += Math.max(0, -stride);
    }
    const sight = main(t, i), clear = film(body, 0, 16 / 9, noise);
    const front: RawLandmark[] | null = sight === 'gone' ? null : sight === 'clear' ? clear : clear.map((q, id) => ({ ...q, x: q.x + noise() * 6, y: q.y + noise() * 6, visibility: id % 2 ? 0.95 : 0.2 }));
    if (second) views.see(film(body, angle, 16 / 9, noise), 16 / 9, t);
    const { lm, depth } = views.join(front, 16 / 9, t);
    m.ingest(lm, 16 / 9, t, depth); m.tick(t, 1 / 30); m.drain();
    for (const e of m.events) { if (e.type === 'duck') ducks++; if (e.type === 'jump') jumps++; }
    rows.push({ t, present: m.present, offset: m.offset, running: m.running });
  }
  return { ducks, jumps, at: (t: number) => rows[Math.round(t * 30)], seen: rows.filter((r) => r.t > 3.2 && r.present).length / rows.filter((r) => r.t > 3.2).length };
}
const step = (at: number) => (t: number) => ease((t - at) / 0.4), hold = (a: number, b: number) => (t: number) => ease((t - a) / 0.3) * ease((b - t) / 0.3);

describe('a player the main camera has lost', () => {
  const lost = (t: number): Sight => (t > 3 && t < 13 ? 'gone' : 'clear'), x = (t: number) => 0.5 * step(5)(t) - 0.5 * step(8)(t) - 0.5 * step(10)(t);
  for (const angle of [90, 45, 30]) it(`goes on playing by the second camera at ${angle} degrees, stepping left and right`, () => {
    const got = follow({ x, main: lost, angle, secs: 15 }), true_ = follow({ x, main: () => 'clear', second: false, secs: 15 });
    expect(got.seen).toBe(1); expect(got.jumps).toBe(0);
    for (const t of [6.5, 9.5, 12, 14.5]) expect(Math.abs(got.at(t).offset - true_.at(t).offset), `at ${t} s`).toBeLessThan(0.25);
  });
  it('is gone with one camera', () => { expect(follow({ x, main: lost, second: false, secs: 13 }).seen).toBeLessThan(0.1); });
});

describe('a player who turns side-on', () => {
  const turned: Omit<Scene, 'main'> = { turn: (t) => 1.45 * ease((t - 2.5) / 0.6), crouch: (t) => hold(5, 6)(t) + hold(8, 9)(t), run: (t) => t > 10, secs: 14 };
  for (const angle of [90, 45]) for (const [name, main] of [['half hidden', () => 'poor'], ['coming and going', (_: number, i: number) => (i % 9 < 5 ? 'gone' : 'poor')], ['not seen at all', () => 'gone']] as [string, Scene['main']][]) {
    it(`ducks and runs by the second camera at ${angle} degrees when ${name}`, () => {
      const got = follow({ ...turned, angle, main: (t, i) => (t < 3 ? 'clear' : main(t, i)) });
      expect(got.seen).toBe(1); expect(got.ducks).toBe(2); expect(got.jumps).toBe(0); expect(got.at(13.5).running).toBeGreaterThan(0.5);
    });
  }
});
