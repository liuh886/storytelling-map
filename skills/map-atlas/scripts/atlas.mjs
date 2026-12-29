#!/usr/bin/env node
/*
 * Map Atlas skill launcher.
 * Resolves the storytelling-map repository from MAP_ATLAS_ROOT or from this
 * skill's location (skills/map-atlas/scripts/atlas.mjs -> repo root), then
 * forwards all arguments to atlas-engine/bin/atlas.mjs.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
let realHere = here;
try { realHere = fs.realpathSync(here); } catch { /* ignore */ }
const candidates = [
  process.env.MAP_ATLAS_ROOT,
  path.resolve(realHere, '../../..'),
  path.resolve(here, '../../..'),
].filter(Boolean);

const root = candidates.find((candidate) => fs.existsSync(path.join(candidate, 'atlas-engine/bin/atlas.mjs')));
if (!root) {
  console.error('map-atlas: cannot locate storytelling-map repository. Set MAP_ATLAS_ROOT to its path.');
  process.exit(2);
}

const result = spawnSync(
  process.execPath,
  [path.join(root, 'atlas-engine/bin/atlas.mjs'), ...process.argv.slice(2)],
  { stdio: 'inherit', cwd: process.cwd() }
);
process.exitCode = result.status ?? 2;
