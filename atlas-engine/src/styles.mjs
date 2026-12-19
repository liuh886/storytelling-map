import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STYLES_ROOT } from './paths.mjs';
import { ajvErrorsToItems, createAjv, readJsonFile } from './spec/ajv.mjs';
import { THEMES, resolveTheme } from './engine/themes.mjs';

const SCHEMA_PATH = fileURLToPath(new URL('../schemas/style-registry.schema.json', import.meta.url));

const REQUIRED_TOKENS = [
  'bg',
  'surface',
  'surfaceAlt',
  'ink',
  'muted',
  'line',
  'accent',
  'accentText',
  'sea',
  'land',
  'landuse',
  'street',
  'boundary',
  'noData',
  'fontSerif',
  'fontSans',
];

export function normalizeTokenName(name) {
  return String(name).replace(/[-_]/g, '').toLowerCase();
}

export function tokenMap(tokens) {
  const map = new Map();
  for (const [key, value] of Object.entries(tokens || {})) {
    if (typeof value === 'string') map.set(normalizeTokenName(key), value);
  }
  return map;
}

export function resolveTokenString(value, tokens) {
  if (typeof value !== 'string' || !value.startsWith('@')) return value;
  const map = tokens instanceof Map ? tokens : tokenMap(tokens);
  const key = normalizeTokenName(value.slice(1));
  return map.has(key) ? map.get(key) : null;
}

/** Recursively replace `@token` references in layer params with style token values. */
export function resolveParamTokens(params, tokens) {
  const map = tokens instanceof Map ? tokens : tokenMap(tokens);
  const walk = (value) => {
    if (typeof value === 'string') {
      if (!value.startsWith('@')) return value;
      const key = normalizeTokenName(value.slice(1));
      if (!map.has(key)) throw new Error(`unknown style token reference "${value}"`);
      return map.get(key);
    }
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(value)) out[k] = walk(v);
      return out;
    }
    return value;
  };
  return walk(params);
}

/** Collect all `@token` references in a params object as [{ path, token }]. */
export function collectTokenRefs(params, basePath = 'params') {
  const refs = [];
  const walk = (value, p) => {
    if (typeof value === 'string') {
      if (value.startsWith('@')) refs.push({ path: p, token: value });
    } else if (Array.isArray(value)) {
      value.forEach((item, i) => walk(item, `${p}[${i}]`));
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) walk(v, `${p}.${k}`);
    }
  };
  walk(params, basePath);
  return refs;
}

/**
 * Load and validate atlas-styles/registry.json.
 * Map styles inherit tokens from a built-in THEMES preset and/or another map style.
 * Stage styles are catalog-only references to the narrative engines' palettes.
 */
