/* Pure zero-DOM search index & query engine for Map Atlas layers.
 * Safe to import in both browser bundles and Node unit tests.
 */

const SKIPPED_RECIPES = new Set(['raster', 'labels', 'graticule', 'flows']);
const SKIPPED_IDS = new Set(['graticule', 'flows']);

const DEFAULT_SEARCH_FIELDS = [
  ['name', 10],
  ['name_zh', 10],
  ['name_en', 10],
  ['title', 9],
  ['iso_a3', 8],
  ['operator', 6],
  ['country', 5],
  ['province', 5],
  ['province_en', 5],
  ['region', 4],
  ['region_en', 4],
  ['technology', 4],
  ['technology_en', 4],
  ['status', 3],
  ['status_en', 3],
  ['featurecla_zh', 2],
];

const DEFAULT_FIELD_WEIGHTS = new Map(DEFAULT_SEARCH_FIELDS);

const DEFAULT_TITLE_FIELDS = ['name', 'name_zh', 'name_en', 'title', 'country', 'province', 'label'];

const DEFAULT_SUBTITLE_FIELDS = [
  'operator',
  'country',
  'province',
  'region',
  'status',
  'technology',
  'capacity_mw',
  'capacity_mtpa',
  'capacity_mboe_y',
  'precision',
  'featurecla_zh',
];

const HIGH_PRIORITY_IDS = new Set(['ccs', 'ccus', 'geothermal', 'economy', 'trend', 'language', 'hubs']);
const ADMIN_IDS = new Set(['provinces', 'countries', 'neighbors', 'carbon-intensity']);
const LINEAR_REF_IDS = new Set(['rivers', 'lines']);

const SAMPLE_LIMIT = 25;
const FALLBACK_COLOR = '#0f6f7a';

function localizeText(value, locale = 'zh', fallback = 'zh') {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return (
      value[locale] ??
      value[fallback] ??
      value.zh ??
      Object.values(value).find((v) => typeof v === 'string' && v) ??
      ''
    );
  }
  return value === null || value === undefined ? '' : String(value);
}

function isNonEmptyScalar(value) {
  if (value === null || value === undefined) return false;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'boolean') return true;
  if (typeof value === 'string') return value.trim() !== '';
  return false;
}

function isNonEmptyPropValue(value) {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim() !== '';
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'boolean') return true;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value).length > 0;
  return false;
}

function extractTooltipFields(layer) {
  const fields = [];
  const seen = new Set();
  const add = (name) => {
    if (typeof name === 'string' && name.trim() && !seen.has(name)) {
      seen.add(name);
      fields.push(name);
    }
  };
  for (const item of layer?.tooltip || []) {
    if (typeof item === 'string') {
      add(item);
    } else if (item && typeof item === 'object') {
      if (typeof item.field === 'string') {
        add(item.field);
      } else if (item.field && typeof item.field === 'object') {
        for (const name of Object.values(item.field)) add(name);
      }
    }
  }
  return fields;
}

function extractSampleProperties(layer) {
  const data = layer?.data;
  const propsList = [];
  if (data?.type === 'FeatureCollection' && Array.isArray(data.features)) {
    const limit = Math.min(SAMPLE_LIMIT, data.features.length);
    for (let i = 0; i < limit; i += 1) {
      propsList.push(data.features[i]?.properties || {});
    }
  } else if (Array.isArray(data?.points)) {
    const limit = Math.min(SAMPLE_LIMIT, data.points.length);
    for (let i = 0; i < limit; i += 1) {
      const point = data.points[i];
      const props = point?.properties ? { ...point.properties } : {};
      if (point?.label && props.name === undefined) props.name = point.label;
      propsList.push(props);
    }
  }
  return propsList;
}

function stripLocaleSuffix(field) {
  return String(field || '').replace(/_(zh|en)$/i, '');
}

