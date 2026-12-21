# atlas-data — 数据集契约与本地缓存

`atlas-data/registry.json` 是 Map Atlas 的唯一数据集登记表；所有 `map.spec.json` 只能引用这里登记过的 `dataset id`。数据文件本地缓存，构建产物不依赖在线瓦片或外部 API。

## 当前已登记数据集

| id | 格式 / 几何 | 来源 / 许可 | 本地文件 | 口径与注意事项 |
| --- | --- | --- | --- | --- |
| `ne-110m-countries` | GeoJSON FeatureCollection / Polygon, MultiPolygon | Natural Earth 1:110m Admin 0 Countries（Public Domain） | `atlas-data/datasets/natural-earth-110m/countries.geojson` | 1:110m 简化边界；`POP_EST`、`GDP_MD` 为 Natural Earth 估算值。 |
| `oceanhub-pilot-countries` | GeoJSON FeatureCollection / Polygon, MultiPolygon | OceanHub 公开样例种子（`isSample=true`）+ Natural Earth 1:110m 几何（Public Domain） | `atlas-data/datasets/oceanhub-pilot/oceanhub-pilot-countries.geojson` | 29 个种子国家全部按 ISO alpha-2 匹配到几何（0 未匹配；挪威经 `ISO_A2_EH` 匹配）。字段含 `opportunityCount`、`openOpportunityCount`、`closingSoonCount`、`valueUsdEstMillions` 等数值；仅公开样例数据，非真实招标。 |
| `oceanhub-pilot-opportunities` | GeoJSON FeatureCollection / Point | OceanHub 公开样例种子（`isSample=true`） | `atlas-data/datasets/oceanhub-pilot/oceanhub-pilot-opportunities.geojson` | 28 条机会中 25 条有坐标（exact 5 / approx 20）；3 条 `locationConfidence=country` 且 lat/lon 为 null 的记录（`OH-OPP-2026-0005`、`OH-OPP-2026-0012`、`OH-OPP-2026-0022`）已排除、未编造坐标；坐标均为公开样例数据。 |
| `me-market-225` | GeoJSON FeatureCollection / Polygon, MultiPolygon | World Bank WDI 公开指标（CC BY 4.0）+ Natural Earth 1:50m 国界（Public Domain） | `atlas-data/datasets/me-market-225/me-market-225.geojson` | 中东 11 国（含卡塔尔、巴林）：`gdp_per_capita_usd_2023`、`gdp_usd_2023`、`population_2023`、`oil_rents_pct_gdp_2020` 及明确标注的示意分数 `illustrative_resource_market_score`。也门缺失指标保留为 null，未编造。 |
| `me-market-225-points` | GeoJSON FeatureCollection / Point | World Bank WDI（CC BY 4.0）+ Natural Earth 1:50m 标注点（Public Domain） | `atlas-data/datasets/me-market-225/me-market-225-points.geojson` | 11 国各 1 个点，坐标为 Natural Earth `LABEL_X/LABEL_Y` 标注锚点（非首都、非项目点、非精确设施）；`is_qatar_anchor=true` 仅卡塔尔；指标字段与 `me-market-225` 一致。 |
| `me-region-protomaps` | PMTiles（MVT，EPSG:3857）/ 全部几何类型 | Protomaps Basemap v4.15.2 每日构建 20261217（ODbL Produced Work，OpenStreetMap 署名；BSD-3-Clause 样式） | `atlas-data/datasets/pmtiles/me-region-protomaps-20261217-z8.pmtiles` | 区域离线底图裁片：bbox `24,11,65,40`、z0–8，约 15.8 MB；运行时无需外部瓦片请求；必须保留 “© OpenStreetMap contributors · Protomaps Basemap (protomaps.com)” 署名。 |

## 数据来源、许可与可追溯性摘要

当前登记表覆盖 4 类来源：

