import type { Hole } from '../links/hole';

export const HOLES: Hole[] = [
  { name: 'Clearing', par: 3, path: [[0, 0], [2, -58]], width: 8, green: 0, hazards: [] },
  { name: 'Left Bend', par: 3, path: [[0, 0], [2, -44], [-26, -80]], width: 7.5, green: 0, hazards: [], trees: [[-13, -42], [-17, -36], [-20, -45]], wood: 1.3 },
  { name: 'Creek', par: 3, path: [[0, 0], [-3, -72]], width: 8, green: 0, hazards: [{ kind: 'water', x: -2, z: -45, rx: 24, rz: 7 }] },
  { name: 'The Gap', par: 3, path: [[0, 0], [0, -64]], width: 8, green: 0, hazards: [], trees: [[-4.4, -30], [4.4, -30], [-8, -31], [8, -31]], wood: 1.4 },
  { name: 'Right Bend', par: 3, path: [[0, 0], [-2, -50], [26, -88]], width: 7.5, green: 0, hazards: [{ kind: 'water', x: -20, z: -66, rx: 9, rz: 12 }], trees: [[13, -44], [17, -52], [19, -40]], wood: 1.2 },
  { name: 'Long Way Home', par: 4, path: [[0, 0], [8, -58], [-8, -112], [-4, -138]], width: 8.5, green: 0, hazards: [{ kind: 'water', x: 14, z: -110, rx: 12, rz: 12 }], wood: 1.2 },
];