function inferLayerWeight(layer, isCardLayer = false) {
  if (Number.isFinite(layer?.search?.weight)) return layer.search.weight;
  const id = String(layer?.id || '').toLowerCase();
  const recipe = String(layer?.recipe || '').toLowerCase();
  if (isCardLayer) return 18;
  if (
    HIGH_PRIORITY_IDS.has(id) ||
    (['symbols', 'choropleth', 'bubble-cluster'].includes(recipe) &&
      /(ccs|ccus|geotherm|econom|trend|language|hub)/.test(id))
  ) {
    return 18;
  }
  if (id === 'oil-gas' || (recipe === 'symbols' && /oil|gas/.test(id))) return 12;
  if (ADMIN_IDS.has(id) || /(province|countr|neighbor|carbon-intensity|border)/.test(id)) return 8;
  if (LINEAR_REF_IDS.has(id) || recipe === 'lines') return 4;
  if (recipe === 'symbols' || recipe === 'bubble-cluster' || recipe === 'choropleth') return 10;
  return 6;
}

/**
 * Normalize text for case- and punctuation-insensitive search matching.
 */
export function normalizeSearchText(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * Infer (or resolve) the effective search configuration for a layer.
 * Returns null if the layer should not be indexed.
 */
export function inferLayerSearchConfig(layer, options = {}) {
  if (!layer || typeof layer !== 'object') return null;
  const explicit = layer.search && typeof layer.search === 'object' ? layer.search : null;
  if (explicit?.enabled === false) return null;

  const recipe = String(layer.recipe || '').toLowerCase();
  const id = String(layer.id || '').toLowerCase();
  const role = String(layer.role || '').toLowerCase();
  const isSkippedByDefault =
    SKIPPED_RECIPES.has(recipe) ||
    SKIPPED_IDS.has(id) ||
    role === 'graticule' ||
    layer.animation?.type === 'flow';

  if (isSkippedByDefault && explicit?.enabled !== true) return null;

  const samples = extractSampleProperties(layer);
  const sampledCount = samples.length;
  const presentKeys = new Set();
  for (const props of samples) {
    for (const [key, val] of Object.entries(props)) {
      if (!key.startsWith('__atlas_') && isNonEmptyScalar(val)) presentKeys.add(key);
    }
  }

  const tooltipFields = extractTooltipFields(layer);
  const tooltipSet = new Set(tooltipFields);
  const fieldWeights = new Map();

  if (Array.isArray(explicit?.fields) && explicit.fields.length > 0) {
    for (const item of explicit.fields) {
      if (typeof item === 'string' && item.trim()) {
        const field = item.trim();
        if (!fieldWeights.has(field)) {
          fieldWeights.set(field, DEFAULT_FIELD_WEIGHTS.get(field) ?? 5);
        }
      } else if (item && typeof item === 'object' && typeof item.field === 'string' && item.field.trim()) {
        const field = item.field.trim();
        const weight = Number.isFinite(item.weight) ? item.weight : (DEFAULT_FIELD_WEIGHTS.get(field) ?? 5);
        fieldWeights.set(field, weight);
      }
    }
  } else {
    const keepDefault = (field) => sampledCount === 0 || presentKeys.has(field) || tooltipSet.has(field);
    for (const [field, weight] of DEFAULT_SEARCH_FIELDS) {
      if (keepDefault(field)) fieldWeights.set(field, weight);
    }
    for (const field of tooltipFields) {
      if (!fieldWeights.has(field) && (sampledCount === 0 || presentKeys.has(field))) {
        fieldWeights.set(field, 3);
      }
      for (const suffix of ['_zh', '_en']) {
        const alt = `${stripLocaleSuffix(field)}${suffix}`;
        if (!fieldWeights.has(alt) && presentKeys.has(alt)) {
          fieldWeights.set(alt, fieldWeights.get(field) ?? 3);
        }
      }
    }
  }

  const fields = [...fieldWeights.entries()].map(([field, weight]) => ({ field, weight }));
  if (fields.length === 0 && !explicit?.titleField && explicit?.enabled !== true) return null;

  let titleField = explicit?.titleField || null;
  if (!titleField) {
    titleField =
      DEFAULT_TITLE_FIELDS.find((f) => presentKeys.has(f)) ||
      tooltipFields.find((f) => sampledCount === 0 || presentKeys.has(f)) ||
      fields[0]?.field ||
      'name';
  }
  const titleBase = stripLocaleSuffix(titleField);

  let subtitleFields;
  if (Array.isArray(explicit?.subtitleFields)) {
    subtitleFields = explicit.subtitleFields
      .map((item) => {
        if (typeof item === 'string' && item.trim()) return { field: item.trim(), label: null };
        if (item && typeof item === 'object' && typeof item.field === 'string' && item.field.trim()) {
          return { field: item.field.trim(), label: item.label ?? null };
        }
        return null;
      })
      .filter(Boolean);
  } else {
    subtitleFields = DEFAULT_SUBTITLE_FIELDS.filter(
      (field) =>
        stripLocaleSuffix(field) !== titleBase &&
        field !== titleField &&
        (sampledCount === 0 ? tooltipSet.has(field) : presentKeys.has(field))
    ).map((field) => ({ field, label: null }));
  }

  const isCardLayer = Boolean(options.isCardLayer);
  return {
    enabled: true,
    fields,
    titleField,
    idField: explicit?.idField || null,
    subtitleFields,
    layerWeight: inferLayerWeight(layer, isCardLayer),
    resultView: explicit?.resultView || null,
    zoom: Number.isFinite(explicit?.zoom) ? explicit.zoom : null,
  };
}

function collectCoords(geometry, lons, lats) {
  if (!geometry || typeof geometry !== 'object') return;
  const { type, coordinates, geometries } = geometry;
  if (type === 'GeometryCollection' && Array.isArray(geometries)) {
    for (let i = 0; i < geometries.length; i += 1) collectCoords(geometries[i], lons, lats);
    return;
  }
  if (!Array.isArray(coordinates)) return;
  const walk = (node) => {
    if (!Array.isArray(node) || node.length === 0) return;
    if (typeof node[0] === 'number' && typeof node[1] === 'number') {
      const lon = node[0];
      const lat = node[1];
      if (Number.isFinite(lon) && Number.isFinite(lat)) {
        lons.push(lon);
        lats.push(lat);
      }
      return;
    }
    for (let i = 0; i < node.length; i += 1) walk(node[i]);
  };
  walk(coordinates);
}

function wrapLon180(lon) {
  let x = lon;
  while (x > 180) x -= 360;
  while (x < -180) x += 360;
  return Object.is(x, -0) ? 0 : x;
}

/**
 * Compute [west, south, east, north] bounds for any GeoJSON geometry.
 * Selects the shortest longitude span across the antimeridian (±180°).
 * When crossing ±180°, east may exceed 180 so east - west equals the true span.
 */
export function computeGeometryBounds(geometry) {
  const lons = [];
  const lats = [];
  collectCoords(geometry, lons, lats);
  if (lons.length === 0) return null;

  let south = lats[0];
  let north = lats[0];
  for (let i = 1; i < lats.length; i += 1) {
    if (lats[i] < south) south = lats[i];
    if (lats[i] > north) north = lats[i];
  }

  if (lons.length === 1) {
    const lon = lons[0];
    return [lon, south, lon, north];
  }

  const normalized = new Array(lons.length);
  for (let i = 0; i < lons.length; i += 1) {
    normalized[i] = ((lons[i] % 360) + 360) % 360;
  }
  normalized.sort((a, b) => a - b);

  let maxGap = -1;
  let gapIndex = normalized.length - 1;
  for (let i = 0; i < normalized.length - 1; i += 1) {
    const gap = normalized[i + 1] - normalized[i];
    if (gap > maxGap) {
      maxGap = gap;
      gapIndex = i;
    }
  }
  const wrapGap = normalized[0] + 360 - normalized[normalized.length - 1];
  if (wrapGap >= maxGap) {
    maxGap = wrapGap;
    gapIndex = normalized.length - 1;
  }

  const startRaw = normalized[(gapIndex + 1) % normalized.length];
  const span = Math.max(0, 360 - maxGap);
  let west = ((((startRaw + 180) % 360) + 360) % 360) - 180;
  if (Object.is(west, -0)) west = 0;
  let east = west + span;
  if (Object.is(east, -0)) east = 0;
  return [west, south, east, north];
}

/**
 * Compute [lon, lat] center of bounds, wrapping antimeridian centers into [-180, 180].
 */
export function boundsCenter(bounds) {
  if (!Array.isArray(bounds) || bounds.length !== 4) return null;
  let [west, south, east, north] = bounds;
  if (![west, south, east, north].every(Number.isFinite)) return null;
  if (east < west) east += 360;
  const lon = wrapLon180((west + east) / 2);
  const lat = (south + north) / 2;
  return [lon, Object.is(lat, -0) ? 0 : lat];
}

/**
 * Resolve whether clicking/selecting a search result should open a tooltip or a card.
 */
export function resolveResultView(item, layer, specSearch, hasCardMatch = false) {
  const layerView = layer?.search?.resultView;
  const specView = specSearch?.resultView;
  const mode =
    layerView === 'tooltip' || layerView === 'card'
      ? layerView
      : specView === 'tooltip' || specView === 'card'
        ? specView
        : 'auto';

  if (mode === 'tooltip' || mode === 'card') return mode;
  if (hasCardMatch || item?.hasCardMatch) return 'card';

  const props = item?.properties;
  if (!props || typeof props !== 'object') return 'tooltip';
  let count = 0;
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('__atlas_')) continue;
    if (isNonEmptyPropValue(value)) {
      count += 1;
      if (count >= 6) return 'card';
    }
  }
  return 'tooltip';
}

