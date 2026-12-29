import { describe, expect, it } from 'vitest';
import { drills, lasts, READERS, readersOf, Script, type Drill } from '../src/dev/drills';
import { packTake, packTrack, readFile, toFile, unpackTake, unpackTrack, type Take } from '../src/dev/recording';
import { judge, replay } from '../src/dev/replay';
import { report } from '../src/dev/report';
import { inWords, outcomes, score } from '../src/dev/score';
import { resized, shapesFor } from '../src/dev/sizes';
import { batting, bowling, golfing, recorded, shooting, throwingAt } from './training';

const drill = (id: string, reps = 99): Drill => { const d = drills('right').find((q) => q.id === id)!; return { ...d, reps: d.reps.slice(0, reps) }; };
const one = (asked: number, more = {}) => ({ asked, read: asked, missed: 0, twice: 0, wrong: 0, ...more });

describe('the drills', () => {
  it('each have a name of their own, and say when to go for every shot', () => {
    for (const hand of ['left', 'right'] as const) {
      const all = drills(hand); expect(new Set(all.map((d) => d.id)).size).toBe(all.length);
      for (const d of all) for (const r of d.reps) { expect(r.cues.filter((c) => c.go), d.id).toHaveLength(r.shot ? 1 : 0); expect(r.cues.length).toBeGreaterThan(1); }
      for (const game of ['archery', 'golf', 'bowling']) { const mine = all.filter((d) => d.game === game); expect(mine.some((d) => d.reps.every((r) => !r.shot))).toBe(true); expect(mine.some((d) => d.people === 2)).toBe(true); }
      for (const game of READERS) expect(all.some((d) => d.game === game && d.reps.every((r) => !r.shot)), game).toBe(true);
      expect(all.every((d) => lasts(d) < 90)).toBe(true);
    }
    expect(drills('left')[0].how.join()).toContain('right shoulder');
  });
  it('give every cue once, for as long as it says, however slowly the page draws', () => {
    for (const dt of [1 / 60, 0.05]) {
      const d = drill('bow-turned', 3), s = new Script(d); let t = 0, cues = 1;
      while (!s.done) { t += dt; if (s.step(dt) && !s.done) cues++; }
      expect(cues).toBe(15); expect(t).toBeCloseTo(lasts(d), 0); expect(s.cue).toBeNull(); expect(s.step(1)).toBe(false);
    }
  });
});

describe('a training file', () => {
  it('gives back what the cameras saw, and when', async () => {
    const take = recorded(drill('bow-turned', 2), shooting(), { second: true }), file = readFile(JSON.stringify(toFile([await packTake(take, judge(take))]))), back = await unpackTake(file.takes[0]);
    for (const cam of ['main', 'side'] as const) {
      expect(back[cam]).toHaveLength(take[cam].length);
      back[cam].forEach((r, i) => { const was = take[cam][i]; expect(r.at).toBeCloseTo(was.at, 4); expect(r.t).toBeCloseTo(was.t, 4); expect(r.aspect).toBe(was.aspect); expect(r.points.every((v, j) => Math.abs(v - was.points[j]) < 1e-4)).toBe(true); });
    }
    expect(back.marks).toEqual(take.marks); expect(back.reps).toEqual(take.reps); expect(replay(back, 'archery', false).map((s) => s.length)).toEqual([2]);
  });
  it('is small', async () => { const take = recorded(drill('bow-turned', 2), shooting()), { data } = await packTrack(take.main); expect(data.length / take.seconds).toBeLessThan(9000); });
  it('copes with people coming and going, points far outside the picture, and a phone being turned', async () => {
    const p = (n: number, v: number) => new Float32Array(n * 132).fill(v), all = [{ at: 0.02, t: -0.01, aspect: 0.5625, points: p(1, 3.2) }, { at: 0.05, t: 0.02, aspect: 0.5625, points: p(0, 0) }, { at: 0.08, t: 0.05, aspect: 1.7778, points: p(2, -3.2) }, { at: 0.1, t: 0.08, aspect: 1.7778, points: p(1, 9) }];
    const back = await unpackTrack(await packTrack(all)); expect(back.map((r) => r.points.length / 132)).toEqual([1, 0, 2, 1]); expect(back.map((r) => r.aspect)).toEqual(all.map((r) => r.aspect));
    expect(back[0].points[5]).toBeCloseTo(3.2, 3); expect(back[2].points[200]).toBeCloseTo(-3.2, 3); expect(back[3].points[0]).toBeCloseTo(3.2767, 3); expect(await unpackTrack(await packTrack([]))).toEqual([]);
  });
  it('says so when it is something else', () => { for (const text of ['', '{}', 'null', '[]', '{"format":"other","takes":[]}']) expect(() => readFile(text)).toThrow('isn’t a training file'); expect(() => readFile(JSON.stringify({ ...toFile([]), version: 9 }))).toThrow('version 9'); });
});

