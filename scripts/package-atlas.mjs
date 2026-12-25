// Assemble a standalone release without touching the editorial showcase or working builds.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { buildSpec } from '../atlas-engine/src/engine/build.mjs';
import specs from '../atlas-engine/release-specs.json' with { type: 'json' };

const root = path.resolve(import.meta.dirname, '..');
const outIndex = process.argv.indexOf('--out');
if (outIndex >= 0 && !process.argv[outIndex + 1]) throw new Error('Pass a file path after --out');
const outFile = outIndex >= 0 ? path.resolve(process.argv[outIndex + 1]) : null;
const engine = JSON.parse(fs.readFileSync(path.join(root, 'atlas-engine/package.json'), 'utf8'));
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-build-'));
const parent = path.join(root, 'atlas-output', 'releases');
fs.mkdirSync(parent, { recursive: true });
const stage = fs.mkdtempSync(path.join(parent, '.staging-'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value) + '\n';
const files = {};
const maps = [];
const registry = JSON.parse(fs.readFileSync(path.join(root, 'atlas-data/registry.json')));
const datasets = new Map(registry.datasets.map(entry => [entry.id, entry]));
const credits = new Map();
let inputBytes = 0;
function write(name, bytes) {
  const digest = hash(bytes);
  if (Object.hasOwn(files, name)) {
    if (files[name] !== digest) throw new Error('Conflicting assets: ' + name);
    return;
  }
  const file = path.join(stage, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes, { flag: 'wx' });
  files[name] = digest;
}
function share(bytes, ext) {
  const name = 'shared/' + hash(bytes).slice(0, 24) + ext;
  write(name, bytes);
  return '../' + name;
}
try {
  for (const key of specs) {
    const { webDir, specId } = await buildSpec(path.join(root, 'atlas-engine/specs', key + '.spec.json'), { outRoot: scratch, compact: true });
    if (!/^[a-z0-9-]+$/.test(specId) || maps.some(map => map.id === specId)) throw new Error('Bad release id ' + specId);
    const read = name => {
      const bytes = fs.readFileSync(path.join(webDir, name));
      inputBytes += bytes.length;
      return bytes;
    };
    let html = read('index.html').toString();
    for (const name of fs.readdirSync(path.join(webDir, 'assets')).sort()) {
      const bytes = read('assets/' + name);
      if (!name.includes('.' + hash(bytes).slice(0, 16) + '.')) throw new Error('Asset hash mismatch ' + name);
      write('assets/' + name, bytes);
      html = html.replaceAll('./assets/' + name, '../assets/' + name);
    }
    const doc = JSON.parse(read('data/map.json'));
    for (const source of doc.sources) {
      const entry = datasets.get(source.id);
      if (!entry?.license?.attribution?.trim() || !entry.license.redistributable) {
        throw new Error('Missing attribution or redistribution flag: ' + source.id);
      }
      if (!credits.has(source.id)) credits.set(source.id, []);
      credits.get(source.id).push(specId);
    }
    const byPath = new Map();
    function resource(url) {
      if (!/^\.\/data\/[\w.-]+$/.test(url)) throw new Error('Non-local resource: ' + url);
      if (!byPath.has(url)) byPath.set(url, share(read(url), path.extname(url)));
      return byPath.get(url);
    }
    for (const layer of doc.layers) {
      if (layer.recipe === 'raster') {
        layer.render.image = resource(layer.render.image);
        const variants = layer.render.projectionImages || {};
        for (const id of Object.keys(variants)) variants[id] = resource(variants[id]);
      } else if (layer.dataUrl) {
        layer.dataUrl = resource(layer.dataUrl);
      } else if (layer.initialUrl) {
        layer.initialUrl = resource(layer.initialUrl);
      } else {
        const bytes = json(layer.data);
        if (bytes.length > 32768) {
          layer.initialUrl = share(bytes, '.json');
          delete layer.data;
        }
      }
    }
    const card = doc.infoCard || doc.cityCard;
    if (card?.detailsUrl) card.detailsUrl = resource(card.detailsUrl);
    if (doc.basemap.file) doc.basemap.file = resource(doc.basemap.file);
    if (doc.vectorFields?.fields && typeof doc.vectorFields.fields === 'object') {
      for (const field of Object.values(doc.vectorFields.fields)) {
        if (field?.global?.file) field.global.file = resource(field.global.file);
        if (Array.isArray(field?.regions)) {
          for (const region of field.regions) {
            if (region?.file) region.file = resource(region.file);
          }
        }
      }
    }
    const manifest = json(doc);
    const name = 'map.' + hash(manifest).slice(0, 16) + '.json';
    write(specId + '/' + name, manifest);
    write(specId + '/index.html', html.replace('./data/map.json', './' + name));
    maps.push({ id: specId, title: doc.spec.title.zh || doc.spec.title, path: specId + '/index.html' });
  }
  const escape = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const attribution = [...credits].map(([id, ids]) => {
    const { title, license, source, version } = datasets.get(id);
    return [title, version, license.attribution, license.name, license.url, source.url,
      '图版 ' + ids.join(', ')].join('\n');
  }).join('\n\n');
  write('attribution.txt', attribution + '\n');
  write('index.html', `<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Map Atlas · 离线图集</title><style>body{max-width:48em;margin:6vh auto;padding:1em;font:1.1em/1.6 system-ui;color:#183443;background:#faf9f4}a{display:block;padding:.75em 0;color:#075666;border-top:1px solid #c6d1cc;text-decoration:none}a:hover{text-decoration:underline}</style>
<h1>Map Atlas · 离线图集</h1><nav>${maps.map(map => '<a href="' + map.path + '">' + escape(map.title) + '</a>').join('\n')}</nav><footer><a href="attribution.txt">数据来源与署名</a></footer></html>\n`);
  const release = json({
    releaseVersion: 1,
    engine: { name: engine.name, version: engine.version },
    maps,
    files,
  });
  const id = hash(release).slice(0, 16);
  const target = path.join(parent, id);
  fs.writeFileSync(path.join(stage, 'release.json'), release);
  if (fs.existsSync(target)) {
    for (const name of [...Object.keys(files), 'release.json']) {
      if (!fs.readFileSync(path.join(stage, name)).equals(fs.readFileSync(path.join(target, name)))) {
        throw new Error('Existing package has changed: ' + name);
      }
    }
  } else fs.renameSync(stage, target);
  const outputBytes = Object.keys(files).reduce((sum, file) => sum + fs.statSync(path.join(target, file)).size, Buffer.byteLength(release));
  const summary = JSON.stringify({ directory: target, maps: maps.length, inputBytes, outputBytes }) + '\n';
  if (outFile) {
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, summary, 'utf8');
  } else {
    process.stdout.write(summary);
  }
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
  fs.rmSync(stage, { recursive: true, force: true });
}