function classifyGeometryType(geometry) {
  if (!geometry || typeof geometry !== 'object') return 'Point';
  const type = geometry.type;
  if (type === 'Polygon' || type === 'MultiPolygon') return 'Polygon';
  if (type === 'LineString' || type === 'MultiLineString') return 'LineString';
  if (type === 'Point' || type === 'MultiPoint') return 'Point';
  if (type === 'GeometryCollection' && Array.isArray(geometry.geometries)) {
    let best = 'Point';
    for (const child of geometry.geometries) {
      const kind = classifyGeometryType(child);
      if (kind === 'Polygon') return 'Polygon';
      if (kind === 'LineString') best = 'LineString';
    }
    return best;
  }
  return 'Point';
}

function extractLayerColor(layer, props = null) {
  const render = layer?.render;
  if (Array.isArray(render?.groups) && render.groups.length > 0) {
    if (props) {
      const catField = render.categoryField;
      const key =
        props.__atlas_cat !== undefined
          ? String(props.__atlas_cat)
          : catField && props[catField] !== undefined
            ? String(props[catField])
            : null;
      if (key !== null) {
        const matched = render.groups.find((g) => g && String(g.key) === key);
        if (matched?.color) return matched.color;
      }
    }
    if (render.groups[0]?.color) return render.groups[0].color;
  }
  if (render?.color) return render.color;
  if (render?.strokeColor) return render.strokeColor;
  if (render?.fillColor) return render.fillColor;
  const legendColor = layer?.layerLegend?.items?.[0]?.color;
  if (legendColor) return legendColor;
  return FALLBACK_COLOR;
}