describe('playing a recording back', () => {
  it('reads the shots of a bow with one camera and with two', () => {
    const take = recorded(drill('bow-turned', 4), shooting(), { second: true }); expect(judge(take)).toEqual([{ game: 'archery', one: one(4), two: one(4), sizes: [{ name: 'a 3 ft child', score: one(4) }, { name: 'a 6 ft 2 adult', score: one(4) }] }]);
  });
  it('comes out the same every time', () => { const take = recorded(drill('bow-facing', 2), shooting(0), { second: true }); expect(replay(take, 'archery', true)).toEqual(replay(take, 'archery', true)); });
  it('follows two people at once', () => { const take = recorded(drill('bow-pair', 3), shooting(0)); expect(replay(take, 'archery', false).map((s) => s.length)).toEqual([3, 3]); expect(judge(take)[0].one).toEqual(one(6)); });
  it('tells a full golf swing from a half one, and gives a putter its shorter swing', () => {
    const power = (id: string, top: number) => { const take = recorded(drill(id, 3), golfing(top)); return outcomes(take, replay(take, 'golf', false)).reps.map((r) => r.got[0]?.values.power ?? 0); }, full = power('golf-full', 1.75), half = power('golf-half', 0.9), putt = power('golf-putt', 0.5);
    expect(Math.min(...full)).toBeGreaterThan(0.8); expect(Math.max(...half)).toBeLessThan(0.65); expect(Math.min(...half)).toBeGreaterThan(0.3); expect(Math.min(...putt)).toBeGreaterThan(0.4);
  });
  it('reads a bowl, and how fast it was', () => { const take = recorded(drill('bowl-straight', 4), bowling), [shots] = replay(take, 'bowling', false); expect(score(take, [shots])).toEqual(one(4)); for (const s of shots) expect(s.values.speed).toBeGreaterThan(2); });
  it('finds no shots in someone standing about, for any game', () => { const take = recorded(drill('everyday', 4), () => ({})); expect(judge(take).map((r) => [r.game, r.one.wrong])).toEqual(readersOf('all').map((game) => [game, 0])); });
  it('reads passes and pitches with one camera or two, and not the ones that were never thrown', () => {
    for (const [game, go, stop] of [['pass', 'pass-straight', 'pass-fake'], ['pitch', 'pitch-straight', 'pitch-cancel']] as const) for (const two of [false, true]) {
      const yes = recorded(drill(go, 4), throwingAt(), { second: two }), no = recorded(drill(stop, 3), throwingAt(), { second: two });
      expect(score(yes, replay(yes, game, two)), `${go} ${two}`).toEqual(one(4)); expect(score(no, replay(no, game, two)).wrong, `${stop} ${two}`).toBe(0);
    }
  });
  it('leaves out a swing made just before the word to go', () => {
    const take = recorded(drill('bat-level', 3), batting()), shots = replay(take, 'bat', false)[0]; expect(shots).toHaveLength(3);
    // The word comes this much too late, while the swing is still being weighed up.
    const late = { ...take, marks: take.marks.map((m) => (m.go ? { ...m, t: shots[m.rep].t - 0.01 } : m)) };
    expect(replay(late, 'bat', false)[0]).toHaveLength(0);
  });
  it('reads a bat, and how high it was swung', () => {
    for (const two of [false, true]) {
      const swung = (high: number) => { const take = recorded(drill('bat-level', 4), batting(high), { second: two }), shots = replay(take, 'bat', two); expect(score(take, shots)).toEqual(one(4)); for (const s of shots[0]) expect(s.values.hands).toBe(2); return shots[0].reduce((n, s) => n + s.values.height, 0) / 4; };
      expect(swung(-0.1) - swung(-0.8)).toBeGreaterThan(0.4);
    }
    const still = recorded(drill('bat-cancel', 3), batting()); expect(score(still, replay(still, 'bat', false)).wrong).toBe(0);
  });
  it('goes by one camera when nobody knows where the second one was', () => { const take = recorded(drill('bow-turned', 1), shooting(), { second: true }); take.told.side = 0; expect(judge(take)[0].two).toBeNull(); });
});