export function loadStyles({ stylesRoot = STYLES_ROOT } = {}) {
  const errors = [];
  const byId = new Map();
  const styles = [];
  const registryPath = path.join(stylesRoot, 'registry.json');
  if (!fs.existsSync(registryPath)) {
    return {
      ok: false,
      stylesRoot,
      registryPath,
      byId,
      styles,
      errors: [{ code: 'STYLES_REGISTRY_MISSING', path: '(styles)', message: `Style registry not found: ${registryPath}` }],
    };
  }
  let registry;
  try {
    registry = readJsonFile(registryPath);
  } catch (error) {
    return {
      ok: false,
      stylesRoot,
      registryPath,
      byId,
      styles,
      errors: [{ code: 'STYLES_REGISTRY_PARSE_ERROR', path: '(styles)', message: error.message }],
    };
  }
  const ajv = createAjv();
  const validate = ajv.compile(readJsonFile(SCHEMA_PATH));
  if (!validate(registry)) {
    return {
      ok: false,
      stylesRoot,
      registryPath,
      byId,
      styles,
      errors: ajvErrorsToItems(validate.errors, 'STYLES_SCHEMA_ERROR'),
    };
  }

  const rawById = new Map();
  for (const [index, style] of registry.styles.entries()) {
    if (rawById.has(style.id)) {
      errors.push({
        code: 'STYLE_ID_DUPLICATE',
        path: `styles[${index}].id`,
        message: `duplicate style id "${style.id}"`,
      });
    } else {
      rawById.set(style.id, { ...style, kind: style.kind || 'map', __index: index });
    }
  }

  const resolved = new Map();
  const resolving = new Set();

  function resolveMapStyle(id) {
    if (resolved.has(id)) return resolved.get(id);
    if (resolving.has(id)) {
      errors.push({ code: 'STYLE_EXTENDS_CYCLE', path: `styles.${id}.extends`, message: `style "${id}" extends itself through a cycle` });
      return null;
    }
    const style = rawById.get(id);
    if (!style || style.kind === 'stage') return null;
    resolving.add(id);
    let base = {};
    const parent = style.extends;
    if (parent) {
      if (parent === id && THEMES[parent]) {
        // A style named after a built-in theme preset inherits that preset.
        base = resolveTheme(parent);
      } else if (rawById.has(parent) && rawById.get(parent).kind !== 'stage') {
        const parentStyle = resolveMapStyle(parent);
        if (!parentStyle) {
          resolving.delete(id);
          errors.push({
            code: 'STYLE_EXTENDS_UNKNOWN',
            path: `styles[${style.__index}].extends`,
            message: `style "${id}" extends unknown style "${parent}"`,
          });
          return null;
        }
        base = parentStyle.tokens;
      } else if (THEMES[parent]) {
        base = resolveTheme(parent);
      } else {
        resolving.delete(id);
        errors.push({
          code: 'STYLE_EXTENDS_UNKNOWN',
          path: `styles[${style.__index}].extends`,
          message: `style "${id}" extends unknown theme or style "${parent}"`,
        });
        return null;
      }
    }
    const tokens = { ...base, ...(style.theme || {}) };
    const missing = REQUIRED_TOKENS.filter((key) => typeof tokens[key] !== 'string' || !tokens[key]);
    if (missing.length) {
      errors.push({
        code: 'STYLE_THEME_INCOMPLETE',
        path: `styles[${style.__index}].theme`,
        message: `style "${id}" is missing required tokens: ${missing.join(', ')}`,
      });
    }
    const out = { ...style, tokens, basemap: { mode: 'none', ...(style.basemap || {}) } };
    delete out.theme;
    delete out.__index;
    resolving.delete(id);
    resolved.set(id, out);
    return out;
  }

  for (const style of rawById.values()) {
    const out = style.kind === 'stage' ? (() => { const c = { ...style }; delete c.__index; return c; })() : resolveMapStyle(style.id);
    if (!out) continue;
    styles.push(out);
    byId.set(out.id, out);
  }
  return { ok: errors.length === 0, stylesRoot, registryPath, byId, styles, errors };
}

/**
 * Resolve the tokens for a spec: `style` (string or {preset, overrides}) wins
 * over legacy `theme`. Returns { name, tokens, style, errors }.
 */
export function resolveSpecTheme(spec, stylesResult) {
  const errors = [];
  if (spec && spec.style !== undefined) {
    const preset = typeof spec.style === 'string' ? spec.style : spec.style && spec.style.preset;
    const entry = stylesResult && stylesResult.byId.get(preset);
    if (!entry) {
      errors.push({ code: 'STYLE_NOT_FOUND', path: 'style', message: `style "${preset}" is not defined in atlas-styles/registry.json` });
    } else if (entry.kind !== 'map') {
      errors.push({
        code: 'STYLE_NOT_RENDERABLE',
        path: 'style',
        message: `style "${preset}" is a ${entry.kind} style owned by ${entry.renderer || 'another engine'}, not a Map Atlas 2D style`,
      });
    } else {
      const overrides = typeof spec.style === 'object' && spec.style && spec.style.overrides ? spec.style.overrides : {};
      return { name: entry.id, tokens: { ...entry.tokens, ...overrides }, style: entry, errors };
    }
  }
  const theme = resolveTheme(spec && spec.theme);
  return { name: theme.name, tokens: theme, style: null, errors };
}