function buildFallbackCardMatcher(doc) {
  const card = doc?.infoCard || doc?.cityCard;
  if (!card || !Array.isArray(card.entries) || card.entries.length === 0) return null;
  const matchField = card.matchField || 'name';
  const allowedLayers = Array.isArray(card.layers) && card.layers.length > 0 ? new Set(card.layers) : null;
  const keys = new Set();
  for (const item of card.entries) {
    if (!item || typeof item !== 'object') continue;
    for (const val of [item[matchField], item[`${matchField}_en`]]) {
      const norm = normalizeSearchText(val);
      if (norm) keys.add(norm);
    }
  }
  return {
    matchField,
    allowedLayers,
    hasLayer: (layerId) => !allowedLayers || allowedLayers.has(layerId),
    matches: (layerId, props) => {
      if (allowedLayers && !allowedLayers.has(layerId)) return false;
      if (!props) return false;
      for (const field of [matchField, `${matchField}_en`, ...(matchField === 'name' ? ['label'] : [])]) {
        const norm = normalizeSearchText(props[field]);
        if (norm && keys.has(norm)) return true;
      }
      return false;
    },
  };
}

function hasExternalCardMatch(cardMatchSet, layerId, props, title, focusKey, fallbackCardMatcher) {
  if (cardMatchSet instanceof Set) {
    if (cardMatchSet.has(`${layerId}:${focusKey}`)) return true;
    const titleNorm = normalizeSearchText(title);
    if (titleNorm && cardMatchSet.has(titleNorm)) return true;
    if (title && cardMatchSet.has(title)) return true;
    for (const key of ['name', 'name_en', 'label']) {
      if (props?.[key]) {
        if (cardMatchSet.has(props[key])) return true;
        const norm = normalizeSearchText(props[key]);
        if (norm && cardMatchSet.has(norm)) return true;
      }
    }
    return false;
  }
  if (typeof cardMatchSet === 'function') {
    return Boolean(cardMatchSet({ layerId, properties: props, title, focusKey }));
  }
  if (fallbackCardMatcher) {
    return fallbackCardMatcher.matches(layerId, props);
  }
  return false;
}

