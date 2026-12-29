---
name: "map-atlas"
description: "Create, validate, build, export and QA configuration-driven thematic maps for storytelling-map from a declarative map.spec.json, local datasets and composable parameterized recipes (choropleth, bubble-cluster, polygons, lines, symbols, raster, labels). Use for new thematic maps, report figures (PNG/Office), stacked public-data map layers, or working on the Map Atlas infrastructure; not for editing the frozen living-atlas/chongzhen narratives."
---

# Map Atlas

Map Atlas is the configuration-driven map infrastructure inside the
`storytelling-map` repository. New maps default to writing a `map.spec.json`
that references registered local datasets and recipes — do not copy or rewrite
the engine.

Root resolution: this skill lives at `skills/map-atlas/`. The launcher
`scripts/atlas.mjs` finds the repository from `MAP_ATLAS_ROOT`, from its own
location (`skills/map-atlas/scripts` → repo root), and forwards to
`atlas-engine/bin/atlas.mjs`. From the repository root you can also call
`node atlas-engine/bin/atlas.mjs` directly.

## When to use

- Build a new thematic map from public/local data by stacking composable layers:
  choropleth, proportional bubbles, polygon/line overlays, categorical symbols,
  offline georeferenced rasters (heat flow, bathymetry), leader callouts & labels; bilingual zh/en switching, reusable layer packages and named styles (`atlas-styles`) are required defaults for every map.
- Produce a static interactive web page and a same-source 1920×1080 PNG for a
  report / weekly update / handbook illustration.
- Register a new dataset with source, license, version, attribution and
  checksum, then validate a spec against real fields.
- Work on the Map Atlas platform itself (schema, validator, engine, recipes,
  CLI, QA) rather than a one-off map page.

Do **not** use this skill to rewrite `living-atlas/`、`chongzhen/`、
`coastal-cities/` frozen content or data; they are cases/special cases kept
separate. Do not put business originals, NDA, quotes or internal unpublished
materials into `atlas-data/` or any static output — only public data or data
explicitly cleared for publication.

## Standard workflow

```bash
# 0) One-time in the repository
npm install --prefix atlas-engine

# 1) Create a map project from a template (blank folder gets only map.spec.json + README)
node skills/map-atlas/scripts/atlas.mjs init ./my-map --template oceanhub-opportunity-pilot
#    templates: starter, countries-population-demo, oceanhub-opportunity-pilot, me-market-225-pilot,
#               europe-geothermal, europe-tz, cee-ukraine-energy, world-tz-overlay, global-oil-gas,
#               coastal-china-overview, coastal-china-people, coastal-china-culture

# 2) (For new data) copy a public GeoJSON into atlas-data and register it
node skills/map-atlas/scripts/atlas.mjs add-data ./new-data.geojson \
  --id my-public-layer --title "My public layer" --publisher "Publisher" \
  --source-url "https://example.org/source" --license "CC0" \
  --license-url "https://example.org/license" --attribution "Source attribution" \
  --version "2026-12-18" --redistributable true
#    Raster PNG overlay: add "--format raster --bounds w,s,e,n" (see references/data-sources.md)

# 3) Validate structure + semantics + data fields
node skills/map-atlas/scripts/atlas.mjs validate ./my-map/map.spec.json

# 4) Build local static web page, export 1920×1080 PNG, run QA
node skills/map-atlas/scripts/atlas.mjs build  ./my-map/map.spec.json --out atlas-output
node skills/map-atlas/scripts/atlas.mjs export ./my-map/map.spec.json --out atlas-output
node skills/map-atlas/scripts/atlas.mjs qa     ./my-map/map.spec.json --out atlas-output
```

Outputs live under `atlas-output/<spec-id>/` (gitignored):
`web/` static site, `exports/*.png`, `qa/*.png` + `*-qa-report.json`.
To browse a built map offline:
`python -m http.server 8000 --directory atlas-output/<spec-id>/web`.

When `atlas init` copied a pilot spec from the repo, datasets are referenced by
id in `atlas-data/registry.json`; the CLI resolves the repo root automatically.
If you copy the spec elsewhere, set `--root <repo>` or `MAP_ATLAS_ROOT`.

## Commands

| Command | Purpose |
| --- | --- |
| `validate <spec> [--json]` | JSON Schema + registry/dataset checks + recipe params + real field existence + output/view semantics |
| `build <spec> [--out dir]` | Compute breaks/legend/stats and bundle static web output (native MapLibre engine, local worker, data) |
| `export <spec> [--out dir] [--width N] [--height N]` | Render the same web build to PNG with Playwright + local Chrome |
| `qa <spec> [--out dir]` | Build + load at configured viewports, screenshot, assert offline/fields/legend/panel fit |
| `init <dir> [--template name] [--force]` | Create a map project with `map.spec.json` from a built-in spec template |
| `add-data <file> --id ...` | Copy a local GeoJSON / PMTiles / raster PNG (`--format raster --bounds w,s,e,n`) into `atlas-data/datasets/<id>/`, checksum and register |
| `list-templates` / `list-datasets` / `list-recipes` / `list-layers` / `list-styles` | Discover templates, datasets, recipes, reusable layer packages (`atlas-layers/registry.json`) and named styles (`atlas-styles/registry.json`) |

Exit codes: `0` success · `1` validation/build/export/QA failure · `2` usage
error. All failures print structured `[CODE] path — message` diagnostics; see
`references/error-codes.md`.

## Rules of engagement

