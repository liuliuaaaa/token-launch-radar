// Launch Field, a token-radar-01 entry. Node 22, standard library only.
//
// Reads the sealed snapshot at /input/snapshot.json (or --input <file|dir>),
// scores every ranked protocol with lib/model.ts, writes /output/board.json,
// writes /output/data.js for the offline page, copies dashboard/ and
// screenshots/ into /output, and writes /output/dossier.json with the vendored
// library once three screenshots are present.
//
// Locally, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
//
// The two grader runs must write the same bytes. This program reads only the
// snapshot and the files shipped in the repository. It does not use the clock,
// the network, or randomness.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const flag = `--${name}`;
  const at = process.argv.indexOf(flag);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const inline = process.argv.find((item) => item.startsWith(`${flag}=`));
  return inline === undefined ? fallback : inline.slice(flag.length + 1);
}

function fail(message: string, code = 1): never {
  process.stderr.write(`launch-field: ${message}\n`);
  process.exit(code);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) fail(`no snapshot at ${inputFile}. Pass --input <snapshot.json|directory> or mount /input.`, 2);

const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) fail(`the board is not one the gate will take: ${issue}`);

mkdirSync(out, { recursive: true });
const boardDoc = {
  model: radar.model_version,
  as_of: snapshot.as_of,
  rows: board,
};
writeFileSync(join(out, 'board.json'), `${JSON.stringify(boardDoc)}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

function copyPlain(from: string, to: string, keep?: (name: string) => boolean): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    if (keep !== undefined && !keep(name)) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied.sort();
}

const dash = copyPlain(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyPlain(join(here, 'screenshots'), join(out, 'screenshots'), (name) => /\.(png|jpe?g)$/i.test(name));

for (const name of shots) {
  if (!IMAGE_NAME.test(name)) fail(`screenshots/${name} must be letters, digits, and . _ - , 1 to 128 characters`);
}

if (shots.length > 0 && (shots.length < 3 || shots.length > 4)) {
  fail(`screenshots/ has ${shots.length} images; the gate wants 3 or 4 (board, detail, filtered)`);
}

if (shots.length >= 3) {
  try {
    const dossier = buildDossier(out, {
      text_max_bytes: TEXT_MAX_BYTES,
      screenshots: SCREENSHOT_CAPS,
      dashboard: { max_files: 400, max_bytes: 4_194_304 },
    });
    writeFileSync(join(out, 'dossier.json'), dossier);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    fail(`dossier was not written: ${message}`);
  }
} else {
  process.stderr.write('launch-field: screenshots/ is empty, so dossier.json waits for the board, detail, and filtered captures\n');
}

const low = board[board.length - 1]!.implied_value_usd;
const high = board[0]!.implied_value_usd;
const top = board[0]!.slug;
process.stdout.write(
  `launch-field: ${snapshot.protocols.length} protocols, watchlist ${snapshot.watchlist.length}, rows ${board.length} (${radar.early_size} early, ${radar.live_comp_size} live comps)\n` +
    `launch-field: model ${radar.model_version}, global M ${radar.global_multiple}, rank 1 ${top}, implied $${low}..$${high}\n` +
    `launch-field: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, dashboard ${dash.length} files` +
    (shots.length >= 3 ? `, ${shots.length} screenshots, dossier.json\n` : `\n`),
);
