// Token Launch Radar — entrypoint.
//
// Reads a frozen DefiLlama snapshot and writes a deterministic radar:
//   /output/board.json     — every protocol that records no token, ranked
//   /output/data.js        — the same board, compact, for the dashboard
//   /output/dashboard/    — the static page (copied from the repo)
//   /output/screenshots/  — the three submission views (copied from the repo)
//   /output/dossier.json  — buildDossier output, byte for byte
//
// Usage: node main.ts --input /input/snapshot.json
// Output directory: MAKEFUN_OUTPUT_DIR (default /output).
// No network, no clock, no randomness: two runs write identical bytes.

import { copyFileSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';
import { buildRadar } from './lib/model.ts';
import type { Snapshot } from './lib/model.ts';

const REPO_ROOT = dirname(fileURLToPath(import.meta.url));

function parseArgs(argv: string[]): { input: string } {
  let input = '/input/snapshot.json';
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--input' && i + 1 < argv.length) {
      input = argv[i + 1];
      i += 1;
    }
  }
  return { input };
}

function copyDirSync(src: string, dest: string): void {
  mkdirSync(dest, { recursive: true });
  const entries = readdirSync(src, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  );
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const from = join(src, entry.name);
    const to = join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirSync(from, to);
    } else if (entry.isFile()) {
      copyFileSync(from, to);
    }
  }
}

function main(): void {
  const { input } = parseArgs(process.argv.slice(2));
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(outDir, { recursive: true });

  const snapshot = JSON.parse(readFileSync(input, 'utf8')) as Snapshot;
  const radar = buildRadar(snapshot);

  const board = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    rows: radar.rows,
  };
  writeFileSync(join(outDir, 'board.json'), `${JSON.stringify(board, null, 2)}\n`, 'utf8');

  // Compact positional rows for the dashboard:
  // [slug, name, category, chains, tvl, change7dPct, ageYears, implied,
  //  ratio, growth, ageFactor, breadthFactor, watchlist, farmSteps[],
  //  ratioRaw, ratioN]
  const compactRows = radar.rows.map((r) => [
    r.slug,
    r.name,
    r.category,
    r.chains.join(', '),
    r.tvl_usd,
    r.change_7d === null ? null : Math.round(r.change_7d * 10000) / 100,
    r.age_years,
    r.implied_value_usd,
    r.ratio,
    r.growth,
    r.age_factor,
    r.breadth_factor,
    r.watchlist ? 1 : 0,
    r.farm_steps,
    r.ratio_raw,
    r.ratio_n,
  ]);
  // Launched references: [slug, name, category, tvl, mcap, ratio]
  const compactLaunched = radar.launched.map((p) => [
    p.slug,
    p.name,
    p.category,
    p.tvl_usd,
    p.mcap_usd,
    p.ratio,
  ]);
  const data = {
    asOf: snapshot.as_of,
    stats: radar.stats,
    rows: compactRows,
    launched: compactLaunched,
  };
  writeFileSync(join(outDir, 'data.js'), `window.TOKEN_RADAR = ${JSON.stringify(data)};\n`, 'utf8');

  copyDirSync(join(REPO_ROOT, 'dashboard'), join(outDir, 'dashboard'));
  copyDirSync(join(REPO_ROOT, 'screenshots'), join(outDir, 'screenshots'));

  const dossier = buildDossier(outDir, { text_max_bytes: 65536 });
  writeFileSync(join(outDir, 'dossier.json'), dossier);

  const shotCount = readdirSync(join(outDir, 'screenshots')).filter((n) => !n.startsWith('.')).length;
  const dossierBytes = statSync(join(outDir, 'dossier.json')).size;
  const boardBytes = statSync(join(outDir, 'board.json')).size;
  const dataBytes = statSync(join(outDir, 'data.js')).size;
  console.log(`token-radar: ${radar.rows.length} pre-token rows, ${radar.launched.length} launched refs`);
  console.log(`token-radar: top implied $${radar.stats.top_implied_usd.toLocaleString('en-US')}, median mcap/TVL ${radar.stats.median_ratio}x`);
  console.log(`token-radar: board.json ${boardBytes} bytes, data.js ${dataBytes} bytes, dossier.json ${dossierBytes} bytes, ${shotCount} screenshots`);
}

main();