1. **Spec is the product; layers are composable & reusable.** Prefer a new
   `map.spec.json` or recipe param over JS changes. Stack any number of layers of
   different recipes in one spec (raster → polygons → lines → symbols → labels),
   in draw order; mark thematic layers `"toggleable": true`. Every thematic map's
   core data layer must also exist as a named package in `atlas-layers/registry.json`
   so other maps can overlay it with `{ "use": "<package-id>" }` (see
   `atlas-layers/README.md`; global TZ packages `tz-bathymetry-world`,
   `tz-shallow-world`, `tz-projects-world` cover the whole world).
   Bind base-layer colours with `@land` / `@boundary` / `@muted` token
   references instead of hard-coded hex so the same package recolours across
   all 9 named styles (`silk`, `neutral`, `ocean-dark`, `ocean-light`,
   `atlas-warm`, `atlas-coast`, `blueprint`, `terrain`, `mono`; see
   `skills/map-atlas/references/styles.md`). Every built map
   automatically gets the right-top toolbar and **settings panel** (4 projections:
   Mercator / Globe / Equirectangular / Equal-area; 9 basemap styles; basemap
   layer switches; graticule; north arrow; live scale bar; optional pointer
   coordinates; fullscreen; reset view), a Layers/Legend left panel with drag
   reordering, a collapsible source card, and optional `cityCard` dossier cards; builds precompute render variants for
   token-bound layers. `"styleSwitcher": true` is still accepted for
   compatibility. Add engine capability only when a recipe or schema truly
   lacks it (new recipe = `atlas-recipes/*.json` contract + `src/engine/recipes/*.mjs` + validator + tests + docs).
2. **Traceability.** Every dataset has `source / license / version / crs /
   attribution / checksum`; every spec has `annotations.source`. Unknown data is
   `null` / omitted with a legend or note — never invented, never shown as `0`.
3. **Offline first.** Rebasing uses local PMTiles (`basemap.mode: "pmtiles"`) or
   no basemap; built pages must make zero external network requests. Remote
   style URLs are rejected by validation.
4. **Same source for web and PNG.** Do not patch exported images or duplicate
   numbers in captions; both come from the same build payload and recipe plan.
5. **Cases stay frozen.** `living-atlas/`、`chongzhen/`、`coastal-cities/` are
   not rewritten. Regression baseline must stay green:
   `living-atlas` QA 74/74 + interactions 44/44, `chongzhen` 53/53 +
   `node chongzhen/evidence/compile.cjs --check`, `python tools/verify_assets.py`.
6. **Bilingual by default (zh/en).** Every `map.spec.json` MUST include
   `"i18n": { "default": "zh", "locales": ["zh", "en"], "labels": { "zh": "中", "en": "EN" } }`
   and localize spec strings, package titles/legends/tooltips and data labels
   (`text`/`text_en`, `sub`/`sub_en`, `name`/`name_en`, `summary`/`summary_en`,
   `status_label`/`status_label_en`, …). The engine renders a 中 / EN switch
   inside the title card (`window.__atlas.setLocale(locale)`); QA verifies it.
7. **No sensitive data.** Only public or explicitly cleared, de-identified data
   may enter `atlas-data/`, built output or `docs/evidence/`.

## Reference map

- [`references/commands.md`](references/commands.md) — every CLI command, flags, examples.
- [`references/data-sources.md`](references/data-sources.md) — registry contract, `add-data`, licenses, PMTiles, public sources.
- [`references/engine-routing.md`](references/engine-routing.md) — MapLibre stack, version locks, case boundaries.
- [`references/recipes.md`](references/recipes.md) — all 7 recipes (`choropleth`, `bubble-cluster`, `polygons`, `lines`, `symbols`, `raster`, `labels`), layer stacking, localization conventions, legend/tooltip/toggle rules, and `atlas-layers/` package references.
- [`references/styles.md`](references/styles.md) — named map/stage styles in `atlas-styles/registry.json`, `style` selection and `@token` references.
- [`references/global-energy-map.md`](references/global-energy-map.md) — multi-overlay global energy map (OGIM oil & gas, TZ shallow water, GEM geothermal, CCUS Policy Hub): data sourcing/aggregation, toggleable layers, tooltip precedence, QA checklist.
- [`references/showcase-coastal-china.md`](references/showcase-coastal-china.md) — full showcase recipe (Coastal China Atlas): one dataset → many layer packages, runtime style switching, bathymetry raster, pixel-authored callout conversion, curved flows, iframe locale/style bridge, rich city dossiers and QA checklist.
- [`templates/showcase-atlas.html`](templates/showcase-atlas.html) + [`templates/README.md`](templates/README.md) — minimal reusable Showcase shell (plate tabs, style deck, iframe embed, locale/style bridge, mobile fallback); copy and replace PLATES/STYLES.
- [`references/outputs-and-qa.md`](references/outputs-and-qa.md) — web/PNG output layout, QA checks, baseline regression.
- [`references/error-codes.md`](references/error-codes.md) — failure codes and reproducible failure examples.

## Verification before reporting done

Run and report actual output, not a summary:

```bash
npm test --prefix atlas-engine          # engine unit tests
node atlas-engine/bin/atlas.mjs validate <spec>
node atlas-engine/bin/atlas.mjs qa <spec> --out atlas-output
```

Acceptance evidence for a map: spec + registry/dataset entries + reusable
`atlas-layers` packages for core layers + named `style`, build output path, exported PNG
dimensions, QA report (0 failures incl. bilingual switch, 0 external requests),
and any known caveats/disclaimers visible in the rendered page.
