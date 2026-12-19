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
