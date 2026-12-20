# Map Atlas v1.0 · 数据集与双语政策审计（W4）

> 审计日期：2026-12-20；对象：`atlas-data/registry.json` 全部 35 个数据集；方法：逐文件核对存在性、`sizeBytes` 与 `sha256`，并汇总许可、来源、可再分发标记与注意事项。

## 1. 完整性结果

- 数据集总数：**35**（GeoJSON 30 · Raster WebP 4 · PMTiles 1）。
- 文件存在、大小与 sha256 校验：**35/35 通过**；不一致：0 个。
- 全部条目带 `source.url`、`license.name`、`license.attribution`，且 `license.redistributable = true`。
- 带 `caveats` 说明的数据集 24 个；无 `caveats` 的 11 个为基础参考/栅格/经纬网等公共领域或生成数据（见下表「注意事项」列）。

### 许可分布

| 许可 / 来源类型 | 数量 | 使用要求 |
| --- | --- | --- |
| CC0 1.0 | 13 | 声明为 CC0；项目整理的示意几何，可自由使用，标注 Storytelling Map / Map Atlas |
| Project public dataset (existing coastal-cities page) | 7 | 项目既有公开专题汇编（2025 统计公报 / 年鉴口径）；沿用原页面来源说明；趋势/年龄为研判分级 |
| Public Domain (U.S. Government work) | 5 | 美国政府公共领域作品（NOAA ETOPO1）；保留来源说明 |
| Public Domain | 4 | Natural Earth 公共领域；保留 Natural Earth 署名 |
| CC BY 4.0 (World Bank Open Data) + Natural Earth Public Domain | 2 | WDI 指标 CC BY 4.0 署名 World Bank；几何 Natural Earth 公共领域 |
| OceanHub project sample data (public seed) + Natural Earth Public Domain | 1 | OceanHub 公开样例（isSample=true）+ Natural Earth；仅样例，非真实招标 |
| OceanHub project sample data (public seed, isSample=true) | 1 | OceanHub 公开样例数据，非真实业务数据 |
| ODbL 1.0 Produced Work (OpenStreetMap data) / BSD-3-Clause (Protomaps) | 1 | 必须保留 © OpenStreetMap contributors · Protomaps Basemap 署名；离线 PMTiles |
| CC BY 4.0 | 1 | IHFC 全球热流数据库 R2024，署名 International Heat Flow Commission；本地 IDW 派生为示意表面 |

## 2. 数据集清单（35）

| 数据集 id | 格式 | 许可 | 发布方 | 大小 KB | 可再分发 | 注意事项 |
| --- | --- | --- | --- | ---: | :---: | :---: |
| `ne-110m-countries` | geojson | Public Domain | Natural Earth | 819.1 | ✓ | 有 |
| `oceanhub-pilot-countries` | geojson | OceanHub project sample data (public seed) + Natural Earth Public Domain | OceanHub project (liuh886/OceanHub) / Natural Earth | 73.3 | ✓ | 有 |
| `oceanhub-pilot-opportunities` | geojson | OceanHub project sample data (public seed, isSample=true) | OceanHub project (liuh886/OceanHub) | 21.5 | ✓ | 有 |
| `me-market-225` | geojson | CC BY 4.0 (World Bank Open Data) + Natural Earth Public Domain | World Bank (WDI) / Natural Earth | 59.1 | ✓ | 有 |
| `me-market-225-points` | geojson | CC BY 4.0 (World Bank Open Data) + Natural Earth Public Domain | World Bank (WDI) / Natural Earth | 9.4 | ✓ | 有 |
| `me-region-protomaps` | pmtiles | ODbL 1.0 Produced Work (OpenStreetMap data) / BSD-3-Clause (Protomaps) | Protomaps (protomaps.com) / OpenStreetMap contributors | 16159.5 | ✓ | 有 |
| `europe-countries-50m` | geojson | Public Domain | Natural Earth | 279.4 | ✓ | 有 |
| `europe-graticule-2deg` | geojson | CC0 1.0 | Storytelling Map / Map Atlas | 11.3 | ✓ | — |
| `europe-bathymetry` | raster | Public Domain (U.S. Government work) | NOAA National Centers for Environmental Information | 296.6 | ✓ | 有 |
| `europe-shallow-0-5m` | geojson | Public Domain (U.S. Government work) | NOAA National Centers for Environmental Information | 427.1 | ✓ | 有 |
| `europe-heatflow` | raster | CC BY 4.0 | International Heat Flow Commission (IHFC) | 138.4 | ✓ | 有 |
| `europe-geothermal-basins` | geojson | CC0 1.0 | Storytelling Map / Map Atlas | 10.2 | ✓ | 有 |
| `europe-geothermal-sites` | geojson | CC0 1.0 | Storytelling Map / Map Atlas | 4.0 | ✓ | 有 |
| `europe-geothermal-labels` | geojson | CC0 1.0 | Storytelling Map / Map Atlas | 6.0 | ✓ | — |
| `europe-tz-projects` | geojson | CC0 1.0 | Storytelling Map / Map Atlas | 23.6 | ✓ | 有 |
| `europe-tz-labels` | geojson | CC0 1.0 | Storytelling Map / Map Atlas | 5.8 | ✓ | — |
| `cee-basins` | geojson | CC0 1.0 | Storytelling Map / Map Atlas | 9.9 | ✓ | 有 |
| `cee-pipelines` | geojson | CC0 1.0 | Storytelling Map / Map Atlas | 0.7 | ✓ | 有 |
| `cee-points` | geojson | CC0 1.0 | Storytelling Map / Map Atlas | 8.7 | ✓ | 有 |
| `cee-labels` | geojson | CC0 1.0 | Storytelling Map / Map Atlas | 6.5 | ✓ | — |
| `world-countries-50m` | geojson | Public Domain | Natural Earth | 896.3 | ✓ | 有 |
| `world-graticule-30deg` | geojson | CC0 1.0 | Storytelling Map / Map Atlas | 2.8 | ✓ | — |
| `world-bathymetry` | raster | Public Domain (U.S. Government work) | NOAA National Centers for Environmental Information | 160.2 | ✓ | 有 |
| `world-shallow-0-5m` | geojson | Public Domain (U.S. Government work) | NOAA National Centers for Environmental Information | 350.9 | ✓ | 有 |
| `world-tz-projects` | geojson | CC0 1.0 | Storytelling Map / Map Atlas | 63.2 | ✓ | 有 |
| `coastal-china-cities` | geojson | Project public dataset (existing coastal-cities page) | Storytelling Map / coastal-cities | 186.5 | ✓ | 有 |
| `coastal-china-points` | geojson | Project public dataset (existing coastal-cities page) | Storytelling Map / coastal-cities | 43.5 | ✓ | — |
| `coastal-china-flows` | geojson | Project public dataset (existing coastal-cities page) | Storytelling Map / coastal-cities | 13.2 | ✓ | 有 |
| `coastal-china-base-labels` | geojson | Project public dataset (existing coastal-cities page) | Storytelling Map / coastal-cities | 3.2 | ✓ | — |
| `coastal-china-economy-labels` | geojson | Project public dataset (existing coastal-cities page) | Storytelling Map / coastal-cities | 2.9 | ✓ | — |
| `coastal-china-people-labels` | geojson | Project public dataset (existing coastal-cities page) | Storytelling Map / coastal-cities | 3.1 | ✓ | — |
| `coastal-china-culture-labels` | geojson | Project public dataset (existing coastal-cities page) | Storytelling Map / coastal-cities | 3.6 | ✓ | — |
| `china-provinces-50m` | geojson | Public Domain | Natural Earth | 98.7 | ✓ | 有 |
| `china-coast-graticule-2deg` | geojson | CC0 1.0 | Storytelling Map / Map Atlas | 4.7 | ✓ | — |
| `china-coast-bathymetry` | raster | Public Domain (U.S. Government work) | NOAA National Centers for Environmental Information | 93.3 | ✓ | 有 |

