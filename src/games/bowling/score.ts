export interface Frame { marks: string[]; /** Running total, or null until the bonus balls are in. */ total: number | null }
export interface Card {
  frames: Frame[];
  /** Points so far, counting bonuses as they come. */
  score: number;
  /** The frame (0 to 9) and ball (0 to 2) coming next. */
  frame: number; ball: number;
  /** Pins standing for the next ball. */
  up: number;
  done: boolean;
}

/** Ten-pin scoring from the pins knocked down by each ball in turn. */
export function scoreCard(rolls: readonly number[]): Card {
  const card: Card = { frames: [], score: 0, frame: 9, ball: 0, up: 10, done: false };
  let i = 0, open = false, known = true;
  for (let f = 0; f < 10; f++) {
    const last = f === 9, strike = rolls[i] === 10, spare = !strike && rolls[i] + rolls[i + 1] === 10;
    const counted = rolls.slice(i, i + (strike || spare ? 3 : 2)), balls = last ? (strike || spare ? 3 : 2) : strike ? 1 : 2;
    const own = rolls.slice(i, i + balls), sum = counted.reduce((n, q) => n + q, 0);
    card.score += sum;
    known &&= counted.length === (strike || spare ? 3 : 2);
    const marks: string[] = [];
    let up = 10;
    for (const n of own) {
      up -= n;
      marks.push(n === 10 && up === 0 ? 'X' : up === 0 ? '/' : n ? String(n) : '–');
      if (up === 0) up = 10;
      // A strike is only a strike on a full rack; after a miss the rest is a spare.
      if (marks.length > 1 && marks[marks.length - 1] === 'X' && marks[marks.length - 2] === '–') marks[marks.length - 1] = '/';
    }
    card.frames.push({ marks, total: known ? card.score : null });
    if (!open && own.length < balls) { open = true; card.frame = f; card.ball = own.length; card.up = up; }
    i += balls;
  }
  card.done = !open;
  return card;
}
