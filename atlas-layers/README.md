# Map Atlas reusable layers

`atlas-layers/registry.json` is the registry of **named, reusable layer
packages**. Each package bundles one thematic layer's rendering contract:
recipe, dataset id, params, legend, tooltip labels, toggleable flag and scope.

Any `map.spec.json` can compose packages with a reference — no copying engine
code or layer definitions:

```json
{
  "layers": [
    { "use": "world-countries-land" },
    { "use": "world-graticule" },
    { "use": "tz-bathymetry-world" },
    { "use": "tz-shallow-world" },
    { "use": "tz-projects-world" }
  ]
}
```

- Layer id defaults to the package id; override with `"id": "my-layer-id"`.
- Optional `params` / `data` are merged over the package's values (e.g. a map
  can override a base layer's fill colour); `legend`, `tooltip`, `title`,
  `description`, `toggleable`, `visible` override package values when supplied.
- `atlas validate` / `build` / `qa` resolve `use` references against
  `atlas-layers/registry.json`; missing ids raise `LAYER_PACKAGE_NOT_FOUND`.
- Discover packages with `node atlas-engine/bin/atlas.mjs list-layers [--json]`.

## Maintaining the catalog

Set `catalogGroup` on each public package in [registry.json](registry.json).
The catalog generator checks group names, datasets, recipes and the map specs
listed in each work card's `data-plates`. Group labels and ordering live in
`atlas-data/scripts/build_map_atlas_catalog.mjs`. The optional `role` field
controls map behavior independently of catalog grouping.

Run from the repository root after editing packages, styles, works or datasets.

```sh
node atlas-data/scripts/build_map_atlas_catalog.mjs
node atlas-data/scripts/build_map_atlas_catalog.mjs --check
node scripts/check-atlas-catalog.mjs
```

The first command updates [catalog data](../map-atlas/catalog-data.js) and the
[current audit](../atlas-data/DATA_AUDIT.md). Review changes to raster variant
digests alongside the inputs before committing. The quick release gate checks
both outputs without writing files.

## Package examples

| Scope | Packages | Notes |
| --- | --- | --- |
| Base | `europe-countries-outline`, `europe-countries-land`, `world-countries-land`, `europe-graticule`, `world-graticule`, `world-rivers` | Natural Earth 1:50m basemap / graticule + reusable 1:10m global rivers & lake centerlines (`@river` token) |
| Geothermal (core layers) | `geothermal-heatflow`, `geothermal-basins`, `geothermal-sites`, `geothermal-labels` | IHFC heat-flow raster, basin polygons, categorical project symbols, leader callouts |
| TZ Europe detail | `tz-bathymetry-europe`, `tz-shallow-europe`, `tz-projects-europe`, `tz-labels-europe` | 1′ Europe bathymetry, 2′ shallow zones, Denmark + Europe candidate polygons |
| **TZ world (global)** | `tz-bathymetry-world`, `tz-shallow-world`, `tz-projects-world` | Global ETOPO1 0.1° bathymetry (Web Mercator rows, `bounds -180.05,-80.05,180.05,84.05`), 0.1° 0–5 m shallow-water raster and 44 worldwide project/candidate polygons — ready to overlay on any world map (`specs/examples/world-tz-overlay.spec.json`) |
| CEE / Ukraine (core layers) | `cee-basins`, `cee-pipelines`, `cee-points`, `cee-labels` | Basins, trunk corridors, fields/UGS/3D block symbols, callouts |
| Global energy (2026-12-21→23) | `oil-gas-extraction-world`, `global-tz-shallow-water`, `global-geothermal-projects`, `global-ccus-facilities`, `world-night-lights`, `world-carbon-intensity`, `global-carbon-trade-flows`, `global-ocean-wind`, `global-ocean-currents` | Global oil & gas extraction areas (GEM GOGET 7,454), TZ 0–5 m shallow-water 0.1° raster (ETOPO1, Web Mercator rows), geothermal projects (GEM GGPT 483), CCUS facilities (CCUS Policy Hub 416 merged), plus animated carbon trade flows and near-real-time NOAA ocean wind/current streamline overlays; all independently toggleable on the `global-oil-gas` map alongside a toggleable bathymetry basemap; night lights, carbon intensity, carbon flows, ocean wind and ocean currents are default off |
| Legacy pilots (core layers) | `oceanhub-opportunity-countries`, `oceanhub-opportunity-points`, `me-market-score`, `me-market-anchors` | Kept reusable for new OceanHub/225-style maps |
| Coastal China showcase | `coastal-china-bathymetry`, `china-provinces-base`, `coastal-china-graticule`, `coastal-china-city-economy`, `coastal-china-city-trend`, `coastal-china-city-language`, `coastal-china-population-bubbles`, `coastal-china-hubs`, `coastal-china-flows`, `coastal-china-base-labels`, `coastal-china-economy-callouts`, `coastal-china-people-callouts`, `coastal-china-culture-callouts` | 13 packages from one 54-city coastal dataset; stacked in three plates (`coastal-china-overview` / `-people` / `-culture`); `china-provinces-base` and `coastal-china-graticule` are token-bound (`@land`/`@boundary`/`@muted`) for reuse under any style |
| Demo | `world-population-choropleth` | Natural Earth 1:110m population choropleth example layer |

