import { describe, expect, it } from 'vitest';
import { matches, parseCommand, pickLabel } from '../src/ui/voice-commands';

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
    expect(heard('home')).toEqual({ do: 'home' });
    expect(heard('go home')).toEqual({ do: 'home' });
    expect(heard('back to the main menu')).toEqual({ do: 'home' });
    for (const said of ['another game', 'all games', 'choose a different game']) expect(heard(said), said).toEqual({ do: 'home' });
    for (const said of ['game menu', 'menu', 'change players', 'change the difficulty']) expect(heard(said), said).toEqual({ do: 'menu' });
    for (const [said, n] of [['five players', 5], ['3 players', 3], ['three plus players', 3], ['3+ players', 3]] as const) expect(heard(said), said).toEqual({ do: 'players', n });
    expect(heard('two players')).toEqual({ do: 'players', n: 2 });
    expect(heard('motion ID')).toEqual({ do: 'people' });
    expect(heard('open motion I.D.')).toEqual({ do: 'people' });
    for (const s of ['done', 'okay', 'close', "I'm done"]) expect(heard(s)).toEqual({ do: 'done' });
  });

  it('changes the level, and switching one off leaves the ordinary game', () => {
    for (const s of ['kids mode', 'the kids version', "children's mode"]) expect(heard(s)).toEqual({ do: 'level', level: 'kids' });
    for (const s of ['pro mode', 'play the pro version', 'professional level', 'expert mode']) expect(heard(s)).toEqual({ do: 'level', level: 'pro' });
    for (const s of ['standard mode', 'normal mode', 'turn kids mode off', 'pro mode off']) expect(heard(s)).toEqual({ do: 'level', level: 'standard' });
    expect(heard('no problem')).toBeNull();
  });

  it('ignores talk in the room, and the game\'s own instructions', () => {
    for (const s of ['jump', 'duck', 'step left', 'that was a good one', 'three', 'freeze', '']) expect(heard(s)).toBeNull();
  });
});

describe('saying what is written on a button', () => {
  const HOME = ['Dash', 'Fruit Frenzy', 'Red Light, Green Light', 'Kids', 'Standard', 'Pro', '1 player', '2 players', '3+ players', 'Motion lab', 'Settings', 'Re-centre', 'Add camera', 'Camera off'];
  const said = (s: string, whole = false) => HOME[pickLabel(s, HOME, whole)];

  it('presses the button with that name', () => {
    expect(said('Motion Lab')).toBe('Motion lab');
    expect(said('settings')).toBe('Settings');
    expect(said('Dash.')).toBe('Dash');
    expect(said('red light green light')).toBe('Red Light, Green Light');
    expect(said('two players')).toBe('2 players');
    expect(said('recentre')).toBeUndefined();
    expect(said('re-centre')).toBe('Re-centre');
  });

  it('finds the name inside a sentence, and the longest one that fits', () => {
    expect(said('open the motion lab please')).toBe('Motion lab');
    expect(said('go to settings')).toBe('Settings');
    expect(pickLabel('play again', ['Play', 'Play again'])).toBe(1);
  });

  it('hears plus and minus, spoken or as a symbol', () => {
    const names = ['minus', 'plus', 'Done'];
    for (const s of ['plus', '+', 'plus.']) expect(names[pickLabel(s, names)], s).toBe('plus');
    for (const s of ['minus', '-', '−']) expect(names[pickLabel(s, names)], s).toBe('minus');
    expect(said('three plus players')).toBe('3+ players');
  });

  it('takes part of a name when it can only be one button', () => {
    const names = ['Settings', 'Add a second camera', 'Turn camera off']; expect(names[pickLabel('second camera', names)]).toBe('Add a second camera');
    expect(said('camera')).toBeUndefined();
    expect(said('fruit')).toBe('Fruit Frenzy');
    expect(said('frenzy')).toBe('Fruit Frenzy');
  });

  it('wants the whole name when asked to be strict', () => {
    expect(said('settings', true)).toBe('Settings');
    expect(said('go to settings', true)).toBeUndefined();
  });

  it('knows when the same name is on more than one button', () => {
    const people = ['scan Sam', 'Scan again', 'scan Alex', 'Scan again'];
    expect(matches('scan again', people, true)).toEqual([1, 3]);
    expect(matches('scan Alex', people, true)).toEqual([2]);
    expect(pickLabel('motion I D', ['Motion lab', 'Motion ID'])).toBe(1);
  });

  it('ignores everything else', () => {
    for (const s of ['', 'a', 'that was a good one', 'the']) expect(said(s)).toBeUndefined();
  });
});