- **Natural Earth**（Public Domain）：`ne-110m-countries`（1:110m）以及 `me-market-225` / `me-market-225-points` 使用的 1:50m 国界与标注点（`ne_50m_admin_0_countries.geojson`，2026-12-18 获取）。
- **World Bank World Development Indicators**（CC BY 4.0，`datacatalog.worldbank.org/public-licenses`）：`me-market-225` 与 `me-market-225-points` 的指标数据。通过官方 CSV 下载端点获取（`https://api.worldbank.org/v2/en/indicator/<CODE>?downloadformat=csv`），快照 Last Updated Date 为 **2026-12-16**，获取日期 **2026-12-18**。指标：`NY.GDP.PCAP.CD`、`NY.GDP.MKTP.CD`、`SP.POP.TOTL`、`NY.GDP.PETR.RT.ZS`。
- **Protomaps / OpenStreetMap**（ODbL Produced Work，OpenStreetMap 署名）：`me-region-protomaps`，由 `https://build.protomaps.com/20261217.pmtiles` 使用 `go-pmtiles v1.31.2` 的 `extract` 裁切；PMTiles 元数据保留 OpenStreetMap 署名。
- **OceanHub 公开样例种子**（项目自有样例数据，`isSample=true`、`visibility=public`）：`oceanhub-pilot-countries`、`oceanhub-pilot-opportunities`，来自 `https://github.com/liuh886/OceanHub/blob/main/src/data/opportunity-map/seed.ts`。抽取前已校验 29 国、28 条机会及其他记录全部 `visibility=public`，且 28 条机会全部 `isSample=true`。OceanHub 仓库无独立 LICENSE 文件，`redistributable=true` 仅在项目内/公开仓库语境下按公开样例数据使用；对外再分发前请确认许可。

## 试点数据口径说明

### OceanHub 试点（pilot A）

- **数据性质**：公开样例数据（`isSample=true`），不是真实招标、报价或已验证市场情报；无编造招标 URL。
- **派生指标定义**：
  - `opportunityCount`：该国家全部种子机会数（总和 28）。
  - `openOpportunityCount`：`lifecycle` 属于 `watch / identified / tender / bidding / submitted`（与 OceanHub active pipeline 一致，排除 `awarded / closed / cancelled`）。
  - `closingSoonCount`：按 OceanHub 的 14 天规则（仅 `tender / bidding` 且 `0 < deadlineAt - now <= 14 天`），在固定参考时钟 `2026-12-04T00:00:00Z`（种子最新 `updatedAt` 日期）计算；当前结果为 CN=2、NL=1。实时视图应按当前时钟重算。
  - `knownValueUsd` / `valueUsdEstMillions`：仅汇总非空 `valueUsdEst`（`valueKnownCount` 为参与汇总的记录数）；总已知值约 425.55M USD（样例估算）。
  - `marketStageRank`：种子 `marketStage` 的有序编码（none=0, watch=1, emerging=2, active=3, core=4），仅用于分级着色，不代表观测指标。
- **点数据**：25 个点几何为 `[lon, lat]`；`displayStatus` 在快照时钟下按同一 14 天规则重新推导（3 条变为 `closing_soon`）；`valueUsdEst` 缺失时为 null。坐标来源全部为 OceanHub 种子 `lat/lon`（`locationConfidence` 为 exact/approx），未对 `country` 级记录编造坐标。

### 225 中东区域市场示意（pilot B）

- **指标年份**：GDP 与人口使用 **2023**；石油租金使用 **2020**（WDI 快照中多数国家 2021 有值，但科威特 2021 缺失，2020 覆盖 10/11 国，故选用 2020 并如实以年份命名）。也门缺 2023 GDP/人均 GDP 与 2020 石油租金，字段保留为 `null`，未插值或编造。
- **示意分数**：`illustrative_resource_market_score` 为 **示意（illustrative）** 字段，不是官方指数或投资建议。算法：在同时具备 `gdp_per_capita_usd_2023` 与 `oil_rents_pct_gdp_2020` 的国家中，分别计算百分位排名（0–100），再等权平均；缺任一输入时为 null（也门）。每个要素同时带 `illustrative_score_note` 字符串说明。
- **几何**：Natural Earth 1:50m Admin 0 Countries（含巴林；1:110m 中无巴林）。边界为 Natural Earth 简化示意，非权威边界。
- **点数据**：`me-market-225-points` 仅使用 Natural Earth 1:50m 的 `LABEL_X/LABEL_Y` 作为国家标注锚点，不代表首都或项目位置；用于点/气泡图层与卡塔尔高亮（`is_qatar_anchor`）。

### 离线 PMTiles 底图

