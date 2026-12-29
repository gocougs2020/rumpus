import type { Side } from '../motion/types';
import type { MoveIcon } from '../ui/icons';
import { isKid, type Size } from './sizes';

/** What learns from recordings: a whole game, or one part of a game that reads its own kind of move. */
export type Reader = 'archery' | 'golf' | 'bowling' | 'pass' | 'kick' | 'pitch' | 'bat';
export const READERS: readonly Reader[] = ['archery', 'golf', 'bowling', 'pass', 'kick', 'pitch', 'bat'];
/** Who reads a take: the one it was recorded for, or all of them for moves that none should count. A bat only counts for a moment, as the ball gets there, and any swing will do then, so it has nothing to say about the rest of the time. */
export const readersOf = (game: Reader | 'all'): readonly Reader[] => (game === 'all' ? READERS.filter((r) => r !== 'bat') : [game]);
/** Something to say and show, and for how many seconds. The first one marked `go` is when a shot can start to be expected. */
export interface Cue { say: string; seconds: number; go?: boolean }
/** What was asked for, to compare with what the game reads. */
export interface Want {
  /** Where on the screen to aim, from its middle: x right and y up, as a share of its width and height. */
  aim?: { x: number; y: number };
  /** The length of a golf backswing, where 1 is a full one. */
  power?: number;
  /** How hard to bowl or pitch. */
  pace?: 'slow' | 'fast';
  /** Which way to send a ball, or to step. */
  way?: -1 | 0 | 1;
}
/** One go at it. `shot` is whether the game should count it, and `what` is a name for it in reports. */
export interface Rep { cues: Cue[]; shot: boolean; what: string; want?: Want }
export interface Drill {
  id: string;
  /** 'all' is for moves that no game should take for a shot. */
  game: Reader | 'all';
  title: string; icon: MoveIcon;
  how: string[];
  people: 1 | 2;
  /** They are holding a putter, which makes more of a small swing. */
  putter?: boolean;
  reps: Rep[];
}

const cue = (say: string, seconds: number, go = false): Cue => (go ? { say, seconds, go } : { say, seconds });
const many = (n: number, rep: (i: number) => Rep) => Array.from({ length: n }, (_, i) => rep(i));
const other = (s: Side): Side => (s === 'left' ? 'right' : 'left');

/** What to record, for someone of this size who throws with this hand. */
export const drills = (hand: Side, size: Size = 'adult'): Drill[] => (isKid(size) ? forKids(all(hand)) : all(hand));

/** The drills a small child can do, and how many times before they have had enough. */
const KIDS: Record<string, number> = { 'bow-facing': 5, 'bow-own-time': 5, 'golf-full': 5, 'bowl-straight': 6, 'pass-straight': 4, 'kick-straight': 4, 'pitch-straight': 4, 'bat-level': 4, everyday: 8 };
/** Children need longer to take in what was said. */
const LONGER = 1.35;
const forKids = (list: Drill[]) => list.filter((d) => KIDS[d.id]).map((d): Drill => ({ ...d, how: ['Show them the move first, then step out of the picture.', ...d.how], reps: d.reps.slice(0, KIDS[d.id]).map((r) => ({ ...r, cues: r.cues.map((c) => ({ ...c, seconds: c.seconds * LONGER })) })) }));

