# Showcase recipe · Coastal China Atlas (中国沿海城市图集)

The Coastal China Atlas is the first full **Map Atlas showcase**: one binary
dataset, three interactive plates, one reusable layer registry, one named style
and one editorial shell. Use it as the template when turning a dataset into a
promotable atlas rather than a single map.

- Live: <https://liuh886.github.io/storytelling-map/coastal-cities/atlas/>
- Plates (standalone): `plates/coastal-china-overview/`, `plates/coastal-china-people/`,
  `plates/coastal-china-culture/` — each also accepts `?lang=en`.
- Old databook (frozen legacy): `coastal-cities/index.html`.
- Evidence: `docs/evidence/map-atlas-m6-coastal-atlas/README.md`.

## What was composed

| Plate | Spec | Recipes stacked | Theme |
| --- | --- | --- | --- |
| 01 Economy 经济海岸 | `atlas-engine/specs/pilots/coastal-china-overview.spec.json` | raster, polygons, lines, choropleth, symbols, labels | GDP 4-class fill, hubs, curved inflow corridors, 9 callouts |
| 02 People 人口流动 | `coastal-china-people.spec.json` | raster, polygons, lines, bubble-cluster, labels | trend categories, population bubbles + clustering, flows, 9 callouts |
| 03 Culture 语言人文 | `coastal-china-culture.spec.json` | raster, polygons, lines, symbols, labels | 12 dialect categories, hubs, 12 callouts |

All three use `"style": "atlas-coast"` and reference layer packages by
`{"use": "<id>"}`; the plate is just a different ordered stack of the same
packages.

## Reusable techniques

### 1. One dataset → many layer packages

`prepare_coastal_china.py` writes ten bilingual datasets under
`atlas-data/datasets/coastal-china/` (cities polygons/points, curved flows,
base labels, three callout sets, provinces, graticule, bathymetry). In
`atlas-layers/registry.json` these become 13 packages:

- Shared: `coastal-china-bathymetry`, `china-provinces-base`,
  `coastal-china-graticule`, `coastal-china-city-language`,
  `coastal-china-hubs`, `coastal-china-flows`, `coastal-china-base-labels`
- Plate-specific: `coastal-china-city-economy`, `coastal-china-city-trend`,
  `coastal-china-population-bubbles`, `coastal-china-economy-callouts`,
  `coastal-china-people-callouts`, `coastal-china-culture-callouts`

Rule of thumb: if another map could plausibly overlay it, register it as a
package; keep spec-only overrides (`id`, `params`, `legend`, `visible`,
`toggleable`, `data`) in the spec.

### 2. Token-bound base layers + a single named style

`atlas-coast` (图志 · 浅滩) defines the full palette; `china-provinces-base`
uses `@land` / `@boundary` and the graticule uses `@muted`, so the base
recolours with the style. Match the editorial shell to the same tokens:
`#edf3f4` paper-blue background, `#fffdf8` cards, `#1f303a` ink, `#1f6f8a`
accent, `#a5761a` gold, `#b23a2b` seal red. Reusing the style palette makes
the iframe plates and the page read as one printed atlas.

**Runtime switch:** each plate sets `"styleSwitcher": true`. The build embeds
`theme.options` (six renderable styles, `atlas-coast` first) and precomputes
`layer.styleVariants[styleId]` for layers with `@token` params (provinces,
graticule, city economy/trend/language strokes, world land). The browser swaps
CSS variables, `atlas-bg` / basemap paint, token-bound layer paints, legend
and bubble outlines in place. Since 2026-12-21, basemap styles, projection
(Mercator / Globe), graticule, north arrow, scale bar and coordinates live in
every map's **settings panel** (gear button, top-right); `?style=` deep links
and `atlas-style` / `atlas-set-style` postMessage events let the page's style
deck and the map settings panel stay in sync; switching never reloads the map.

### 3. Offline bathymetry raster & global rivers

