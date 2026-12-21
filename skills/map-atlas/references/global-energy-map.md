# Global energy map recipe (Oil & Gas + TZ shallow + Geothermal + CCUS)

Worked example: `atlas-engine/specs/pilots/global-oil-gas.spec.json`
(page: `global-oil-gas/index.html`; evidence: `docs/evidence/map-atlas-global-oil-gas/`).
Use when a map needs a switchable basemap plus several independent global
overlays, all with tooltips, bilingual labels and zero external requests.
The page now also demonstrates 3 default-off specialist layers (NASA night
lights, OWID carbon emission intensity, paired net carbon trade flows),
4 projections, 9 basemap styles, a Layers/Legend left panel with drag
reordering, and a collapsible source/disclaimer card.

## 1. Data sourcing patterns

- **GEM oil & gas extraction tracker (GOGET)** — preferred global oil & gas
  coverage over sparse licence-only sources (OGIM blocks/basins severely
  under-covered South America and Africa). GEM interim-map configs expose the
  official GeoJSON:
  - `https://globalenergymonitor.github.io/interim-maps/trackers/goget/config.js`
    → `goget_map_2026-03.geojson` (7,673 areas, 95 countries, CC BY 4.0)
  - `.../trackers/ggpt/config.js` → `ggpt_map_2026-03.geojson` (geothermal units)
  Keep operating / discovered-in-development / mothballed-cancelled-abandoned
  as three categories; exclude `not found` and underground gas storage from an
  oil & gas extraction map; trim properties (name, country, status zh/_en,
  category, capacity million boe/y, operator, start/prod year, accuracy zh/_en)
  to keep the final layer compact (~2.8 MB for 7,454 points).
- **GEM geothermal tracker**: aggregate unit records by `project-id`: mean
  coordinates, summed `capacity-scaled`, priority status (operating >
  construction/planned > inactive), dominant technology translated zh + `_en`.
- **CCUS Policy Hub**: facility geodata
  `https://liuh886.github.io/ccus-policy-hub/data/facilities.json` (2026-Q2).
  Cross-check totals with the public summary endpoints
  `data/summary/index.json` and `data/summary/facilities-distribution.json`
  (`policies-index.json`, `countries-brief.json` are policy/country rollups).
  Merge records by rounded coordinate: representative name, `project_count`,
  summed capacity (Mtpa, using summary rule: `estimated_capacity` > 0 else
  midpoint of announced bounds), category active/planned/inactive and best
  coordinate precision (`exact > state > country`). Labels localized via base
  zh field + `_en` twin (e.g. `precision` / `precision_en`).
- **TZ shallow water, fine resolution**: avoid the old 0.6° cells + 0.35°
  buffer inflation (visually too coarse/large). Download ETOPO1 0.1° as four
  longitude tiles:
  `https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180.nc?altitude[(-60):6:(75)][(lon0):6:(lon1)]`
  with lon ranges ±180..90, 90..0, 0..90, 90..180; drop duplicated boundary
  column for tiles 2–4; mask `-5 <= alt < 0`; **re-warp the equirectangular mask
  to Web Mercator row spacing** (`prepare_europe_atlas.resample_to_mercator`,
  nearest neighbour) and render RGBA WebP losslessly (3,601×1,919, ~22 KB),
  bounds `[-180.05, -60.05, 180.05, 75.05]`. Use a `raster` layer package,
  toggleable, explicitly labelled shallow-water environment (not project
  opportunities).
- **Global bathymetry (2026-12-21 fix)**: upgrade `world-bathymetry` to four
  0.1° ETOPO1 longitude tiles covering 80°S–84°N, pre-warped to Web Mercator
  rows (3,601×3,093, ~556 KB, bounds
  `[-180.05, -80.05, 180.05, 84.05]`, softer ocean-only relief shading). The
  previous 0.2° equirectangular raster was stretched linearly in Web Mercator
  by MapLibre's image source and drifted far from the coastline polygons.
- **Night lights / carbon / trade-flow layers (2026-12-22)**: `prepare_global_layers.py`
  builds `world-night-lights` from NASA Earth at Night 2012 (reuse the RGBA
  glow + `resample_to_projection` for all three projection variants),
  `world-carbon-intensity` from OWID `co2_per_gdp` (latest 2022) joined to
  Natural Earth 50m countries, and `world-carbon-trade-flows` from OWID/GCP
  2024 `trade_co2` net balances paired by minimum great-circle distance (top
  36 arcs, split at the antimeridian). Mark all three `visible: false` in the
  spec; caveat the flow layer as illustrative pairing, not bilateral MRIO data.