function pickLocalizedProp(props, field, locale, fallbackLocale) {
  if (!props || !field) return undefined;
  const base = stripLocaleSuffix(field);
  const candidates = [];
  if (locale) candidates.push(`${field}_${locale}`, `${base}_${locale}`);
  candidates.push(field);
  if (fallbackLocale && fallbackLocale !== locale) {
    candidates.push(`${field}_${fallbackLocale}`, `${base}_${fallbackLocale}`);
  }
  candidates.push(`${base}_zh`, `${base}_en`, base);
  const seen = new Set();
  for (const key of candidates) {
    if (!key || seen.has(key)) continue;
    seen.add(key);
    if (Object.hasOwn(props, key) && isNonEmptyScalar(props[key])) return props[key];
  }
  return undefined;
}

function resolveTitle(props, config, featureId, locale, fallbackLocale) {
  const candidates = [config.titleField, ...DEFAULT_TITLE_FIELDS];
  const seen = new Set();
  for (const field of candidates) {
    if (!field || seen.has(field)) continue;
    seen.add(field);
    const val = pickLocalizedProp(props, field, locale, fallbackLocale);
    if (isNonEmptyScalar(val)) return String(val).trim();
  }
  for (const item of config.fields) {
    const val = pickLocalizedProp(props, item.field, locale, fallbackLocale);
    if (isNonEmptyScalar(val)) return String(val).trim();
  }
  if (isNonEmptyScalar(featureId)) return String(featureId).trim();
  return '';
}

function resolveSubtitle(props, config, titleNorm, locale, fallbackLocale) {
  const parts = [];
  const seenNorm = new Set(titleNorm ? [titleNorm] : []);
  for (const spec of config.subtitleFields) {
    if (parts.length >= 3) break;
    const raw = pickLocalizedProp(props, spec.field, locale, fallbackLocale);
    if (!isNonEmptyScalar(raw)) continue;
    const text = String(raw).trim();
    const norm = normalizeSearchText(text);
    if (!norm || seenNorm.has(norm)) continue;
    seenNorm.add(norm);
    const label = spec.label ? localizeText(spec.label, locale, fallbackLocale) : '';
    parts.push(label ? `${label}: ${text}` : text);
  }
  return parts.join(' · ');
}

