#!/usr/bin/env node
/*
 * Sync the Map Atlas interactive map component into OceanHub.
 *
 * OceanHub and storytelling-map are separate repositories, so the shared
 * component is authored here and vendored into OceanHub's source tree.
 * Run after changing atlas-map-component.{js,d.ts}:
 *   node atlas-engine/scripts/sync-oceanhub-component.mjs [--target <OceanHub>]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const MAP_ATLAS_ROOT = path.resolve(SCRIPT_DIR, '../..');
const DEFAULT_TARGET = path.resolve(MAP_ATLAS_ROOT, '../OceanHub');

let target = DEFAULT_TARGET;
for (let i = 2; i < process.argv.length; i += 1) {
  if (process.argv[i] === '--target') target = path.resolve(process.argv[++i]);
  else throw new Error(`unknown argument: ${process.argv[i]}`);
}

const sourceDir = path.join(MAP_ATLAS_ROOT, 'atlas-engine/src/engine/component');
const targetDir = path.join(target, 'src/lib/opportunity-map');
if (!fs.existsSync(path.join(target, 'src/lib/opportunity-map'))) {
  console.error(`target OceanHub not found: ${target}`);
  process.exit(1);
}

const files = ['atlas-map-component.js', 'atlas-map-component.d.ts'];
for (const file of files) {
  fs.copyFileSync(path.join(sourceDir, file), path.join(targetDir, file));
  console.log(`synced ${file} -> ${path.relative(MAP_ATLAS_ROOT, path.join(targetDir, file))}`);
}
