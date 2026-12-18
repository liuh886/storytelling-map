# Map Atlas recipes

Recipes are parameterized rendering capabilities shared by every map. A
`map.spec.json` references a recipe by id and supplies `params`; the engine
validates those params against the recipe's `paramsSchema` and renders the
layer. New maps should pick an existing recipe instead of copying code.

## Available (v0.1)

| Recipe id | File | Geometry | Purpose |
| --- | --- | --- | --- |
| `choropleth` | `choropleth.json` | Polygon / MultiPolygon | Fill polygons by a numeric or categorical property; shared class breaks and legend for web + PNG |
| `bubble-cluster` | `bubble-cluster.json` | Point / MultiPoint | Proportional point bubbles with optional clustering; uses feature geometry or lat/lon fields |

## Planned / not yet available

Recipes are added only when a pilot map or a user request proves the need:

- `flow-arc` — origin–destination flows and arcs (requires a declared flow dataset contract)
- `route-story` — ordered routes and story beats (draws on `living-atlas` / `chongzhen` experience, not their code)
- `raster-contour` — COG/raster tiles or isolines (evaluated after raster datasets are registered)

The recipe file is the contract: `id`, `version`, `status`, `geometryTypes`
and `paramsSchema` (JSON Schema draft 2020-12 fragment). The validator rejects
unknown recipes and invalid params with structured error codes.
