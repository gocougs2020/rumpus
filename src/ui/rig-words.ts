import type { Rig } from '../motion/calibration';

/** A person's trunk, from hips to shoulders, as a share of their height, and that of an ordinary adult in metres. */
export const TRUNK = 0.29;
const ADULT = 0.5;

/** Someone's own body is the ruler, so heights are told as places on it. In torso lengths above the floor. */
const PLACES: [number, string][] = [[0.5, 'near the floor'], [1.3, 'about knee high'], [2.15, 'about waist high'], [2.9, 'about chest high'], [3.6, 'about head high'], [Infinity, 'above head height']];
const level = (h: number) => PLACES.find(([top]) => h < top)![1];
const tilted = (d: number) => (Math.abs(d) < 2 ? 'level' : `${Math.round(Math.abs(d))}° ${d > 0 ? 'down' : 'up'}`);

/** What was measured about where the cameras are, ready to show. @param height the player's own, in centimetres, which makes the distances exact. @param players how many it has to see at once. */
export function describeRig(rig: Rig, height = 0, players = 1): { where: string; rows: [string, string][]; advice: string } {
  const unit = height ? (height / 100) * TRUNK : ADULT, round = Math.round(Math.abs(rig.yaw));
  const far = (d: number) => `${(d * unit).toFixed(1)} m (${Math.round((d * unit) / 0.3048)} feet)`, eye = (k: 0 | 1) => (rig.floor === null ? '' : `, ${level((k ? rig.at.y : 0) - rig.floor)}`);
  const camera = (k: 0 | 1) => `${far(rig.far[k])} away${eye(k)}, tilted ${tilted(rig.tilt[k])}`;
  // Nearly in line with each other, two cameras see the same thing and neither sees depth.
  const advice = round < 25 ? 'It’s almost in line with the main camera. Move it further round to the side.' : round > 150 ? 'It’s almost straight behind you. Move it round to the side.' : players > 1 && round > 70 && round < 110 ? 'From straight out to the side one of you hides the other. Move it towards the screen, about halfway.' : '';
  return {
    where: `On your ${rig.yaw > 0 ? 'right' : 'left'}, ${round}° round`,
    rows: [['Second camera', camera(1).replace('tilted level', 'level')], ['Main camera', camera(0).replace('tilted level', 'level')], ['Match', `${rig.quality > 0.8 ? 'Very good' : rig.quality > 0.62 ? 'Good' : 'Rough, and still improving'}. The angle is within about ${Math.max(1, Math.round(rig.give * 2))}°`]],
    advice,
  };
}