function extractFieldTokens(props, config, title, titleField) {
  const tokens = [];
  const seen = new Set();
  const pushToken = (field, rawVal, weight) => {
    if (!isNonEmptyScalar(rawVal)) return;
    const raw = String(rawVal).trim();
    const norm = normalizeSearchText(raw);
    if (!norm) return;
    const dedupKey = `${field}\0${norm}`;
    if (seen.has(dedupKey)) return;
    seen.add(dedupKey);
    tokens.push({ field, raw, norm, weight });
  };

  for (const { field, weight } of config.fields) {
    pushToken(field, props[field], weight);
    const base = stripLocaleSuffix(field);
    for (const alt of [`${base}_zh`, `${base}_en`]) {
      if (alt !== field && props[alt] !== undefined) {
        pushToken(alt, props[alt], weight);
      }
    }
  }
  if (title) {
    const titleWeight = Math.max(10, config.fields.find((f) => f.field === titleField)?.weight ?? 10);
    pushToken(titleField || 'name', title, titleWeight);
  }
  return tokens;
}

function extractItemsFromLayer(layer) {
  const data = layer?.data;
  if (data?.type === 'FeatureCollection' && Array.isArray(data.features)) {
    return data.features.map((feature) => ({
      id: feature?.id,
      geometry: feature?.geometry || null,
      properties: feature?.properties || {},
    }));
  }
  if (Array.isArray(data?.points)) {
    return data.points.map((point) => {
      const properties = point?.properties ? { ...point.properties } : {};
      if (point?.label && properties.name === undefined) properties.name = point.label;
      return {
        id: point?.id,
        geometry: Array.isArray(point?.position) ? { type: 'Point', coordinates: point.position } : null,
        properties,
      };
    });
  }
  return null;
}

/**
 * Build a searchable index across all eligible loaded layers in a map.json payload.
 * Supports incremental indexing via index.addLayer(layer).
 */
export function buildSearchIndex(doc, options = {}) {
  const fallbackLocale = options.fallbackLocale ?? doc?.spec?.i18n?.default ?? 'zh';
  const locale = options.locale ?? fallbackLocale;
  const cardMatchSet = options.cardMatchSet ?? null;
  const specSearch = doc?.spec?.search ?? null;
  const fallbackCardMatcher = cardMatchSet ? null : buildFallbackCardMatcher(doc);

  const entries = [];
  const layers = [];
  const deferredLayers = [];

  function removeLayerData(layerId) {
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      if (entries[i].layerId === layerId) entries.splice(i, 1);
    }
    for (let i = layers.length - 1; i >= 0; i -= 1) {
      if (layers[i].id === layerId) layers.splice(i, 1);
    }
    for (let i = deferredLayers.length - 1; i >= 0; i -= 1) {
      if (deferredLayers[i].id === layerId) deferredLayers.splice(i, 1);
    }
  }

  function addLayer(layer) {
    if (!layer || typeof layer !== 'object' || !layer.id) return false;
    const isCardLayer = fallbackCardMatcher ? fallbackCardMatcher.hasLayer(layer.id) : false;
    const config = inferLayerSearchConfig(layer, { isCardLayer });
    if (!config) return false;

    removeLayerData(layer.id);
    const layerTitle = localizeText(layer.title || layer.legend?.title || layer.id, locale, fallbackLocale);
    const items = extractItemsFromLayer(layer);
    const isDeferred = (!items || items.length === 0) && Boolean(layer.dataUrl || layer.initialUrl);

    if (isDeferred) {
      deferredLayers.push({
        id: layer.id,
        title: layerTitle,
        recipe: layer.recipe,
        dataUrl: layer.dataUrl || null,
        initialUrl: layer.initialUrl || null,
        featureCount: layer.featureCount ?? 0,
      });
      return false;
    }

    if (!items || items.length === 0) return false;

    const usedFocusKeys = new Map();
    const layerDefaultColor = extractLayerColor(layer);
    let addedCount = 0;

    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      const props = item.properties || {};
      const title = resolveTitle(props, config, item.id, locale, fallbackLocale);
      const fieldTokens = extractFieldTokens(props, config, title, config.titleField);
      if (!title && fieldTokens.length === 0) continue;

      const titleNorm = normalizeSearchText(title);
      const subtitle = resolveSubtitle(props, config, titleNorm, locale, fallbackLocale);
      const subtitleNorm = normalizeSearchText(subtitle);

      let rawKey = '';
      if (config.idField && isNonEmptyScalar(props[config.idField])) {
        rawKey = String(props[config.idField]).trim();
      } else if (isNonEmptyScalar(item.id)) {
        rawKey = String(item.id).trim();
      } else if (isNonEmptyScalar(props.id)) {
        rawKey = String(props.id).trim();
      } else if (isNonEmptyScalar(props.iso_a3)) {
        rawKey = String(props.iso_a3).trim();
      } else {
        rawKey = title || `${layer.id}-${i}`;
      }

      const prevCount = usedFocusKeys.get(rawKey) || 0;
      usedFocusKeys.set(rawKey, prevCount + 1);
      const focusKey = prevCount === 0 ? rawKey : `${rawKey}#${prevCount + 1}`;

      const bounds = computeGeometryBounds(item.geometry);
      const center = boundsCenter(bounds);
      const geometryType = classifyGeometryType(item.geometry);
      const color = extractLayerColor(layer, props);
      const hasCardMatch = hasExternalCardMatch(cardMatchSet, layer.id, props, title, focusKey, fallbackCardMatcher);
      const resultView = resolveResultView({ properties: props, hasCardMatch }, layer, specSearch, hasCardMatch);

      entries.push({
        focusKey,
        title,
        titleNorm,
        subtitle,
        subtitleNorm,
        fieldTokens,
        bounds,
        center,
        geometryType,
        layerId: layer.id,
        layerTitle,
        layerWeight: config.layerWeight,
        color,
        properties: props,
        resultView,
        zoom: config.zoom,
      });
      addedCount += 1;
    }

    if (addedCount > 0) {
      layers.push({
        id: layer.id,
        title: layerTitle,
        recipe: layer.recipe,
        weight: config.layerWeight,
        color: layerDefaultColor,
        count: addedCount,
        resultView: config.resultView || specSearch?.resultView || 'auto',
      });
      return true;
    }
    return false;
  }

  for (const layer of doc?.layers || []) {
    addLayer(layer);
  }

  return { entries, layers, deferredLayers, addLayer };
}