function all(hand: Side): Drill[] {
  const front = other(hand);
  const arrow = (want?: Want, what = 'Shot'): Rep => ({ shot: true, what, want, cues: [cue('Hands together', 1.7), cue('Pull back', 1.4, true), cue('Hold', 2.2), cue('Let go', 0.9), cue('Relax', 1.4)] });
  const swing = (say: string, what: string, power: number): Rep => ({ shot: true, what, want: { power }, cues: [cue('Hands low, together', 1.9), cue(say, 2.8, true), cue('Relax', 1.4)] });
  const roll = (say: string, what: string, want?: Want): Rep => ({ shot: true, what, want, cues: [cue('Arm by your side', 1.3), cue(say, 2.4, true), cue('Relax', 1.2)] });
  const act = (ready: string, say: string, what: string, want?: Want): Rep => ({ shot: true, what, want, cues: [cue(ready, 1.7), cue(say, 2.2, true), cue('Relax', 1.4)] });
  const not = (ready: string, say: string, what: string): Rep => ({ shot: false, what, cues: [cue(ready, 1.7), cue(say, 2.2), cue('Relax', 1.4)] });
  const spots = [[0, 0.08, 'Middle'], [-0.28, 0.08, 'Left'], [0.28, 0.08, 'Right'], [0, 0.3, 'High'], [0, -0.1, 'Low']] as const;
  const ways = [['Bowl straight', 'Straight', 0], ['Bowl to the left', 'Left', -1], ['Bowl to the right', 'Right', 1]] as const;
  const thirds = [['Pass straight', 'Straight', 0], ['Pass to the left', 'Left', -1], ['Pass to the right', 'Right', 1]] as const;
  const turned = `Stand half-turned, ${front} shoulder to the screen.`, pair = 'Stand side by side, both facing the screen.';
  return [
    { id: 'bow-turned', game: 'archery', title: 'Shots, half-turned', icon: 'bow', people: 1, how: [turned, `Hold the bow out in your ${front} hand. Pull the string with your ${hand}.`, 'Open your pulling hand on “Let go”.'], reps: many(10, () => arrow()) },
    { id: 'bow-facing', game: 'archery', title: 'Shots, facing the screen', icon: 'bow', people: 1, how: ['Face the screen.', `Hold the bow out in your ${front} hand. Pull back past your ear with your ${hand}, then let go.`], reps: many(8, () => arrow()) },
    { id: 'bow-aim', game: 'archery', title: 'Aim at the dot', icon: 'bow', people: 1, how: [turned, 'Point your front hand at the dot, and keep it there until you let go.'], reps: many(10, (i) => { const [x, y, what] = spots[i % 5]; return arrow({ aim: { x, y } }, what); }) },
    { id: 'bow-own-time', game: 'archery', title: 'Shots in your own time', icon: 'bow', people: 1, how: [turned, 'On “Shoot”, pull, aim and let go however feels natural.'], reps: many(8, () => ({ shot: true, what: 'Own time', cues: [cue('Hands together', 1.4), cue('Shoot', 3.8, true), cue('Relax', 1.3)] })) },
    { id: 'bow-cancel', game: 'archery', title: 'Change your mind', icon: 'bow', people: 1, how: [turned, 'Pull half-way, then ease the string forward again. Don’t let go.', 'The game should not count these.'], reps: many(6, () => ({ shot: false, what: 'Changed mind', cues: [cue('Hands together', 1.6), cue('Pull half-way', 1.3), cue('Ease it forward', 1.5), cue('Relax', 1.3)] })) },
    { id: 'bow-pair', game: 'archery', title: 'Two players', icon: 'bow', people: 2, how: [pair, 'Both shoot at the same time.'], reps: many(8, () => arrow()) },

    { id: 'golf-full', game: 'golf', title: 'Full swings', icon: 'putt', people: 1, how: [turned, 'Hands low over the ball, then a full swing back and through.'], reps: many(8, () => swing('Full swing', 'Full', 1)) },
    { id: 'golf-half', game: 'golf', title: 'Half swings', icon: 'putt', people: 1, how: [turned, 'Swing back until your hands are level with your waist, then through.'], reps: many(8, () => swing('Half swing', 'Half', 0.5)) },
    { id: 'golf-putt', game: 'golf', title: 'Putts', icon: 'putt', people: 1, putter: true, how: [turned, 'Small, smooth swings. Your hands hardly leave your middle.'], reps: many(8, () => swing('Putt', 'Putt', 0.5)) },
    { id: 'golf-facing', game: 'golf', title: 'Full swings, facing the screen', icon: 'putt', people: 1, how: ['Face the screen.', 'The same full swing as before.'], reps: many(6, () => swing('Full swing', 'Full, facing', 1)) },
    { id: 'golf-cancel', game: 'golf', title: 'Change your mind', icon: 'putt', people: 1, how: [turned, 'Swing back, then slowly bring your hands down again.', 'The game should not count these.'], reps: many(6, () => ({ shot: false, what: 'Changed mind', cues: [cue('Hands low, together', 1.8), cue('Swing back', 1.4), cue('Slowly back down', 2.4), cue('Relax', 1.2)] })) },
    { id: 'golf-pair', game: 'golf', title: 'Two players', icon: 'putt', people: 2, how: ['Stand side by side, an arm’s length further apart than usual.', 'Both swing at the same time.'], reps: many(6, () => swing('Full swing', 'Full', 1)) },

    { id: 'bowl-straight', game: 'bowling', title: 'Straight balls', icon: 'bowl', people: 1, how: ['Face the screen.', `Swing your ${hand} arm back, then forward underarm.`], reps: many(10, () => roll('Bowl', 'Straight', { way: 0 })) },
    { id: 'bowl-pace', game: 'bowling', title: 'Slow and fast', icon: 'bowl', people: 1, how: ['Face the screen.', 'It will ask for a slow ball, then a fast one.'], reps: many(8, (i) => (i % 2 ? roll('Bowl fast', 'Fast', { pace: 'fast' }) : roll('Bowl slowly', 'Slow', { pace: 'slow' }))) },
    { id: 'bowl-aim', game: 'bowling', title: 'Left and right', icon: 'bowl', people: 1, how: ['Face the screen, and keep your feet still.', 'Send your arm the way it asks.'], reps: many(9, (i) => { const [say, what, way] = ways[i % 3]; return roll(say, what, { way }); }) },
    { id: 'bowl-step', game: 'bowling', title: 'Step, then bowl', icon: 'side', people: 1, how: ['Face the screen.', 'Take a step to the side, stop, then bowl straight.'], reps: many(6, (i) => { const left = i % 2 === 0; return { shot: true, what: left ? 'Step left' : 'Step right', want: { way: 0 }, cues: [cue(left ? 'Step left' : 'Step right', 1.7), cue('Bowl', 2.4, true), cue('Back to the middle', 1.8)] }; }) },
    { id: 'bowl-cancel', game: 'bowling', title: 'Change your mind', icon: 'bowl', people: 1, how: ['Face the screen.', 'Swing your arm back, then let it hang. Don’t bowl.', 'The game should not count these.'], reps: many(6, () => ({ shot: false, what: 'Changed mind', cues: [cue('Swing back', 1.2), cue('Let it hang', 1.8), cue('Relax', 1.1)] })) },
    { id: 'bowl-pair', game: 'bowling', title: 'Two players', icon: 'bowl', people: 2, how: ['Stand side by side, an arm’s length further apart than usual.', 'Both bowl at the same time.'], reps: many(6, () => roll('Bowl', 'Straight', { way: 0 })) },

    { id: 'pass-straight', game: 'pass', title: 'Straight passes', icon: 'throw', people: 1, how: [turned, `Hold the ball up by your ${hand} ear, then throw it at the screen.`], reps: many(10, () => act('Ball up', 'Pass', 'Straight', { way: 0 })) },
    { id: 'pass-aim', game: 'pass', title: 'Left and right', icon: 'throw', people: 1, how: [turned, 'Send your arm the way it asks.'], reps: many(9, (i) => { const [say, what, way] = thirds[i % 3]; return act('Ball up', say, what, { way }); }) },
    { id: 'pass-fake', game: 'pass', title: 'Pump fakes', icon: 'throw', people: 1, how: [turned, 'Start to throw, then stop your arm and bring it back.', 'The game should not count these.'], reps: many(6, () => not('Ball up', 'Pretend to pass', 'Fake')) },

    { id: 'kick-straight', game: 'kick', title: 'Kicks', icon: 'bowl', people: 1, how: ['Face the screen, far enough back for it to see your feet.', 'Kick a ball that isn’t there, at the screen.'], reps: many(8, () => act('Feet still', 'Kick', 'Kick', { way: 0 })) },
    { id: 'kick-cancel', game: 'kick', title: 'Not a kick', icon: 'side', people: 1, how: ['Face the screen, far enough back for it to see your feet.', 'Do what it says without kicking.', 'The game should not count these.'], reps: many(6, (i) => not('Feet still', ['Take a step forward', 'Swing your arms', 'Shift from foot to foot'][i % 3], 'Not a kick')) },

    { id: 'pitch-straight', game: 'pitch', title: 'Pitches', icon: 'throw', people: 1, how: [turned, `Wind up, then throw over the top with your ${hand} arm.`], reps: many(10, () => act('Hands together', 'Pitch', 'Pitch', { way: 0 })) },
    { id: 'pitch-pace', game: 'pitch', title: 'Soft and hard', icon: 'throw', people: 1, how: [turned, 'It will ask for a soft pitch, then a hard one.'], reps: many(8, (i) => (i % 2 ? act('Hands together', 'Pitch hard', 'Hard', { pace: 'fast' }) : act('Hands together', 'Pitch softly', 'Soft', { pace: 'slow' }))) },
    { id: 'pitch-cancel', game: 'pitch', title: 'Change your mind', icon: 'throw', people: 1, how: [turned, 'Wind up, then slowly let your arm down. Don’t throw.', 'The game should not count these.'], reps: many(6, () => not('Hands together', 'Wind up, then stop', 'Changed mind')) },

    { id: 'bat-level', game: 'bat', title: 'Level swings', icon: 'bat', people: 1, how: [turned, 'Hold a bat that isn’t there in both hands, up by your back shoulder.', 'Swing it level, all the way round.'], reps: many(10, () => act('Bat up', 'Swing', 'Level')) },
    { id: 'bat-height', game: 'bat', title: 'High and low', icon: 'bat', people: 1, how: [turned, 'Hit a high ball by your chest, then a low one by your knees.'], reps: many(8, (i) => (i % 2 ? act('Bat up', 'Swing low', 'Low') : act('Bat up', 'Swing high', 'High'))) },
    { id: 'bat-cancel', game: 'bat', title: 'Let it go by', icon: 'bat', people: 1, how: [turned, 'Rock the bat back as if to swing, then keep it on your shoulder.', 'The game should not count these.'], reps: many(6, () => not('Bat up', 'Get set, but don’t swing', 'Let it go')) },

    { id: 'everyday', game: 'all', title: 'Everyday moves', icon: 'still', people: 1, how: ['Face the screen, and do what it says in your own way.', 'No game should count any of these.'],
      reps: ['Scratch your nose', 'Clap twice', 'Fold your arms', 'Hands on your hips', 'Wave at the screen', 'Stretch both arms up', 'Pull your sleeves up', 'Step left, then right', 'Rub your hands together', 'Turn round and back', 'Touch your knees', 'Let your arms swing'].map((say) => ({ shot: false, what: say, cues: [cue(say, 3.2), cue('Relax', 1.2)] })) },
  ];
}

/** How long a drill lasts, in seconds, once they are standing still. */
export const lasts = (d: Pick<Drill, 'reps'>) => d.reps.reduce((n, r) => n + r.cues.reduce((m, c) => m + c.seconds, 0), 0);

/** Goes through a drill's cues, one after another. */
export class Script {
  rep = 0;
  private at = 0;
  private spent = 0;
  constructor(readonly drill: Drill) {}
  get done() { return this.rep >= this.drill.reps.length; }
  get now(): Rep | null { return this.drill.reps[this.rep] ?? null; }
  get cue(): Cue | null { return this.now?.cues[this.at] ?? null; }
  /** How far through this cue it is, from 0 to 1. */
  get progress() { return this.cue ? Math.min(1, this.spent / this.cue.seconds) : 1; }
  /** @returns true when it has moved on to another cue, or to the end. */
  step(dt: number): boolean {
    const { cue: c } = this;
    if (!c || (this.spent += dt) < c.seconds) return false;
    this.spent -= c.seconds;
    if (++this.at >= this.now!.cues.length) { this.at = 0; this.rep++; }
    return true;
  }
}