- Keep raw downloads/gpkg exports in gitignored `atlas-data/.cache/...`; commit
  only simplified final layers under `atlas-data/datasets/...`.

## 2. Composition, basemap switching & legend budget

Layer stack: bathymetry raster (toggleable, 1-item legend) → countries →
graticule → oil & gas symbols → TZ shallow raster → geothermal symbols → CCUS
symbols (point/symbol layers after polygons so tooltips pick them).

- **Make the basemap switchable**: override `tz-bathymetry-world` with
  `toggleable: true` and a compact 1-item legend (`底图 · 海底地形`). Off = pure
  style sea/land colours; on = ETOPO1 relief. Combined with the settings panel's
  6-style basemap grid and Mercator/Globe projection switch this gives clear
  basemap control instead of a static raster.
- Keep the legend at **≤ 11 items / 5 sections** for 1440×900. With 5 sections
  (bathymetry 1 + oil & gas 3 + TZ 1 + geothermal 3 + CCUS 3 = 11) height is
  ~498 px; engine `.atlas-legend` max-height is 60vh (540 px) so it fits.
- Colors: oil/gas amber/gold points small (operating circle 5px, development
  diamond 5.5px, inactive ring 4.5px), TZ shallow aqua raster, geothermal
  orange, CCUS cyan/blue/gray. Avoid large stroke outlines on dense coastal
  polygons at global zoom.

## 3. Panel z-index & tooltip precedence

- Tooltip title/source/notes panels must never be covered by hover tips:
  engine sets `.atlas-title-card` and `.atlas-bottom` z-index 8, tooltip 6.
  Source card, notes and disclaimer badge remain always visible/expanded.
- `setupTooltips` ranks hits by spec layer order (later = topmost) so a
  geothermal/CCUS/oil-gas symbol is not shadowed by an underlying polygon.
- Bilingual tooltip fields: engine reads `field` for zh and `${field}_en` for
  EN; store categorical values as zh base + `_en` twin.

## 4. QA checklist for toggleable overlays

`scripts/check-global-oil-gas.mjs` (39 checks):
- 9 toggle ids: `bathymetry`, `countries`, `night-lights`, `carbon-intensity`,
  `oil-gas`, `tz-shallow`, `geothermal`, `ccs`, `carbon-flows`; 22 legend
  items; 9 style buttons; toolbar controls; raster/polygons/symbols/lines stack;
  new night-lights / carbon-intensity / carbon-flows default off.
- For each toggle: click → `getLayerVisibility()` false and probed MapLibre
  raster/symbol layers report `visibility: none` → click again restores true.
- Settings panel: opens/closes; 4 projection buttons (Mercator / Globe / Equirectangular / Equal-area) with matching raster variants; 9 basemap styles; basemap layer switch; graticule; compass; scale bar; coordinate readout; restore-defaults clears URL params.
- Left panel: Layers / Legend tabs, keyboard reorder restacks MapLibre layers;
  source card collapses to disclaimer bar and expands again.
- Wait for `map.once('idle')` before projecting a symbol coordinate and hovering;
  tooltip must show that symbol layer's fields.
- Bilingual switch, no errors / external / failed requests, mobile no overflow
  + 5 toggles + settings panel inside viewport.

## 5. Publishing & evidence

`atlas-data/scripts/stage_global_oil_gas.py` stages
`atlas-output/global-oil-gas/web` to top-level `global-oil-gas/` plus PNG export
and thumbnail. Register the work card in `map-atlas/index.html`; catalog builder
group `global-energy` references the four packages
(`oil-gas-extraction-world`, `global-tz-shallow-water`,
`global-geothermal-projects`, `global-ccus-facilities`). Add QA + toggle checks
to `verify-release`.

Attribution/disclaimers: GEM GOGET & GGPT (CC BY 4.0), NOAA ETOPO1 (public
domain), CCUS Policy Hub + IEA attribution and coordinate precision caveat,
and explicit note that TZ shallow water is an environment layer, not project
opportunities.
