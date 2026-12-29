import { READERS } from './drills';
import { readFile, unpackTake, type Take } from './recording';
import { hasTwo, replay } from './replay';
import { inWords, outcomes, score, type Score, type Shot } from './score';

const mean = (n: number[]) => n.reduce((a, b) => a + b, 0) / n.length;
const spread = (n: number[]) => { const m = mean(n); return Math.sqrt(mean(n.map((v) => (v - m) ** 2))); };

/** What the shots came out as for each thing that was asked for, such as how far back a half swing was read. */
function values(take: Take, shots: Shot[][]) {
  const groups = new Map<string, Shot[]>(), late = new Map<string, number[]>();
  for (const { what, shot, got, after } of outcomes(take, shots).reps) if (shot && got.length) { groups.set(what, [...(groups.get(what) ?? []), got[0]]); late.set(what, [...(late.get(what) ?? []), after!]); }
  return [...groups].map(([what, all]) => `      ${what}: ${Object.keys(all[0].values).map((k) => { const n = all.map((s) => s.values[k]); return `${k} ${mean(n).toFixed(2)} ± ${spread(n).toFixed(2)}`; }).join(', ')}, ${mean(late.get(what)!).toFixed(1)} s after the cue`);
}
/** Each time it went wrong, to look at one by one. */
const wrongs = (take: Take, shots: Shot[][]) => { const { reps, stray } = outcomes(take, shots); return [...reps.filter((r) => (r.shot ? r.got.length !== 1 : r.got.length)).map((r) => `${take.people > 1 ? `P${r.player + 1} ` : ''}#${r.rep + 1} ${r.what}: ${r.got.length ? `${r.got.length} shots` : 'missed'}`), ...stray.map((s) => `stray at ${s.t.toFixed(1)} s`)]; };

/** Replays every take in some training files through the games as they are now, and says how well they read them. */
export async function report(texts: { name: string; text: string }[]): Promise<string> {
  const out: string[] = [], sums = new Map<string, Score>();
  const add = (key: string, s: Score) => { const sum = sums.get(key) ?? { asked: 0, read: 0, missed: 0, twice: 0, wrong: 0 }; for (const k of Object.keys(sum) as (keyof Score)[]) sum[k] += s[k]; sums.set(key, sum); };
  for (const { name, text } of texts) {
    out.push(name);
    for (const packed of readFile(text).takes) {
      const take = await unpackTake(packed), { setup, rig } = take;
      out.push(`  ${take.title} (${take.drill})${take.who ? `, ${take.who}` : ''}${take.note ? `, ${take.note}` : ''}: ${take.seconds.toFixed(0)} s, ${Math.round(setup.readsPerSecond)} readings a second${take.side.length ? `, second camera ${rig ? `at ${Math.round(rig.yaw)}°` : 'not measured'}` : ''}`);
      for (const game of take.game === 'all' ? READERS : [take.game]) for (const two of hasTwo(take) ? [false, true] : [false]) {
        const shots = replay(take, game, two), s = score(take, shots), bad = wrongs(take, shots), key = `${game}, ${two ? 'two cameras' : 'one camera'}`;
        add(key, s);
        out.push(`    ${key}: ${inWords(s)}`, ...values(take, shots), ...(bad.length ? [`      ${bad.join('; ')}`] : []));
      }
    }
  }
  out.push('', 'Altogether', ...[...sums].map(([key, s]) => `  ${key}: ${inWords(s)}`));
  return out.join('\n');
}