- **已获取**：`atlas-data/datasets/pmtiles/me-region-protomaps-20261217-z8.pmtiles`（16,547,313 bytes，约 15.8 MB，低于 30 MB 目标）。
- **来源与版本**：`https://build.protomaps.com/20261217.pmtiles` 的区域裁片，PMTiles 元数据为 Protomaps Basemap **v4.15.2**，`planetiler:osm:osmosisreplicationtime = 2026-12-17T04:00:00Z`。
- **裁切方式**：`go-pmtiles v1.31.2`（GitHub release `protomaps/go-pmtiles`）`extract --bbox="24,11,65,40" --maxzoom=8`；PMTiles 校验显示 bounds `(24,11)-(65,40)`、minzoom 0、maxzoom 8、958 tile entries、MVT。
- **许可与署名**：Protomaps 文档说明底图以 Open Database License（ODbL）Produced Work 分发、要求 OpenStreetMap 署名；本地文件元数据保留 `© OpenStreetMap`。页面与文档须显示署名：`© OpenStreetMap contributors · Protomaps Basemap (protomaps.com)`。样式/引擎为 BSD-3-Clause。
- **回退方案**：无需启用。若未来无法使用 PMTiles，引擎可回退到 `basemap.mode = "local-style"`（使用本地 Natural Earth 国界几何 + 本地样式，无外部请求）；本次未创建任何伪造 PMTiles。

## 登记字段说明

每条登记必须包含：

- `id`（kebab-case 唯一键）
- `title` / `description`
- `format`: `geojson` | `pmtiles` | `raster`（`topojson` / `csv` 预留）
- `path`: 相对仓库根目录的本地路径（如 `atlas-data/datasets/...`）
- `crs`: 坐标系（GeoJSON 为 `EPSG:4326`；PMTiles 为 `EPSG:3857`）
- `geometryTypes`: 实际几何类型列表（`raster` 为 `[]`）
- `bounds`: 仅 `raster`，`[west, south, east, north]`（EPSG:4326，west<east、south<north）；可选 `valueRange`、`unit`
- `fields`: 供校验器检查字段是否存在；至少列出 spec 会用到的列
- `source`: `title`、`publisher`、`url`、`accessedAt`（可选 `publishedAt`）
- `license`: `name`、`url`、`attribution`、`redistributable`（可选 `notes`）
- `version`: 数据快照、发布版本或抓取日期
- `checksum`（推荐）：`{ "algorithm": "sha256", "value": "..." }`
- `sizeBytes`（推荐）
- `caveats`（可选）：精度、估算值、口径说明
- `tags`（可选）

`atlas validate` 会检查登记表 schema、引用数据存在性、大小与 sha256、GeoJSON 结构 / 栅格 bounds、几何类型与配方兼容性（含 `dataFormats`）、以及 spec 引用字段在真实属性中的存在性。

## 欧洲图集图层（2026-12-19）

`atlas-data/scripts/prepare_europe_atlas.py` 从公开来源准备可复用图层，缓存放在 gitignored 的 `atlas-data/.cache/europe-atlas/`，派生产物写入 `atlas-data/datasets/europe/` 并由 `registry` 阶段刷新 `registry.json` 的 sha256 / size：

```bash
python atlas-data/scripts/prepare_europe_atlas.py all      # basemap + bathymetry + heatflow + vectors + world + registry
python atlas-data/scripts/prepare_europe_atlas.py world registry   # 世界底图与全球 TZ 图层数据
```

