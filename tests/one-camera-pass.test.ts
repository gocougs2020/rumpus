import { describe, expect, it } from 'vitest';
import { ThrowReader, type Throw } from '../src/games/aim';
import { SeenArm } from '../src/games/football-arm';
import { letsGo, PATIENCE, throwLine, zoneOf } from '../src/games/football-plays';
import type { Swing } from '../src/motion/swing';
import type { Lane } from '../src/motion/types';
import { play } from './film';
import { behind, STANCES, throwing } from './strokes';

const swing = (angle: number, style: Swing['style'] = 'over', to: Swing['to'] = 0): Swing => ({ style, angle, bend: 0, to, speed: 9, x: 0, y: 0, ago: 0.05, both: false });
/** Thrown at each third in turn by an arm for which straight ahead looks like `middle`. */
const practise = (arm: SeenArm, middle: number, style: Swing['style'] = 'over', times = 2) => { for (let i = 0; i < times; i++) for (const want of [-1, 0, 1]) arm.learn(swing(middle + want * 15, style), 0, want); };
const zone = (arm: SeenArm, angle: number, want: number, { style = 'over', lane = 0, kids = false, pro = false }: { style?: Swing['style']; lane?: number; kids?: boolean; pro?: boolean } = {}) => zoneOf(arm.aim(swing(angle, style), 0, lane, want, kids, pro));

describe('a passing arm seen by one camera', () => {
  it('learns where straight ahead is for whoever is throwing, and for each way a throw is read', () => {
    for (const middle of [-34, -20, -8]) { const arm = new SeenArm('right'); practise(arm, middle); for (const want of [-1, 0, 1]) expect(zone(arm, middle + want * 15, want), `${middle} ${want}`).toBe(want); }
    const arm = new SeenArm('right'); practise(arm, -30); practise(arm, 12, 'under');
    for (const want of [-1, 0, 1]) { expect(zone(arm, -30 + want * 15, want)).toBe(want); expect(zone(arm, 12 + want * 15, want, { style: 'under' })).toBe(want); }
  });
  it('doesn’t let a pass thrown the wrong way go to the receiver', () => {
    for (const level of [{}, { kids: true }, { pro: true }]) for (const [want, thrown] of [[1, -1], [-1, 1], [0, 1], [0, -1]]) {
      const arm = new SeenArm('right'); practise(arm, -20); expect(zone(arm, -20 + thrown * 15, want, level), `${want} ${thrown}`).not.toBe(want);
    }
  });
  it('takes the receiver’s word for the first two, while it learns', () => {
    for (const want of [-1, 0, 1]) expect(zone(new SeenArm('right'), -20, want)).toBe(want);
  });
  it('always counts a step to the side', () => {
    const arm = new SeenArm('right'); practise(arm, -20);
    for (const lane of [-1, 1]) { expect(zone(arm, -20, lane, { lane })).toBe(lane); expect(zone(arm, -20, 0, { lane })).toBe(lane); }
  });
  it('learns nothing from a step, or from a hand that only swept across', () => {
    const arm = new SeenArm('right'); practise(arm, -20);
    for (let i = 0; i < 6; i++) { arm.learn(swing(10), 1, 1); arm.learn(swing(40, 'side', 1), 0, -1); arm.learn(null, 0, 0); }
    for (const want of [-1, 0, 1]) expect(zone(arm, -20 + want * 15, want)).toBe(want);
  });
  it('is the same for a left arm, the other way round', () => {
    const right = new SeenArm('right'), left = new SeenArm('left');
    for (const angle of [-40, -20, 0, 15]) for (const style of ['over', 'under'] as const) for (const want of [-1, 0, 1]) expect(left.aim(swing(-angle, style), 0, 0, -want, false)).toBeCloseTo(-right.aim(swing(angle, style), 0, 0, want, false));
  });

  it('finds the receiver in passes that one camera filmed, once it knows the arm, and misses when they are thrown the other way', { timeout: 30000 }, () => {
    // How far to one side people throw to reach a side third, by turning the arm alone.
    const film = (stance: (t: number) => number, way: number, seed: number) => {
      const reader = new ThrowReader(PATIENCE); let got: { th: Throw; rough: number; lane: Lane } | null = null;
      play(stance, throwing({ yaw: way * 18 }), behind, { second: false, seed, each: (m, at) => {
        const { started, detailed } = reader.read(m.events, 1 / 30); if (at < 0.2) return;
        const go = started.find((s) => letsGo(s.aim, m.hands[s.hand]));
        if (!got && go) got = { th: go, rough: throwLine(go.hand, m.hands[go.hand], go.aim, 0), lane: m.lane };
        if (got && detailed.includes(got.th)) got = { ...got, lane: m.lane };
      } });
      return got as { th: Throw; rough: number; lane: Lane } | null;
    };
    for (const name of ['square', 'turning'] as const) {
      const arm = new SeenArm('right'); let right = 0, wrong = 0, seed = 11;
      for (let i = 0; i < 12; i++) {
        const want = [1, 0, -1][i % 3], other = i >= 6 && i % 2 ? (want ? -want : 1) : want, p = film(STANCES[name], other, (seed += 37));
        expect(p, name).not.toBeNull();
        const at = zoneOf(arm.aim(p!.th.swing, p!.rough, p!.lane, want, false));
        if (i < 6) arm.learn(p!.th.swing, p!.lane, want); else if (other === want) right += Number(at === want); else wrong += Number(at === want);
      }
      expect(right, name).toBe(3); expect(wrong, name).toBe(0);
    }
  });
});