function scoreFieldToken(token, fieldNorm) {
  if (fieldNorm === token) return 120;
  if (fieldNorm.startsWith(token)) return 70;
  if (` ${fieldNorm}`.includes(` ${token}`)) return 45;
  if (fieldNorm.includes(token)) return 24;
  return 0;
}

/**
 * Query a search index with multi-token AND matching, weighted scoring, and exact deduplication.
 */
export function querySearchIndex(index, query, opts = {}) {
  const layerId = opts.layerId || 'all';
  const limit = Number.isFinite(opts.limit) ? Math.max(0, Math.floor(opts.limit)) : 24;
  const entries = index?.entries || [];
  const matchedTokens = normalizeSearchText(query).split(' ').filter(Boolean);
  const perLayerCounts = {};

  if (matchedTokens.length === 0) {
    for (let i = 0; i < entries.length; i += 1) {
      const id = entries[i].layerId;
      perLayerCounts[id] = (perLayerCounts[id] || 0) + 1;
    }
    return { items: [], total: 0, perLayerCounts, matchedTokens: [] };
  }

  const candidates = [];
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    let totalScore = 0;
    let bestFieldScore = -1;
    let matchField = '';
    let matchText = '';
    let allMatched = true;

    for (let t = 0; t < matchedTokens.length; t += 1) {
      const token = matchedTokens[t];
      let tokenBest = 0;
      let tokenField = '';
      let tokenRaw = '';
      const fTokens = entry.fieldTokens;
      for (let k = 0; k < fTokens.length; k += 1) {
        const ft = fTokens[k];
        const base = scoreFieldToken(token, ft.norm);
        if (base === 0) continue;
        const weighted = base * ft.weight;
        if (weighted > tokenBest) {
          tokenBest = weighted;
          tokenField = ft.field;
          tokenRaw = ft.raw;
        }
      }
      if (tokenBest === 0) {
        allMatched = false;
        break;
      }
      totalScore += tokenBest;
      if (tokenBest > bestFieldScore) {
        bestFieldScore = tokenBest;
        matchField = tokenField;
        matchText = tokenRaw;
      }
    }

    if (!allMatched) continue;
    perLayerCounts[entry.layerId] = (perLayerCounts[entry.layerId] || 0) + 1;
    if (layerId !== 'all' && entry.layerId !== layerId) continue;

    candidates.push({
      entry,
      score: totalScore + entry.layerWeight,
      matchField,
      matchText,
      duplicateCount: 1,
    });
  }

  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.entry.layerWeight !== a.entry.layerWeight) return b.entry.layerWeight - a.entry.layerWeight;
    if (a.entry.titleNorm !== b.entry.titleNorm) return a.entry.titleNorm < b.entry.titleNorm ? -1 : 1;
    return a.entry.focusKey < b.entry.focusKey ? -1 : a.entry.focusKey > b.entry.focusKey ? 1 : 0;
  });

  const dedupMap = new Map();
  const deduped = [];
  for (let i = 0; i < candidates.length; i += 1) {
    const item = candidates[i];
    const key = `${item.entry.layerId}\0${item.entry.titleNorm}\0${item.entry.subtitleNorm}`;
    const existing = dedupMap.get(key);
    if (existing) {
      existing.duplicateCount += 1;
    } else {
      dedupMap.set(key, item);
      deduped.push(item);
    }
  }

  return {
    items: limit > 0 ? deduped.slice(0, limit) : [],
    total: deduped.length,
    perLayerCounts,
    matchedTokens,
  };
}

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Parse a "layerId:key" focus parameter (splitting on the first colon only).
 */
