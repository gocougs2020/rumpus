/** Something a player can ask for out loud. */
export type Command =
  | { do: 'game'; id: string }
  | { do: 'play' | 'again' | 'recenter' | 'pause' | 'resume' | 'back' }
  | { do: 'players'; n: 1 | 2 }
  | { do: 'kids'; on: boolean };

export interface Named { id: string; title: string; tagline: string }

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
  if (has(/\b(go back|go home|main menu|all games|(an)?other game|different game|choose a game|quit|exit)\b/) || said === 'back' || said === 'home') return { do: 'back' };
  if (has(/\b(one|1|single) player\b/)) return { do: 'players', n: 1 };
  if (has(/\b(two|2|to|too) players?\b/)) return { do: 'players', n: 2 };
  if (has(/\b(kids?|kid s|children s?) mode\b/)) return { do: 'kids', on: !has(/\boff\b/) };
  if (has(/\b(standard|normal|grown ?up) mode\b/)) return { do: 'kids', on: false };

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
    if (title.join(' ') === want.join(' ')) return 100;
    return want.reduce((n, w) => n + (title.some((t) => alike(t, w)) ? 3 : also.some((t) => alike(t, w)) ? 1 : 0), 0);
  });
  const best = Math.max(...scores);
  return best > 0 && scores.filter((s) => s === best).length === 1 ? games[scores.indexOf(best)].id : null;
}

/** "Skiing" for "ski", or "bowl" for "bowling". */
const alike = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a)));
