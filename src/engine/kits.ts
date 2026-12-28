/** What each player wears, and what they are called until someone knows better. */
export interface Kit { name: string; /** The number on the shirt. */ number: string; body: string; shirt: string; shorts: string; css: string }
export const KITS: Kit[] = [
  { name: 'Player 1', number: '1', body: '#ffd02e', shirt: '#ff6b1a', shorts: '#fff6e6', css: '#ffd02e' },
  { name: 'Player 2', number: '2', body: '#ff9ec4', shirt: '#2446e0', shorts: '#fff6e6', css: '#ff9ec4' },
  // These two only ever take turns, so they never share the picture.
  { name: 'Player 3', number: '3', body: '#8ff0c4', shirt: '#0c8a6c', shorts: '#fff6e6', css: '#8ff0c4' },
  { name: 'Player 4', number: '4', body: '#c9b8ff', shirt: '#b3246f', shorts: '#fff6e6', css: '#c9b8ff' },
];