export function parseFocusParam(raw) {
  if (typeof raw !== 'string') return null;
  let text = raw.trim();
  if (!text) return null;
  let colonIndex = text.indexOf(':');
  if (colonIndex === -1) {
    const decoded = safeDecode(text);
    if (decoded !== text) {
      text = decoded.trim();
      colonIndex = text.indexOf(':');
    }
  }
  if (colonIndex <= 0 || colonIndex >= text.length - 1) return null;
  const layerId = safeDecode(text.slice(0, colonIndex)).trim();
  const key = safeDecode(text.slice(colonIndex + 1)).trim();
  if (!layerId || !key) return null;
  return { layerId, key };
}

/**
 * Format a focus deep-link token.
 */
export function formatFocusParam(layerId, key) {
  return `${layerId}:${key}`;
}

/**
 * Find an entry in a specific layer by focusKey, id, iso_a3, or normalized title.
 */
export function findEntryByFocus(index, layerId, key) {
  if (!index || !Array.isArray(index.entries) || !layerId || key === null || key === undefined) return null;
  const needle = String(key).trim();
  if (!needle) return null;

  const layerEntries = index.entries.filter((entry) => entry.layerId === layerId);
  if (layerEntries.length === 0) return null;

  for (const entry of layerEntries) {
    if (entry.focusKey === needle) return entry;
  }
  for (const entry of layerEntries) {
    if (entry.properties?.id !== undefined && String(entry.properties.id) === needle) return entry;
    if (entry.properties?.iso_a3 !== undefined && String(entry.properties.iso_a3) === needle) return entry;
  }

  const needleNorm = normalizeSearchText(needle);
  if (!needleNorm) return null;
  for (const entry of layerEntries) {
    if (normalizeSearchText(entry.focusKey) === needleNorm) return entry;
    if (entry.properties?.id !== undefined && normalizeSearchText(entry.properties.id) === needleNorm) return entry;
    if (entry.properties?.iso_a3 && normalizeSearchText(entry.properties.iso_a3) === needleNorm) return entry;
    if (entry.titleNorm === needleNorm) return entry;
    for (const field of ['name', 'name_zh', 'name_en', 'title']) {
      if (entry.properties?.[field] && normalizeSearchText(entry.properties[field]) === needleNorm) return entry;
    }
  }
  return null;
}
