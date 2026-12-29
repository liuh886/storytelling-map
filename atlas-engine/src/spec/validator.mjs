import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CARD_LAYOUTS_ROOT, DATA_ROOT, LAYERS_ROOT, MAP_SPEC_SCHEMA_PATH, RECIPES_ROOT, REPO_ROOT, STYLES_ROOT } from '../paths.mjs';
import { resolveSpecLayers } from '../layers.mjs';
import { supportsBasemap, projectionById } from '../engine/browser/projections.js';
import { collectTokenRefs, loadStyles, normalizeTokenName, resolveSpecTheme, tokenMap } from '../styles.mjs';
import { loadRegistry, resolveDatasetPath } from '../data/registry.mjs';
import { loadRecipes } from '../recipes.mjs';
import { ajvErrorsToItems, createAjv, pointerToPath, readJsonFile } from './ajv.mjs';

const DATASET_GEOMETRY = new Set([
  'Point',
  'MultiPoint',
  'LineString',
  'MultiLineString',
  'Polygon',
  'MultiPolygon',
]);

function joinPath(base, instancePath) {
  const rel = pointerToPath(instancePath);
  if (rel === '(root)') return base;
  return rel.startsWith('[') ? `${base}${rel}` : `${base}.${rel}`;
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function inspectDataset(entry, { root, cache, errors }) {
  if (cache.has(entry.id)) return cache.get(entry.id);

  const filePath = resolveDatasetPath(entry, root);
  const info = {
    entry,
    filePath,
    exists: fs.existsSync(filePath),
    featureCount: null,
    geometryTypes: new Set(),
    propertyKeys: new Set(),
    features: [],
    error: false,
  };
  cache.set(entry.id, info);
  if (!info.exists) {
    errors.push({
      code: 'DATASET_FILE_MISSING',
      path: `datasets.${entry.id}.path`,
      message: `file not found: ${entry.path}`,
    });
    info.error = true;
    return info;
  }

  const stat = fs.statSync(filePath);
  if (typeof entry.sizeBytes === 'number' && stat.size !== entry.sizeBytes) {
    errors.push({
      code: 'DATASET_SIZE_MISMATCH',
      path: `datasets.${entry.id}.sizeBytes`,
      message: `expected ${entry.sizeBytes} bytes, found ${stat.size} bytes`,
    });
    info.error = true;
  }
  if (entry.checksum && entry.checksum.algorithm === 'sha256') {
    const actual = sha256File(filePath);
    if (actual !== entry.checksum.value) {
      errors.push({
        code: 'DATASET_CHECKSUM_MISMATCH',
        path: `datasets.${entry.id}.checksum`,
        message: `expected sha256 ${entry.checksum.value}, found ${actual}`,
      });
      info.error = true;
    }
  }

  if (entry.format === 'raster') {
    const bounds = entry.bounds;
    if (
      !Array.isArray(bounds) ||
      bounds.length !== 4 ||
      bounds.some((value) => typeof value !== 'number' || !Number.isFinite(value)) ||
      bounds[0] >= bounds[2] ||
      bounds[1] >= bounds[3]
    ) {
      errors.push({
        code: 'DATASET_RASTER_BOUNDS_INVALID',
        path: `datasets.${entry.id}.bounds`,
        message: 'raster dataset requires bounds [west, south, east, north] with west<east and south<north',
      });
      info.error = true;
    }
    info.isRaster = true;
    return info;
  }

  if (entry.format === 'geojson') {
    let geo;
    try {
      geo = readJsonFile(filePath);
    } catch (error) {
      errors.push({
        code: 'DATASET_PARSE_ERROR',
        path: `datasets.${entry.id}.path`,
        message: `invalid GeoJSON: ${error.message}`,
      });
      info.error = true;
      return info;
    }
    if (!geo || geo.type !== 'FeatureCollection' || !Array.isArray(geo.features)) {
      errors.push({
        code: 'DATASET_FORMAT_ERROR',
        path: `datasets.${entry.id}.path`,
        message: 'geojson dataset must be a FeatureCollection with a features array',
      });
      info.error = true;
      return info;
    }
    if (geo.features.length === 0) {
      errors.push({
        code: 'DATASET_FORMAT_ERROR',
        path: `datasets.${entry.id}.path`,
        message: 'FeatureCollection has no features',
      });
      info.error = true;
    }
    info.featureCount = geo.features.length;
    info.features = geo.features;
    for (const feature of geo.features) {
      const type = feature && feature.geometry && feature.geometry.type;
      if (DATASET_GEOMETRY.has(type)) info.geometryTypes.add(type);
      const props = feature && feature.properties;
      if (props && typeof props === 'object') {
        for (const key of Object.keys(props)) info.propertyKeys.add(key);
      }
    }
    if (info.geometryTypes.size === 0) {
      errors.push({
        code: 'DATASET_FORMAT_ERROR',
        path: `datasets.${entry.id}.path`,
        message: 'GeoJSON features have no supported geometry types',
      });
      info.error = true;
    }
  }

  return info;
}

function checkLayerFields(layer, layerIndex, params, datasetInfo, entry, errors) {
  const base = `layers[${layerIndex}]`;
  if (!datasetInfo || !datasetInfo.exists || datasetInfo.error || datasetInfo.propertyKeys.size === 0) return;
  const has = (name) => datasetInfo.propertyKeys.has(name);
  const requireField = (name, fieldPath, label) => {
    if (typeof name !== 'string' || !name) return;
    if (!has(name)) {
      errors.push({
        code: 'DATASET_FIELD_MISSING',
        path: `${base}.${fieldPath}`,
        message: `${label} "${name}" is not present in dataset "${entry.id}" properties`,
      });
    }
  };

  if (layer.recipe === 'choropleth') {
    requireField(params.valueField, 'params.valueField', 'valueField');
    requireField(params.labelField, 'params.labelField', 'labelField');
    if (typeof params.valueField === 'string' && has(params.valueField)) {
      const numeric = datasetInfo.features.some((feature) => {
        const value = feature?.properties?.[params.valueField];
        return typeof value === 'number' && Number.isFinite(value);
      });
      if (!numeric) {
        errors.push({
          code: 'DATASET_FIELD_NUMERIC_REQUIRED',
          path: `${base}.params.valueField`,
          message: `choropleth valueField "${params.valueField}" has no numeric values in dataset "${entry.id}"`,
        });
      }
    }
  } else if (layer.recipe === 'bubble-cluster') {
    requireField(params.valueField, 'params.valueField', 'valueField');
    requireField(params.labelField, 'params.labelField', 'labelField');
    requireField(params.groupField, 'params.groupField', 'groupField');
    requireField(params.colorField, 'params.colorField', 'colorField');
    requireField(params.latField, 'params.latField', 'latField');
    requireField(params.lonField, 'params.lonField', 'lonField');
    const hasPointGeometry = datasetInfo.geometryTypes.has('Point') || datasetInfo.geometryTypes.has('MultiPoint');
    if (!hasPointGeometry && (!params.latField || !params.lonField)) {
      errors.push({
        code: 'LAYER_GEOMETRY_INCOMPATIBLE',
        path: `${base}.params`,
        message:
          'bubble-cluster needs Point/MultiPoint geometry, or both latField and lonField for a non-point dataset',
      });
    }
  }

  if (layer.recipe === 'polygons' || layer.recipe === 'lines' || layer.recipe === 'symbols') {
    if (typeof params.categoryField === 'string') {
      requireField(params.categoryField, 'params.categoryField', 'categoryField');
    }
  }

  if (layer.recipe === 'labels') {
    requireField(params.textField, 'params.textField', 'textField');
    requireField(params.subField, 'params.subField', 'subField');
    requireField(params.toneField, 'params.toneField', 'toneField');
    requireField(params.sizeField, 'params.sizeField', 'sizeField');
    requireField(params.leaderField, 'params.leaderField', 'leaderField');
    if (Boolean(params.labelLonField) !== Boolean(params.labelLatField)) {
      errors.push({
        code: 'RECIPE_PARAMS_INVALID',
        path: `${base}.params`,
        message: 'labels needs both labelLonField and labelLatField, or neither',
      });
    }
    requireField(params.labelLonField, 'params.labelLonField', 'labelLonField');
    requireField(params.labelLatField, 'params.labelLatField', 'labelLatField');
  }

  if (Array.isArray(layer.tooltip)) {
    layer.tooltip.forEach((item, tooltipIndex) => {
      if (typeof item === 'string') {
        requireField(item, `tooltip[${tooltipIndex}]`, 'tooltip field');
        return;
      }
      const field = item && item.field;
      if (typeof field === 'string') {
        requireField(field, `tooltip[${tooltipIndex}].field`, 'tooltip field');
      } else if (field && typeof field === 'object') {
        for (const [locale, name] of Object.entries(field)) {
          requireField(name, `tooltip[${tooltipIndex}].field.${locale}`, 'tooltip field');
        }
      }
    });
  }
}

function nestedItemKeys(features, field) {
  const keys = new Set();
  let count = 0;
  const source = [field, field + '_en'].filter(Boolean);
  for (const feature of features) {
    for (const name of source) {
      const value = feature?.properties?.[name];
      if (!Array.isArray(value)) continue;
      for (const item of value) {
        if (!item || typeof item !== 'object') continue;
        count += 1;
        for (const key of Object.keys(item)) keys.add(key);
      }
    }
  }
  return { keys, count };
}

function validateCardLayoutFile(layout, errors) {
  const ajv = createAjv();
  ajv.addSchema(readJsonFile(MAP_SPEC_SCHEMA_PATH), 'map-spec');
  const validate = ajv.compile({ $ref: 'map-spec#/$defs/cardLayout' });
  if (validate(layout)) return true;
  for (const error of ajvErrorsToItems(validate.errors, 'CARD_LAYOUT_INVALID')) {
    errors.push({
      ...error,
      path: error.path === '(root)' ? 'cityCard.layout' : `cityCard.layout.${error.path}`,
    });
  }
  return false;
}

function validateCardLayout(layout, { cardKey, card, info, features, errors }) {
  const base = `${cardKey}.layout`;
  const topFields = [card.matchField || 'name', layout.titleField, layout.noteField, ...(layout.subtitle || [])];
  const stats = Array.isArray(layout.stats) ? layout.stats : [];
  const sections = Array.isArray(layout.sections) ? layout.sections : [];
  const lists = Array.isArray(layout.lists) ? layout.lists : [];
  const stories = Array.isArray(layout.stories) ? layout.stories : [];
  const barParts = Array.isArray(layout.bar?.parts) ? layout.bar.parts : [];
  for (const stat of stats) topFields.push(stat.field, stat.fallback);
  for (const section of sections) topFields.push(section.field);
  for (const block of [...lists, ...stories]) topFields.push(block.field);
  for (const part of barParts) topFields.push(part.field);
  for (const field of new Set(topFields.filter(Boolean))) {
    if (!info.error && !info.propertyKeys.has(field) && !info.propertyKeys.has(field + '_en')) {
      errors.push({ code: 'CARD_FIELD_MISSING', path: cardKey, message: `Unknown field "${field}" in ${info.entry.id}` });
    }
  }
  stats.forEach((stat, index) => {
    if (!stat.number || info.error) return;
    const fields = [stat.field, stat.fallback].filter((field) => typeof field === 'string' && field);
    if (!fields.length) return;
    const hasField = fields.some((field) => info.propertyKeys.has(field) || info.propertyKeys.has(field + '_en'));
    if (!hasField) return;
    const numeric = fields.some((field) => features.some((feature) => {
      const value = feature?.properties?.[field];
      return typeof value === 'number' && Number.isFinite(value);
    }));
    if (!numeric) {
      errors.push({
        code: 'CARD_FIELD_NUMERIC_REQUIRED',
        path: `${base}.stats[${index}].field`,
        message: `stat field "${stat.field}" must contain numeric values in ${info.entry.id}`,
      });
    }
  });
  for (const [kind, blocks] of [['lists', lists], ['stories', stories]]) {
    blocks.forEach((block, blockIndex) => {
      const nested = nestedItemKeys(features, block.field);
      if (!nested.count) return;
      const columns = Array.isArray(block.columns) ? block.columns : [];
      columns.forEach((column, columnIndex) => {
        if (!nested.keys.has(column.field) && !nested.keys.has(column.field + '_en')) {
          errors.push({
            code: 'CARD_FIELD_MISSING',
            path: `${base}.${kind}[${blockIndex}].columns[${columnIndex}].field`,
            message: `Unknown nested field "${column.field}" in ${info.entry.id}.${block.field}`,
          });
        }
      });
      if (kind === 'stories' && block.body && !nested.keys.has(block.body) && !nested.keys.has(block.body + '_en')) {
        errors.push({
          code: 'CARD_FIELD_MISSING',
          path: `${base}.stories[${blockIndex}].body`,
          message: `Unknown nested body field "${block.body}" in ${info.entry.id}.${block.field}`,
        });
      }
    });
  }
}

function validateLayerRecipe(layer, layerIndex, recipe, ajv, errors) {
  const base = `layers[${layerIndex}]`;
  let validateParams;
  try {
    validateParams = ajv.compile(recipe.paramsSchema);
  } catch (error) {
    errors.push({
      code: 'RECIPE_SCHEMA_COMPILE_ERROR',
      path: `atlas-recipes/${recipe.file}`,
      message: error.message,
    });
    return false;
  }
  const params = layer.params || {};
  if (!validateParams(params)) {
    for (const err of validateParams.errors || []) {
      const rel = pointerToPath(err.instancePath || '');
      const missing = err.params && err.params.missingProperty ? ` (missing: ${err.params.missingProperty})` : '';
      const extra = err.params && err.params.additionalProperty ? ` (unexpected: ${err.params.additionalProperty})` : '';
      errors.push({
        code: 'RECIPE_PARAMS_INVALID',
        path: rel === '(root)' ? `${base}.params` : `${base}.params.${rel}`,
        message: `${err.message || 'invalid value'}${missing}${extra}`,
      });
    }
  }

  if (layer.recipe === 'choropleth') {
    const scale = params.scale;
    if (scale && scale.type === 'threshold') {
      if (Array.isArray(scale.thresholds) && Array.isArray(scale.colors) && scale.colors.length !== scale.thresholds.length + 1) {
        errors.push({
          code: 'RECIPE_PARAMS_INVALID',
          path: `${base}.params.scale.colors`,
          message: `threshold scale needs thresholds.length + 1 colors (${scale.thresholds.length + 1}), got ${scale.colors.length}`,
        });
      }
      if (
        Array.isArray(scale.thresholds) &&
        scale.thresholds.some((value, index) => index > 0 && value <= scale.thresholds[index - 1])
      ) {
        errors.push({
          code: 'RECIPE_PARAMS_INVALID',
          path: `${base}.params.scale.thresholds`,
          message: 'thresholds must be strictly increasing',
        });
      }
    }
  }
  return true;
}

/**
 * Validate one map.spec.json file.
 * @param {string} specPath absolute or cwd-relative path to spec JSON
 * @param {{root?:string,dataRoot?:string,recipesRoot?:string}} [opts]
 */
export function validateSpecFile(specPath, opts = {}) {
  const root = path.resolve(opts.root || REPO_ROOT);
  const dataRoot = opts.dataRoot ? path.resolve(opts.dataRoot) : opts.root ? path.join(root, 'atlas-data') : DATA_ROOT;
  const recipesRoot = opts.recipesRoot
    ? path.resolve(opts.recipesRoot)
    : opts.root
      ? path.join(root, 'atlas-recipes')
      : RECIPES_ROOT;
  const layersRoot = opts.layersRoot
    ? path.resolve(opts.layersRoot)
    : opts.root
      ? path.join(root, 'atlas-layers')
      : LAYERS_ROOT;
  const stylesRoot = opts.stylesRoot
    ? path.resolve(opts.stylesRoot)
    : opts.root && fs.existsSync(path.join(root, 'atlas-styles', 'registry.json'))
      ? path.join(root, 'atlas-styles')
      : STYLES_ROOT;

  const errors = [];
  const warnings = [];
  const result = {
    ok: false,
    specPath,
    specId: null,
    title: null,
    errors,
    warnings,
    summary: null,
  };

  if (!fs.existsSync(specPath)) {
    errors.push({ code: 'SPEC_FILE_MISSING', path: '(spec)', message: `spec file not found: ${specPath}` });
    return result;
  }

  let spec;
  try {
    spec = readJsonFile(specPath);
  } catch (error) {
    errors.push({ code: 'SPEC_PARSE_ERROR', path: '(spec)', message: error.message });
    return result;
  }

  const ajv = createAjv();
  const validateSpec = ajv.compile(readJsonFile(MAP_SPEC_SCHEMA_PATH));
  if (!validateSpec(spec)) {
    errors.push(...ajvErrorsToItems(validateSpec.errors, 'SPEC_SCHEMA_ERROR'));
    return result;
  }

  result.specId = spec.id;
  const defaultTitle =
    spec.title && typeof spec.title === 'object'
      ? spec.title[spec.i18n?.default || 'zh'] ?? spec.title.zh ?? Object.values(spec.title)[0]
      : spec.title;
  result.title = defaultTitle || '';

  /* ------------------------------ i18n ---------------------------------- */
  const i18n = spec.i18n;
  if (!i18n || !Array.isArray(i18n.locales) || !i18n.locales.includes('zh') || !i18n.locales.includes('en')) {
    errors.push({
      code: 'I18N_LOCALES_REQUIRED',
      path: 'i18n.locales',
      message: 'every map must declare bilingual locales ["zh", "en"] for the language switch',
    });
  } else if (!i18n.locales.includes(i18n.default)) {
    errors.push({
      code: 'I18N_DEFAULT_INVALID',
      path: 'i18n.default',
      message: `default locale "${i18n.default}" must be included in i18n.locales`,
    });
  }

  /* ------------------------- registry & recipes ------------------------- */
  const registryResult = loadRegistry({ dataRoot });
  errors.push(...registryResult.errors);
  const recipesResult = loadRecipes({ recipesRoot });
  errors.push(...recipesResult.errors);
  const stylesResult = loadStyles({ stylesRoot });
  errors.push(...stylesResult.errors);
  const resolvedTheme = resolveSpecTheme(spec, stylesResult);
  errors.push(...resolvedTheme.errors);
  const tokens = resolvedTheme.tokens || {};

  const layerResult = resolveSpecLayers(spec, { layersRoot });
  errors.push(...layerResult.errors);
  const layers = layerResult.layers;
  const registry = registryResult.byId;
  const recipes = recipesResult.byId;
  const datasetCache = new Map();
  const referencedDatasetIds = [];
  const seenDatasetIds = new Set();
  const referencedRecipes = [];

  /* ------------------------------ view ---------------------------------- */
  const [lon, lat] = spec.view.center;
  if (lon < -180 || lon > 180) {
    errors.push({ code: 'VIEW_CENTER_INVALID', path: 'view.center[0]', message: 'longitude must be between -180 and 180' });
  }
  if (lat < -90 || lat > 90) {
    errors.push({ code: 'VIEW_CENTER_INVALID', path: 'view.center[1]', message: 'latitude must be between -90 and 90' });
  }
  const minZoom = spec.view.minZoom ?? 0;
  const maxZoom = spec.view.maxZoom ?? 22;
  if (minZoom > maxZoom) {
    errors.push({ code: 'VIEW_ZOOM_RANGE_INVALID', path: 'view', message: `minZoom (${minZoom}) is greater than maxZoom (${maxZoom})` });
  }
  if (spec.view.zoom < minZoom || spec.view.zoom > maxZoom) {
    errors.push({
      code: 'VIEW_ZOOM_RANGE_INVALID',
      path: 'view.zoom',
      message: `zoom (${spec.view.zoom}) must be within [${minZoom}, ${maxZoom}]`,
    });
  }
  if (spec.view.bounds) {
    const [west, south, east, north] = spec.view.bounds;
    if (west >= east || south >= north || south < -90 || north > 90 || west < -180 || east > 180) {
      errors.push({
        code: 'VIEW_BOUNDS_INVALID',
        path: 'view.bounds',
        message: 'bounds must be [west, south, east, north] with west<east and south<north',
      });
    }
  }

  /* ----------------------------- basemap -------------------------------- */
  const basemap = spec.basemap || (resolvedTheme.style && resolvedTheme.style.basemap);
  if (basemap) {
    if (basemap.mode === 'pmtiles') {
      if (!basemap.dataset) {
        errors.push({ code: 'BASEMAP_DATASET_REQUIRED', path: 'basemap.dataset', message: 'pmtiles basemap requires a dataset id' });
      } else {
        const entry = registry.get(basemap.dataset);
        if (!entry) {
          errors.push({
            code: 'DATASET_NOT_FOUND',
            path: 'basemap.dataset',
            message: `dataset "${basemap.dataset}" is not registered in atlas-data/registry.json`,
          });
        } else if (entry.format !== 'pmtiles') {
          errors.push({
            code: 'BASEMAP_DATASET_FORMAT',
            path: 'basemap.dataset',
            message: `dataset "${basemap.dataset}" must have format "pmtiles"`,
          });
        } else {
          inspectDataset(entry, { root, cache: datasetCache, errors });
          if (!seenDatasetIds.has(entry.id)) {
            seenDatasetIds.add(entry.id);
            referencedDatasetIds.push(entry.id);
          }
        }
      }
    } else if (basemap.mode === 'local-style') {
      if (!basemap.stylePath) {
        errors.push({ code: 'BASEMAP_STYLE_REQUIRED', path: 'basemap.stylePath', message: 'local-style basemap requires stylePath' });
      } else if (/^(?:https?:|file:|data:|\/\/)/i.test(basemap.stylePath.trim())) {
        errors.push({
          code: 'BASEMAP_EXTERNAL_NOT_ALLOWED',
          path: 'basemap.stylePath',
          message: 'remote or non-local style URLs are not allowed in v0.1; cache a local style or use pmtiles',
        });
      } else {
        const styleFile = path.isAbsolute(basemap.stylePath) ? path.resolve(basemap.stylePath) : path.resolve(root, basemap.stylePath);
        const rel = path.relative(path.resolve(root), styleFile);
        if (rel.startsWith('..') || path.isAbsolute(rel)) {
          errors.push({
            code: 'BASEMAP_EXTERNAL_NOT_ALLOWED',
            path: 'basemap.stylePath',
            message: `local style path escapes repository root: ${basemap.stylePath}`,
          });
        } else if (!fs.existsSync(styleFile)) {
          errors.push({ code: 'BASEMAP_STYLE_MISSING', path: 'basemap.stylePath', message: `style file not found: ${basemap.stylePath}` });
        } else {
          try {
            readJsonFile(styleFile);
          } catch (error) {
            errors.push({ code: 'BASEMAP_STYLE_INVALID', path: 'basemap.stylePath', message: `invalid style JSON: ${error.message}` });
          }
        }
      }
    }
  }
  const declaredProjection = spec.view.projection || 'mercator';
  if (!supportsBasemap(projectionById(declaredProjection), basemap?.mode || 'none')) {
    errors.push({
      code: 'PROJECTION_BASEMAP_INCOMPATIBLE',
      path: 'view.projection',
      message: `projection "${declaredProjection}" is not supported with basemap mode "${basemap?.mode || 'none'}"`,
    });
  }

  /* ------------------------------ layers -------------------------------- */
  const layerIds = new Set();
  layers.forEach((layer, index) => {
    const base = `layers[${index}]`;
    if (!layer || typeof layer !== 'object') return;
    if (typeof layer.recipe !== 'string' || !layer.data || typeof layer.data.dataset !== 'string') {
      // Unresolved `use` references already reported by resolveSpecLayers.
      return;
    }
    if (layerIds.has(layer.id)) {
      errors.push({ code: 'LAYER_ID_DUPLICATE', path: `${base}.id`, message: `duplicate layer id "${layer.id}"` });
    } else {
      layerIds.add(layer.id);
    }

    const tokenIndex = tokenMap(tokens);
    for (const ref of collectTokenRefs(layer.params || {}, `${base}.params`)) {
      const key = normalizeTokenName(ref.token.slice(1));
      if (!tokenIndex.has(key)) {
        errors.push({
          code: 'STYLE_TOKEN_UNKNOWN',
          path: ref.path,
          message: `unknown style token "${ref.token}" in style "${resolvedTheme.name || 'default'}"`,
        });
      }
    }

    const recipe = recipes.get(layer.recipe);
    if (!recipe) {
      if (!recipesResult.ok && recipesResult.errors.length) {
        // Avoid a duplicate cascade when the recipe files themselves failed to load.
      } else {
        errors.push({
          code: 'RECIPE_NOT_FOUND',
          path: `${base}.recipe`,
          message: `recipe "${layer.recipe}" is not defined in atlas-recipes/`,
        });
      }
    } else {
      referencedRecipes.push(recipe.id);
      validateLayerRecipe(layer, index, recipe, ajv, errors);
    }

    const entry = registry.get(layer.data.dataset);
    if (!entry) {
      errors.push({
        code: 'DATASET_NOT_FOUND',
        path: `${base}.data.dataset`,
        message: `dataset "${layer.data.dataset}" is not registered in atlas-data/registry.json`,
      });
      return;
    }
    if (!seenDatasetIds.has(entry.id)) {
      seenDatasetIds.add(entry.id);
      referencedDatasetIds.push(entry.id);
    }
    const info = inspectDataset(entry, { root, cache: datasetCache, errors });
    const params = layer.params || {};

    if (recipe) {
      const allowedFormats = Array.isArray(recipe.dataFormats) && recipe.dataFormats.length ? recipe.dataFormats : ['geojson'];
      if (!allowedFormats.includes(entry.format)) {
        errors.push({
          code: 'LAYER_DATASET_FORMAT',
          path: `${base}.data.dataset`,
          message: `recipe "${recipe.id}" expects ${allowedFormats.join('/')} dataset, got "${entry.format}"`,
        });
      } else if (entry.format !== 'raster') {
        const actualGeometry = info && info.geometryTypes.size ? [...info.geometryTypes] : entry.geometryTypes;
        const compatible =
          recipe.geometryTypes.length === 0 || actualGeometry.some((type) => recipe.geometryTypes.includes(type));
        const latLonFallback =
          layer.recipe === 'bubble-cluster' && Boolean(params.latField) && Boolean(params.lonField);
        if (!compatible && !latLonFallback) {
          errors.push({
            code: 'LAYER_GEOMETRY_INCOMPATIBLE',
            path: `${base}.data.dataset`,
            message: `recipe "${recipe.id}" expects ${recipe.geometryTypes.join('/')}, but dataset "${entry.id}" has ${actualGeometry.join('/')}`,
          });
        }
      }
    }

    checkLayerFields(layer, index, params, info, entry, errors);
  });

  const cardKey = spec.infoCard ? 'infoCard' : 'cityCard';
  const card = spec[cardKey];
  /* ------------------------------ cityCard ------------------------------ */
  if (card && typeof card === 'object' && typeof card.dataset === 'string') {
    const entry = registry.get(card.dataset);
    if (!entry) {
      errors.push({
        code: 'DATASET_NOT_FOUND',
        path: cardKey + '.dataset',
        message: `dataset "${card.dataset}" is not registered in atlas-data/registry.json`,
      });
    } else if (entry.format !== 'geojson') {
      errors.push({
        code: 'CITY_CARD_DATASET_FORMAT',
        path: cardKey + '.dataset',
        message: `card dataset "${entry.id}" must be a geojson dataset (got "${entry.format}")`,
      });
    } else {
      const info = inspectDataset(entry, { root, cache: datasetCache, errors });
      let layout = card.layout;
      if (!layout) {
        const preset = card.preset || 'coastal-city';
        try {
          layout = readJsonFile(path.join(CARD_LAYOUTS_ROOT, preset + '.json'));
        } catch (error) {
          errors.push({ code: 'CARD_LAYOUT_MISSING', path: `${cardKey}.layout`, message: `preset layout "${preset}" could not be read: ${error.message}` });
          layout = {};
        }
        validateCardLayoutFile(layout, errors);
      }
      validateCardLayout(layout, { cardKey, card, info, features: info.features || [], errors });
      for (const id of card.layers || []) {
        if (!layers.some(layer => layer.id === id)) {
          errors.push({ code: 'CARD_LAYER_MISSING', path: cardKey + '.layers', message: `Unknown layer "${id}"` });
        }
      }
      if (!seenDatasetIds.has(entry.id)) {
        seenDatasetIds.add(entry.id);
        referencedDatasetIds.push(entry.id);
      }
    }
  }

  /* ------------------------------ outputs ------------------------------- */
  const outputs = spec.outputs || {};
  const enabledOutputs = ['web', 'png', 'office'].filter((key) => outputs[key] && outputs[key].enabled === true);
  if (enabledOutputs.length === 0) {
    errors.push({
      code: 'OUTPUT_NONE_ENABLED',
      path: 'outputs',
      message: 'at least one output (web / png / office) must have enabled: true',
    });
  }
  for (const key of ['png', 'office']) {
    const output = outputs[key];
    if (!output || output.enabled !== true) continue;
    if (!Number.isInteger(output.width)) {
      errors.push({ code: 'OUTPUT_SIZE_REQUIRED', path: `outputs.${key}.width`, message: `${key} output requires an integer width` });
    }
    if (!Number.isInteger(output.height)) {
      errors.push({ code: 'OUTPUT_SIZE_REQUIRED', path: `outputs.${key}.height`, message: `${key} output requires an integer height` });
    }
  }

  result.summary = {
    specId: spec.id,
    title: defaultTitle || '',
    style: resolvedTheme.name || 'neutral',
    layers: layers.length,
    datasets: referencedDatasetIds,
    recipes: [...new Set(referencedRecipes)],
    outputs: enabledOutputs,
  };
  result.ok = errors.length === 0;
  return result;
}
