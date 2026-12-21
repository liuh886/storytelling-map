import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LAYERS_ROOT } from './paths.mjs';
import { ajvErrorsToItems, createAjv, readJsonFile } from './spec/ajv.mjs';

const SCHEMA_PATH = fileURLToPath(new URL('../schemas/layer-registry.schema.json', import.meta.url));

/**
 * Load reusable layer packages from atlas-layers/registry.json.
 * Packages are declarative layer fragments (recipe + dataset + params +
 * legend/tooltip/options) that any map.spec.json can reference with `use`.
 */
export function loadLayers({ layersRoot = LAYERS_ROOT } = {}) {
  const errors = [];
  const byId = new Map();
  const registryPath = path.join(layersRoot, 'registry.json');
  if (!fs.existsSync(registryPath)) {
    return {
      ok: false,
      layersRoot,
      registryPath,
      byId,
      layers: [],
      errors: [{ code: 'LAYERS_REGISTRY_MISSING', path: '(layers)', message: `Layer registry not found: ${registryPath}` }],
    };
  }
  let registry;
  try {
    registry = readJsonFile(registryPath);
  } catch (error) {
    return {
      ok: false,
      layersRoot,
      registryPath,
      byId,
      layers: [],
      errors: [{ code: 'LAYERS_REGISTRY_PARSE_ERROR', path: '(layers)', message: error.message }],
    };
  }
  let schema;
  try {
    schema = readJsonFile(SCHEMA_PATH);
  } catch (error) {
    return {
      ok: false,
      layersRoot,
      registryPath,
      byId,
      layers: [],
      errors: [{ code: 'LAYERS_SCHEMA_MISSING', path: '(layers)', message: error.message }],
    };
  }
  const ajv = createAjv();
  const validate = ajv.compile(schema);
  if (!validate(registry)) {
    errors.push(...ajvErrorsToItems(validate.errors, 'LAYERS_SCHEMA_ERROR'));
    return { ok: false, layersRoot, registryPath, byId, layers: [], errors };
  }
  const layers = registry.layers;
  for (const [index, pkg] of layers.entries()) {
    if (byId.has(pkg.id)) {
      errors.push({
        code: 'LAYER_PACKAGE_ID_DUPLICATE',
        path: `layers[${index}].id`,
        message: `duplicate layer package id "${pkg.id}"`,
      });
      continue;
    }
    byId.set(pkg.id, pkg);
  }
  return { ok: errors.length === 0, layersRoot, registryPath, byId, layers, errors };
}

/**
 * Resolve `{ "use": "package-id" }` layer references in a spec against the
 * reusable layer registry. The input spec is not mutated.
 */
export function resolveSpecLayers(spec, { layersRoot = LAYERS_ROOT } = {}) {
  const entries = Array.isArray(spec?.layers) ? spec.layers : [];
  const usesPackages = entries.some((entry) => entry && typeof entry.use === 'string');
  if (!usesPackages) {
    return {
      layers: entries.map((entry) => (entry && typeof entry === 'object' ? { ...entry } : entry)),
      errors: [],
      warnings: [],
      loaded: { ok: true, byId: new Map(), layers: [], errors: [] },
    };
  }
  const loaded = loadLayers({ layersRoot });
  const errors = [...loaded.errors];
  const layers = [];
  for (const [index, entry] of entries.entries()) {
    if (!entry || typeof entry.use !== 'string') {
      layers.push(entry);
      continue;
    }
    const pkg = loaded.byId.get(entry.use);
    if (!pkg) {
      errors.push({
        code: 'LAYER_PACKAGE_NOT_FOUND',
        path: `layers[${index}].use`,
        message: `layer package "${entry.use}" is not defined in atlas-layers/registry.json`,
      });
      layers.push({ ...entry });
      continue;
    }
    const overrides = { ...entry };
    delete overrides.use;
    const merged = {
      ...pkg,
      ...overrides,
      id: overrides.id || pkg.id,
      title: overrides.title !== undefined ? overrides.title : pkg.title,
      description: overrides.description !== undefined ? overrides.description : pkg.description,
      params: { ...(pkg.params || {}), ...(overrides.params || {}) },
      data: { ...(pkg.data || {}), ...(overrides.data || {}) },
    };
    if (overrides.tooltip === undefined && pkg.tooltip !== undefined) merged.tooltip = pkg.tooltip;
    if (overrides.legend === undefined && pkg.legend !== undefined) merged.legend = pkg.legend;
    if (overrides.toggleable === undefined && pkg.toggleable !== undefined) merged.toggleable = pkg.toggleable;
    if (overrides.visible === undefined && pkg.visible !== undefined) merged.visible = pkg.visible;
    delete merged.catalogGroup;
    delete merged.scope;
    delete merged.tags;
    layers.push(merged);
  }
  return { layers, errors, warnings: [], loaded };
}
