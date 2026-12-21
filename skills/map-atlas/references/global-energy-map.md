# Global energy map recipe (Oil & Gas + TZ shallow + Geothermal + CCUS)

Worked example: `atlas-engine/specs/pilots/global-oil-gas.spec.json`
(page: `global-oil-gas/index.html`; evidence: `docs/evidence/map-atlas-global-oil-gas/`).
Use when a map needs several independent, user-toggleable global overlays
rather than a single thematic fill.

## 1. Data sourcing patterns

- **Local GeoPackage (OGIM)**: query the 3 GB `.gpkg` with `ogr2ogr` directly to
  a small cache export; never copy the source into the repo.
  ```bash
  ogr2ogr -f GeoJSON -t_srs EPSG:4326 -nlt PROMOTE_TO_MULTI \
    -simplify 0.06 -select "OGIM_ID,COUNTRY,REGION,ON_OFFSHORE,NAME,OPERATOR,AREA_KM2,CATEGORY" \
    atlas-data/.cache/global-oil-gas/ogim-blocks-simplified.geojson \
    D:/map_source/OGIM_v2.5.1.gpkg Oil_and_Natural_Gas_License_Blocks
  ```
  Then round polygon coordinates (3 decimals for blocks, 2 for basins), drop
  invalid rings, drop Antarctica basins, map fields to bilingual
  `type`/`type_en`, and write compact GeoJSON into
  `atlas-data/datasets/global-oil-gas/` (~1.8 MB total for 4 layers).
- **GEM tractable trackers**: GEM's official interim maps publish their data URL
  in `.../trackers/<id>/config.js` — e.g. Global Geothermal Power Tracker
  `https://publicgemdata.nyc3.cdn.digitaloceanspaces.com/interim_maps/ggpt_map_2026-03.geojson`
  (CC BY 4.0). Aggregate unit rows by `project-id`: mean coordinates, summed
  `capacity-scaled`, priority status (operating > construction/planned >
  inactive), dominant technology translated to zh + `_en`.
- **CCUS Policy Hub**: facility geodata `https://liuh886.github.io/ccus-policy-hub/data/facilities.json`
  (public JSON, 2026-Q2, updates periodically; cached locally). Cross-check totals with
  the public summary endpoints `data/summary/index.json` and
  `data/summary/facilities-distribution.json` (`policies-index.json`,
  `countries-brief.json` are policy/country rollups); use the summary capacity rule
  (`estimated_capacity` > 0 else midpoint of `announced_capacity_min/max`). Many records
  share state/country centroid coordinates, so merge by rounded coordinate:
  keep representative name, `project_count`, summed `estimated_capacity` (Mtpa),
  category active/planned/inactive, and best coordinate precision
  (`exact > state > country`). Put precision in tooltip with zh base + `_en`.
- **TZ shallow water**: user requirement here was shallow-water *environment*,
  not project opportunities. Reuse existing `tz-shallow-world` package
  (dataset `world-shallow-0-5m`, ETOPO1 0–5 m, public domain) and override
  title/legend/params in the spec; no new dataset needed.

## 2. Composition & legend budget

Layer stack (draw order): background raster (`tz-bathymetry-world`,
non-toggleable + legend hidden) → countries → graticule → basins → TZ shallow →
oil & gas blocks → geothermal symbols → CCUS symbols. Only data/toggleable
layers appear in the legend.

- Keep legend at **≤ 11 items / 5 sections** for the default 1440×900 QA check
  (54vh max-height ≈ 486 px without scrollbar; the worked example is 480 px).
- Toggleable checkbox = spec/package `toggleable: true`; base layers and
  background raster set `toggleable: false` and `legend.visible: false`.
- Use category keys in data (`category`) and `{zh,en}` labels in package
  `params.categories`; colors: oil/gas warm gold, basins muted brown low
  opacity, TZ shallow aqua fill with near-zero stroke (avoids noisy outlines at
  global zoom), geothermal orange/amber, CCUS cyan/blue/gray.
- Avoid heavy strokes on dense coastal polygons at world zoom; fill-only or
  `strokeOpacity ≤ 0.2` reads much cleaner.

## 3. Bilingual tooltip fields

Engine tooltip localization reads `field` for zh/default and `${field}_en` for
EN. Therefore store base field in Chinese (or neutral key) and an `_en` twin
when the value itself is a label — e.g. CCUS `precision` (zh) +
`precision_en`, not `precision_code`. Proper nouns (project/country names) can
stay in their original language; translate the *labels* and categorical values.

## 4. Tooltip precedence (engine fix)

Before 2026-12-21 `setupTooltips` showed `features[0]`, so a basin polygon
under a geothermal dot won the hover. Engine now ranks hits by spec layer order
(later = topmost), so point symbols correctly take priority over polygon
underlays. Keep point/symbol layers after polygons in `spec.layers`.

## 5. QA checklist for toggleable overlays

`scripts/check-global-oil-gas.mjs` (19 checks) asserts:
- 5 checkbox ids present; 11 legend items fit; 6 style buttons; layer recipes
  include raster + polygons + symbols.
- For each toggleable layer: click checkbox → `getLayerVisibility()` false and
  probed MapLibre fill/outline/symbol layers report `visibility: none` → click
  again restores true.
- Wait for `map.once('idle')` (or `map.loaded()`) before projecting a symbol
  coordinate and hovering; tooltip must show that symbol layer's fields.
- Bilingual switch, style switch, zero errors/external/failed requests, mobile
  no overflow + 5 toggles.

## 6. Publishing & evidence

`atlas-data/scripts/stage_global_oil_gas.py` stages `atlas-output/global-oil-gas/web`
to top-level `global-oil-gas/` plus export PNG and 1200×675 thumbnail.
Register the new work card in `map-atlas/index.html` (and `catalog-data.js` via
the catalog builder group `global-energy`), link it from the portal / archive
page, and add the QA + toggle scripts to `verify-release`.

Attribution/disclaimers are mandatory: OGIM CC BY 4.0 (not a complete cadastre;
coverage varies by country), GEM CC BY 4.0, CCUS Policy Hub + IEA attribution
and coordinate precision caveat, ETOPO1 public domain, and the explicit note
that TZ shallow water is not a project-opportunity layer.
