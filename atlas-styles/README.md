# Map Atlas reusable styles

`atlas-styles/registry.json` names the map looks we have built and makes them
reusable by reference. A style controls **colour, paper/sea/land tones, ink,
typography and panel surfaces** (theme tokens) plus an optional default
`basemap`; it is independent of **which layers** are drawn on top.

A `map.spec.json` selects a style by id:

```json
{"style": "atlas-warm"}
```

or with one-off token overrides:

```json
{"style": { "preset": "atlas-warm", "overrides": { "accent": "#a33327" } }}
```

`style` takes precedence over the legacy `theme` field (`theme` remains
supported for ad-hoc tokens without a named preset). `atlas list-styles`
lists every entry; `atlas validate` rejects missing ids (`STYLE_NOT_FOUND`) or
non-renderable stage styles (`STYLE_NOT_RENDERABLE`).

## Style catalogue

### Renderable Map Atlas 2D styles (`kind: "map"`)

| ID | 中文名 | English | Base | Character | Used by |
| --- | --- | --- | --- | --- | --- |
| `silk` | 绢本 | Silk | built-in `silk` | Warm silk paper, gold accent, mineral-green land — 2D abstraction of the Act 1 living-atlas palette | `world-tz-overlay`, base for report styles |
| `neutral` | 素笺 | Neutral Editorial | built-in `neutral` | Warm-grey paper, white cards, teal accent | 225 Middle East pilot, starter demo |
| `ocean-dark` | 墨海 | Ocean Dark | built-in `ocean-dark` | Deep navy ground, cyan highlight, dark cards | OceanHub opportunity pilot |
| `ocean-light` | 冰海 | Ocean Light | built-in `ocean-light` | Ice-blue ground, white cards, teal accent | OceanHub light workspace |
| `atlas-warm` | 图志 · 暖纸 | Atlas Warm | `silk` + overrides | Warm-white cards, slate ink, shiqing accent, pale-blue sea, warm-paper land | Europe geothermal, CEE/Ukraine |
| `atlas-coast` | 图志 · 浅滩 | Atlas Coast | `silk` + overrides | Same editorial layout, cooler paper/sea for water topics | Europe TZ; Coastal China Atlas default style (3 plates + editorial shell) |

### Narrative stage styles (`kind: "stage"`, catalogue only)

These describe the 3D/paper-slip styles owned by the narrative engines; they
are listed for naming consistency and are **not** selectable by Map Atlas 2D
specs.

| ID | 中文名 | English | Renderer | Notes |
| --- | --- | --- | --- | --- |
| `silk-stage` | 绢本 · 立体舞台 | Silk Stage | `living-atlas` | Full-bleed 3D DEM relief, silk/mineral-green shaders, gold/vermilion marks, transparent HUD and seal |
| `silk-slip` | 绢本 · 纸签沙盘 | Silk Slip | `chongzhen` | Same silk/mineral-green palette and 3D relief on paper-slip markers, seal red and a light HUD |

Stage token sources: `living-atlas/src/stage/palette.js` (`TOKENS`) and
`chongzhen/style.css` (`:root`); their core palette is mirrored in the stage
entries in `registry.json` for discovery.

## Token references (`@token`)

Base layers and any layer params can bind colours and widths to the active
style instead of hard-coding hex values:

```json
{
  "params": {
    "fillColor": "@land",
    "fillOpacity": 0.97,
    "strokeColor": "@boundary",
    "strokeWidth": 0.6
  }
}
```

- Supported tokens: `bg`, `surface`, `surfaceAlt`, `ink`, `muted`, `line`,
  `accent`, `accentText`, `sea`, `land`, `landuse`, `street`, `boundary`,
  `noData`, plus `fontSerif` / `fontSans` (kebab-case aliases such as
  `@surface-alt` / `@accent-text` work too).
- Build resolves `@token` strings recursively in `layer.params`; validation
  rejects unknown references with `STYLE_TOKEN_UNKNOWN`.
- Base layer packages in `atlas-layers/registry.json` (`europe-countries-*`,
  `world-countries-land`, `europe-graticule`, `world-graticule`) use tokens, so
  the same package recolours automatically across `atlas-warm`, `atlas-coast`,
  `ocean-dark`, `neutral`, etc.
- Data-driven thematic colours (category fills, raster colormaps, choropleth
  schemes) stay semantic/data-bound; styles change the paper, sea, borders, UI
  chrome and any explicitly token-bound layer param, not the meaning of a
  heat-flow colour ramp.

## Runtime switching & map settings

Named styles are not only build-time. Every Map Atlas build stores the nine map
styles in `payload.theme.options` (default first) and precomputes
`layer.styleVariants[styleId]` for token-bound layers. The runtime **settings
panel** (gear button, top-right on every map, including specs without
`"styleSwitcher": true`) exposes: projection (`Mercator` / `Globe`), basemap
style cards, graticule, north arrow, scale bar and pointer coordinates. The
browser swaps CSS variables, base map paint, token-bound layer paints, legend
and bubble overlay in place — no rebuild or reload.

URL deep links: `?style=<id>&projection=globe&graticule=0&compass=0&scale=0&coords=1`.
Embedded maps bridge style changes with their host page through
`atlas-style` / `atlas-set-style` (and accept `atlas-set-projection`)
postMessage events, mirroring the locale bridge. `atlas-coast` and `atlas-warm` are paired editorial styles; `silk`, `neutral`,
`blueprint`, `terrain`, `mono`, `ocean-dark` and `ocean-light` remain available
on the same data. The legacy `"styleSwitcher": true` flag is
retained in specs/payloads for compatibility; the settings panel is always
available.

## Reuse recipe

1. Pick a style (`atlas list-styles`) — e.g. `atlas-warm` for reports,
   `atlas-coast` for bathymetry/TZ, `ocean-dark`/`ocean-light` for OceanHub.
   The Coastal China Atlas shell (`coastal-cities/atlas/index.html`) mirrors the
   `atlas-coast` palette so iframe plates and page chrome read as one atlas.
2. Pick reusable layer packages (`atlas list-layers`) and stack them with
   `{"use": "<package-id>"}`; base layer packages already follow the style.
3. Optional per-map token overrides only when a topic needs an accent accent
   (e.g. `{"style": {"preset": "atlas-warm", "overrides": {"accent": "#a33327"}}}`).
4. Run `atlas validate`, `atlas qa`, `atlas export`.

See `skills/map-atlas/references/styles.md` for the agent-facing quick reference.


## v1.0 freeze

Six renderable map styles + two stage catalogue entries are frozen for Map Atlas v1.0 (2026-12-20); new styles require a real recurring need and must add tests, docs and QA coverage (see `docs/evidence/map-atlas-v1/CONVERGENCE_MANIFEST.md`).
