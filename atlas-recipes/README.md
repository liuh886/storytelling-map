# Map Atlas recipes

Recipes are parameterized rendering capabilities shared by every map. A
`map.spec.json` references recipes by id and supplies `params`; the engine
validates those params against each recipe's `paramsSchema` and renders the
layer. **Layers are composable**: one spec can stack any number of layers of
any recipe type (basemap polygons → raster → polygons → lines → symbols →
labels), in declarative order, and each layer can be toggled in the web output
and rendered together into PNG exports.

New maps should pick existing recipes and compose them instead of copying
engine code. Reusable pre-styled layers (recipe + dataset + params + legend +
tooltip + scope) live in `atlas-layers/registry.json` and are referenced with
`{"use": "<package-id>"}`; see `atlas-layers/README.md`.

## Available (v0.1)

| Recipe id | File | Data format / geometry | Purpose |
| --- | --- | --- | --- |
| `choropleth` | `choropleth.json` | GeoJSON Polygon / MultiPolygon | Fill polygons by a numeric property (quantile / equal / threshold); shared class breaks and legend for web + PNG |
| `bubble-cluster` | `bubble-cluster.json` | GeoJSON Point / MultiPoint | Proportional point bubbles with optional clustering; uses feature geometry or lat/lon fields |
| `polygons` | `polygons.json` | GeoJSON Polygon / MultiPolygon | Fixed or category-driven polygon overlay: fill colour/opacity, stroke, width, dash; per-category groups and legend |
| `lines` | `lines.json` | GeoJSON LineString / MultiLineString | Pipeline corridors, cables or graticules: colour, width, opacity, dash, line cap; optional categories |
| `symbols` | `symbols.json` | GeoJSON Point / MultiPoint | Categorical point symbols: `circle` / `square` / `triangle` / `diamond` / `ring`, per-category colour & size, legend, hover tooltips |
| `raster` | `raster.json` | registered `raster` dataset (local PNG + `bounds`) | Offline georeferenced raster overlay (heat-flow surface, bathymetry, masks) with opacity, resampling and zoom limits |
| `labels` | `labels.json` | GeoJSON Point / MultiPoint | Plain text labels and boxed callout cards with leader lines; anchor geometry + optional displaced label coordinates, tone/size/leader properties |

## Composing a map (example)

```json
{
  "layers": [
    { "id": "bathy", "recipe": "raster", "data": { "dataset": "europe-bathymetry" }, "toggleable": true, "params": { "opacity": 0.95 } },
    { "id": "land", "recipe": "polygons", "data": { "dataset": "europe-countries-50m" }, "params": { "fillColor": "#f2ede1", "fillOpacity": 0.97, "strokeColor": "#83959e", "strokeWidth": 0.6 } },
    { "id": "projects", "recipe": "polygons", "toggleable": true, "data": { "dataset": "europe-tz-projects" }, "params": { "categoryField": "category", "categories": { "completed": { "label": "已完成", "color": "#2f8a5c", "fillOpacity": 0.55 }, "planned": { "label": "规划", "color": "#e59a3a", "strokeDash": [4, 2.5] }, "candidate": { "label": "扩展候选（示意）", "color": "#5b9bb5", "fillOpacity": 0.14, "strokeDash": [3, 3] } } } },
    { "id": "labels", "recipe": "labels", "data": { "dataset": "europe-tz-labels" }, "params": { "textField": "text", "subField": "sub", "toneField": "tone", "sizeField": "size", "leaderField": "leader", "labelLonField": "label_lon", "labelLatField": "label_lat" }, "legend": { "visible": false } }
  ]
}
```

- Layer order in `layers` is the MapLibre draw order; DOM `labels` always sit on top.
- Set `"toggleable": true` on layers that should get a visibility checkbox in their legend section.
- Set `"legend": { "visible": false }` for basemap / graticule / labels layers that should not add a legend section.
- Any layer's auto legend can be overridden with explicit `legend.items` (`label`, `color`, `shape` = `square` | `circle` | `triangle` | `diamond` | `ring` | `line`, optional `size`, `stroke`, `dash`).
- `tooltip` accepts property names or `{ "field", "label" }` objects; values are read from feature properties on hover.
- `raster` datasets are registered in `atlas-data/registry.json` with `format: "raster"`, `bounds: [west, south, east, north]`, optional `valueRange` / `unit`, and a local image path. They are copied into each web bundle at build time — **no remote tile servers or API keys**.
- `labels` records put the anchor in the Point geometry; `label_lon` / `label_lat` move the box elsewhere and `leader: true` draws the leader line. Tones are CSS colour keys: `note`、`blue`、`green`、`red`、`orange`、`amber`、`teal`、`purple`、`slate` plus plain-text `plain`、`sea`、`coord`.

## Reference pilots

- `atlas-engine/specs/pilots/europe-geothermal.spec.json` — raster + polygons + lines + symbols + labels (6 layers)
- `atlas-engine/specs/pilots/europe-tz.spec.json` — raster + polygons + shallow-water layer + category polygons + labels (6 layers)
- `atlas-engine/specs/pilots/cee-ukraine-energy.spec.json` — polygons + lines + symbols + callouts (6 layers, right-side legend)
- `atlas-engine/specs/pilots/coastal-china-overview.spec.json` — raster + polygons + lines + choropleth + symbols + labels (flagship showcase)
- `atlas-engine/specs/pilots/coastal-china-people.spec.json` — raster + polygons + lines + bubble-cluster + labels
- `atlas-engine/specs/pilots/coastal-china-culture.spec.json` — raster + polygons + lines + symbols + labels
- `oceanhub-opportunity-pilot.spec.json` / `me-market-225-pilot.spec.json` — early archived pilots (kept for regression)

## Planned / not yet available

- `flow-arc` — origin–destination flows and arcs (requires a declared flow dataset contract)
- `route-story` — ordered routes and story beats (draws on `living-atlas` / `chongzhen` experience, not their code)

The recipe file is the contract: `id`, `version`, `status`, `geometryTypes`,
optional `dataFormats` (default `["geojson"]`), and `paramsSchema` (JSON Schema
draft 2020-12 fragment). The validator rejects unknown recipes, wrong dataset
formats and invalid params with structured error codes.
