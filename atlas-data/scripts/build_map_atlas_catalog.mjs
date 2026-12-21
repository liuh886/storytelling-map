#!/usr/bin/env node
/*
 * Generate map-atlas/catalog-data.js from the frozen v1.0 registries.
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
import { loadStyles } from '../../atlas-engine/src/styles.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'map-atlas/catalog-data.js');
const CHECK = process.argv.includes('--check');

const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

const GROUPS = [
  {
    id: 'base', zh: '通用底图', en: 'Base layers',
    desc: '国界、陆地、经纬网与全球河流；参数绑定 @land / @boundary / @muted / @river，随风格自动换色。',
    ids: ['europe-countries-outline', 'europe-countries-land', 'world-countries-land', 'europe-graticule', 'world-graticule', 'world-rivers'],
  },
  {
    id: 'coastal', zh: '沿海城市', en: 'Coastal showcase',
    desc: '中国沿海城市图集的 13 个图层包：底图、经济、人口趋势、方言、气泡、流线与引线标注；三个图版交叉叠加。',
    ids: [
      'coastal-china-bathymetry', 'china-provinces-base', 'coastal-china-graticule',
      'coastal-china-city-economy', 'coastal-china-city-trend', 'coastal-china-city-language',
      'coastal-china-population-bubbles', 'coastal-china-hubs', 'coastal-china-flows',
      'coastal-china-base-labels', 'coastal-china-economy-callouts',
      'coastal-china-people-callouts', 'coastal-china-culture-callouts',
    ],
  },
  {
    id: 'global-energy', zh: '全球能源', en: 'Global energy',
    desc: '2026-12-21 全球油气与能源转型图层：GEM 全球油气开采区（7,454，覆盖 94 国）、ETOPO1 0.1° TZ 浅水栅格、GEM 全球地热项目、CCUS Policy Hub 全球 CCS 项目，以及默认关闭的全球灯光（NASA 2012）、全球碳排放强度（OWID 2022）与全球碳流向（净贸易隐含碳配对示意）；均可单独开关叠加。',
    ids: ['oil-gas-extraction-world', 'global-tz-shallow-water', 'global-geothermal-projects', 'global-ccus-facilities', 'world-night-lights', 'world-carbon-intensity', 'global-carbon-trade-flows'],
  },
  {
    id: 'geothermal', zh: '地热专题', en: 'Geothermal',
    desc: 'OceanHub 欧洲地热图：热流栅格、沉积盆地、项目符号与引线标注。',
    ids: ['geothermal-heatflow', 'geothermal-basins', 'geothermal-sites', 'geothermal-labels'],
  },
  {
    id: 'tz-europe', zh: 'TZ 欧洲', en: 'TZ Europe',
    desc: '欧洲 TZ 机会图：1′ 水深、0–5 m 极浅水带、项目区块与标注。',
    ids: ['tz-bathymetry-europe', 'tz-shallow-europe', 'tz-projects-europe', 'tz-labels-europe'],
  },
  {
    id: 'tz-world', zh: 'TZ 全球', en: 'TZ World',
    desc: '可叠到任意世界地图的全球 TZ 能力：0.1° 水深（Web Mercator 行距预校正）、0.6° 浅水带与 44 个示意项目多边形。',
    ids: ['tz-bathymetry-world', 'tz-shallow-world', 'tz-projects-world'],
  },
  {
    id: 'cee', zh: '中东欧 / 乌克兰', en: 'CEE / Ukraine',
    desc: '含油气盆地、主干输气走廊、油气田/储气库/3D 区块与引线标注。',
    ids: ['cee-basins', 'cee-pipelines', 'cee-points', 'cee-labels'],
  },
  {
    id: 'legacy', zh: '早期试点', en: 'Early pilots (archive)',
    desc: '早期 OceanHub 与 225 试点核心层，保留为可叠加资产与回归样例。',
    ids: ['oceanhub-opportunity-countries', 'oceanhub-opportunity-points', 'me-market-score', 'me-market-anchors'],
  },
  {
    id: 'demo', zh: '示例', en: 'Demo',
    desc: '入门与单测示例层。',
    ids: ['world-population-choropleth'],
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
  const layerReg = readJson('atlas-layers/registry.json');
  const styleReg = readJson('atlas-styles/registry.json');
  const datasetReg = readJson('atlas-data/registry.json');
  const styleResult = loadStyles({ stylesRoot: path.join(ROOT, 'atlas-styles') });
  if (!styleResult.ok) throw new Error('styles registry invalid: ' + JSON.stringify(styleResult.errors));

  const layerById = new Map(layerReg.layers.map((l) => [l.id, l]));
  const seen = new Set();
  const groups = GROUPS.map((g) => {
    for (const id of g.ids) {
      if (!layerById.has(id)) throw new Error(`group ${g.id} references unknown layer ${id}`);
      if (seen.has(id)) throw new Error(`layer ${id} assigned to more than one group`);
      seen.add(id);
    }
    return { id: g.id, zh: g.zh, en: g.en, desc: g.desc, count: g.ids.length };
  });
  const unassigned = layerReg.layers.filter((l) => !seen.has(l.id)).map((l) => l.id);
  if (unassigned.length) throw new Error('layers not assigned to any group: ' + unassigned.join(', '));

  const groupOf = new Map();
  for (const g of GROUPS) for (const id of g.ids) groupOf.set(id, g.id);

  const layers = layerReg.layers.map((l) => {
    const legendItems = Array.isArray(l.legend?.items) ? l.legend.items : [];
    return {
      id: l.id,
      group: groupOf.get(l.id),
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

  const formats = {};
  for (const d of datasetReg.datasets || []) formats[d.format] = (formats[d.format] || 0) + 1;

  return {
    version: 'v1.0-catalog',
    counts: {
      layers: layers.length,
      styles: styles.length,
      mapStyles: styles.filter((s) => s.kind === 'map').length,
      stageStyles: styles.filter((s) => s.kind === 'stage').length,
      recipes: recipes.length,
      datasets: (datasetReg.datasets || []).length,
    },
    datasetFormats: formats,
    groups,
    layers,
    styles,
    recipes,
  };
}

function serialize(catalog) {
  const json = JSON.stringify(catalog, null, 2);
  return `/* Generated by atlas-data/scripts/build_map_atlas_catalog.mjs — do not edit by hand. */\nwindow.MAP_ATLAS_CATALOG = ${json};\n`;
}

const content = serialize(buildCatalog());
if (CHECK) {
  const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  if (current !== content) {
    console.error('map-atlas/catalog-data.js is out of date — run: node atlas-data/scripts/build_map_atlas_catalog.mjs');
    process.exit(1);
  }
  console.log('map-atlas/catalog-data.js is up to date');
} else {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, content, 'utf8');
  console.log(`wrote ${path.relative(ROOT, OUT)} (${Math.round(content.length / 1024)} KB)`);
}
