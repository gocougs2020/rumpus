import { describe, expect, it } from 'vitest';
import { parseCommand } from '../src/ui/voice-commands';

// The real list pulls in the 3D scenes, so this is just the names.
const GAMES = [
  { id: 'runner', title: 'Dash', tagline: 'Run, jump and duck down an endless path' },
  { id: 'slice', title: 'Fruit Frenzy', tagline: 'Slash flying fruit with your bare hands' },
  { id: 'freeze', title: 'Red Light, Green Light', tagline: 'Run on green. Freeze on red' },
  { id: 'ski', title: 'Powder Run', tagline: 'Lean through the gates and stick the jumps' },
  { id: 'bowling', title: 'Strike Alley', tagline: 'Line up, swing underarm, and knock all ten down' },
  { id: 'bop', title: 'Balloon Bop', tagline: 'Keep the balloons off the floor' },
];
const heard = (s: string) => parseCommand(s, GAMES);

describe('spoken commands', () => {
  it('starts a game by its name, or by what it is', () => {
    expect(heard('Play Dash')).toEqual({ do: 'game', id: 'runner' });
    expect(heard('play fruit frenzy please')).toEqual({ do: 'game', id: 'slice' });
    expect(heard("let's play red light green light")).toEqual({ do: 'game', id: 'freeze' });
    expect(heard('play the skiing game')).toEqual({ do: 'game', id: 'ski' });
    expect(heard('start bowling')).toEqual({ do: 'game', id: 'bowling' });
    expect(heard('play balloons')).toEqual({ do: 'game', id: 'bop' });
  });

  it('does nothing for a game it cannot tell apart or has never heard of', () => {
    expect(heard('play chess')).toBeNull();
    expect(heard('play')).toEqual({ do: 'play' });
  });

  it('understands the short commands however they are put', () => {
    expect(heard('Recenter me.')).toEqual({ do: 'recenter' });
    expect(heard('re-centre me')).toEqual({ do: 'recenter' });
    expect(heard('center me please')).toEqual({ do: 'recenter' });
    expect(heard('pause')).toEqual({ do: 'pause' });
    expect(heard('keep playing')).toEqual({ do: 'resume' });
    expect(heard('play again')).toEqual({ do: 'again' });
    expect(heard('go back')).toEqual({ do: 'back' });
    expect(heard('another game')).toEqual({ do: 'back' });
    expect(heard('two players')).toEqual({ do: 'players', n: 2 });
    expect(heard('kids mode')).toEqual({ do: 'kids', on: true });
    expect(heard('turn kids mode off')).toEqual({ do: 'kids', on: false });
  });

  it('ignores talk in the room, and the game\'s own instructions', () => {
    for (const s of ['jump', 'duck', 'step left', 'that was a good one', 'three', 'freeze', '']) expect(heard(s)).toBeNull();
  });
});
