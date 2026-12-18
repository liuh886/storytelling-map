# Data sources and `atlas-data` contract

`atlas-data/registry.json` is the single dataset registry. Specs reference
datasets only by `id`; engines never fetch a remote URL at runtime.

## Registry entry requirements

| Field | Meaning |
| --- | --- |
| `id` | kebab-case unique id |
| `title` / `description` | human/agent readable title and caveats |
| `format` | `geojson` / `topojson` / `pmtiles` / `csv` (engine currently renders geojson layers and pmtiles basemap) |
| `path` | repository-relative path to cached local file |
| `crs` | `EPSG:4326` for GeoJSON; `EPSG:3857` for PMTiles |
| `geometryTypes` | declared actual geometry types |
| `fields` | used for discoverability; validator checks spec fields against real feature properties |
| `source` | `title`, `publisher`, `url`, `accessedAt` (optional `publishedAt`) |
| `license` | `name`, `url`, `attribution`, `redistributable`, optional `notes` |
| `version` | snapshot/version/date |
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

## Current public sources (2026-12-18)

- **Natural Earth** 1:110m / 1:50m Admin 0 countries, populated/label points
  (Public Domain). Cached under `atlas-data/datasets/`.
- **World Bank WDI** (CC BY 4.0): GDP, GDP per capita, population, oil rents
  for Middle East pilot; snapshot 2026-12-16.
- **Protomaps Basemap / OpenStreetMap** (ODbL Produced Work): Middle East
  regional PMTiles extract, bbox 24,11–65,40, z0–8, 15.8 MB. Offline only.
- **OceanHub public sample seed** (`isSample=true`, public): 29 countries, 28
  opportunities; 25 with coordinates, 3 country-confidence without coords kept
  only in aggregates.

## Offline basemap

`basemap: { "mode": "pmtiles", "dataset": "me-region-protomaps", "theme": "light" }`.
The build copies the PMTiles next to the page; the browser registers the
`pmtiles://` protocol locally. Network logs in QA must show only localhost
requests. For maps outside the extract bbox use `basemap.mode: "none"` or
register another local PMTiles extract (`pmtiles extract --bbox=... --maxzoom=N`
from a public Protomaps daily build).