## 分组速查（2026-12-22 快照）

| 分组 | 数量 | 代表包 / 适用场景 |
| --- | --- | --- |
| 通用基底层 | 6 | `europe-countries-land/outline`、`world-countries-land`、`europe-graticule`、`world-graticule`、`world-rivers`；使用 `@land`/`@boundary`/`@muted`/`@river`，随风格换色 |
| 地热专题核心层 | 4 | `geothermal-heatflow`、`geothermal-basins`、`geothermal-sites`、`geothermal-labels` |
| TZ 欧洲精细层 | 4 | `tz-bathymetry-europe`、`tz-shallow-europe`、`tz-projects-europe`、`tz-labels-europe` |
| TZ 全球层 | 3 | `tz-bathymetry-world`、`tz-shallow-world`、`tz-projects-world`（可叠到任意世界地图） |
| 中东欧 / 乌克兰核心层 | 4 | `cee-basins`、`cee-pipelines`、`cee-points`、`cee-labels` |
| 全球能源层（2026-12-21→23） | 9 | `oil-gas-extraction-world`（GEM GOGET 7,454 开采区）、`global-tz-shallow-water`（ETOPO1 0.1° 浅水栅格）、`global-geothermal-projects`（483 项目点）、`global-ccus-facilities`（416 坐标合并点）、`world-night-lights`（NASA 2012）、`world-carbon-intensity`（OWID 2022）、`global-carbon-trade-flows`（净贸易隐含碳配对示意 + 流向粒子）、`global-ocean-wind`（NOAA ASCAT 近实时海面风场流线）、`global-ocean-currents`（NOAA 近实时地转流流线）；叠在 `global-oil-gas` 全球图上并可单独开关，后五项默认关闭 |
| 沿海城市展示层 | 13 | 3 图版交叉复用：`china-provinces-base`、`coastal-china-graticule`、`coastal-china-bathymetry`、`coastal-china-city-economy`、`coastal-china-city-trend`、`coastal-china-city-language`、`coastal-china-population-bubbles`、`coastal-china-hubs`、`coastal-china-flows`、`coastal-china-base-labels`、`coastal-china-economy/people/culture-callouts` |
| 早期试点核心层 | 4 | `oceanhub-opportunity-countries`、`oceanhub-opportunity-points`、`me-market-score`、`me-market-anchors`（归档，回归保留） |
| 示例 | 1 | `world-population-choropleth`（入门/单测示例） |

**选择路径**：先选底图包，再按专题叠加 `raster → polygons → lines → symbols → labels`；跨区域复用前先用 `atlas list-layers --json` 查 `scope`/`tags`，新包必须登记 `{zh,en}` 文案并在 `atlas-layers/README.md` 归组。v1.0 冻结后因真实全球地图需求追加至 48 个包（全球能源 9 + 河流/全球图层）；后续新增仍需对应真实地图需求。

## Composition rules

1. Layers are drawn in **spec order** (MapLibre sublayers; labels are DOM on top).
2. Core thematic layers are `toggleable: true` and appear as checkboxes in the
   legend; base layers and labels hide their legend via `legend.visible: false`.
3. All package text (`title`, `description`, legend/tooltip labels) carries
   `{ "zh": "...", "en": "..." }`; data-driven labels use base fields plus
   optional `_en` fields (`text`/`text_en`, `summary`/`summary_en`, …) so one
   built map switches language at runtime without rebuilding.
4. Base layer packages use `@land` / `@boundary` / `@muted` token references resolved from the active `style` in `atlas-styles/registry.json`; see `atlas-styles/README.md`.
5. Cross-map overlay example:

```json
{
  "layers": [
    { "use": "geothermal-heatflow", "id": "geo" },
    { "use": "tz-projects-world" },
    { "use": "cee-points", "id": "pts" }
  ]
}
```

`specs/examples/world-tz-overlay.spec.json` demonstrates the global TZ packages;
the three Europe pilots and the three Coastal China plates reference packages for
every layer; the older A/B pilots reference their core layer packages too.
The Coastal China packages are a worked example of one dataset feeding several
plates — see `skills/map-atlas/references/showcase-coastal-china.md` and
`coastal-cities/atlas/index.html`.
