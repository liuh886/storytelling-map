#!/usr/bin/env node
/*
 * Generate map-atlas/catalog-data.js from the current registries.
 *
 *   node atlas-data/scripts/build_map_atlas_catalog.mjs           # write catalog-data.js
 *   node atlas-data/scripts/build_map_atlas_catalog.mjs --check   # verify file is in sync
 *
 * The generated file is a plain <script> global (window.MAP_ATLAS_CATALOG) so the
 * Map Atlas catalog page works over HTTP, GitHub Pages and local file:// alike.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLayers } from '../../atlas-engine/src/layers.mjs';
import { auditDatasets } from './lib-data-audit.mjs';
import { loadStyles } from '../../atlas-engine/src/styles.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'map-atlas/catalog-data.js');
const CHECK = process.argv.includes('--check');

const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

const GROUPS = [
  {
    id: 'base', zh: '通用底图', en: 'Base layers',
    desc: '国界、陆地、经纬网与全球河流；参数绑定 @land / @boundary / @muted / @river，随风格自动换色。',
  },
  {
    id: 'coastal', zh: '沿海城市', en: 'Coastal showcase',
    desc: '中国沿海城市图集涵盖底图、经济、人口趋势、方言、气泡、流线与引线标注；三个图版交叉叠加。',
  },
  {
    id: 'global-energy', zh: '全球能源', en: 'Global energy',
    desc: '2026-12-21 全球油气与能源转型图层：GEM 全球油气开采区（7,454，覆盖 94 国）、ETOPO1 0.1° TZ 浅水栅格、GEM 全球地热项目、CCUS Policy Hub 全球 CCS 项目，以及默认关闭的全球灯光（NASA 2012）、全球碳排放强度（OWID 2022）与全球碳流向（净贸易隐含碳配对示意）；均可单独开关叠加。',
  },
  {
    id: 'geothermal', zh: '地热专题', en: 'Geothermal',
    desc: 'OceanHub 欧洲地热图：热流栅格、沉积盆地、项目符号与引线标注。',
  },
  {
    id: 'tz-europe', zh: 'TZ 欧洲', en: 'TZ Europe',
    desc: '欧洲 TZ 机会图：1′ 水深、0–5 m 极浅水带、项目区块与标注。',
  },
  {
    id: 'tz-world', zh: 'TZ 全球', en: 'TZ World',
    desc: '可叠到任意世界地图的全球 TZ 能力：0.1° 水深（Web Mercator 行距预校正）、0.1° 浅水带与 44 个示意项目多边形。',
  },
  {
    id: 'cee', zh: '中东欧 / 乌克兰', en: 'CEE / Ukraine',
    desc: '含油气盆地、主干输气走廊、油气田/储气库/3D 区块与引线标注。',
  },
  {
    id: 'legacy', zh: '早期试点', en: 'Early pilots (archive)',
    desc: '早期 OceanHub 与 225 试点核心层，保留为可叠加资产与回归样例。',
  },
  {
    id: 'demo', zh: '示例', en: 'Demo',
    desc: '入门与单测示例层。',
  },
];

const STYLE_ORDER = ['atlas-coast', 'atlas-warm', 'silk', 'neutral', 'blueprint', 'terrain', 'mono', 'ocean-dark', 'ocean-light'];
const STYLE_SWATCH_KEYS = ['bg', 'surface', 'accent', 'sea', 'land', 'boundary'];

function textValue(value, locale = 'zh') {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value[locale] ?? value.zh ?? value.en ?? Object.values(value).find((v) => typeof v === 'string') ?? '';
  }
  return value == null ? '' : String(value);
}

function buildCatalog() {
  const layerReg = loadLayers();
  if (!layerReg.ok) throw new Error(JSON.stringify(layerReg.errors));
  const { datasets, markdown } = auditDatasets();
  const datasetIds = new Set(datasets.map(d => d.id));
  const styleResult = loadStyles({ stylesRoot: path.join(ROOT, 'atlas-styles') });
  if (!styleResult.ok) throw new Error('styles registry invalid: ' + JSON.stringify(styleResult.errors));

  const groups = GROUPS.map(group => ({ ...group, count: 0 }));
  const byGroup = new Map(groups.map(group => [group.id, group]));
  if (byGroup.size !== groups.length) throw new Error('Duplicate catalog group');
  for (const layer of layerReg.layers) {
    const group = byGroup.get(layer.catalogGroup);
    if (!group) throw new Error(`Missing or unknown catalogGroup for ${layer.id}`);
    if (!datasetIds.has(layer.data.dataset)) throw new Error(`Unknown dataset for ${layer.id}`);
    group.count++;
  }
  for (const group of groups) if (!group.count) throw new Error('Empty group: ' + group.id);

  const layers = layerReg.layers.map((l) => {
    const legendItems = Array.isArray(l.legend?.items) ? l.legend.items : [];
    return {
      id: l.id,
      group: l.catalogGroup,
      titleZh: textValue(l.title, 'zh') || l.id,
      titleEn: textValue(l.title, 'en') || '',
      descZh: textValue(l.description, 'zh'),
      descEn: textValue(l.description, 'en'),
      recipe: l.recipe || '',
      dataset: l.data?.dataset || '',
      toggleable: l.toggleable === true,
      scope: l.scope || '',
      tags: l.tags || [],
      legendColors: legendItems.map((item) => item.color).filter(Boolean).slice(0, 6),
    };
  });

  const styles = [];
  const mapStyles = styleResult.styles.filter((s) => s.kind === 'map');
  const orderedStyles = [
    ...STYLE_ORDER.map((id) => mapStyles.find((s) => s.id === id)).filter(Boolean),
    ...mapStyles.filter((s) => !STYLE_ORDER.includes(s.id)),
  ];
  for (const s of orderedStyles) {
    styles.push({
      id: s.id,
      kind: 'map',
      titleZh: textValue(s.title, 'zh') || s.id,
      titleEn: textValue(s.title, 'en') || '',
      descZh: textValue(s.description, 'zh'),
      descEn: textValue(s.description, 'en'),
      extends: s.extends || '',
      swatches: Object.fromEntries(STYLE_SWATCH_KEYS.map((key) => [key, s.tokens?.[key] || ''])),
    });
  }
  for (const s of styleResult.styles.filter((x) => x.kind === 'stage')) {
    styles.push({
      id: s.id,
      kind: 'stage',
      titleZh: textValue(s.title, 'zh') || s.id,
      titleEn: textValue(s.title, 'en') || '',
      descZh: textValue(s.description, 'zh'),
      descEn: textValue(s.description, 'en'),
      extends: s.extends || '',
      swatches: {},
    });
  }

  const recipeFiles = fs.readdirSync(path.join(ROOT, 'atlas-recipes')).filter((f) => f.endsWith('.json')).sort();
  const recipes = recipeFiles.map((f) => {
    const r = readJson(`atlas-recipes/${f}`);
    return { id: r.id, title: r.title || r.id, status: r.status || '', geometryTypes: r.geometryTypes || [] };
  });

  const recipeIds = new Set(recipes.map(r => r.id));
  for (const layer of layers) {
    if (!recipeIds.has(layer.recipe)) throw new Error('Unknown recipe for ' + layer.id);
  }
  const formats = {};
  for (const d of datasets) formats[d.format] = (formats[d.format] || 0) + 1;

  const html = fs.readFileSync(path.join(ROOT, 'map-atlas/index.html'), 'utf8');
  const plates = [...html.matchAll(/data-plates="([^"]+)"/g)].flatMap(match => match[1].trim().split(/\s+/));
  if (!plates.length || new Set(plates).size !== plates.length) throw new Error('Empty or duplicate plate list');
  for (const id of plates) {
    if (!/^[a-z0-9-]+$/.test(id) || !['pilots', 'examples'].some(folder =>
      fs.existsSync(path.join(ROOT, 'atlas-engine/specs', folder, id + '.spec.json')))) {
      throw new Error('Missing catalog plate spec: ' + id);
    }
  }
  const catalog = {
    version: 'v1.0-catalog',
    counts: {
      works: plates.length,
      layers: layers.length,
      styles: styles.length,
      mapStyles: styles.filter((s) => s.kind === 'map').length,
      stageStyles: styles.filter((s) => s.kind === 'stage').length,
      recipes: recipes.length,
      datasets: datasets.length,
    },
    datasetFormats: formats,
    groups,
    layers,
    styles,
    recipes,
  };
  return { catalog, markdown };
}

function serialize(catalog) {
  const json = JSON.stringify(catalog, null, 2);
  return `/* Generated by atlas-data/scripts/build_map_atlas_catalog.mjs — do not edit by hand. */\nwindow.MAP_ATLAS_CATALOG = ${json};\n`;
}

const { catalog, markdown } = buildCatalog();
for (const [file, content] of [
  [OUT, serialize(catalog)],
  [path.join(ROOT, 'atlas-data/DATA_AUDIT.md'), markdown],
]) {
  const name = path.relative(ROOT, file);
  if (CHECK) {
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') !== content) {
      console.error(`${name} is out of date. Run node atlas-data/scripts/build_map_atlas_catalog.mjs`);
      process.exitCode = 1;
    } else console.log(name + ' is up to date');
  } else {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content, 'utf8');
    console.log(`wrote ${name} (${Math.round(content.length / 1024)} KB)`);
  }
}
