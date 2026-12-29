# Map Atlas CLI reference

Entry points:

- Installed/repo wrapper: `node skills/map-atlas/scripts/atlas.mjs <command> ...`
- Direct engine CLI: `node atlas-engine/bin/atlas.mjs <command> ...`
- Launcher resolves repo root from `MAP_ATLAS_ROOT` or `skills/map-atlas/scripts` location.

Global options (where supported): `--json`, `--root <repo>`, `--data-root <dir>`,
`--recipes-root <dir>`, `--out <dir>`, `--help`, `-h`.

## `atlas init <dir> [--template <name>] [--force]`

Creates `<dir>/map.spec.json` and a short README with the commands. Refuses a
non-empty directory unless `--force`. Templates: `starter`,
`countries-population-demo`, `oceanhub-opportunity-pilot`,
`me-market-225-pilot`, `europe-geothermal`, `europe-tz`,
`cee-ukraine-energy`, `world-tz-overlay`, `global-oil-gas`,
`coastal-china-overview`, `coastal-china-people`, `coastal-china-culture`
(aliases also include their spec ids).

Templates are the same specs used by tests/pilots; the generated project has no
copied engine code and references datasets by id through `atlas-data/registry.json`.

## `atlas add-data <file> --id <id> --title <title> --publisher <name> --source-url <url> --license <name> --license-url <url> --attribution <text> [options]`

Copies a local dataset into `atlas-data/datasets/<id>/`, computes size + sha256
and upserts the registry entry, then validates the resulting registry.

Additional options: `--version <v>` (default accessed date), `--accessed-at
YYYY-MM-DD` (default today), `--crs` (default `EPSG:4326`), `--format
geojson|pmtiles|raster` (default `geojson`), `--bounds w,s,e,n` (required for
`raster` PNG/WebP/JPG), `--feature-id-field <field>`, `--description <text>`,
`--redistributable true|false` (default `false`), `--force` (replace an existing
id). For `pmtiles`, `--geometry-types Point,Polygon,...` is required and
fields/geometry detection is skipped.

GeoJSON input must be a non-empty `FeatureCollection` with supported geometry
types; field names and inferred types are auto-registered. Duplicate ids fail
without `--force`.

## `atlas validate <spec.json> [--json]`

Layers checked:

1. `map.spec.json` against `atlas-engine/schemas/map.spec.schema.json` (including required `i18n` with zh/en locales).
1b. Resolve `style` against `atlas-styles/registry.json` (`--styles-root <dir>`) or fall back to legacy `theme`; resolve `use` layer references against `atlas-layers/registry.json` (`--layers-root <dir>`).
2. Registry schema, referenced dataset file existence, `sizeBytes`, sha256,
   GeoJSON structure/geometry types.
3. Recipe exists in `atlas-recipes/`, params match `paramsSchema`, geometry is
   compatible, threshold colors count, etc.
4. Referenced fields (`valueField`, `labelField`, `tooltip`, lat/lon fields)
   exist in actual feature properties; outputs/views semantics.

Exit 0 pass, 1 validation error. `--json` prints the full result object.

## `atlas build <spec.json> [--out <dir>]`

Builds `atlas-output/<spec-id>/web/` (or `<out>/<spec-id>/web/`):

- `index.html`, content-hashed `assets/engine.<hash>.js`,
  `assets/engine.<hash>.css`, `assets/chunk-*.<hash>.js` (split modules such as
  `windy-field`), `assets/maplibre-gl-worker.<hash>.mjs`,
  `assets/atlas-projection-worker.<hash>.js`, `data/map.json`,
  `data/*.<hash>.json` (deferred layers and `infoCard` / `cityCard` details),
  optional `data/basemap.pmtiles`, optional `data/vector-fields/` snapshots
  and one local image per `raster` layer (`data/<layer-id>.webp|png|jpg`).
  `use` layer references are resolved before writing `map.json`; localized
  values stay as locale maps for live switching.
- Computes class breaks, bubble radius, legend, search index metadata and stats
  once in Node for both web and PNG. `theme.options` embeds every renderable
  style and any layer whose params contain `@token` references gets
  `styleVariants[styleId]` for runtime style switching (no rebuild).

## `atlas export <spec.json> [--out dir] [--width N] [--height N] [--filename name]`

Builds (unless reused internally) and renders the same page in headless local
Chrome via Playwright, writing PNG to `<out>/<spec-id>/exports/<filename>`
(default filename `${specId}.png`, default dimensions from `outputs.png`).

## `atlas qa <spec.json> [--out dir]`

Builds and loads the page at `qa.screenshotViewports` (default 1440×900 and
390×844), writes screenshots and `<spec-id>-qa-report.json` under
`<out>/<spec-id>/qa/`. Checks per viewport: HTTP 200, map ready, title, source
annotation, legend DOM count vs build plan, no page/console errors, no external
requests, no horizontal overflow, link/anchor validity, info panels fit viewport
without clipping, **bilingual zh/en switch works**, and **settings / projection /
basemap / graticule / north arrow controls work** (31 checks for 2 viewports;
17 for a single-viewport spec). Specs with `styleSwitcher: true` also run
`style switch works` per viewport, and specs with `cityCard` add a city-card
click check (35 checks for the three Coastal China plates); `global-oil-gas`
reports 33/33.

## `atlas list-templates | list-datasets | list-recipes | list-layers | list-styles [--json]`

Discovery commands used by agents before writing a spec. `list-datasets`
prints `id format geometryTypes title`. `list-layers` prints
`id recipe dataset scope toggleable title` for reusable packages in
`atlas-layers/registry.json` (`--layers-root <dir>` selects another root).
`list-styles` prints `id kind renderer title` for named styles in
`atlas-styles/registry.json` (`--styles-root <dir>`); map styles resolve tokens
from `extends` built-in themes/styles.

## Local serving

```bash
python -m http.server 8000 --directory atlas-output/<spec-id>/web
```

The engine build is fully static and local; PMTiles uses HTTP Range requests
(the CLI QA/export static server implements Range 206).


## Release gate

```bash
node scripts/verify-release.mjs        # engine tests + golden QA + interactions + data/link audit
node scripts/verify-release.mjs --quick  # tests + manifest/data/link audit only
```
