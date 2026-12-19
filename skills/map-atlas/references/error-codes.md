# Failure paths and error codes

All validation/CLI failures are structured: `[CODE] path — message`.
Exit codes: `0` success · `1` validation/build/export/QA failure · `2` usage
error (bad flags/missing args/unknown template).

## Spec / schema

- `SPEC_FILE_MISSING` — spec path does not exist.
- `SPEC_PARSE_ERROR` — spec is not valid JSON.
- `SPEC_SCHEMA_ERROR` — JSON Schema violation in `map.spec.json` (missing
  title/specVersion, wrong type, unknown fields, extra properties, etc.).
- `VIEW_CENTER_INVALID`, `VIEW_BOUNDS_INVALID`, `VIEW_ZOOM_RANGE_INVALID` —
  invalid coordinates/range/bounds/zoom.

## Dataset registry and integrity

- `REGISTRY_MISSING`, `REGISTRY_PARSE_ERROR`, `REGISTRY_SCHEMA_ERROR`,
  `DATASET_ID_DUPLICATE` — registry file missing/corrupt/schema invalid/dup id.
- `DATASET_NOT_FOUND` — spec references a dataset id not in registry.
- `DATASET_FILE_MISSING` — registered local file absent.
- `DATASET_SIZE_MISMATCH`, `DATASET_CHECKSUM_MISMATCH` — file differs from
  registered `sizeBytes` / sha256.
- `DATASET_PARSE_ERROR`, `DATASET_FORMAT_ERROR` — bad JSON/GeoJSON or no
  supported geometries.
- `DATASET_FIELD_MISSING` — `valueField` / `labelField` / tooltip / lat-lon
  field not present in actual feature properties.
- `DATASET_FIELD_NUMERIC_REQUIRED` — choropleth value field has no numeric
  values.

## Recipes and layers

- `RECIPES_DIR_MISSING`, `RECIPE_PARSE_ERROR`, `RECIPE_CONTRACT_ERROR`,
  `RECIPE_ID_DUPLICATE`, `RECIPE_SCHEMA_COMPILE_ERROR`.
- `RECIPE_NOT_FOUND` — layer `recipe` id not defined in `atlas-recipes/`.
- `RECIPE_PARAMS_INVALID` — recipe params violate `paramsSchema` (e.g.
  choropleth classes 99, missing required thresholds/colors, threshold colors
  count != thresholds+1, non-increasing thresholds).
- `LAYER_ID_DUPLICATE` — duplicate layer ids.
- `LAYER_GEOMETRY_INCOMPATIBLE` — e.g. choropleth on non-polygon dataset, or
  bubble-cluster on non-point data without lat/lon fields.

## Basemap / outputs

- `BASEMAP_DATASET_REQUIRED`, `BASEMAP_DATASET_FORMAT` — `mode: "pmtiles"`
  needs a registered pmtiles dataset.
- `BASEMAP_STYLE_REQUIRED`, `BASEMAP_EXTERNAL_NOT_ALLOWED`,
  `BASEMAP_STYLE_MISSING`, `BASEMAP_STYLE_INVALID` — local-style basemap errors;
  remote `http(s)` style URLs are rejected for offline builds.
- `OUTPUT_NONE_ENABLED` — no web/png/office output enabled.
- `OUTPUT_SIZE_REQUIRED` — enabled png/office output missing integer width/height.

## CLI / reproduction failure examples

```bash
# schema failure (exit 1)
node atlas-engine/bin/atlas.mjs validate atlas-engine/specs/invalid/missing-title.spec.json
# unknown dataset (exit 1)
node atlas-engine/bin/atlas.mjs validate atlas-engine/specs/invalid/missing-dataset.spec.json
# unknown recipe (exit 1)
node atlas-engine/bin/atlas.mjs validate atlas-engine/specs/invalid/unknown-recipe.spec.json
# missing actual field (exit 1)
node atlas-engine/bin/atlas.mjs validate atlas-engine/specs/invalid/missing-field.spec.json
# bad params (exit 1)
node atlas-engine/bin/atlas.mjs validate atlas-engine/specs/invalid/bad-recipe-params.spec.json
# usage error: non-empty init target (exit 2)
node atlas-engine/bin/atlas.mjs init <non-empty-dir>
# duplicate add-data id (exit 1)
node atlas-engine/bin/atlas.mjs add-data ./x.geojson --id existing-id ...
# unknown template (exit 2)
node atlas-engine/bin/atlas.mjs init ./tmp --template does-not-exist
```

