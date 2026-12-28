/** What each player wears, and what they are called until someone knows better. */
export interface Kit { name: string; /** The number on the shirt. */ number: string; body: string; shirt: string; shorts: string; css: string }
export const KITS: Kit[] = [
  { name: 'Player 1', number: '1', body: '#ffd02e', shirt: '#ff6b1a', shorts: '#fff6e6', css: '#ffd02e' },
  { name: 'Player 2', number: '2', body: '#ff9ec4', shirt: '#2446e0', shorts: '#fff6e6', css: '#ff9ec4' },
  // The rest only ever take turns, so they never share the picture.
  { name: 'Player 3', number: '3', body: '#8ff0c4', shirt: '#0c8a6c', shorts: '#fff6e6', css: '#8ff0c4' },
  { name: 'Player 4', number: '4', body: '#c9b8ff', shirt: '#b3246f', shorts: '#fff6e6', css: '#c9b8ff' },
  { name: 'Player 5', number: '5', body: '#ffab85', shirt: '#c22a2a', shorts: '#fff6e6', css: '#ffab85' },
  { name: 'Player 6', number: '6', body: '#8fdcff', shirt: '#0f6f9e', shorts: '#fff6e6', css: '#8fdcff' },
  { name: 'Player 7', number: '7', body: '#d6ec5e', shirt: '#5c7a12', shorts: '#fff6e6', css: '#d6ec5e' },
  { name: 'Player 8', number: '8', body: '#ece4d6', shirt: '#4a3f66', shorts: '#fff6e6', css: '#ece4d6' },
];