- **Reusable rivers layer (2026-12-22)**: `prepare_rivers.py` simplifies
  Natural Earth 1:10m rivers and lake centerlines to 0.01° (1,454 lines) into
  dataset `world-rivers-10m`; layer package `world-rivers` uses `recipe: lines`
  with `color: "@river"` (new theme token), toggleable legend row, and is
  stacked above the economy choropleth in `coastal-china-overview`. It is
  reusable on any world/regional map.
- **Taiwan aggregate**: 54-city datasets are extended with a region-level
  Taiwan record (geometry from Natural Earth Admin 0, added to
  `china-provinces-50m`). Its 2024 statistics are approximate and explicitly
  caveated as region-level, not a prefecture-level city; the dossier and
  `cityCard` work identically for it.
- **Interactive city cards**: spec field `cityCard: {dataset, matchField}`
  embeds dossier records in `doc.cityCard`; clicking a city polygon / hub /
  bubble (or within 16px) opens a right-side/bottom-sheet card with stats,
  sector bar, fastest/slowest industries, moat, risk, figures and milestones.
  English mode translates UI/metric labels while narrative prose stays Chinese
  with an explicit note.

### 3b. Offline bathymetry raster

Source: NOAA ETOPO1 1′ via ERDDAP, subsampled 0.05° for `75..155E, 5..50N`
and rendered to transparent-land RGBA WebP (~95 KB), **pre-warped to Web
Mercator row spacing** with pixel-edge bounds `74.975,4.975,155.025,50.025`
(1,601×1,059) so it aligns with the province/city vectors under MapLibre's
image source. No external tiles, no keys. Register with
`format: "raster"` + `bounds`; the `raster` recipe handles local image sources.

### 4. Author callouts in pixels, store lon/lat

Callout boxes were positioned on the 1440×900 design canvas and converted to
WGS84 with the inverse Web Mercator helper (`pixel_to_lonlat`) in
`prepare_coastal_china.py`. Because the `labels` recipe stores anchor + label
position as coordinates, boxes stay attached to the geography at any viewport
size and zoom — but they do **not** reflow around the fixed legend/source
cards. Practical rules learned here:

- Keep callouts at least ~70 px clear of the left legend (290 px wide) and the
  430×208 px source card at bottom-right on the 1440×900 design canvas.
- On this coastline the Hainan callout sits **south-east** of the island
  (`px 700, 800`); moving it east keeps it clear of both cards as the viewport
  narrows. The Guangzhou overview callout was nudged right (`530 → 570`) for
  the same reason.
- After changing any callout geometry, re-run `prepare_coastal_china.py vectors`
  then `prepare_coastal_china.py registry` so dataset `sha256`/`sizeBytes`
  stay in sync, then rebuild/export/QA.
- Verify collisions at the narrowest iframe width you intend to support, not
  only at 1440: see "Embedding plates" below.

### 5. Curved flow lines in data prep

`coastal-china-flows.geojson` holds 18 quadratic-Bézier arcs (24 samples)
between an origin and target city, with a `strength` category (`strong` /
`moderate`). Pre-computing the curve in the prep script keeps the `lines`
recipe simple and declarative, while the package maps categories to
`strokeWidth` / `strokeOpacity`.

### 6. Embedding plates: iframe + locale bridge

The editorial page embeds each built plate in an `<iframe>` with `?lang=` and
tabs that swap `src`. Two-way language sync is generic engine behaviour:

- engine → parent: `{ type: "atlas-locale", locale, specId }` on every locale
  change (title-card switch, `setLocale`);
- parent → engine: `{ type: "atlas-set-locale", locale }` on `contentWindow`;
  the engine also accepts the same message when hosted standalone.

The page keeps `?lang=en` in the URL, remembers the choice in `localStorage`,
and updates links/downloads by locale. It also checks `event.origin`. No
engine rebuild is needed when another atlas wants the same shell.