| 数据集 | 格式 / 几何 | 说明 |
| --- | --- | --- |
| `europe-countries-50m` | GeoJSON Polygon/MultiPolygon | Natural Earth 1:50m，裁到欧洲范围并简化，含中英文名 |
| `europe-graticule-2deg` | GeoJSON LineString | 2° 经纬网线（可复用 `lines` 图层） |
| `europe-bathymetry` | raster WebP（`bounds: -14.0083,32.9917,42.0083,65.0083`，3361×3081） | NOAA ETOPO1 1′ 水深，平方根深度色阶，陆地透明，已重采样到 Web Mercator 行距（约 369 KB） |
| `europe-shallow-0-5m` | GeoJSON Polygon/MultiPolygon | 由 ETOPO1 水深 0–5 m 像元 2′ 聚合提取的极浅水带 |
| `europe-heatflow` | raster WebP（`bounds: -14.0167,33.9833,42.0167,65.0167`，1681×1505） | IHFC R2024 样点本地 32 邻域 IDW + 高斯平滑，陆地显示、海洋透明，已重采样到 Web Mercator 行距（示意，非官方图，约 165 KB） |
| `europe-geothermal-basins` / `-sites` / `-labels` | GeoJSON 面/点/点 | 地热盆地、项目点位与引线标注（示意几何，公开资料整理） |
| `europe-tz-projects` / `europe-tz-labels` | GeoJSON 面/点 | 丹麦 TZ 项目示意多边形 + 欧洲扩展候选区与标注 |
| `cee-basins` / `cee-pipelines` / `cee-points` / `cee-labels` | GeoJSON 面/线/点/点 | 中东欧与乌克兰盆地、管廊、油气田/储气库/3D 区块与标注 |
| `world-countries-50m` / `world-graticule-30deg` | GeoJSON 面/线 | Natural Earth 1:50m 全球国界（简化 0.03°，不含南极）与 30° 经纬网 |
| `world-bathymetry` | raster WebP（`bounds: -180.05,-80.05,180.05,84.05`，3601×3093） | NOAA ETOPO1 0.1° 全球水深（四块经度瓦片拼接），平方根深度色阶 + 柔和地形晕渲，海洋显示、陆地透明，已重采样到 Web Mercator 行距（约 556 KB） |
| `world-shallow-0-5m` | GeoJSON 面 | 由 ETOPO1 0–5 m 格点聚合为 0.6° 并圆角合并的全球浅水带概览（683 个面，仍取自 0.2° 概览格网） |
| `world-tz-projects` | GeoJSON 面 | 丹麦 TZ/CCS 项目区块 + 欧洲扩展候选 + 27 个全球扩展候选区（共 44 个，示意） |

各数据集在基础中文字段外附带 `_en` 字段（如 `text_en`、`sub_en`、`summary_en`、`name_en`、`country_en`、`status_label_en`），供地图中英文切换使用；缺少时回退中文。

注意：盆地、项目多边形、管线与点位是用于示范「图层可叠加」方法的**简化示意几何**，不是官方许可边界、资产坐标或投资依据；栅格表面也不是官方 IHFC 热流图。所有 `source` / `license` / `caveats` 随登记表一起保存。之后新增区域时，可复用同一套 `raster` / `polygons` / `lines` / `symbols` / `labels` 配方，只需新增数据准备步骤与 `map.spec.json`。

## 中国沿海城市图集图层（2026-12-19）

`atlas-data/scripts/prepare_coastal_china.py` 从旧 `coastal-cities` 专题抽取 54 市数据（`extract_legacy_coastal_data.mjs` 负责在 Node `vm` 中读取内联数据），再准备双语图层。缓存放在 gitignored 的 `atlas-data/.cache/coastal-china/`，产物写入 `atlas-data/datasets/coastal-china/`，`registry` 阶段刷新 `registry.json` 的 sha256 / size：

```bash
python atlas-data/scripts/prepare_coastal_china.py all      # vectors + base + bathymetry + dossiers + registry
python atlas-data/scripts/prepare_coastal_china.py vectors  # 只重算城市/流线/标注 GeoJSON
python atlas-data/scripts/prepare_coastal_china.py dossiers  # 重算图集页城市档案 data/dossiers.json
```

| 数据集 | 格式 / 几何 | 说明 |
| --- | --- | --- |
| `coastal-china-cities` / `coastal-china-points` | GeoJSON 面（54）/ 点（54） | 城市简化几何与质心，含 GDP、人口、增速、趋势、年龄结构、方言、代表企业/人物等中英文字段与派生字段（人均 GDP、密度、片区） |
| `coastal-china-flows` | GeoJSON 线（18） | 二次贝塞尔弧线化人口流入走廊（示意联系，`strong`/`moderate` 两档，非精确 OD 流量） |
| `coastal-china-base-labels` | GeoJSON 点（12） | 片区与海域名称（环渤海、长三角、海峡西岸、粤港澳、北部湾、海南自贸港、渤海/黄海/东海/台湾海峡/南海/太平洋） |
| `coastal-china-economy-labels` / `-people-labels` / `-culture-labels` | GeoJSON 点（9 / 9 / 12） | 引线标注：GDP、人口、年龄与方言代表城市；标签位置由 1440×900 设计像素反算为经纬度 |
| `coastal-china-dossiers` | GeoJSON 点（55） | 交互地图城市档案卡片数据：54 座沿海城市 + 台湾地区汇总（2024 公开统计近似），含统计指标、三次产业、增长快/慢行业、护城河、风险、人物与里程碑；供 `cityCard` 点击卡片使用 |
| `china-provinces-50m` | GeoJSON 面（29） | Natural Earth 1:50m 中国省级边界，供 token 绑定底图图层 |
| `china-coast-graticule-2deg` | GeoJSON 线（30） | 2° 经纬网 |
| `china-coast-bathymetry` | raster WebP（`bounds: 74.975,4.975,155.025,50.025`，1601×1059） | NOAA ETOPO1 0.05° 中国近海与西太平洋水深，海洋着色、陆地透明，已重采样到 Web Mercator 行距（约 95 KB） |

