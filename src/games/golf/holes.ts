import type { Hole } from '../links/hole';

export const HOLES: Hole[] = [
  { name: 'The Opener', par: 3, path: [[0, 0], [2, -66]], width: 9, green: 10, hazards: [{ kind: 'sand', x: 16, z: -60, rx: 4.5, rz: 6 }] },
  { name: 'The Pond', par: 3, path: [[0, 0], [-4, -74]], width: 9, green: 10, hazards: [{ kind: 'water', x: -2, z: -44, rx: 21, rz: 10 }, { kind: 'sand', x: -18, z: -78, rx: 4, rz: 6 }] },
  { name: 'Dogleg', par: 4, path: [[0, 0], [0, -92], [44, -142]], width: 11, green: 11, hazards: [{ kind: 'sand', x: -15, z: -96, rx: 5, rz: 8 }, { kind: 'sand', x: 32, z: -150, rx: 6, rz: 3.6 }], trees: [[20, -66], [25, -74], [21, -82], [28, -86], [31, -78], [26, -62]] },
  { name: 'Island', par: 3, path: [[0, 0], [0, -60]], width: 8, green: 11, hazards: [{ kind: 'water', x: 0, z: -60, rx: 28, rz: 27 }] },
  { name: 'Long Lane', par: 4, path: [[0, 0], [-6, -80], [2, -162]], width: 10, green: 10, hazards: [{ kind: 'sand', x: 12, z: -96, rx: 4, rz: 9 }, { kind: 'sand', x: -13, z: -158, rx: 4, rz: 6 }, { kind: 'sand', x: 17, z: -164, rx: 4, rz: 6 }] },
  { name: 'The Last Mile', par: 5, path: [[0, 0], [-8, -88], [28, -156], [22, -222]], width: 12, green: 12, hazards: [{ kind: 'water', x: 36, z: -106, rx: 17, rz: 14 }, { kind: 'sand', x: 8, z: -164, rx: 5, rz: 8 }, { kind: 'sand', x: 38, z: -218, rx: 4.5, rz: 7 }] },
];
