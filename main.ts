// Token Radar entry program (Node 22, standard library only).
//
// Reads /input/snapshot.json (or --input), scores protocols with lib/model.ts, writes the board and
// the page data into /output, copies dashboard/ and screenshots/ there, then writes dossier.json with
// the vendored make.fun library. Outside the grader, MAKEFUN_OUTPUT_DIR stands in for /output.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function option(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

const inputPath = option('input', '/input');
const snapshotFile = inputPath.endsWith('.json') ? inputPath : join(inputPath, 'snapshot.json');
if (!existsSync(snapshotFile)) {
  process.stderr.write(`token radar: no snapshot at ${snapshotFile}; pass --input <snapshot.json|dir>\n`);
  process.exit(2);
}
const outputDir = option('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(snapshotFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const problem = boardIssue(board, snapshot);
if (problem !== null) {
  process.stderr.write(`token radar: the model produced a board the gate refuses: ${problem}\n`);
  process.exit(1);
}

mkdirSync(outputDir, { recursive: true });
writeFileSync(join(outputDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(outputDir, 'data.js'), dataScript(radar));

function copyDirectory(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const names: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const source = join(from, name);
    if (!statSync(source).isFile()) continue;
    copyFileSync(source, join(to, name));
    names.push(name);
  }
  return names;
}

copyDirectory(join(here, 'dashboard'), join(outputDir, 'dashboard'));
const shots = copyDirectory(join(here, 'screenshots'), join(outputDir, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: ${shots.length} screenshots found; the gate needs 3 to 4\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: bad screenshot name ${name}\n`);
    process.exit(1);
  }
  const size = statSync(join(outputDir, 'screenshots', name)).size;
  if (size > 524_288) {
    process.stderr.write(`token radar: screenshot ${name} is ${size} bytes, over the 512 KiB cap\n`);
    process.exit(1);
  }
}

const dossier = buildDossier(outputDir, { text_max_bytes: TEXT_MAX_BYTES });
writeFileSync(join(outputDir, 'dossier.json'), dossier);
process.stdout.write(
  `token radar: ${board.length} rows (${radar.early_size} early), ${radar.live_size} live tokens, ` +
  `${shots.length} screenshots, dossier ${Buffer.byteLength(dossier)} bytes\n`,
);