> **栅格投影约定（2026-12-21 修正）**：MapLibre `image` source 会在四角之间按 Web Mercator 线性插值贴图行；若直接使用等距纬度行（equirectangular）的 ETOPO 栅格，高纬与跨纬度范围会出现明显漂移（0.2° 全球范围下 30°N 会落到约 55°N）。所有 `prepare_*` 脚本现在先把栅格重采样到 **Web Mercator 行距**，并用像素边缘的经纬度作为 `bounds`（`grid_edge_bounds` / `resample_to_mercator`），使海底地形、浅水掩膜与矢量海岸线逐像素对齐；三维地球投影下同样有效。新增栅格图层必须遵循这一约定。
>
> 2026-12-22 起，为支持 **等距圆柱（equirectangular）** 与 **等积圆柱（equal-area）** 投影，每个 raster 数据集还登记 `projectionVariants`（同一数据的 `*.equirectangular.webp` / `*.equal-area.webp` 预校正栅格），构建时复制进静态产物并写入图层 `render.projectionImages`；引擎切换投影时同步替换 image source 图像。新增栅格图层需同时提供三种投影变体。

另由 `dossiers` 阶段生成 `coastal-cities/atlas/data/dossiers.json`（约 196 KB，非 atlas 注册数据集）：保留原专题 54 城完整档案——产业结构、增速最快/最慢细分行业与代表企业、护城河、风险、111 位人物与 125 件里程碑（含故事原文）及英文名称/标签字段；供图集页城市档案浏览器使用。

说明：统计与方言数据沿用原沿海专题的公开资料汇编（2025 年统计公报/年鉴口径）；趋势与年龄结构是原专题研判分级，并非普查数值；省级边界与海底地形为公共领域数据；城市档案的叙述文本保留原始中文。三张图版、图层包与档案说明见 `skills/map-atlas/references/showcase-coastal-china.md`。

## Map Atlas 目录页数据（2026-12-21）

`atlas-data/scripts/build_map_atlas_catalog.mjs` 读取 `atlas-layers` / `atlas-styles` / `atlas-data` / `atlas-recipes` 注册表并解析风格 token，生成 `map-atlas/catalog-data.js`（作品与资产目录页使用的图层、风格、配方与数据集统计）；`--check` 用于 `scripts/verify-release.mjs` 校验目录数据与注册表同步。

```bash
node atlas-data/scripts/build_map_atlas_catalog.mjs          # 生成 catalog-data.js
node atlas-data/scripts/build_map_atlas_catalog.mjs --check  # 校验是否过期
```

## 全球油气与能源转型图层（2026-12-21）

`atlas-data/scripts/prepare_global_oil_gas.py` 从 Global Energy Monitor 官方 GOGET / GGPT 2026-03 interim map GeoJSON、NOAA ETOPO1 0.1° 四块经度瓦片与 CCUS Policy Hub 公网设施 JSON 生成 4 个最终图层；原始下载只写入 gitignored `atlas-data/.cache/global-oil-gas/`，仓库仅保留 `atlas-data/datasets/global-oil-gas/`（约 3.2 MB）：

```bash
python atlas-data/scripts/prepare_global_oil_gas.py all      # vectors + registry
python atlas-data/scripts/prepare_global_oil_gas.py vectors  # 只重算 4 个最终图层
```

