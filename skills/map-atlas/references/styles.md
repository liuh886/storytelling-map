# Styles (`atlas-styles/registry.json`)

A style is a named set of theme tokens (colours, paper/sea/land, ink, fonts,
panel surface) + optional default basemap. Layers are orthogonal: pick a style
once, then stack reusable layer packages on top. `style` overrides `theme`.

## Available ids (`atlas list-styles`)

Map styles (`kind: "map"`, usable in `map.spec.json`):

- `silk` — 绢本 / Silk: warm silk paper, gold accent, mineral-green land (2D abstraction of living-atlas v5).
- `neutral` — 素笺 / Neutral Editorial: warm-grey paper, white cards, teal accent (225 pilot).
- `ocean-dark` — 墨海 / Ocean Dark: deep navy, cyan highlight, dark cards (OceanHub dark).
- `ocean-light` — 冰海 / Ocean Light: ice blue, white cards, teal accent (OceanHub light).
- `atlas-warm` — 图志 · 暖纸 / Atlas Warm: warm-white cards, slate ink, shiqing accent, warm land (Europe geothermal + CEE).
- `atlas-coast` — 图志 · 浅滩 / Atlas Coast: cooler paper/sea variant for bathymetry/TZ.

Stage catalogue (`kind: "stage"`, NOT selectable by Map Atlas 2D specs):
`silk-stage` (living-atlas v5 3D stage), `silk-slip` (chongzhen paper-slip
sand table). They document the narrative engines' palettes.

## Using a style

```json
{ "style": "atlas-warm" }
```

or with one-off overrides:

```json
{ "style": { "preset": "atlas-warm", "overrides": { "accent": "#a33327" } } }
```

- Validation: `STYLE_NOT_FOUND`, `STYLE_NOT_RENDERABLE`; legacy `theme`
  (`string` or `{preset, overrides}`) still works when `style` is absent.
- A style may declare a default `basemap`; an explicit spec `basemap` wins.

## Token references in layer params

Base layer packages (and any layer params) can use `@token` values, resolved
by the build from the active style:

- `@bg`, `@surface`, `@surface-alt`, `@ink`, `@muted`, `@line`, `@accent`,
  `@accent-text`, `@sea`, `@land`, `@landuse`, `@street`, `@boundary`,
  `@no-data` (camelCase keys such as `@surfaceAlt` are equivalent).
- Validation flags unknown tokens as `STYLE_TOKEN_UNKNOWN`.
- `europe-countries-*`, `world-countries-land`, `europe-graticule`,
  `world-graticule` are token-bound; the same base packages recolour for
  `atlas-warm`, `atlas-coast`, `ocean-dark`, `neutral`, `silk`, etc.
- Thematic/data colours (category fills, raster colormaps, choropleth schemes)
  remain data-bound; styles do not rewrite a heat-flow or bathymetry ramp.
- Other recipes accept `@token` wherever a hex colour is allowed (schema
  patterns allow `#hex` or `@token`), so future layer packages can opt in.

## Runtime style switching & map settings (2026-12-21)

Every build embeds all renderable map styles in `payload.theme.options`
(default style first) and precomputes `layer.styleVariants[styleId]` for layers
whose params contain `@token` references (polygon fills/strokes, line colours,
choropleth strokes, symbol colours, bubble bases). The browser exposes them
through a **settings panel** (gear button, top-right on every map, regardless
of `styleSwitcher`): projection `Mercator` / `Globe`, basemap style cards,
graticule, north arrow, scale bar and pointer coordinates. The engine swaps CSS
variables, base map paint, token-bound layer paints, the legend and any bubble
overlay without rebuilding or reloading.

- Deep links: `?style=ocean-dark`, `?projection=globe`, `?graticule=0`, `?compass=0`, `?scale=0`, `?coords=1` (combine with `?lang=en`).
- API: `window.__atlas.getStyle() / getStyles() / setStyle(id)`, `getProjection() / setProjection(type)`, `getGraticule() / setGraticule(bool)`, `setNorthArrow`, `setScaleBar`, `setCoordinates`, `openSettings(bool)`, `getSettings()`.
- Map toolbar: settings, compass/north arrow (click resets north), zoom ±, fullscreen, reset view; live scale bar; optional coordinate readout.
- Iframe bridge: the map posts `{ type: "atlas-style", styleId, specId }` to its parent and accepts `atlas-set-style`, `atlas-set-locale` and `atlas-set-projection`.
- Data-driven colours (choropleth classes, category fills, raster ramps) stay data-bound; the style changes paper/sea/land, token-bound borders/strokes, chrome and UI surfaces.
- The legacy `"styleSwitcher": true` flag is still accepted for compatibility, but no longer gates the picker; all specs now expose basemap switching, projection and map elements in the settings panel.
- Specs without a graticule layer get a generated adaptive graticule (`atlas-graticule-dynamic`) when the setting is enabled; specs with a `graticule` lines layer reuse it.
