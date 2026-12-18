import fs from 'node:fs';
import path from 'node:path';
import { RECIPES_ROOT } from './paths.mjs';
import { readJsonFile } from './spec/ajv.mjs';

/**
 * Load recipe contracts from atlas-recipes/*.json.
 * A recipe is valid when it has an id, version, status, geometryTypes and a
 * paramsSchema object. Unknown/duplicate ids are reported as errors.
 */
export function loadRecipes({ recipesRoot = RECIPES_ROOT } = {}) {
  const errors = [];
  const byId = new Map();
  if (!fs.existsSync(recipesRoot)) {
    return {
      ok: false,
      recipesRoot,
      byId,
      errors: [{ code: 'RECIPES_DIR_MISSING', path: '(recipes)', message: `Recipes directory not found: ${recipesRoot}` }],
    };
  }

  const files = fs
    .readdirSync(recipesRoot)
    .filter((name) => name.endsWith('.json'))
    .sort();

  for (const file of files) {
    const filePath = path.join(recipesRoot, file);
    let recipe;
    try {
      recipe = readJsonFile(filePath);
    } catch (error) {
      errors.push({ code: 'RECIPE_PARSE_ERROR', path: `atlas-recipes/${file}`, message: error.message });
      continue;
    }
    const problems = [];
    if (typeof recipe.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(recipe.id)) problems.push('invalid id');
    if (typeof recipe.version !== 'string') problems.push('missing version');
    if (recipe.status !== 'available') problems.push(`status must be "available" (got ${recipe.status})`);
    const dataFormats = Array.isArray(recipe.dataFormats) && recipe.dataFormats.length > 0 ? recipe.dataFormats : ['geojson'];
    const rasterOnly = dataFormats.length === 1 && dataFormats[0] === 'raster';
    if ((!Array.isArray(recipe.geometryTypes) || recipe.geometryTypes.length === 0) && !rasterOnly) {
      problems.push('missing geometryTypes');
    }
    if (!recipe.paramsSchema || typeof recipe.paramsSchema !== 'object') problems.push('missing paramsSchema');
    if (problems.length) {
      errors.push({
        code: 'RECIPE_CONTRACT_ERROR',
        path: `atlas-recipes/${file}`,
        message: problems.join('; '),
      });
      continue;
    }
    if (byId.has(recipe.id)) {
      errors.push({
        code: 'RECIPE_ID_DUPLICATE',
        path: `atlas-recipes/${file}`,
        message: `duplicate recipe id "${recipe.id}"`,
      });
      continue;
    }
    byId.set(recipe.id, { ...recipe, file });
  }

  return { ok: errors.length === 0, recipesRoot, byId, errors };
}
