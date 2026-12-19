#!/usr/bin/env node
/*
 * Extract structured city/flow/label source data from the legacy
 * `coastal-cities/index.html` inline script (arrays CITIES, FLOWS, metrics …)
 * so the same public topic data can feed Map Atlas datasets.
 *
 * Usage: node atlas-data/scripts/extract_legacy_coastal_data.mjs [out.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const source = fs.readFileSync(path.join(root, 'coastal-cities/index.html'), 'utf8');
const start = source.indexOf('var CITIES=');
const end = source.indexOf('function activeMetrics');
if (start < 0 || end < 0) throw new Error('legacy coastal data block not found');

const context = {};
vm.createContext(context);
vm.runInContext(
  `${source.slice(start, end)}\n;globalThis.__coastal = { CITIES, IND, RANK, ANCHOR, STORIES, EXTRA_MILES, FIG_STORIES, LANG_COLORS, TREND_COLORS, FLOWS, ECON_METRICS, POP_METRICS, TREND_RANK, AGE_COLORS, AGE_RANK };`,
  context
);
const out = JSON.stringify(context.__coastal);
if (process.argv[2]) {
  fs.mkdirSync(path.dirname(path.resolve(process.argv[2])), { recursive: true });
  fs.writeFileSync(path.resolve(process.argv[2]), out + '\n', 'utf8');
  console.log(`[extract] ${process.argv[2]} (${context.__coastal.CITIES.length} cities)`);
} else {
  process.stdout.write(out + '\n');
}
