/** What each player wears, and what they are called until someone knows better. */
export interface Kit { name: string; /** The number on the shirt. */ number: string; body: string; shirt: string; shorts: string; css: string }
export const KITS: Kit[] = [
  { name: 'Player 1', number: '1', body: '#ffd02e', shirt: '#ff6b1a', shorts: '#fff6e6', css: '#ffd02e' },
  { name: 'Player 2', number: '2', body: '#ff9ec4', shirt: '#2446e0', shorts: '#fff6e6', css: '#ff9ec4' },
];
