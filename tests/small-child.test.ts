import { describe, expect, it } from 'vitest';
import { Bow, type BowHand } from '../src/games/archery/bow';
import { RollCheck } from '../src/games/bowling/arm';
import { Club, type ClubHand } from '../src/games/golf/club';
import { Build } from '../src/motion/build';
import { MotionTracker } from '../src/motion/tracker';
import { LM, type MotionEvent, type RawLandmark } from '../src/motion/types';
import { VirtualBody } from '../src/motion/virtual-body';
import { shaky } from './one-camera';

const DT = 1 / 30, WIDE = 16 / 9;
/** What a camera sees of somebody. The head is in their shoulder widths and the rest in their torso lengths, and `size` is how much of the picture's height one of those takes up. */
interface Shape { face: number; legs: number; head: number; size?: number; feet?: boolean; lean?: number }
const ADULT: Shape = { face: 0.12, legs: 1.5, head: 0.32 }, CHILD: Shape = { face: 0.16, legs: 1.25, head: 0.48 };
/** Gives a pretend player the face and the legs of somebody that shape. */
function shaped(l: RawLandmark[], { face, legs, head, feet = true, lean = 0 }: Shape, noise: () => number) {
  const mid = (a: number, b: number) => (l[a].y + l[b].y) / 2, hips = mid(LM.lHip, LM.rHip), top = mid(LM.lShoulder, LM.rShoulder), trunk = hips - top, long = mid(LM.lAnkle, LM.rAnkle) - hips;
  for (const i of [LM.lKnee, LM.rKnee, LM.lAnkle, LM.rAnkle]) l[i].y = hips + ((l[i].y - hips) * legs * trunk) / long;
  for (const [i, side, down] of [[2, -1, 0], [5, 1, 0], [9, -1, face], [10, 1, face]]) l[i] = { x: l[LM.nose].x + side * 0.004, y: top - trunk * 0.5 + down * trunk, z: 0, visibility: 0.99 };
  const wide = Math.abs(l[LM.lShoulder].x - l[LM.rShoulder].x) * head; for (const [i, side] of [[LM.lEar, -0.5], [LM.rEar, 0.5]]) l[i].x = l[LM.nose].x + side * wide;
  for (const p of l) { if (p) { p.x += noise() + (lean * (hips - p.y)) / WIDE; p.y += noise(); } }
  if (!feet) for (const i of [LM.lAnkle, LM.rAnkle]) l[i].visibility = 0.1;
  return l;
}
function stand(who: Shape, seconds = 4, m = new MotionTracker(), from = 0) {
  const body = new VirtualBody(0.5, who.size ?? 0.15), noise = shaky(11, 0.002);
  for (let t = from; t < from + seconds; t += DT) { m.ingest(shaped(body.step(DT), who, noise), body.aspect, t); m.tick(t, DT); m.drain(); }
  return m;
}

describe('telling a small child from everyone else', () => {
  it('goes by their proportions, however near the camera they stand', () => {
    for (const size of [0.1, 0.15, 0.2]) { expect(stand({ ...CHILD, size }).young, `child ${size}`).toBe(true); expect(stand({ ...ADULT, size }).young, `adult ${size}`).toBe(false); }
  });
  it('takes neither short legs nor a big head alone for a child', () => {
    expect(stand({ ...ADULT, legs: 1.25 }).young).toBe(false);
    expect(stand({ ...ADULT, head: 0.5 }).young).toBe(false);
  });
  it('is not fooled by a camera high up and near, which makes a grown-up look short in the leg and big in the face', () => {
    for (const k of [1.1, 1.2, 1.35]) { expect(stand({ face: 0.12 * k, legs: 1.5 / k, head: 0.34 }).young, `${k}`).toBe(false); expect(stand({ ...CHILD, face: 0.16 * k, legs: 1.25 / k }).young, `${k}`).toBe(true); }
  });
  it('says nothing without the feet, or of someone bent over', () => {
    expect(stand({ ...CHILD, feet: false }).young).toBe(false);
    const b = new Build(), body = new VirtualBody(0.5, 0.15); for (let t = 0; t < 4; t += DT) b.see(shaped(body.step(DT), { ...CHILD, lean: 0.8 }, () => 0), body.aspect, t);
    expect(b.small).toBe(false);
  });
  it('believes an age over a look, and the Kids level over both', () => {
    const m = stand(CHILD); m.grown = true; expect(m.young).toBe(false); m.kidsMode = true; expect(m.young).toBe(true);
  });
  it('starts again with whoever is next', () => {
    const m = stand(CHILD); expect(m.young).toBe(true);
    m.recalibrate(); expect(m.young).toBe(false);
    expect(stand(ADULT, 4, m, 4).young).toBe(false); expect(m.status).toBe('ready');
    // A grown-up whose feet are out of the picture, who steps in just after a child has stepped out.
    const n = stand(CHILD); for (let t = 4; t < 4.9; t += DT) { n.ingest(null, WIDE, t); n.tick(t, DT); n.drain(); }
    expect(stand({ ...ADULT, feet: false }, 4, n, 4.9).young).toBe(false);
    // Changing places without a break takes a little longer to see.
    expect(stand(CHILD, 6, m, 8).young).toBe(true); expect(stand(ADULT, 6, m, 14).young).toBe(false);
  });
});

