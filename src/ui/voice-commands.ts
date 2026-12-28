import type { Level } from '../settings';

/** Something a player can ask for out loud. */
export type Command =
  | { do: 'game'; id: string }
  | { do: 'play' | 'again' | 'recenter' | 'pause' | 'resume' | 'back' | 'menu' | 'home' | 'done' | 'people' }
  | { do: 'players'; n: number }
  | { do: 'level'; level: Level };

export interface Named { id: string; title: string; tagline: string; called?: string[] }

const tidy = (s: string) => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const SMALL = new Set(['the', 'a', 'an', 'game', 'some', 'please', 'and', 'with', 'your', 'you', 'on', 'of', 'to', 'in', 'it', 'for', 'off', 'then', 'every', 'all']);
const words = (s: string) => tidy(s).split(' ').filter((w) => w && !SMALL.has(w));

/**
 * Works out what was asked for from the words the browser heard. It only matches a short list
 * of phrases, so no language model is needed, and anything else is ignored.
 */
export function parseCommand(heard: string, games: readonly Named[]): Command | null {
  const said = tidy(heard), has = (re: RegExp) => re.test(said);
  if (!said) return null;
  if (has(/\bre ?cent(er|re)|\bcent(er|re) me\b/)) return { do: 'recenter' };
  if (has(/\b(un ?pause|resume|continue|keep (playing|going)|carry on)\b/)) return { do: 'resume' };
  if (has(/\b(pause|hold on|time out)\b/)) return { do: 'pause' };
  if (has(/\b(play (it )?again|start over|restart|one more time|try again)\b/) || said === 'again') return { do: 'again' };
  if (has(/\b(go home|main menu|home (page|screen)|all (the )?games|(an)?other game|different game|choose a game)\b/) || said === 'home') return { do: 'home' };
  if (has(/\bgame menu\b|\bchange (the )?(players|level|mode|difficulty|settings)\b/) || said === 'menu') return { do: 'menu' };
  if (has(/\b(go back|quit|exit)\b/) || said === 'back') return { do: 'back' };
  if (has(/\b(one|1|single) player\b/)) return { do: 'players', n: 1 };
  if (has(/\b(two|2|to|too) players?\b/)) return { do: 'players', n: 2 };
  const many = /\b([3-8]|three|four|five|six|seven|eight) (?:plus |or more )?players?\b/.exec(said)?.[1];
  if (many) return { do: 'players', n: Number(NUMBERS[many] ?? many) };
  const level = /\b(kids?|kid s|childrens?|children s|pro|pros|professional|expert|standard|normal|regular|grown ?up) (?:mode|version|level)\b/.exec(said)?.[1];
  // Switching any of them off leaves the ordinary game.
  if (level) return { do: 'level', level: has(/\b(off|stop|no more)\b/) || /^(st|n|r|g)/.test(level) ? 'standard' : /^(kid|chi)/.test(level) ? 'kids' : 'pro' };
  if (has(/\bmotion (id|i d|idea)s?\b/)) return { do: 'people' };
  if (has(/^(im |i m )?(all )?(done|finished)$|^(ok|okay|close|close (it|this|that))$/)) return { do: 'done' };

  const asked = /\b(?:play|start|open|launch)\b(.*)$/.exec(said);
  if (!asked) return said === 'go' || said === 'lets go' ? { do: 'play' } : null;
  const want = words(asked[1]);
  if (!want.length) return { do: 'play' };
  const id = pick(want, games);
  return id ? { do: 'game', id } : null;
}

/** The game whose name fits best, if one clearly does. */
function pick(want: string[], games: readonly Named[]) {
  const scores = games.map((g) => {
    const title = words(g.title), also = [...words(g.id), ...words(g.tagline)];
    if ([title, ...(g.called ?? []).map(words)].some((w) => w.join(' ') === want.join(' '))) return 100;
    return want.reduce((n, w) => n + (title.some((t) => alike(t, w)) ? 3 : also.some((t) => alike(t, w)) ? 1 : 0), 0);
  });
  const best = Math.max(...scores);
  return best > 0 && scores.filter((s) => s === best).length === 1 ? games[scores.indexOf(best)].id : null;
}

/** "Skiing" for "ski", or "bowl" for "bowling". */
const alike = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a)));

const NUMBERS: Record<string, string> = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8' };
/** How a button's name and what was heard are compared: no punctuation, "two" the same as "2", and "+" the same as "plus". */
export const plain = (s: string) => tidy(s.replace(/\+/g, ' plus ').replace(/^\s*[-−–]\s*$/, 'minus')).replace(/\bi d\b/g, 'id').split(' ').map((w) => NUMBERS[w] ?? w).join(' ');

/**
 * Which of the names on the screen was said, as their places in the list.
 * The whole name is best: "settings", or "open the motion lab". Failing that, part of a name
 * will do, so "second camera" finds "Add a second camera".
 * @param whole only accept a name said in full and by itself.
 */
export function matches(heard: string, labels: readonly string[], whole = false): number[] {
  const said = plain(heard), names = labels.map(plain);
  if (!said) return [];
  const same = names.flatMap((n, i) => (n === said ? [i] : []));
  if (same.length || whole) return same;
  const inside = (text: string, part: string) => !!part && ` ${text} `.includes(` ${part} `);
  // The longest name that was said, so "play again" is not taken for "play".
  const length = Math.max(0, ...names.map((n) => (inside(said, n) ? n.length : 0)));
  const said1 = names.flatMap((n, i) => (length && n.length === length && inside(said, n) ? [i] : []));
  if (said1.length) return said1;
  // A word or two of a longer name. One short word is too easily said by accident.
  if (said.length < 4 || words(said).length === 0) return [];
  return names.flatMap((n, i) => (inside(n, said) ? [i] : []));
}

/** The one name that was said, as its place in the list, or -1 if it was none of them or could be several. */
export function pickLabel(heard: string, labels: readonly string[], whole = false): number {
  const found = matches(heard, labels, whole);
  return new Set(found.map((i) => plain(labels[i]))).size === 1 ? found[0] : -1;
}
