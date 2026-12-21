import path from 'node:path';
import { fileURLToPath } from 'node:url';

/* atlas-engine/src/paths.mjs -> repository root is two levels up from src/. */
export const REPO_ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
export const ENGINE_ROOT = path.resolve(REPO_ROOT, 'atlas-engine');
export const SCHEMAS_ROOT = path.resolve(ENGINE_ROOT, 'schemas');
export const DATA_ROOT = path.resolve(REPO_ROOT, 'atlas-data');
export const RECIPES_ROOT = path.resolve(REPO_ROOT, 'atlas-recipes');
export const LAYERS_ROOT = path.resolve(REPO_ROOT, 'atlas-layers');
export const STYLES_ROOT = path.resolve(REPO_ROOT, 'atlas-styles');
export const CARD_LAYOUTS_ROOT = path.resolve(ENGINE_ROOT, 'card-layouts');

export const MAP_SPEC_SCHEMA_PATH = path.join(SCHEMAS_ROOT, 'map.spec.schema.json');
export const DATASET_REGISTRY_SCHEMA_PATH = path.join(SCHEMAS_ROOT, 'dataset-registry.schema.json');
