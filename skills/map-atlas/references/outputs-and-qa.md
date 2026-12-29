# Outputs, QA and regression

## Build layout

`atlas-output/<spec-id>/` (gitignored; override with `--out`):

```text
web/
  index.html
  assets/engine.<hash>.js   bundled MapLibre + PMTiles runtime (ESM)
  assets/engine.<hash>.css  MapLibre CSS + report UI styles
  assets/maplibre-gl-worker.<hash>.mjs
  assets/atlas-projection-worker.<hash>.js
  data/*.<hash>.json        deferred layers and card details
  data/map.json             spec, theme tokens, prepared layer data, legends, stats, sources
  data/basemap.pmtiles      only when basemap.mode = "pmtiles"
exports/<filename>.png      default 1920×1080 from outputs.png (or outputs.office)
qa/<spec-id>-<w>x<h>.png    viewport screenshots
qa/<spec-id>-qa-report.json
```

Web page narrative elements: title card (title/subtitle), legend with layer
titles/classes/no-data, source card with `annotations.source`, optional source
links (desktop), notes, as-of, disclaimer badge. Cards are plain text/semantic
HTML; map canvas is `#atlas-map`.

## Static serving & export

- `atlas export` builds and serves the web output from a temporary
  `127.0.0.1` server supporting `Range` (required for local PMTiles), waits for
  `window.__atlas.ready` and in-flight deferred layers, then screenshots the page
  at the spec's PNG dimensions.
- `python -m http.server 8000 --directory atlas-output/<spec-id>/web` for manual
  preview; use a server with Range support for PMTiles maps.
- Exported PNG and the web page use the same built payload; a 1920×1080
  screenshot of the built page should match the export pixel-for-pixel.

## QA command checks (`atlas qa`)

Per configured viewport (spec `qa.screenshotViewports`, default 1440×900 and
390×844):

1. HTTP 200 for `index.html`, assets and data.
2. `window.__atlas.ready === true`; map idle wait before screenshot.
3. Title equals spec title; source annotation text visible.
4. DOM legend item count ≥ planned items (including no-data item when present).
5. No page errors, no console errors.
6. `requireNoExternalRequests` (default true): zero requests off localhost.
7. No horizontal overflow (`scrollWidth <= innerWidth + 1`).
8. Links/anchors syntactically valid and local targets resolvable.
9. `.atlas-legend` and `.atlas-source-card` stay inside the viewport and are
   not internally clipped (`scrollHeight <= clientHeight + 1`).

10. `bilingual zh/en switch works` (title changes and `lang=en`, then restore).
11. `style switch works` when `spec.styleSwitcher === true` (clicks an alternative style button, asserts `theme` attr + CSS variables changed, restores default).
12. `settings, projection, basemap, graticule & north arrow work` (opens the settings panel, checks 4 projection buttons / 9 style buttons, switches to globe and back, toggles graticule / compass / scale / style, closes the panel; restores defaults).
13. `city dossier card opens on city click and closes` when `spec.cityCard` is present (projects a dossier entry clear of chrome, clicks the map, checks title / active entry / 9 stats / sector bar segments vs layout, closes).
14. `info card loads and closes` when `spec.infoCard` is present (opens the first index entry, waits for lazily loaded details, closes).

Counts: 2-viewport specs = **31/31** (Europe/pilots); coastal specs with `cityCard` = **35/35**; example `countries-population` with `infoCard` = **33/33**; `world-tz-overlay` = **17/17**; `global-oil-gas` = **33/33** (2026-12-29 baseline).
QA writes `ok`, `failed`, `checks` and per-viewport state details (including
captured external request lists) to the report JSON; exit code 1 on any fail.

## Regression baseline (existing cases)

After any Map Atlas change, run and record:

