import fs from 'node:fs';
import path from 'node:path';
import { DATA_ROOT, DATASET_REGISTRY_SCHEMA_PATH, REPO_ROOT } from '../paths.mjs';
import { ajvErrorsToItems, createAjv, readJsonFile } from '../spec/ajv.mjs';

/**
 * Load and structurally validate atlas-data/registry.json.
 * Returns { ok, registryPath, registry, byId, errors }.
 */
export function loadRegistry({ dataRoot = DATA_ROOT, schemaPath = DATASET_REGISTRY_SCHEMA_PATH } = {}) {
  const registryPath = path.join(dataRoot, 'registry.json');
  const errors = [];
  if (!fs.existsSync(registryPath)) {
    return {
      ok: false,
      registryPath,
      registry: null,
      byId: new Map(),
      errors: [{ code: 'REGISTRY_MISSING', path: '(registry)', message: `Dataset registry not found: ${registryPath}` }],
    };
  }

  let registry;
  try {
    registry = readJsonFile(registryPath);
  } catch (error) {
    return {
      ok: false,
      registryPath,
      registry: null,
      byId: new Map(),
      errors: [{ code: 'REGISTRY_PARSE_ERROR', path: '(registry)', message: error.message }],
    };
  }

  const ajv = createAjv();
  const schema = readJsonFile(schemaPath);
  const validate = ajv.compile(schema);
  if (!validate(registry)) {
    return {
      ok: false,
      registryPath,
      registry,
      byId: new Map(),
      errors: ajvErrorsToItems(validate.errors, 'REGISTRY_SCHEMA_ERROR'),
    };
  }

  const byId = new Map();
  for (const [index, entry] of registry.datasets.entries()) {
    if (byId.has(entry.id)) {
      errors.push({
        code: 'DATASET_ID_DUPLICATE',
        path: `datasets[${index}].id`,
        message: `duplicate dataset id "${entry.id}"`,
      });
    } else {
      byId.set(entry.id, entry);
    }
  }

  return { ok: errors.length === 0, registryPath, registry, byId, errors };
}

export function resolveDatasetPath(entry, root = REPO_ROOT) {
  return path.isAbsolute(entry.path) ? entry.path : path.resolve(root, entry.path);
}
