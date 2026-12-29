#!/usr/bin/env node
/*
 * Sync the Map Atlas interactive map component into OceanHub.
 *
 * OceanHub and storytelling-map are separate repositories, so the shared
 * component is authored here and vendored into OceanHub's source tree.
 * Run after changing atlas-map-component.{js,d.ts}:
 *   node atlas-engine/scripts/sync-oceanhub-component.mjs [--check] [--target <OceanHub>]
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const MAP_ATLAS_ROOT = path.resolve(SCRIPT_DIR, '../..');
const DEFAULT_TARGET = path.resolve(MAP_ATLAS_ROOT, '../OceanHub');

let target = DEFAULT_TARGET;
let checkOnly = false;
for (let i = 2; i < process.argv.length; i += 1) {
  if (process.argv[i] === '--target') target = path.resolve(process.argv[++i]);
  else if (process.argv[i] === '--check') checkOnly = true;
  else throw new Error(`unknown argument: ${process.argv[i]}`);
}

const sourceDir = path.join(MAP_ATLAS_ROOT, 'atlas-engine/src/engine/component');
const targetDir = path.join(target, 'src/lib/opportunity-map');
if (!fs.existsSync(path.join(target, 'src/lib/opportunity-map'))) {
  console.error(`target OceanHub not found: ${target}`);
  process.exit(1);
}

const sha256 = (filePath) => crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');

const files = ['atlas-map-component.js', 'atlas-map-component.d.ts'];
let drifted = false;
for (const file of files) {
  const src = path.join(sourceDir, file);
  const dst = path.join(targetDir, file);
  if (checkOnly) {
    if (!fs.existsSync(dst)) {
      console.error(`[DRIFT] missing target file: ${dst}`);
      drifted = true;
      continue;
    }
    const srcHash = sha256(src);
    const dstHash = sha256(dst);
    if (srcHash !== dstHash) {
      console.error(`[DRIFT] ${file}: src=${srcHash.slice(0, 12)} dst=${dstHash.slice(0, 12)}`);
      drifted = true;
    } else {
      console.log(`[OK] ${file}: ${srcHash.slice(0, 12)}`);
    }
  } else {
    fs.copyFileSync(src, dst);
    console.log(`synced ${file} -> ${path.relative(MAP_ATLAS_ROOT, dst)}`);
  }
}
if (checkOnly && drifted) process.exit(1);