```bash
node scripts/verify-release.mjs                    # v1.0 one-command release gate
# expands to:
npm test --prefix atlas-engine                     # 76/76
python -m unittest discover -s atlas-data/tests -p 'test_*.py'   # 13/13
for s in coastal-china-overview coastal-china-people coastal-china-culture; do
  node atlas-engine/bin/atlas.mjs qa "atlas-engine/specs/pilots/$s.spec.json" --out atlas-output   # 35/35 each
done
for s in europe-geothermal europe-tz cee-ukraine-energy; do
  node atlas-engine/bin/atlas.mjs qa "atlas-engine/specs/pilots/$s.spec.json" --out atlas-output   # 31/31 each
done
node atlas-engine/bin/atlas.mjs qa atlas-engine/specs/examples/world-tz-overlay.spec.json --out atlas-output # 17/17
node atlas-engine/bin/atlas.mjs qa atlas-engine/specs/examples/countries-population.spec.json --out atlas-output # 33/33 infoCard
node atlas-engine/bin/atlas.mjs qa atlas-engine/specs/pilots/me-market-225-pilot.spec.json --out atlas-output # PMTiles pilot
node scripts/check-atlas-loading.mjs atlas-output/global-oil-gas/web   # deferred vector + raster / retry
node scripts/check-atlas-loading.mjs atlas-output/coastal-china-overview/web
node scripts/check-staged-showcase.mjs             # committed Pages outputs match fresh build
node living-atlas/qa/interactions.mjs              # 44/44
node scripts/check-atlas-catalog.mjs               # 22/22 catalog page (56 layers / 9 styles / 54 datasets / mobile)
node scripts/check-global-oil-gas.mjs              # 50/50 global map (20 layers / toggles / 4 projections / 9 styles / source collapse / reorder / mobile)
node scripts/check-windy.mjs                       # NOAA wind & currents field checks
node scripts/check-search.mjs                      # offline search index checks
node --test chongzhen/tests/*.test.cjs             # 53/53
node chongzhen/evidence/compile.cjs --check
node scripts/check-atlas-v2.cjs
node scripts/check-atlas-player-gate.cjs
python tools/verify_assets.py                      # ALL CHECKS PASSED
```
`verify-release` also runs `global-oil-gas` QA, the example infoCard QA, the PMTiles pilot QA, staged showcase freshness, deferred loading checks, Windy/search checks, Chongzhen v2/player gates, the global map toggle checks, the catalog page checks and static audit (26 steps total, cleaning the temporary gate directory on success). (For the visual living-atlas 74-check screenshot matrix run `(cd living-atlas && node qa/shoot.mjs)` separately on a clear Chrome session.)

Archived M2 evidence: `docs/evidence/map-atlas-m2/` (Pilot A/B exports,
screenshots, QA reports). M3 reproduction log: `docs/evidence/map-atlas-m3/`.


## Composable layer UI & QA (2026-12-19)

- The web engine renders every layer in spec order (MapLibre vector/raster
  layers; native MapLibre bubbles; DOM labels + SVG leader lines) and exposes
  `window.__atlas.setLayerVisibility(id, bool)` / `getLayerVisibility()`,
  `whenLayersReady()`, and `ensureLayer(id)` for default-hidden vector/raster layers.
- Legend sections for layers with `toggleable: true` include checkboxes; turning
  a layer off hides its MapLibre sublayers, raster image, symbols or bubbles and
  dims its legend list while keeping the checkbox usable.
- Hover tooltips appear for layers with `tooltip` configured (property names or
  `{ field, label }` pairs).
- `legend.position: "bottom-right"` swaps legend/source order via flex
  `row-reverse` (desktop; mobile stays stacked column).
- Labels and leaders update on map move/zoom/resize; labels that would be
  clipped by the viewport edges are hidden automatically (especially mobile).
- QA still runs the same 27 checks (1440×900 + 390×844): offline, no console
  errors, legend count = plan, panels fit without scroll clipping, PNG export
  from the same build. For new stack features, add unit/engine tests covering
  recipe plans, build payload contents and interactive toggles where practical.