**Sizing:** the plate card is intentionally wider than the prose column
(`width: min(1440px, calc(100vw - 32px))`, centered at 50%) so the map keeps
its designed 1440-ish canvas. Below **1280 px** viewport the iframe is hidden
and a thumbnail link to the standalone plate is shown instead — labels such as
the southwest coast callouts would otherwise collide with the fixed legend on
narrow canvases. If you build a different region, re-check label collisions at
1280 px and adjust callouts before choosing a breakpoint.

### 7. Editorial page as a reusable pattern

`coastal-cities/atlas/index.html` is a single self-contained HTML file (inline
CSS/JS, no external fonts or requests). The reusable shell (tabs + style deck +
iframe + locale/style bridge + mobile fallback) is also available as
`skills/map-atlas/templates/showcase-atlas.html`; the full page adds the
editorial sections and dossier explorer below:

- sticky masthead + 中/EN switch + back link;
- editorial hero with seal stamp, big serif headline, lead, chips, framed
  plate preview and four key stats (locale-specific number/unit pairs);
- plate viewer: accessible tabs (`role="tablist"`, arrow keys), a style deck
  of six live style chips, dynamic reading notes/layer-stack chips per plate,
  full-screen and PNG-download links, mobile thumbnail fallback (style deck is
  hidden below 1280 px; the standalone map keeps its own title-card picker);
- six region cards + **city dossier explorer** (see section 9) + top-10 GDP bar
  list + four findings cards;
- dark "方法与复用" band with pipeline, six technique cards and source links;
- footer with full data caveats. `prefers-reduced-motion` disables reveal
  animation; a skip link and `:focus-visible` support keyboard use.

### 8. QA and evidence

- Each spec: `atlas validate`, `build`, `export` (1920×1080), `qa` → **35/35**
  (style switch + settings panel / projection / basemap / graticule / north
  arrow + city-card click check per viewport; `coastal-china-overview` also
  adds the reusable global rivers layer and Taiwan aggregate, and all three
  specs attach `cityCard` with the `coastal-china-dossiers` dataset).
- Unit test `styleSwitcher embeds all map styles and token-bound layer variants`
  and `all specs embed basemap style options and honor view projection` cover
  payload `theme.options`, per-style render variants and globe projection;
  `npm test --prefix atlas-engine` → current engine unit suite (43/43 as of 2026-12-22).
- Page verification (`atlas-output/coastal-atlas-work/verify_page_v2.mjs`, local
  Chrome): page style chip → iframe `getStyle()` / theme / CSS vars; map
  title-card pill → page chip + `?style=` URL sync; locale sync both ways;
  deep link `?lang=en&city=汕头&dtab=milestones&style=ocean-dark`; dossier
  search (city / figure), region filter, sort, prev/next, tab switch, detail
  story expansion, EN relabel; 0 page/console errors, 0 external requests,
  0 failed requests, no horizontal overflow at 1440 and 390.
- Portal/regression: `node living-atlas/qa/interactions.mjs` requires the
  coastal atlas, catalog and pilots links (44/44); `europe-tz` QA 31/31, `global-oil-gas` QA 33/33 and
  `world-tz-overlay` QA 17/17 still pass after the engine changes.

### 9. Preserve the rich source: city dossiers, not just map stats

The legacy coastal topic carried much more than GDP / population / dialect:
per-city industrial structure, fastest and slowest sub-industries with
representative enterprises, a three-point moat, a risk note, 111 figures with
stories and 125 milestones with stories. Rather than losing that in the
redesign, the prep script builds `coastal-cities/atlas/data/dossiers.json`
(54 cities, ~196 KB, compact JSON) in a `dossiers` stage from the same cached
legacy data:

- Keep narrative fields (`moat`, `risk`, industry metrics, figure/milestone
  stories) in their original Chinese wording — do not paraphrase or invent
  translations. Add English names/labels (`name_en`, `province_en`,
  `region_en`, `language_en`, `trend_en`, `age_structure_en`, role labels)
  and show an explicit "original Chinese narrative" note in EN mode.
