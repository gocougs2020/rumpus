// Replays training files, recorded in the training studio, through the games as they are now.
//   npm run replay                     every .json in recordings/
//   npm run replay -- a.json b.json    only these
import { readdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url)), folder = join(root, 'recordings');
const asked = process.argv.slice(2), files = asked.length ? asked : (await readdir(folder).catch(() => [])).filter((f) => f.endsWith('.json')).map((f) => join(folder, f));
if (!files.length) { console.error('Nothing to replay. Put training files in recordings/, or name them.'); process.exit(1); }
// Vite reads the TypeScript, so this runs the very code that the games do.
const vite = await createServer({ root, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } });
try {
  const { report } = await vite.ssrLoadModule('/src/dev/report.ts');
  console.log(await report(await Promise.all(files.map(async (f) => ({ name: basename(f), text: await readFile(f, 'utf8') })))));
} catch (e) { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; } finally { await vite.close(); }