| 数据集 | 格式 / 几何 | 说明 |
| --- | --- | --- |
| `world-oil-gas-extraction` | GeoJSON Point（7,454） | Global Energy Monitor《Global Oil & Gas Extraction Tracker》2026-03 官方 interim map：7,673 条 → 7,454 个油气开采区（排除 213 条 not found、6 条地下储气库），覆盖 94 国（哥伦比亚 284、尼日利亚 264、阿根廷 203、巴西 164、安哥拉 75 等）；按运营中 / 发现·开发中 / 停产·取消·废弃分类（CC BY 4.0）；替代南美/非洲覆盖不足的 OGIM 许可区块/盆地图层 |
| `world-tz-shallow-water` | raster WebP（`bounds: -180.05,-60.05,180.05,75.05`，3601×1919） | NOAA ETOPO1 0.1° 四瓦片拼接的 RGBA 0–5 m 浅水掩膜，已重采样到 Web Mercator 行距（公共领域，无损约 22 KB）；无 0.6° 聚合与缓冲扩张；仅表达浅水环境，不是项目机会 |
| `world-geothermal-projects` | GeoJSON Point（483） | Global Energy Monitor《Global Geothermal Power Tracker》2026-03 官方 interim map：834 机组 → 483 项目点；容量合计 MW、状态分类、技术类型（CC BY 4.0） |
| `world-ccus-facilities` | GeoJSON Point（416） | CCUS Policy Hub 2026-Q2 设施数据（截至 2026-10-28，1,110 记录）按同坐标合并；代表项目、项目数、合计估算产能 Mtpa、定位精度；产能规则与总量核对照 `data/summary/facilities-distribution.json`（`summary/index.json` 为索引；`policies-index.json`、`countries-brief.json` 为政策/国家摘要）；附 Zenodo DOI 10.5281/zenodo.21110615 与 IEA 归属 |

所有最终图层字段带 `_en` 或分类 key，供中英文 tooltip 切换；口径与限制见 `docs/evidence/map-atlas-global-oil-gas/README.md`。海底地形与国界/经纬网复用既有 `world-bathymetry`（ETOPO1 0.1°、Web Mercator 行距预校正）、`world-countries-50m`、`world-graticule-30deg`。

## 全球通用图层（2026-12-22）

| 脚本 | 数据集 | 说明 |
| --- | --- | --- |
| `atlas-data/scripts/prepare_rivers.py` | `world-rivers-10m` | Natural Earth 1:10m 河流与湖泊中线简化 0.01°（1,454 条线，约 1.77 MB）；图层包 `world-rivers`（线色 `@river`）可叠到任意地图 |
| `atlas-data/scripts/prepare_global_layers.py` | `world-night-lights`、`world-carbon-intensity`、`world-carbon-trade-flows` | NASA Earth at Night 2012 透明暖色发光栅格（含三种投影变体）；OWID CO2 2022 国家碳强度（`co2_per_gdp`）；OWID/GCP 2024 净贸易隐含碳按最小距离配对的前 36 条示意弧线（明确标注为净转移配对，非双边贸易统计） |

```bash
python atlas-data/scripts/prepare_rivers.py            # 河流矢量 + registry
python atlas-data/scripts/prepare_global_layers.py     # 灯光 / 碳强度 / 碳流向 + registry
```

原始下载（Natural Earth、NASA、OWID CSV）只存放在 gitignored `atlas-data/.cache/rivers/` 与 `atlas-data/.cache/global-layers/`；仓库仅保留 `atlas-data/datasets/world/` 与 `atlas-data/datasets/global-layers/` 下的最终图层。

## 新增数据流程

1. 将公开数据放入 `atlas-data/datasets/<name>/`，记录 `source.url` 与 `source.accessedAt`。
2. 计算 `sha256` 与 `sizeBytes` 并写入 `registry.json`。
3. 只登记公开数据或经确认脱敏的数据；业务盘原件、NDA、报价与内部未公开内容不得进入本目录。
4. 运行 `node atlas-engine/bin/atlas.mjs validate <spec>` 与 `node atlas-engine/bin/atlas.mjs list-datasets` 验证引用。

## 后续可补充的公开数据源（按需）

- Natural Earth populated places / 其他专题矢量；World Bank Boundaries。
- GEBCO / ETOPO 公开栅格（仅在需要 OFM/等值线配方时按需缓存子集）。
- 如需更广区域的离线底图，可按同样方式用 `go-pmtiles extract` 从 Protomaps 每日构建裁切并登记。
