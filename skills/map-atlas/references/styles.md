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
- `blueprint` — 蓝图 / Blueprint: deep blue drafting ground, pale cyan linework, amber accent (marine engineering/infrastructure).
- `terrain` — 地形图志 / Terrain Atlas: warm paper land, misty blue sea, olive accent (terrain/watershed/ecology).
- `mono` — 素墨 / Monochrome: minimal paper white and graphite, muted sea/land so thematic colours are the sole focus.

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

## Runtime style switching & map settings (2026-12-22)

Every build embeds all nine renderable map styles (`atlas-coast`, `atlas-warm`,
`silk`, `neutral`, `blueprint`, `terrain`, `mono`, `ocean-dark`, `ocean-light`)
in `payload.theme.options` (default style first) and precomputes
`layer.styleVariants[styleId]` for layers whose params contain `@token`
references (polygon fills/strokes, line colours including `@river`, choropleth
strokes, symbol colours, bubble bases). The browser exposes them through a
**settings panel** (gear button, top-right on every map, regardless of
`styleSwitcher`): 4 projections (`Mercator` / `Globe` / `Equirectangular` /
`Equal-area`), basemap style cards, basemap layer switches, graticule, north
arrow, scale bar and pointer coordinates. The left panel has **Layers / Legend**
tabs: Layers lists toggleable rows with drag / ↑↓ reordering; Legend shows
swatches on demand. The source card collapses to a compact disclaimer bar
(first visit expanded, auto-collapses and remembers state). The engine swaps
CSS variables, base map paint, token-bound layer paints, the legend and bubble
layers without rebuilding or reloading.

- Deep links: `?style=ocean-dark`, `?projection=globe|equirectangular|equal-area`, `?graticule=0`, `?compass=0`, `?scale=0`, `?coords=1` (combine with `?lang=en`).
- API: `window.__atlas.getStyle() / getStyles() / setStyle(id)`, `getProjection() / setProjection(id)` (`mercator|globe|equirectangular|equal-area`), `getGraticule() / setGraticule(bool)`, `setNorthArrow`, `setScaleBar`, `setCoordinates`, `openSettings(bool)`, `getSettings()`, `getLayerOrder()`, `setSourceExpanded(bool) / getSourceExpanded()`, `openCityCard(name) / closeCityCard() / getOpenCityCard()`.
- Map toolbar: settings, compass/north arrow (click resets north), zoom ±, fullscreen, reset view; live scale bar; optional coordinate readout.
- Iframe bridge: the map posts `{ type: "atlas-style", styleId, specId }` to its parent and accepts `atlas-set-style`, `atlas-set-locale` and `atlas-set-projection`.
- Data-driven colours (choropleth classes, category fills, raster ramps) stay data-bound; the style changes paper/sea/land, token-bound borders/strokes, chrome and UI surfaces.
- The legacy `"styleSwitcher": true` flag is still accepted for compatibility, but no longer gates the picker; all specs now expose basemap switching, projection and map elements in the settings panel.
- Specs without a graticule layer get a generated adaptive graticule (`atlas-graticule-dynamic`) when the setting is enabled; specs with a `graticule` lines layer reuse it.
