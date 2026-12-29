import { READERS } from './drills';
import { readFile, unpackTake, type Take } from './recording';
import { hasTwo, replay } from './replay';
import { inWords, outcomes, score, total, type Score, type Shot } from './score';
import { resized, shapesFor, sizeOf, SIZES } from './sizes';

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
  const out: string[] = [], real = new Map<string, Score[]>(), made = new Map<string, Score[]>();
  const sum = (all: Map<string, Score[]>) => [...all].map(([key, s]) => `  ${key}: ${inWords(total(s))}`);
  for (const { name, text } of texts) {
    out.push(name);
    for (const packed of readFile(text).takes) {
      const take = await unpackTake(packed), { setup, rig } = take, size = sizeOf(take), others = shapesFor(take).map((s) => ({ name: s.name, take: resized(take, s) }));
      out.push(`  ${take.title} (${take.drill})${take.who ? `, ${take.who}` : ''}, ${SIZES[size]}${take.note ? `, ${take.note}` : ''}: ${take.seconds.toFixed(0)} s, ${Math.round(setup.readsPerSecond)} readings a second${take.side.length ? `, second camera ${rig ? `at ${Math.round(rig.yaw)}°` : 'not measured'}` : ''}`);
      for (const game of take.game === 'all' ? READERS : [take.game]) {
        const look = (of: Take, two: boolean, name: string, into: Map<string, Score[]>, key = name) => {
          const shots = replay(of, game, two), s = score(of, shots), bad = wrongs(of, shots);
          into.set(key, [...(into.get(key) ?? []), s]); out.push(`    ${name}: ${inWords(s)}`, ...values(of, shots), ...(bad.length ? [`      ${bad.join('; ')}`] : []));
        };
        for (const two of hasTwo(take) ? [false, true] : [false]) { const name = `${game}, ${two ? 'two cameras' : 'one camera'}`; look(take, two, name, real, `${name}, ${SIZES[size]}`); }
        for (const o of others) look(o.take, false, `${game}, one camera, resized to ${o.name}`, made);
      }
    }
  }
  out.push('', 'As recorded', ...sum(real));
  if (made.size) out.push('', 'Resized, to see that nothing gets worse for other bodies. Tune by the ones above.', ...sum(made));
  return out.join('\n');
}