describe('other sizes of body', () => {
  const as = (id: string, take: Take) => resized(take, shapesFor(take).find((s) => s.id === id)!), at = (t: Take, r: number, i: number) => ({ x: t.main[r].points[i * 4] * t.main[r].aspect, y: t.main[r].points[i * 4 + 1] }), gap = (t: Take, a: number, b: number) => { const n = t.main.slice(0, 40).map((_, r) => Math.hypot(at(t, r, a).x - at(t, r, b).x, at(t, r, a).y - at(t, r, b).y)); return n.reduce((x, y) => x + y) / n.length; };
  const take = recorded(drill('bow-turned', 3), shooting(), { noise: 0.004 });
  it('have the build that was asked for, on both sides of the body', () => {
    const kid = as('child', take), tall = as('tall', take);
    for (const [sh, el, hip, knee] of [[11, 13, 23, 25], [12, 14, 24, 26]]) {
      const trunk = gap(kid, sh, hip) / gap(take, sh, hip); expect(trunk).toBeCloseTo(0.55, 1); expect(gap(kid, sh, el) / gap(take, sh, el) / trunk).toBeCloseTo(0.86, 1); expect(gap(kid, hip, knee) / gap(take, hip, knee) / trunk).toBeCloseTo(0.78, 1);
      expect(gap(tall, sh, el) / gap(take, sh, el)).toBeCloseTo(1.12, 2);
    }
  });
  it('leave the recording as it was, and come out the same every time', () => { const was = take.main.map((r) => [...r.points]); expect(as('child', take)).toEqual(as('child', take)); expect(take.main.map((r) => [...r.points])).toEqual(was); });
  it('shake as much in the picture as the one recorded, or a small body would look steadier than it is', () => {
    const shake = (t: Take) => { const n = t.main.slice(1, 60).map((_, r) => Math.abs(at(t, r + 1, 11).y - (at(t, r, 11).y + at(t, r + 2, 11).y) / 2)); return n.reduce((x, y) => x + y) / n.length; };
    expect(shake(as('child', take)) / shake(take)).toBeGreaterThan(0.75); expect(shake(as('child', take)) / shake(take)).toBeLessThan(1.35);
  });
  it('are only for adults, as a child is the real thing', () => {
    expect(shapesFor({ size: 'small' })).toEqual([]); expect(shapesFor({ size: 'child' })).toEqual([]); expect(shapesFor({ size: 'tall' }).map((s) => s.id)).toEqual(['child']); expect(shapesFor({}).map((s) => s.id)).toEqual(['child', 'tall']);
    expect(judge({ ...take, size: 'small' })[0].sizes).toBeUndefined();
  });
  it('give a child fewer drills of their own, with longer for each', () => {
    const kid = drills('right', 'small'), usual = drills('right'); expect(kid.map((d) => d.id)).toEqual(['bow-facing', 'bow-own-time', 'golf-full', 'bowl-straight', 'pass-straight', 'kick-straight', 'pitch-straight', 'bat-level', 'everyday']);
    for (const d of kid) { const full = usual.find((q) => q.id === d.id)!; expect(d.reps.length).toBeLessThan(full.reps.length); expect(lasts(d) / d.reps.length).toBeGreaterThan(lasts(full) / full.reps.length); expect(d.people).toBe(1); }
    expect(kid.reduce((n, d) => n + lasts(d) + 15, 0)).toBeLessThan(480);
  });
});

describe('scoring a take', () => {
  const take = { seconds: 12, reps: [{ shot: true, what: 'A' }, { shot: true, what: 'B' }, { shot: false, what: 'C' }], marks: [{ t: 1, rep: 0, say: 'Ready' }, { t: 2, rep: 0, say: 'Go', go: true }, { t: 4, rep: 1, say: 'Ready' }, { t: 5, rep: 1, say: 'Go', go: true }, { t: 8, rep: 2, say: 'Scratch' }] }, at = (...t: number[]) => [t.map((q) => ({ t: q, values: {} }))];
  it('counts shots that were asked for once, and all the others against it', () => {
    expect(score(take, at(2.5, 6))).toEqual(one(2)); expect(score(take, at(4.2, 8.3))).toEqual(one(2));
    expect(score(take, at(1.5, 2.5))).toEqual({ asked: 2, read: 1, missed: 1, twice: 0, wrong: 1 });
    expect(score(take, at(2.5, 3, 6, 9))).toEqual({ asked: 2, read: 1, missed: 0, twice: 1, wrong: 1 }); expect(outcomes(take, at(2.5)).reps[0].after).toBeCloseTo(0.5);
  });
  it('says it in a few words', () => { expect(inWords(score(take, at(2.5, 9)))).toBe('1 of 2 read, 1 false'); expect(inWords({ asked: 0, read: 0, missed: 0, twice: 0, wrong: 0 })).toBe('no false shots'); });
});

it('reports on whole files, with what went wrong in each', async () => {
  const good = recorded(drill('bow-turned', 2), shooting(), { second: true }), lazy = recorded(drill('bow-facing', 2), () => ({}));
  const text = await report([{ name: 'a.json', text: JSON.stringify(toFile([await packTake(good, []), await packTake(lazy, [])])) }]);
  expect(text).toContain('archery, two cameras: 2 of 2 read'); expect(text).toContain('#1 Shot: missed; #2 Shot: missed'); expect(text).toContain('archery, one camera, 5 to 6 ft (150–180 cm): 2 of 4 read');
  // What was made up is kept apart from what was recorded.
  expect(text.split('As recorded')[1].split('Resized')[0]).not.toContain('child'); expect(text.split('Resized')[1]).toContain('resized to a 3 ft child: 2 of 4 read');
});
