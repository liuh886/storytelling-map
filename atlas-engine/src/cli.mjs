import path from 'node:path';
import { validateSpecFile } from './spec/validator.mjs';
import { loadRegistry } from './data/registry.mjs';
import { loadRecipes } from './recipes.mjs';
import { loadLayers } from './layers.mjs';
import { loadStyles } from './styles.mjs';

const VERSION = '0.1.0';

const HELP = `Map Atlas CLI v${VERSION} (M3 skill-ready)

Usage:
  atlas validate <spec.json> [--json] [--root <repo>] [--data-root <dir>] [--recipes-root <dir>] [--layers-root <dir>] [--styles-root <dir>]
  atlas build <spec.json> [--out <dir>] [--json]
  atlas export <spec.json> [--out <dir>] [--width N] [--height N] [--filename name.png] [--json]
  atlas qa <spec.json> [--out <dir>] [--json]
  atlas init <dir> [--template <name>] [--force]
  atlas add-data <file> --id <id> --title <title> --publisher <name> --source-url <url> \\
          --license <name> --license-url <url> --attribution <text> [--format geojson|pmtiles|raster]\n          [--bounds w,s,e,n] [--geometry-types Polygon,...] [--version <v>] [--redistributable true|false]
  atlas list-templates [--json]
  atlas list-datasets [--json] [--data-root <dir>]
  atlas list-recipes [--json] [--recipes-root <dir>]
  atlas list-layers [--json] [--layers-root <dir>]
  atlas list-styles [--json] [--styles-root <dir>]

Commands:
  validate       Validate map.spec.json against the v0.1 schema, dataset registry,
                  recipe params and referenced data fields.
  init           Create a blank map project folder with a starter or pilot map.spec.json.
  add-data       Copy a local GeoJSON/PMTiles/raster PNG file into atlas-data, compute checksum and register it (raster needs --bounds w,s,e,n).
  build          Compile map.spec + local datasets into a static web bundle.
  export         Render the built map to PNG with the same engine (headless Chrome).
  qa             Build, load in Chrome at configured viewports, screenshot + assert offline/fields/legend.
  list-datasets  List datasets registered in atlas-data/registry.json.
  list-recipes   List rendering recipes available in atlas-recipes/.
  list-layers    List reusable layer packages (id, recipe, dataset, scope) in atlas-layers/.
  list-styles    List named map/stage styles (id, kind, renderer, title) in atlas-styles/.

Exit codes: 0 success · 1 validation/build/export/QA failed · 2 usage / not implemented
`;

function parseOptions(args) {
  const opts = {
    json: false,
    root: null,
    dataRoot: null,
    recipesRoot: null,
    layersRoot: null,
    stylesRoot: null,
    out: null,
    width: null,
    height: null,
    filename: null,
    template: null,
    force: false,
    id: null,
    title: null,
    description: null,
    publisher: null,
    sourceTitle: null,
    sourceUrl: null,
    license: null,
    licenseUrl: null,
    attribution: null,
    version: null,
    accessedAt: null,
    crs: null,
    format: null,
    geometryTypes: null,
    featureIdField: null,
    bounds: null,
    redistributable: false,
    positionals: [],
  };
  const valueOptions = {
    '--root': 'root',
    '--data-root': 'dataRoot',
    '--recipes-root': 'recipesRoot',
    '--layers-root': 'layersRoot',
    '--styles-root': 'stylesRoot',
    '--out': 'out',
    '--filename': 'filename',
    '--template': 'template',
    '--id': 'id',
    '--title': 'title',
    '--description': 'description',
    '--publisher': 'publisher',
    '--source-title': 'sourceTitle',
    '--source-url': 'sourceUrl',
    '--license': 'license',
    '--license-url': 'licenseUrl',
    '--attribution': 'attribution',
    '--version': 'version',
    '--accessed-at': 'accessedAt',
    '--crs': 'crs',
    '--format': 'format',
    '--geometry-types': 'geometryTypes',
    '--feature-id-field': 'featureIdField',
    '--bounds': 'bounds',
    '--redistributable': 'redistributable',
  };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--json') opts.json = true;
    else if (arg === '--force') opts.force = true;
    else if (arg === '--width') opts.width = Number(args[++i]);
    else if (arg === '--height') opts.height = Number(args[++i]);
    else if (arg in valueOptions) {
      const raw = args[++i];
      if (raw === undefined) throw new Error(`missing value for ${arg}`);
      opts[valueOptions[arg]] = raw;
    } else if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg.startsWith('-')) throw new Error(`unknown option: ${arg}`);
    else opts.positionals.push(arg);
  }
  for (const key of ['root', 'dataRoot', 'recipesRoot', 'layersRoot', 'stylesRoot', 'out', 'filename', 'template', 'id', 'title', 'publisher', 'sourceUrl', 'license', 'licenseUrl', 'attribution', 'version', 'accessedAt', 'crs', 'format', 'geometryTypes', 'featureIdField', 'bounds']) {
    if (key in opts && opts[key] !== null && !opts[key]) {
      throw new Error(`missing value for --${key.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}`);
    }
  }
  for (const key of ['width', 'height']) {
    if (opts[key] !== null && (!Number.isFinite(opts[key]) || opts[key] <= 0)) {
      throw new Error(`--${key} must be a positive number`);
    }
  }
  return opts;
}