- Merge `EXTRA_MILES` into each city's milestones sorted by year and flag
  important events; map `FIG_STORIES` / `STORIES` onto figures and milestones.
- Derive display fields in the browser (tiers, per-capita, land-GDP density,
  GDP/population/per-capita ranks) instead of duplicating them in JSON.
- Render a self-contained two-pane explorer: search across city/province/
  person/event names, region chips, sort select, 54-row list, prev/next along
  the coast, four tabs (Overview / Population / Notable figures / Milestones),
  native `<details>` accordions for stories, and deep links to the legacy
  databook tab (`../index.html#c=…&t=…`). Sync `?city=` & `?dtab=` so a
  dossier view is shareable. Keep `miles` as the internal tab id and accept
  `milestones` as an alias.
- Mobile: stack list above panel, keep the list scrollable (~220 px), and let
  the tab bar scroll horizontally.

### 10. Verification gotchas

- When testing iframe tabs, match the frame by URL *and* wait for
  `window.__atlas.ready`; the old frame may still report ready while the new
  `src` loads.
- After changing callout geometry run `prepare_coastal_china.py vectors` then
  `registry`, rebuild, export and re-stage. Dossier JSON is regenerated with
  `prepare_coastal_china.py dossiers`.
- `stage_coastal_atlas.py` only replaces `assets/ plates/ exports/ thumbs/`;
  it deliberately preserves the editorial `index.html` and `data/dossiers.json`.

## Reproduce

```bash
python atlas-data/scripts/prepare_coastal_china.py all      # vectors + base + bathymetry + dossiers + registry
for s in coastal-china-overview coastal-china-people coastal-china-culture; do
  node atlas-engine/bin/atlas.mjs validate "atlas-engine/specs/pilots/$s.spec.json"
  node atlas-engine/bin/atlas.mjs build    "atlas-engine/specs/pilots/$s.spec.json" --out atlas-output
  node atlas-engine/bin/atlas.mjs export   "atlas-engine/specs/pilots/$s.spec.json" --out atlas-output
  node atlas-engine/bin/atlas.mjs qa       "atlas-engine/specs/pilots/$s.spec.json" --out atlas-output
done
```

Staging (`python atlas-data/scripts/stage_coastal_atlas.py`, `atlas-output` →
`coastal-cities/atlas/`) copies `web/assets` once to
`atlas/assets/`, each plate to `plates/<id>/` with asset paths rewritten from
`./assets/` to `../../assets/`, exports PNGs, and generates 1200×675 JPEG
thumbnails. Keep that staging step as a script (not hand edits) so rebuilt
plates never drift.

## Adapting to a new topic

0. Start from `atlas-engine/specs/pilots/` patterns and copy
   `skills/map-atlas/templates/showcase-atlas.html` as the page shell.
1. Extract data into a prep script under `atlas-data/scripts/`; write base +
   `_en` fields and a `registry` stage that refreshes checksums.
2. Split thematic layers into packages in `atlas-layers/registry.json`; bind
   basemap colours to `@tokens`; pick or add a named style.
3. Write 2–4 specs that stack subsets of the same packages; keep titles about
   the theme, not the style. Add disclaimers/source notes to every spec.
4. Build/export/QA; stage into a static folder with a self-contained editorial
   page using the same layout skeleton and `postMessage` locale bridge.
5. Add evidence (QA reports, thumbnails, page screenshots) and a reference like
   this file; update the portal and interaction tests.


## Catalog page (map-atlas/index.html)

The live catalog at `map-atlas/index.html` is generated from the frozen registries
(`node atlas-data/scripts/build_map_atlas_catalog.mjs` → `map-atlas/catalog-data.js`)
so works, 38 layer packages, 6 named styles (with real preview images captured
from the coastal plate at `?style=<id>`), 7 recipes and dataset stats stay in
sync without hand edits. `scripts/check-atlas-catalog.mjs` runs 22 browser checks
(content, filters, search, recipe filter, copy feedback, style links, lazy
images, mobile overflow, zero external requests) as part of `verify-release`.
