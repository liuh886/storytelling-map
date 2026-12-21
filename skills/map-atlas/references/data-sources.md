# Data sources and `atlas-data` contract

`atlas-data/registry.json` is the single dataset registry. Specs reference
datasets only by `id`; engines never fetch a remote URL at runtime.

## Registry entry requirements

| Field | Meaning |
| --- | --- |
| `id` | kebab-case unique id |
| `title` / `description` | human/agent readable title and caveats |
| `format` | `geojson` / `pmtiles` / `raster` (engine renders geojson layers, raster overlays, pmtiles basemap; `topojson`/`csv` are reserved) |
| `path` | repository-relative path to cached local file |
| `crs` | `EPSG:4326` for GeoJSON; `EPSG:3857` for PMTiles |
| `geometryTypes` | declared actual geometry types (`[]` allowed for `raster`) |
| `fields` | used for discoverability; validator checks spec fields against real feature properties |
| `source` | `title`, `publisher`, `url`, `accessedAt` (optional `publishedAt`) |
| `license` | `name`, `url`, `attribution`, `redistributable`, optional `notes` |
| `version` | snapshot/version/date |
| `bounds` | raster only: `[west, south, east, north]` lon/lat bounds (west<east, south<north) |
| `valueRange` / `unit` | raster only optional metadata, e.g. `[-5556, 0]` / `"m"` |
| `checksum` | sha256 + `sizeBytes` (validator compares) |
| `caveats` / `tags` | optional caveats and discovery tags |

## Adding a dataset

```bash
node skills/map-atlas/scripts/atlas.mjs add-data ./file.geojson \
  --id my-layer --title "My layer" --publisher "Publisher" \
  --source-url "https://..." --license "CC0" --license-url "https://..." \
  --attribution "..." --version "2026-12-18" --redistributable true
```

- Only public data or data explicitly cleared for publication.
- Never add business originals, NDA material, quotes, internal leads or
  personal paths to `atlas-data/` or built outputs.
- Missing values stay `null` and get a documented legend note; do not impute or
  invent coordinates.
- OceanHub sample data is `isSample=true`; label it as sample in the spec
  disclaimer and source notes. OceanHub repo has no standalone LICENSE; confirm
  before external redistribution.
- World Bank WDI data: CC BY 4.0, keep publisher/indicator codes/year/accessed
  date. Protomaps/OSM PMTiles: keep `© OpenStreetMap contributors · Protomaps
  Basemap (protomaps.com)` attribution.

## Current public sources (2026-12-19)

- **Natural Earth** 1:110m / 1:50m Admin 0 countries, populated/label points
  (Public Domain). Cached under `atlas-data/datasets/`.
- **World Bank WDI** (CC BY 4.0): GDP, GDP per capita, population, oil rents
  for Middle East pilot; snapshot 2026-12-16.
- **Protomaps Basemap / OpenStreetMap** (ODbL Produced Work): Middle East
  regional PMTiles extract, bbox 24,11–65,40, z0–8, 15.8 MB. Offline only.
- **OceanHub public sample seed** (`isSample=true`, public): 29 countries, 28
  opportunities; 25 with coordinates, 3 country-confidence without coords kept
  only in aggregates.
- **Europe atlas public data** (see `atlas-data/scripts/prepare_europe_atlas.py`,
  outputs under `atlas-data/datasets/europe/`):
  - **Natural Earth 1:50m countries** (Public Domain) — Europe clip + 2° graticule.
  - **NOAA ETOPO1** 1′ relief via NOAA CoastWatch ERDDAP (Public Domain) —
    `europe-bathymetry` RGBA raster (sqrt depth ramp) and `europe-shallow-0-5m`
    polygons derived from 2′ cell aggregation.
  - **IHFC Global Heat Flow Database R2024** (CC BY 4.0) — `europe-heatflow`
    raster via local 32-neighbour IDW + Gaussian smoothing (illustrative, not
    the official IHFC map).
  - Curated illustrative overlays (CC0, clearly disclaimed): geothermal basins /
    sites / labels, Europe TZ project polygons & labels, CEE basins, pipelines,
    fields/UGS/3D blocks & labels. Never describe these as official licence or
    asset boundaries.
  - Source cache lives in gitignored `atlas-data/.cache/europe-atlas/`; stage
    results with `python atlas-data/scripts/prepare_europe_atlas.py all`
    (`basemap`, `bathymetry`, `heatflow`, `vectors`, `world`, `registry`) and
    refresh checksums with the `registry` stage.
  - **World TZ layers (global capability)**: `world-countries-50m`,
    `world-graticule-30deg`, `world-bathymetry` (ETOPO1 0.1° four-tile subset
    80°S–84°N, pre-warped to Web Mercator rows, ocean-only WebP,
    `bounds -180.05,-80.05,180.05,84.05`), `world-shallow-0-5m` (0–5 m cells
    aggregated to rounded 0.6° coastal patches from the 0.2° overview, 683
    polygons) and `world-tz-projects` (44 polygons: Denmark 8 + Europe
    candidates 9 + 27 global candidate zones). Reusable packages
    `tz-bathymetry-world`, `tz-shallow-world`, `tz-projects-world` overlay any
    world map; `specs/examples/world-tz-overlay.spec.json` is the reference.
  - **Raster rule**: every raster WebP (bathymetry, heatflow, shallow masks,
    night lights) is resampled to projection row spacing with pixel-edge bounds
    for each supported projection (`mercator`, `equirectangular`, `equal-area`);
    see `prepare_europe_atlas.py` (`resample_to_projection`,
    `projection_pixel_centers`). Datasets register `projectionVariants` and the
    build copies them for runtime projection switching.
  - **Global reusable layers (2026-12-22)**: `prepare_rivers.py` ->
    `world-rivers-10m` (Natural Earth 1:10m rivers/lake centerlines, 0.01°
    simplified, package `world-rivers`); `prepare_global_layers.py` ->
    `world-night-lights` (NASA Earth at Night 2012, public domain, three raster
    variants), `world-carbon-intensity` (OWID CO2 / Global Carbon Budget 2022
    `co2_per_gdp` joined to Natural Earth 50m), `world-carbon-trade-flows`
    (OWID/GCP 2024 `trade_co2` net balances distance-paired top 36 arcs —
    illustrative, not bilateral MRIO data). Raw downloads stay in
    `.cache/rivers/` and `.cache/global-layers/`.
  - **Bilingual data fields**: label/site/project datasets carry base Chinese
    text plus `_en` fields (`text_en`, `sub_en`, `summary_en`, `name_en`,
    `country_en`, `status_label_en`); engine resolves them when the locale is
    `en` and falls back to base fields when absent.

## Offline basemap

`basemap: { "mode": "pmtiles", "dataset": "me-region-protomaps", "theme": "light" }`.
The build copies the PMTiles next to the page; the browser registers the
`pmtiles://` protocol locally. Network logs in QA must show only localhost
requests. For maps outside the extract bbox use `basemap.mode: "none"` (with vector
`polygons` base layers and/or `raster` overlays) or register another local
PMTiles extract (`pmtiles extract --bbox=... --maxzoom=N` from a public
Protomaps daily build).