function printValidateHuman(result, io) {
  const target = result.specPath;
  if (result.ok) {
    io.stdout.write(`PASS ${target}\n`);
    if (result.summary) {
      io.stdout.write(`  id: ${result.summary.specId} — ${result.summary.title}\n`);
      io.stdout.write(`  layers: ${result.summary.layers} · recipes: ${result.summary.recipes.join(', ') || '(none)'}\n`);
      io.stdout.write(`  datasets: ${result.summary.datasets.join(', ') || '(none)'}\n`);
      io.stdout.write(`  outputs: ${result.summary.outputs.join(', ') || '(none)'}\n`);
    }
    for (const warning of result.warnings) {
      io.stderr.write(`WARN [${warning.code}] ${warning.path} — ${warning.message}\n`);
    }
    return;
  }
  io.stderr.write(`FAIL ${target}\n`);
  for (const error of result.errors) {
    io.stderr.write(`  [${error.code}] ${error.path} — ${error.message}\n`);
  }
  for (const warning of result.warnings) {
    io.stderr.write(`WARN [${warning.code}] ${warning.path} — ${warning.message}\n`);
  }
}

export async function runCli(argv, io = { stdout: process.stdout, stderr: process.stderr }) {
  const [command, ...rest] = argv;
  if (!command || command === '--help' || command === '-h' || command === 'help') {
    io.stdout.write(HELP);
    return 0;
  }
  if (command === '--version' || command === '-v') {
    io.stdout.write(`${VERSION}\n`);
    return 0;
  }

  let opts;
  try {
    opts = parseOptions(rest);
  } catch (error) {
    io.stderr.write(`error: ${error.message}\n\n${HELP}`);
    return 2;
  }
  if (opts.help) {
    io.stdout.write(HELP);
    return 0;
  }

  if (command === 'validate') {
    if (opts.positionals.length !== 1) {
      io.stderr.write('error: validate expects exactly one spec.json path\n');
      return 2;
    }
    const specPath = path.resolve(process.cwd(), opts.positionals[0]);
    const result = validateSpecFile(specPath, {
      root: opts.root || undefined,
      dataRoot: opts.dataRoot || undefined,
      recipesRoot: opts.recipesRoot || undefined,
      layersRoot: opts.layersRoot || undefined,
      stylesRoot: opts.stylesRoot || undefined,
    });
    if (opts.json) io.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    else printValidateHuman(result, io);
    return result.ok ? 0 : 1;
  }

  if (command === 'init') {
    const { runInit } = await import('./toolkit.mjs');
    return runInit(opts, io);
  }

  if (command === 'add-data') {
    const { runAddData } = await import('./toolkit.mjs');
    return runAddData(opts, io);
  }

  if (command === 'list-templates') {
    const { listTemplateNames } = await import('./toolkit.mjs');
    const names = listTemplateNames();
    if (opts.json) io.stdout.write(`${JSON.stringify({ ok: true, templates: names }, null, 2)}\n`);
    else for (const name of names) io.stdout.write(`${name}\n`);
    return 0;
  }

  if (command === 'list-datasets') {
    const result = loadRegistry({
      dataRoot: opts.dataRoot || (opts.root ? path.resolve(opts.root, 'atlas-data') : undefined),
    });
    if (!result.ok) {
      if (opts.json) io.stdout.write(`${JSON.stringify({ ok: false, errors: result.errors }, null, 2)}\n`);
      else for (const error of result.errors) io.stderr.write(`FAIL [${error.code}] ${error.message}\n`);
      return 1;
    }
    const datasets = result.registry.datasets.map((entry) => ({
      id: entry.id,
      title: entry.title,
      format: entry.format,
      geometryTypes: entry.geometryTypes,
      version: entry.version,
      license: entry.license.name,
      path: entry.path,
    }));
    if (opts.json) io.stdout.write(`${JSON.stringify({ ok: true, datasets }, null, 2)}\n`);
    else {
      for (const item of datasets) {
        io.stdout.write(`${item.id}\t${item.format}\t${item.geometryTypes.join('/')}\t${item.title}\n`);
      }
    }
    return 0;
  }

  if (command === 'list-layers') {
    const result = loadLayers({
      layersRoot: opts.layersRoot || (opts.root ? path.resolve(opts.root, 'atlas-layers') : undefined),
    });
    if (!result.ok) {
      if (opts.json) io.stdout.write(`${JSON.stringify({ ok: false, errors: result.errors }, null, 2)}\n`);
      else for (const error of result.errors) io.stderr.write(`FAIL [${error.code}] ${error.message}\n`);
      return 1;
    }
    const layers = result.layers.map((pkg) => ({
      id: pkg.id,
      title: pkg.title,
      recipe: pkg.recipe,
      dataset: pkg.data.dataset,
      scope: pkg.scope || 'regional',
      toggleable: pkg.toggleable === true,
      tags: pkg.tags || [],
    }));
    if (opts.json) io.stdout.write(`${JSON.stringify({ ok: true, layers }, null, 2)}\n`);
    else {
      for (const item of layers) {
        const title = item.title && typeof item.title === 'object' ? item.title.zh || Object.values(item.title)[0] : item.title;
        io.stdout.write(`${item.id}\t${item.recipe}\t${item.dataset}\t${item.scope}\t${item.toggleable ? 'toggle' : 'fixed'}\t${title}\n`);
      }
    }
    return 0;
  }

  if (command === 'list-styles') {
    const result = loadStyles({
      stylesRoot: opts.stylesRoot || (opts.root ? path.resolve(opts.root, 'atlas-styles') : undefined),
    });
    if (!result.ok) {
      if (opts.json) io.stdout.write(`${JSON.stringify({ ok: false, errors: result.errors }, null, 2)}\n`);
      else for (const error of result.errors) io.stderr.write(`FAIL [${error.code}] ${error.message}\n`);
      return 1;
    }
    const styles = result.styles.map((style) => ({
      id: style.id,
      kind: style.kind,
      title: style.title,
      description: style.description,
      renderer: style.renderer || 'map-atlas',
      extends: style.extends || null,
      basemap: style.basemap || null,
      tokens: style.kind === 'map' ? style.tokens : undefined,
    }));
    if (opts.json) io.stdout.write(`${JSON.stringify({ ok: true, styles }, null, 2)}\n`);
    else {
      for (const style of styles) {
        const title = style.title && typeof style.title === 'object' ? style.title.zh || Object.values(style.title)[0] : style.title;
        const base = style.extends ? ` <- ${style.extends}` : '';
        io.stdout.write(`${style.id}\t${style.kind}\t${style.renderer}\t${title}${base}\n`);
      }
    }
    return 0;
  }

  if (command === 'list-recipes') {
    const result = loadRecipes({
      recipesRoot: opts.recipesRoot || (opts.root ? path.resolve(opts.root, 'atlas-recipes') : undefined),
    });
    if (!result.ok) {
      if (opts.json) io.stdout.write(`${JSON.stringify({ ok: false, errors: result.errors }, null, 2)}\n`);
      else for (const error of result.errors) io.stderr.write(`FAIL [${error.code}] ${error.message}\n`);
      return 1;
    }
    const recipes = [...result.byId.values()].map((recipe) => ({
      id: recipe.id,
      version: recipe.version,
      status: recipe.status,
      geometryTypes: recipe.geometryTypes,
      title: recipe.title,
    }));
    if (opts.json) io.stdout.write(`${JSON.stringify({ ok: true, recipes }, null, 2)}\n`);
    else {
      for (const item of recipes) {
        io.stdout.write(`${item.id}\tv${item.version}\t${item.geometryTypes.join('/')}\t${item.title}\n`);
      }
    }
    return 0;
  }

  if (['build', 'export', 'qa'].includes(command)) {
    if (opts.positionals.length !== 1) {
      io.stderr.write(`error: ${command} expects exactly one spec.json path\n`);
      return 2;
    }
    const specPath = path.resolve(process.cwd(), opts.positionals[0]);
    const shared = {
      root: opts.root || undefined,
      dataRoot: opts.dataRoot || undefined,
      recipesRoot: opts.recipesRoot || undefined,
      layersRoot: opts.layersRoot || undefined,
      stylesRoot: opts.stylesRoot || undefined,
      outRoot: opts.out || undefined,
    };
    try {
      if (command === 'build') {
        const { buildSpec } = await import('./engine/build.mjs');
        const result = await buildSpec(specPath, shared);
        if (opts.json) io.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
        else {
          io.stdout.write(`BUILT ${result.specId}\n`);
          io.stdout.write(`  web: ${result.indexPath}\n`);
          io.stdout.write(`  basemap: ${result.basemap} · theme: ${result.theme} · outputs: ${result.outputs.join(', ')}\n`);
          for (const layer of result.layers) {
            io.stdout.write(`  layer ${layer.id} (${layer.recipe}): ${JSON.stringify(layer.stats)}\n`);
          }
        }
        return 0;
      }
      if (command === 'export') {
        const { exportSpec } = await import('./engine/export.mjs');
        const result = await exportSpec(specPath, { ...shared, width: opts.width, height: opts.height, filename: opts.filename });
        if (opts.json) io.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
        else {
          io.stdout.write(`EXPORTED ${result.specId}\n`);
          io.stdout.write(`  png: ${result.outputPath} (${result.pixelSize ? `${result.pixelSize.width}x${result.pixelSize.height}` : 'unknown size'})\n`);
        }
        return 0;
      }
      const { qaSpec } = await import('./engine/qa.mjs');
      const result = await qaSpec(specPath, shared);
      if (opts.json) io.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      else {
        for (const check of result.checks) {
          if (check.name.endsWith(': state')) continue;
          io.stdout.write(`${check.pass ? 'PASS' : 'FAIL'}  ${check.name}${check.detail ? ` — ${check.detail}` : ''}\n`);
        }
        const visibleChecks = result.checks.filter((c) => !c.name.endsWith(': state'));
        io.stdout.write(`QA ${result.ok ? 'PASS' : 'FAIL'} ${result.specId} · ${visibleChecks.filter((c) => c.pass).length}/${visibleChecks.length} checks · report: ${result.reportPath}\n`);
      }
      return result.ok ? 0 : 1;
    } catch (error) {
      if (error && error.code === 'SPEC_INVALID' && error.validation) {
        if (opts.json) io.stdout.write(`${JSON.stringify({ ok: false, errors: error.validation.errors }, null, 2)}\n`);
        else {
          io.stderr.write(`FAIL ${specPath}\n`);
          for (const item of error.validation.errors) io.stderr.write(`  [${item.code}] ${item.path} — ${item.message}\n`);
        }
        return 1;
      }
      io.stderr.write(`${command}: ${error && error.message ? error.message : error}\n`);
      return 2;
    }
  }

  io.stderr.write(`error: unknown command "${command}"\n\n${HELP}`);
  return 2;
}