/** Runs a reader through steps of [seconds, what the hands do], and counts what comes of it. */
type Steps<H> = [number, Record<'left' | 'right', H>][];
const play = <H>(steps: Steps<H>, each: (h: Record<'left' | 'right', H>) => boolean) => { let n = 0; for (const [s, h] of steps) for (let i = 0; i < Math.round(s / DT); i++) if (each(h)) n++; return n; };

describe('a small child with a bow', () => {
  const at = (apart: number, y = 0.3) => ({ left: { fromX: -0.3, fromY: y, visible: true }, right: { fromX: -0.3 + apart, fromY: y, visible: true } });
  const shoot = (steps: Steps<BowHand>, young: boolean) => { const b = new Bow(); return { n: play(steps, (h) => b.update(h, DT, 1, young) === 'loose'), b }; };
  // Pulled, let back a little too far, and pulled again, without the hands ever coming right together.
  const bouncy: Steps<BowHand> = [[0.5, at(0.05)], [0.2, at(0.9)], [0.1, at(0.42)], [0.2, at(0.85)], [0.1, at(0.4)], [2, at(0.75)]];
  it('can bounce the string and still shoot, once', () => { expect(shoot(bouncy, true).n).toBe(1); expect(shoot(bouncy, false).n).toBe(0); });
  it('can have the string hand seen in the wrong place for a moment', () => {
    const lost = { ...at(0.75), right: { fromX: 0.45, fromY: -1.2, visible: true } };
    expect(shoot([[0.5, at(0.05)], [0.4, at(0.75)], [0.1, lost], [2, at(0.75)]], true).n).toBe(1);
  });
  it('still has to put the bow up, and can still put it down', () => {
    expect(shoot([[3, at(0.75)]], true).n).toBe(0);
    const { n, b } = shoot([[0.5, at(0.05)], [0.3, at(0.75)], [1, at(1, -1)]], true); expect(n).toBe(0); expect(b.state).toBe('down');
    // Holding the pose after an arrow doesn't send another.
    expect(shoot([[0.5, at(0.05)], [8, at(0.75)]], true).n).toBe(1);
  });
});

describe('a small child with a club', () => {
  const hand = (x: number, y: number, visible = true): ClubHand => ({ fromX: x, fromY: y, visible }), both = (x: number, y: number) => ({ left: hand(x - 0.03, y), right: hand(x + 0.03, y) });
  const swing = (steps: Steps<ClubHand>, young: boolean) => { const c = new Club(); return play(steps, (h) => c.update(h, DT, young) === 'hit'); };
  const back: Steps<ClubHand> = [[0.6, both(0, -1)], [0.1, both(0.4, -0.7)], [0.1, both(0.6, -0.3)], [0.3, both(0.65, 0.1)]];
  it('hits without following through, if it came down fast', () => {
    const wild: Steps<ClubHand> = [...back, [0.07, both(0.1, -0.85)], [1, both(0.3, -0.5)]];
    expect(swing(wild, true)).toBe(1); expect(swing(wild, false)).toBe(0);
  });
  it('is left alone when they change their mind, as a grown-up on the Kids level does', () => {
    const slow = Array.from({ length: 12 }, (_, i): Steps<ClubHand>[number] => [DT, both(0.65 * (1 - (i + 1) / 12), 0.1 - (1.1 * (i + 1)) / 12)]);
    expect(swing([...back, ...slow, [2, both(0, -1)]], true)).toBe(0);
    expect(swing([...back, [0.07, both(0.1, -0.85)], [2, both(0, -1)]], true)).toBe(0);
  });
  it('does not take a hand coming out from behind the other for a backswing', () => {
    const c = new Club(), out = { left: hand(0, -1), right: hand(0.45, -0.75) }, hid = { left: hand(0, -1), right: hand(0, -1, false) };
    play([[0.6, both(0, -1)], [0.5, hid], [0.5, out], [0.3, hid], [0.5, out]], (h) => c.update(h, DT, true) === 'hit'); expect(c.state).toBe('ready');
  });
  it('is not put off by a hand seen where no arm reaches', () => {
    for (const young of [true, false]) { const c = new Club(); play([...back, [DT, { left: hand(-0.5, -2.6), right: hand(0.65, 0.1) }]], (h) => c.update(h, DT, young) === 'hit'); expect(c.state).toBe('back'); }
  });
});

describe('a small child bowling in front of two cameras', () => {
  const hands = { left: { fromY: -1, visible: true }, right: { fromY: -0.3, visible: true } };
  const said = (e: { style: 'side' | 'under' | 'over'; speed: number; forward?: number }) => ({ type: 'swing', hand: 'right', angle: 5, bend: 0, ago: 0.1, ...e }) as unknown as MotionEvent;
  const roll = (e: Parameters<typeof said>[0], young: boolean) => !!new RollCheck().update([said(e)], hands, DT, young);
  it('can finish a roll across their body', () => {
    expect(roll({ style: 'side', speed: 16, forward: 14 }, true)).toBe(true);
    expect(roll({ style: 'side', speed: 16, forward: 14 }, false)).toBe(false);
  });
  it('is not taken for bowling when an arm goes sideways, comes slowly, or was only seen by one camera', () => {
    for (const e of [{ speed: 16, forward: 4 }, { speed: 10, forward: 9.8 }, { speed: 20 }, { speed: 20, forward: 13 }]) expect(roll({ style: 'side', ...e }, true), JSON.stringify(e)).toBe(false);
    expect(roll({ style: 'over', speed: 16, forward: 15 }, true)).toBe(false);
  });
});
