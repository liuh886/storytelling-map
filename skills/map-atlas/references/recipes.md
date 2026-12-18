# Recipes

Recipe contracts live in `atlas-recipes/*.json`; each has `id`, `version`,
`status`, `geometryTypes` and `paramsSchema` (JSON Schema fragment). The
validator and engine both consume these files.

## `choropleth`

Polygon / MultiPolygon fill by a numeric property; breaks, colors and legend are
computed once in Node (`atlas-engine/src/engine/recipes/choropleth.mjs`) and
shared by web and PNG.

Parameters (`params`):

- `valueField` (required): numeric feature property.
- `labelField` (optional): property for labels/tooltips.
- `scale` (required):
  - `{ "type": "quantile" | "equal", "classes": 2..9, "scheme": "mineral-green" | "mineral-blue" | "gold-ink" | "ocean-stage" | "warm-sand", "noDataColor"?, "opacity"? }`
  - or `{ "type": "threshold", "thresholds": [...], "colors": ["#...", ...], "noDataColor"?, "opacity"? }`
    — `colors` length must be `thresholds.length + 1`; thresholds strictly increasing; class uses `value <= threshold`.
- `opacity` (optional top-level alias), `strokeColor` (`#hex`), `strokeWidth`.

Missing / non-numeric values get `noDataColor`; the QA/legend reports
`无数据（N）`. Use threshold scales for counts/rank labels (e.g. thresholds
`[0, 1]` cleanly maps 0 / 1 / >1 in the OceanHub pilot).

Schemes are 9-stop sequential palettes; `schemeColors(scheme, classes)` samples
light→dark evenly. Color is never the sole carrier: legend labels include
ranges/values and source card carries attribution.

## `bubble-cluster`

Point / MultiPoint proportional bubbles with optional screen-pixel clustering
rendered through deck.gl `ScatterplotLayer`; cluster count labels are DOM
overlays.

Parameters (`params`):

- `valueField` (required): numeric property controlling radius; records with
  null/non-numeric values are counted in `stats.missingValue` and not plotted
  (never treated as 0).
- `latField` / `lonField` (optional): required when dataset has no Point
  geometry; also accepted for point datasets when properties carry coords.
- `labelField`, `groupField`, `colorField` (optional; fields validated).
- `color` (`#hex`), `opacity` (0–1).
- `radiusScale`: `{ "min": 1..80, "max": 1..120, "mode": "sqrt" | "linear" }`.
- `cluster`: `{ "enabled": bool, "radius": 8..120 (px), "maxZoom": 0..22 }`;
  when enabled and current zoom ≤ `maxZoom`, points are greedily grouped within
  the screen-pixel radius around cluster centroids; labels show counts; above
  maxZoom individual bubbles render.

Records with missing coordinates are excluded (`stats.missingCoord`) — never
fabricate coordinates (e.g. country-confidence records stay in aggregates).

## Planned recipes

See `atlas-recipes/README.md`: `flow-arc`、`route-story`、`raster-contour` are
not implemented yet; the validator rejects unknown recipe ids.
