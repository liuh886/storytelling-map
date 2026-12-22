# Recipes & composable layers

Recipe contracts live in `atlas-recipes/*.json`; each has `id`, `version`,
`status`, `geometryTypes`, optional `dataFormats` (default `["geojson"]`) and
`paramsSchema` (JSON Schema draft 2020-12 fragment). The validator and engine
both consume these files. **One spec can stack any number of layers of any
recipes**, in draw order; each layer gets its own source, legend section,
optional toggle checkbox and hover tooltips.

Common layer fields (`map.spec.json`):

- **Reusable package reference**: `{ "use": "atlas-layers package id" }` (optionally with
  `id`, `params`, `data`, `legend`, `tooltip`, `toggleable`, `visible` overrides).
  `atlas validate/build/qa` resolve packages from `atlas-layers/registry.json`;
  `atlas list-layers` lists them. Every map's core thematic data layers must be
  published as packages so another map can overlay them.
- Inline layers: `id`, `recipe`, `data.dataset` (registered id), optional `data.filter`
- `title`, `description`, `visible`, `toggleable` (boolean; renders a legend checkbox)
- `legend`: `{ "title"?, "visible"?, "items"?: [{ "label", "color", "shape"?: "square"|"circle"|"triangle"|"diamond"|"ring"|"line", "size"?, "stroke"?, "dash"? }] }`
  — explicit `legend.items` overrides auto legend for `polygons`/`lines`/`symbols`/`raster`; use `"legend": { "visible": false }` to omit a section (basemap, graticule, labels).
- `tooltip`: array of property names or `{ "field", "label" }` objects shown on hover (MapLibre layers).
- `params`: recipe-specific (below). Any colour value may be a hex string or a style token reference such as `"@land"` / `"@boundary"` / `"@muted"` resolved by the build from the active `style` (see `styles.md`).
- `style`: named style from `atlas-styles/registry.json` (string or `{preset, overrides}`); takes precedence over `theme`.
- Layer order in `layers[]` = MapLibre draw order; DOM `labels` always render on top.

## `choropleth`

Polygon / MultiPolygon fill by a numeric property; breaks, colors and legend computed once in Node and shared by web + PNG.

- `valueField` (required), `labelField?`
- `scale` (required): `{ "type": "quantile" | "equal", "classes": 2..9, "scheme": "mineral-green" | "mineral-blue" | "gold-ink" | "ocean-stage" | "warm-sand", "noDataColor"?, "opacity"? }` or `{ "type": "threshold", "thresholds": [...], "colors": [...], "noDataColor"?, "opacity"? }` (`colors.length = thresholds.length + 1`, strictly increasing).
- `opacity`, `strokeColor` (`#hex`), `strokeWidth`.

Missing / non-numeric values get `noDataColor`; legend reports `无数据（N）`.

## `bubble-cluster`

Lines support optional `animation: {type:"flow", particles, trail, speed, trailGap, size, opacity}` rendered by the engine as moving particles along LineString/MultiLineString paths (used by carbon flows and near-real-time wind/current streamlines).

Point / MultiPoint proportional bubbles with optional deterministic screen-pixel clustering rendered as a native MapLibre circle layer plus DOM cluster labels (deck.gl removed).

- `valueField` (required), `latField?` / `lonField?` (for non-point datasets or property coords), `labelField?`, `groupField?`, `colorField?`
- `color` (`#hex`), `opacity`, `radiusScale`: `{ "min", "max", "mode": "sqrt"|"linear" }`, `cluster`: `{ "enabled", "radius", "maxZoom" }`.

Records with missing values/coordinates are counted in stats and skipped — never treated as 0, never given fabricated coordinates.

## `polygons`

Polygon / MultiPolygon overlay with fixed or category-driven styles: basemap land fills, basin outlines, shallow-water zones, project/area polygons.

- Fixed style: `fillColor` (`#hex`), `fillOpacity` (0–1), `strokeColor`, `strokeWidth`, `strokeOpacity`, `strokeDash` (`[dash, gap]`).
- Category style: `categoryField` + `categories: { "<value>": { "label", "color", "fillOpacity", "strokeColor", "strokeWidth", "strokeOpacity", "strokeDash" } }`. Unlisted values get a fallback group labelled by their raw value.
- `legendTitle?`; explicit `legend.items` overrides generated category swatches. Each category group is rendered as its own fill + outline pair, so per-category dash/opacity work reliably.
- Tooltips work on fill/outline layers; set `fillOpacity: 0` for outline-only layers (e.g. country boundaries over a raster).

## `lines`

LineString / MultiLineString overlay (pipelines, corridors, cables, graticules).

