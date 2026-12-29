import type { TakeInfo } from './recording';

/** A shot a game read, `t` seconds into a take. `values` are what it made of it, such as where it was aimed. */
export interface Shot { t: number; values: Record<string, number> }
export interface Score {
  /** How many shots were asked for, and how many of those were read once and only once. */
  asked: number; read: number;
  /** Asked for and not read, and read more than once. */
  missed: number; twice: number;
  /** Read when nobody was shooting. */
  wrong: number;
}
/** What came of one rep, for one player. */
export interface Outcome { player: number; rep: number; what: string; shot: boolean; got: Shot[]; /** Seconds from the cue to the shot. */ after: number | null }

/** A shot can be read this long after the next rep has begun, in seconds, and still belong to the last one. */
const LATE = 0.5;

/** Puts the shots a game read beside the ones that were asked for. */
export function outcomes(take: Pick<TakeInfo, 'reps' | 'marks' | 'seconds'>, shots: Shot[][]): { reps: Outcome[]; stray: Shot[] } {
  const stray: Shot[] = [], reps = shots.flatMap((mine, player) => {
    const left = [...mine], out = take.reps.map(({ shot, what }, rep): Outcome => {
      const marks = take.marks.filter((m) => m.rep === rep), next = take.marks.find((m) => m.rep > rep);
      const go = (shot && marks.find((m) => m.go)) || marks[0];
      if (!go) return { player, rep, what, shot, got: [], after: null };
      const to = next ? next.t + (shot ? LATE : 0) : take.seconds + LATE, got: Shot[] = [];
      for (let i = 0; i < left.length;) if (left[i].t >= go.t && left[i].t < to) got.push(...left.splice(i, 1)); else i++;
      return { player, rep, what, shot, got, after: got.length ? got[0].t - go.t : null };
    });
    stray.push(...left);
    return out;
  });
  return { reps, stray };
}

export function score(take: Pick<TakeInfo, 'reps' | 'marks' | 'seconds'>, shots: Shot[][]): Score {
  const { reps, stray } = outcomes(take, shots), asked = reps.filter((r) => r.shot), count = (n: (r: Outcome) => boolean) => asked.filter(n).length;
  return { asked: asked.length, read: count((r) => r.got.length === 1), missed: count((r) => !r.got.length), twice: count((r) => r.got.length > 1), wrong: stray.length + reps.filter((r) => !r.shot).reduce((n, r) => n + r.got.length, 0) };
}

/** Several scores as one. */
export const total = (all: Score[]): Score => all.reduce((n, s) => ({ asked: n.asked + s.asked, read: n.read + s.read, missed: n.missed + s.missed, twice: n.twice + s.twice, wrong: n.wrong + s.wrong }), { asked: 0, read: 0, missed: 0, twice: 0, wrong: 0 });

/** A score in a few words, such as “7 of 8 read, 1 false”. */
export const inWords = (s: Score) => [s.asked ? `${s.read} of ${s.asked} read` : '', s.twice ? `${s.twice} counted twice` : '', s.wrong ? `${s.wrong} false` : s.asked ? '' : 'no false shots'].filter(Boolean).join(', ');