## Bilingual UI, layer registry & fit (2026-12-19)

- Every map shows a segmented `中 / EN` switch in the title card
  (`.atlas-lang-switch`), switching title/subtitle, legend titles & item
  labels, source/notes/disclaimer, map labels (via `_en` data fields), tooltips
  and `<html lang>` / `document.title` without a rebuild; `?lang=en` deep-links
  English. `window.__atlas.setLocale()/getLocale()/getLocales()` expose it.
- Spec layers may reference reusable packages `{ "use": "geothermal-heatflow" }`
  from `atlas-layers/registry.json`; package ids, axes and scopes are listed by
  `atlas list-layers`. The three Europe pilots, both legacy pilots and
  `world-tz-overlay` use package references; overrides (`id`, `params`, `data`,
  `legend`, `tooltip`) merge over the package.
- `view.fit: "bounds"` fits `view.bounds` after style load (used for global
  overview maps such as the world TZ overlay); existing maps keep explicit
  center/zoom.
- QA now adds `bilingual zh/en switch works` per viewport: all 2-viewport maps
  report **29/29** checks, single-viewport specs **16/16**. Preview switches to
  English, verifies the title changes and `lang=en`, then restores the default
  locale before taking the screenshot.


## Map settings panel & projection controls (2026-12-21)

- Every map gets a right-top toolbar: **settings**, compass/north arrow
  (rotates with bearing, click resets north), zoom ±, fullscreen and reset
  view; a live scale bar sits under the toolbar; pointer coordinates are
  optional. The settings panel exposes projection (`Mercator` / `Globe`),
  basemap style cards (`.atlas-style-btn`, 6 styles for every spec),
  graticule, north arrow, scale bar and coordinates.
- Deep links: `?style=`, `?projection=globe`, `?graticule=0`, `?compass=0`,
  `?scale=0`, `?coords=1`; settings changes update the URL via
  `history.replaceState`; "restore defaults" clears them.
- `window.__atlas.getProjection()/setProjection()`, `getGraticule()/setGraticule()`,
  `setNorthArrow()`, `setScaleBar()`, `setCoordinates()`, `openSettings()`,
  `getSettings()`; iframe message `atlas-set-projection` is accepted.
- Specs with a `graticule` lines layer reuse it; others get an adaptive
  generated `atlas-graticule-dynamic` layer when enabled.
- Iframe bridge messages: engine → parent `atlas-locale`,
  `atlas-style`, `atlas-ready`; parent → engine `atlas-set-locale`,
  `atlas-set-style`, `atlas-set-projection`. Host pages should compare `event.origin`
  and resend their desired state on `atlas-ready`.
- Raster datasets must be pre-warped to Web Mercator row spacing with
  pixel-edge bounds (`prepare_europe_atlas.py` helpers) so image sources align
  with vector coastlines. See `docs/evidence/map-atlas-controls/README.md`.
- Bilingual policy: all specs/UI/layer package text carry zh/en; data fields
  use `_en` with Chinese fallback; legacy narrative content (e.g. city dossiers)
  stays in its original Chinese wording with an explicit note in EN mode.
- Full v1.0 gate + data/link audit lives in `scripts/verify-release.mjs`; see
  `docs/evidence/map-atlas-v1/README.md`.


## Map Atlas catalog page (2026-12-21)

`map-atlas/index.html` lists works, reusable layers (56 packages in 9 groups, filter/search/recipe filter/copy `{ "use": "…" }`), named styles (9 real style previews + 2 stage catalogue entries) and recipe/dataset summary (7 recipes / 54 datasets). Data comes from generated `map-atlas/catalog-data.js` (`node atlas-data/scripts/build_map_atlas_catalog.mjs`, works over HTTP and file://); `--check` verifies sync in `verify-release`. Browser regression lives in `scripts/check-atlas-catalog.mjs` (22 checks).