- `color`, `width` (0.2–30), `opacity`, `dash` (`[dash, gap, ...]`), `lineCap` (`butt|round|square`)
- Optional `categoryField` + `categories` (`color`, `width`, `opacity`, `dash`, `label`); `legendTitle?`; explicit `legend.items` supported (`shape: "line"`).

## `symbols`

Categorical Point / MultiPoint symbols (no clustering; precision report markers).

- Fixed style: `color`, `shape` (`circle|square|triangle|diamond|ring`), `sizePx` (2–80), `strokeColor`, `strokeWidth`, `opacity`.
- Category style: `categoryField` + `categories: { "<value>": { "label", "color", "shape", "sizePx", "strokeColor", "strokeWidth" } }`.
- `legendTitle?`; explicit `legend.items` supported. Symbols are constant screen size; images are generated on canvas at runtime (no sprite assets needed).

## `raster`

Local georeferenced PNG overlay — no remote tile servers or keys.

- Dataset must be registered with `"format": "raster"`, a local `.png/.webp/.jpg` path and `"bounds": [west, south, east, north]`; optional `valueRange`, `unit`. Add with `atlas add-data image.png --format raster --bounds w,s,e,n ...` or a data-prep script.
- `params`: `opacity` (0–1, default 0.9), `resampling` (`linear|nearest`), `minZoom?`, `maxZoom?`.
- Build copies the image into `web/data/<layer.id>.<ext>` and emits an image source; the browser uses MapLibre `image` source warped to the bounds (EPSG:4326).
- Legend is explicit via `layer.legend.items`; pair with polygons/lines/symbols/labels in the same spec. Prefer transparent pixels for areas covered by other layers (e.g. ocean-only bathymetry, land-only heat flow).

## `labels`

Plain region/sea/coordinate labels and boxed callouts with leader lines, rendered as DOM overlays projected from lon/lat.

- Feature geometry = anchor point. Properties: `text` (required), `sub`, `tone`, `size` (`xs|sm|md|lg`), `leader` (boolean), `label_lon` / `label_lat` (optional box position; if omitted the anchor is used).
- `params`: `textField` (required), `subField?`, `toneField?`, `sizeField?`, `leaderField?`, `labelLonField?` + `labelLatField?` (must come as a pair), `defaultTone?`, `defaultSize?`.
- Tones: `note`、`blue`、`green`、`red`、`orange`、`amber`、`teal`、`purple`、`slate` for callout accent bars + leader lines; `plain`、`sea`、`coord` for plain text styles. Unknown tones fall back to `note`.
- With `leaderField`, a true value draws a leader line from anchor to the label box edge and a small anchor dot; labels partially outside the viewport are automatically hidden.
- Use `"legend": { "visible": false }` on the labels layer; callouts stay independent from symbol/polygon toggles (stack order is up to the spec).

## Stacking recipes safely

1. Base geography → `polygons` (or `basemap: pmtiles` / none).
2. Thematic surface → `raster` (transparent where other layers show) or `choropleth`.
3. Boundaries/zones → `polygons`; corridors → `lines`; points → `symbols`.
4. Annotations → `labels` using anchor + displaced `label_lon/label_lat` and explicit `leader: true`.
5. `toggleable: true` on thematic layers users may want to switch; `"legend": { "visible": false }` on basemap, graticule and labels.
6. QA checks legend item counts = build plan, no external requests, panels fit, and (with custom tests) toggle/tooltip behavior.

## Planned recipes

- `flow-arc` — origin–destination flows and arcs (requires a declared flow dataset contract)
- `route-story` — ordered routes and story beats (draws on `living-atlas` / `chongzhen` experience, not their code)


## Bilingual conventions (required for every map)

- Every spec requires `"i18n": { "default": "zh", "locales": ["zh", "en"], "labels": { "zh": "中", "en": "EN" } }`.
- Spec, layer and package text fields accept either a string or a locale map
  `{ "zh": "...", "en": "..." }`: `title`, `subtitle`, `description`,
  `legend.title`, legend item/category `label`, `annotations.source/asOf/notes/disclaimer`,
  tooltip `label` (and `field` may be a locale map of field names).
- Data-driven strings use base fields plus locale suffixes: `labels` reads
  `textField` then `<field>_en` (e.g. `text_en`, `sub_en`); tooltip values read
  `<field>` then `<field>_en` (e.g. `name_en`, `summary_en`, `status_label_en`).
  Missing `_en` falls back to the base value.
- The engine renders a `中 / EN` switch inside the title card by default,
  updates title/legend/labels/tooltips/source live, sets `<html lang>` and
  `document.title`, and exposes `window.__atlas.setLocale/getLocale/getLocales`.
  `?lang=en` selects English on load. `view.fit: "bounds"` fits `view.bounds` at
  load time (used by global overlay maps).
- QA includes a bilingual check per viewport (buttons exist, zh→en title changes,
  restores default locale for the screenshot).
