#!/usr/bin/env node
/*
 * Compare two qa/shoot.mjs runs by filename.
 *
 * Pure-JS PNG decode via pngjs (a qa-local devDependency; no Python needed).
 * For each same-named PNG:
 *   - mean absolute pixel difference: sum(|dR|+|dG|+|dB|) / (pixels * 3), 0..255
 *   - changed pixels: max(|dR|,|dG|,|dB|) > 8 (8/255)
 *   - REGRESSION when more than 2% of pixels changed by more than 8/255.
 *
 * Usage:
 *   node qa/compare.mjs qa/runs/<runA> qa/runs/<runB>
 *
 * Writes qa/runs/<timestamp>-diff/diff.md and prints a summary.
 *
 * Exit codes:
 *   0  no regressions and no missing images
 *   1  at least one regression (or an image missing from one run)
 *   2  usage / unreadable input / no comparable images
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const QA_DIR = path.dirname(fileURLToPath(import.meta.url));
const RUNS_DIR = path.join(QA_DIR, 'runs');

const CHANNEL_DELTA_THRESHOLD = 8; // 8/255, per the brief
const REGRESSION_PERCENT = 2; // > 2% changed pixels is a regression

const USAGE = `Usage: node qa/compare.mjs <runA-dir> <runB-dir>

Compares same-named PNGs. Writes qa/runs/<timestamp>-diff/diff.md.
Exit: 0 = clean, 1 = regression/missing image, 2 = usage or unreadable input.`;

function formatRunId(date) {
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(
    date.getHours()
  )}${p(date.getMinutes())}${p(date.getSeconds())}-${p(date.getMilliseconds(), 3)}`;
}

function mdCell(value, max = 400) {
  let text = String(value ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|');
  if (text.length > max) text = `${text.slice(0, max - 1)}…`;
  return text;
}

function listPngs(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  return new Set(
    entries
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.png'))
      .map((entry) => entry.name)
  );
}

function readPng(file) {
  return PNG.sync.read(fs.readFileSync(file));
}

function comparePng(a, b) {
  const width = a.width;
  const height = a.height;
  const pixels = width * height;
  let channelSum = 0;
  let changedPixels = 0;

  const dataA = a.data;
  const dataB = b.data;
  for (let i = 0; i < dataA.length; i += 4) {
    const dr = Math.abs(dataA[i] - dataB[i]);
    const dg = Math.abs(dataA[i + 1] - dataB[i + 1]);
    const db = Math.abs(dataA[i + 2] - dataB[i + 2]);
    channelSum += dr + dg + db;
    if (dr > CHANNEL_DELTA_THRESHOLD || dg > CHANNEL_DELTA_THRESHOLD || db > CHANNEL_DELTA_THRESHOLD) {
      changedPixels += 1;
    }
  }

  return {
    meanAbsDiff: channelSum / (pixels * 3),
    changedPixels,
    changedPercent: (changedPixels / pixels) * 100,
    pixels,
  };
}

function writeDiffMarkdown(outDir, dirA, dirB, rows, missingA, missingB, result) {
  const lines = [];
  const regressions = rows.filter((row) => row.status === 'REGRESSION');
  lines.push('# Pixel diff report');
  lines.push('');
  lines.push(`- **Run A:** ${dirA}`);
  lines.push(`- **Run B:** ${dirB}`);
  lines.push(`- **Timestamp:** ${new Date().toISOString()}`);
  lines.push(`- **Result:** **${result}**`);
  lines.push(`- **Images compared:** ${rows.length}`);
  lines.push(`- **Regressions:** ${regressions.length}`);
  lines.push(`- **Missing from one run:** ${missingA.length + missingB.length}`);
  lines.push('');
  lines.push('## Method');
  lines.push('');
  lines.push('- Decoder: `pngjs` (pure JavaScript) on both PNG files.');
  lines.push(
    `- Mean absolute difference on sRGB 8-bit channels: sum(|dR|+|dG|+|dB|) / (pixels x 3).`
  );
  lines.push(
    `- A pixel counts as changed when any RGB channel differs by more than ${CHANNEL_DELTA_THRESHOLD}/255.`
  );
  lines.push(
    `- Regression rule: more than ${REGRESSION_PERCENT}% of pixels changed. Size mismatches are always regressions.`
  );
  lines.push('');
  lines.push('## Per-image results');
  lines.push('');
  lines.push('| Image | Mean abs diff (0-255) | Changed pixels | Changed % | Status |');
  lines.push('| --- | ---: | ---: | ---: | --- |');
  for (const row of rows) {
    const mean = row.meanAbsDiff == null ? 'n/a' : row.meanAbsDiff.toFixed(3);
    lines.push(
      `| ${mdCell(row.file)} | ${mean} | ${
        row.changedPixels == null ? 'n/a' : row.changedPixels
      } | ${row.changedPercent == null ? 'n/a' : `${row.changedPercent.toFixed(3)}%`} | **${
        row.status
      }**${row.note ? ` — ${mdCell(row.note, 200)}` : ''} |`
    );
  }
  if (!rows.length) lines.push('| — | — | — | — | — |');
  lines.push('');
  lines.push('## Regressions');
  lines.push('');
  if (!regressions.length) lines.push('None.');
  else {
    for (const row of regressions) {
      lines.push(
        `- **${row.file}** — ${row.note || `${row.changedPercent?.toFixed(3)}% changed`}`
      );
    }
  }
  lines.push('');
  lines.push('## Missing images');
  lines.push('');
  if (!missingA.length && !missingB.length) lines.push('None.');
  else {
    for (const file of missingA) lines.push(`- Missing from run B: ${file}`);
    for (const file of missingB) lines.push(`- Missing from run A: ${file}`);
  }
  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push(
    'Raw screenshots include a time-driven film grain and live 3D rendering, so small pixel noise is expected even without an app change. The >2% changed-pixel rule is designed to ignore that noise.'
  );
  lines.push('');
  const markdown = `${lines.join('\n')}\n`;
  fs.writeFileSync(path.join(outDir, 'diff.md'), markdown);
  return markdown;
}

function main() {
  const args = process.argv.slice(2).filter((arg) => arg !== '--');
  if (args.length !== 2) {
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }

  const dirA = path.resolve(process.cwd(), args[0]);
  const dirB = path.resolve(process.cwd(), args[1]);
  for (const dir of [dirA, dirB]) {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
      console.error(`Not a directory: ${dir}\n\n${USAGE}`);
      process.exitCode = 2;
      return;
    }
  }

  const outDir = path.join(RUNS_DIR, `${formatRunId(new Date())}-diff`);
  fs.mkdirSync(outDir, { recursive: true });

  let filesA;
  let filesB;
  try {
    filesA = listPngs(dirA);
    filesB = listPngs(dirB);
  } catch (err) {
    console.error(`Could not list PNGs: ${err?.message ?? err}`);
    process.exitCode = 2;
    return;
  }

  const common = [...filesA].filter((file) => filesB.has(file)).sort((a, b) => a.localeCompare(b));
  const missingA = [...filesB].filter((file) => !filesA.has(file)).sort((a, b) => a.localeCompare(b));
  const missingB = [...filesA].filter((file) => !filesB.has(file)).sort((a, b) => a.localeCompare(b));

  if (common.length === 0) {
    const result = 'FAIL';
    writeDiffMarkdown(outDir, dirA, dirB, [], missingA, missingB, result);
    console.error(`No same-named PNGs found. Diff written to ${path.join(outDir, 'diff.md')}`);
    process.exitCode = 2;
    return;
  }

  const rows = [];
  for (const file of common) {
    const fileA = path.join(dirA, file);
    const fileB = path.join(dirB, file);
    let pngA;
    let pngB;
    try {
      pngA = readPng(fileA);
      pngB = readPng(fileB);
    } catch (err) {
      rows.push({
        file,
        meanAbsDiff: null,
        changedPixels: null,
        changedPercent: null,
        status: 'REGRESSION',
        note: `decode error: ${err?.message ?? err}`,
      });
      continue;
    }

    if (pngA.width !== pngB.width || pngA.height !== pngB.height) {
      rows.push({
        file,
        meanAbsDiff: null,
        changedPixels: null,
        changedPercent: null,
        status: 'REGRESSION',
        note: `size mismatch: ${pngA.width}x${pngA.height} vs ${pngB.width}x${pngB.height}`,
      });
      continue;
    }

    const stats = comparePng(pngA, pngB);
    const regression = stats.changedPercent > REGRESSION_PERCENT;
    rows.push({
      file,
      meanAbsDiff: Number(stats.meanAbsDiff.toFixed(4)),
      changedPixels: stats.changedPixels,
      changedPercent: Number(stats.changedPercent.toFixed(4)),
      pixels: stats.pixels,
      status: regression ? 'REGRESSION' : 'OK',
      note: regression
        ? `${stats.changedPercent.toFixed(3)}% of pixels changed by >${CHANNEL_DELTA_THRESHOLD}/255`
        : '',
    });
  }

  const regressions = rows.filter((row) => row.status === 'REGRESSION');
  const hasMissing = missingA.length + missingB.length > 0;
  const result = regressions.length === 0 && !hasMissing ? 'PASS' : 'FAIL';
  writeDiffMarkdown(outDir, dirA, dirB, rows, missingA, missingB, result);

  console.log('');
  console.log('Pixel comparison');
  console.log(`  A: ${dirA}`);
  console.log(`  B: ${dirB}`);
  console.log(`  Compared: ${rows.length} images; regressions: ${regressions.length}; missing: ${missingA.length + missingB.length}`);
  console.log('');
  console.log('  File | meanAbsDiff | changedPct | status');
  for (const row of rows) {
    console.log(
      `  ${row.file} | ${
        row.meanAbsDiff == null ? 'n/a' : row.meanAbsDiff.toFixed(3)
      } | ${row.changedPercent == null ? 'n/a' : `${row.changedPercent.toFixed(3)}%`} | ${row.status}`
    );
  }
  if (missingA.length) console.log(`  Missing from A: ${missingA.join(', ')}`);
  if (missingB.length) console.log(`  Missing from B: ${missingB.join(', ')}`);
  console.log('');
  console.log(`Result: ${result}`);
  console.log(`Diff: ${path.join(outDir, 'diff.md')}`);

  process.exitCode = result === 'PASS' ? 0 : 1;
}

main();