### 审计结论与边界

- **无完整性缺口**：35/35 文件存在，`sizeBytes` 与 sha256 全部一致；`scripts/verify-release.mjs` 会再次复核。
- **示意几何标注**：欧洲地热/TZ/CEE、全球 TZ、沿海流线等为展示方法的简化示意几何或示意联系，不是官方许可边界、项目坐标、工程路由或投资依据；各自 `caveats` 与地图 `annotations.notes/disclaimer` 已标注。
- **公开样例边界**：OceanHub 26 项夹具为 `isSample=true` 公开样例，非真实招标；World Bank WDI 指标带 CC BY 4.0 署名。
- **内部资料零进入**：未引入 `D:/2025_New_Business` 内部原件、报价或 NDA 内容；仅使用公开或经确认可公开的仓库既有专题汇编。
- **历史归档说明**：`coastal-cities/index.html`（城市档案版归档）保留旧版外部字体/预连接链接；新 Map Atlas 产物（沿海图集、欧洲图集及所有构建）无外部请求，不复用旧 `shared/` 与外链。
- **免审计项说明**：城市档案 `coastal-cities/atlas/data/dossiers.json` 是页面派生数据（非 `atlas-data` 注册数据集），内容逐字段来自 `coastal-cities` 既有公开专题，原始叙述保留中文。

## 3. 双语政策（v1.0 固定）

| 范围 | 政策 | 验证 |
| --- | --- | --- |
| `map.spec.json` | 强制声明 `i18n: { default, locales: ["zh","en"], labels }`；标题/副标题/来源/注记/声明用 `{zh,en}` | 单元测试 + schema 校验 + QA `bilingual zh/en switch works` |
| 图层包 / 风格 / 工具提示 | 名称、描述、图例、tooltip 标签使用 `{zh,en}`；数据字段用 `_en` 回退中文 | `atlas validate` 字段检查 + QA |
| 地图运行时 | 标题卡 `中 / EN`、`?lang=en`、`window.__atlas.setLocale()`；locale 变化通过 `atlas-locale` 同步宿主页 | QA 每视口断言；图集页 Playwright 联测 |
| 旗舰 Showcase 页 | 页面 UI、图版读图要点、城市档案标签/单位/城市名随中/EN 切换；深链 `?lang=en` | `verify_page_v2` / 线上复验 |
| 历史叙述（城市档案故事、护城河、风险、人物与里程碑故事） | **保留原始中文表述**，不机器改写或编造翻译；EN 模式下显示明确提示「Narrative fields keep the original Chinese wording; labels are translated.」 | 页面 `.dossier-origin` 断言 + 人工检查 |
| 叙事案例（living-atlas / chongzhen） | 原文中文，保持冻结；不属于 Map Atlas 双语强制范围 | 既有测试基线 |
| 文档与证据 | 以中文为主，保留英文术语与命令；SKILL references 英文面向 Agent | 人工审阅 |

**后续边界**：旗舰档案的英文全译、更多语言、地图内指标切换等进入 v1.1 候选，需由真实发布需求驱动，不在 v1.0 临时扩功能。
