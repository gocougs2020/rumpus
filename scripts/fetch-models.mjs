// Puts the pose-tracking runtime and models in public/mediapipe so the game
// serves them itself: no third-party requests while playing.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public/mediapipe');
const wasm = path.join(root, 'node_modules/@mediapipe/tasks-vision/wasm');
const host = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker';

const models = [
  { file: 'pose_lite.bin', url: `${host}/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`, sha: '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a' },
  { file: 'pose_full.bin', url: `${host}/pose_landmarker_full/float16/1/pose_landmarker_full.task`, sha: '5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1' },
];
const digest = (buf) => createHash('sha256').update(buf).digest('hex');

await mkdir(out, { recursive: true });
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
  await copyFile(path.join(wasm, f), path.join(out, f));
}
for (const { file, url, sha } of models) {
  const dest = path.join(out, file);
  if (existsSync(dest) && digest(await readFile(dest)) === sha) continue;
  console.log(`Downloading ${file}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (digest(buf) !== sha) throw new Error(`${file} does not match its expected checksum`);
  await writeFile(dest, buf);
}
console.log('Pose tracking files are ready.');