`build`/`export`/`qa` on an invalid spec re-run `validate` first and print the
same `[CODE]` diagnostics with exit 1 (QA failures print `PASS`/`FAIL` lines and
write `*-qa-report.json`). Export without enabled png/office output fails with a
clear message. Export/QA require local Chrome (`channel: 'chrome'`).


## Composable layer / raster codes (v0.1 extension)

| Code | Cause | Fix |
| --- | --- | --- |
| `LAYER_DATASET_FORMAT` | Recipe `dataFormats` does not include the dataset format (e.g. `polygons` given a `raster` dataset, or `raster` given GeoJSON) | Use matching pair: `raster` recipe ↔ `format: "raster"` dataset; vector recipes ↔ `geojson` |
| `DATASET_RASTER_BOUNDS_INVALID` | Raster registry entry missing valid `bounds: [west, south, east, north]` | Add finite bounds with west<east and south<north |
| `RECIPE_PARAMS_INVALID` (labels) | `labels` only supplied one of `labelLonField` / `labelLatField` | Provide both or neither |
| `DATASET_FIELD_MISSING` (layers) | `categoryField` or labels `textField`/`subField`/`toneField`/`sizeField`/`leaderField` not found in the GeoJSON | Fix field name or data properties |

QA tips for stacked maps: keep legend item count = build plan, use
`"legend": { "visible": false }` for basemap/graticule/labels, keep legend
content under the `max-height: 46vh` budget, and use `legend.position:
"bottom-right"` when the map's data occupies the bottom-left corner.


## i18n / layer package codes (2026-12-19)

| Code | Cause | Fix |
| --- | --- | --- |
| `SPEC_SCHEMA_ERROR` (missing `i18n` / `title` etc.) | map.spec has no `i18n { default, locales }` or other schema violation | Add `"i18n": { "default": "zh", "locales": ["zh","en"] }`; translate text as strings or `{zh,en}` objects |
| `I18N_LOCALES_REQUIRED` | `i18n.locales` does not include both `zh` and `en` | Use bilingual locales array including `zh` and `en` |
| `I18N_DEFAULT_INVALID` | `i18n.default` is not in `i18n.locales` | Set default to `zh` or `en` (must be listed) |
| `LAYER_PACKAGE_NOT_FOUND` | `layers[i].use` id missing from `atlas-layers/registry.json` | Run `atlas list-layers`; check spelling or `--layers-root` |
| `LAYERS_REGISTRY_MISSING` / `LAYERS_SCHEMA_ERROR` / `LAYER_PACKAGE_ID_DUPLICATE` | registry file missing, malformed or duplicate package id | Fix `atlas-layers/registry.json` |
| `RECIPE_PARAMS_INVALID` (localized labels) | Category/tooltip label or tooltip field uses an invalid object | Use string or `{ "zh": "...", "en": "..." }`; field objects map locale → property name |


## Style & token codes (2026-12-19)

| Code | Cause | Fix |
| --- | --- | --- |
| `STYLE_NOT_FOUND` | `spec.style` preset id missing from `atlas-styles/registry.json` | Run `atlas list-styles`; check id or `--styles-root` |
| `STYLE_NOT_RENDERABLE` | `spec.style` refers to a `kind: "stage"` catalogue entry (e.g. `silk-stage`, `silk-slip`) | Use a map style (`silk`, `neutral`, `ocean-dark`, `ocean-light`, `atlas-warm`, `atlas-coast`) |
| `STYLE_TOKEN_UNKNOWN` | Layer params reference `@token` not present in the active style tokens | Use a token from `bg/surface/surfaceAlt/ink/muted/line/accent/accentText/sea/land/landuse/street/boundary/noData` or define it in `style.overrides` |
| `STYLES_REGISTRY_MISSING` / `STYLES_SCHEMA_ERROR` / `STYLE_ID_DUPLICATE` | style registry missing, malformed or duplicate id | Fix `atlas-styles/registry.json` |
| `STYLE_EXTENDS_UNKNOWN` / `STYLE_EXTENDS_CYCLE` / `STYLE_THEME_INCOMPLETE` | bad `extends` chain or missing required theme tokens | Extend a built-in theme or map style; provide all required tokens |
