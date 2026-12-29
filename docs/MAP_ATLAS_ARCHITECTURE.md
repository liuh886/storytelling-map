# Map Atlas — 地图基础设施架构与契约（v1.0）

> 依据：`D:\Documents\zhihaol\100_Project\Storytelling_Map.PRD.md`（2026-12-20 修订）
> 状态：M0–M6 完成；**v1.0 收敛（2026-12-20）**：功能冻结、入口分层、文档与验证收口
> 原则：配置驱动、本地优先、一源多端、强制双语、案例不改写、新图只写规格

## 1. 定位与三层结构

`storytelling-map` 同时承载叙事案例与地图能力层，v1.0 起明确分三层：

```text
┌─ 能力层 · Map Atlas ─────────────────────────────────────────────┐
│ atlas-data（数据集契约与本地缓存） → atlas-recipes（7 配方）        │
│ atlas-layers（56 可复用图层包） + atlas-styles（9 命名风格+2 舞台） │
│ atlas-engine（spec 校验 / 渲染引擎 / CLI / QA / 历史组件）         │
│ skills/map-atlas（单一 Skill + 8 references + 轻量 Showcase 模板） │
└───────────────────────────────┬──────────────────────────────────┘
        ┌───────────────────────┼────────────────────────┐
        ▼                       ▼                        ▼
  旗舰 Showcase          应用实例（外部）           叙事案例（冻结）
  中国沿海城市图集        OceanHub 欧洲图集          living-atlas / chongzhen
  coastal-cities/atlas/  liuh886.github.io/OceanHub  coastal-cities/index.html（归档）
```

边界：

- `living-atlas/`（Vite + Three.js 3D 叙事舞台）与 `chongzhen/`（Atlas V2 导演/证据）是**叙事特例**，不迁入通用主干，不改写冻结叙事与数据。
- `coastal-cities/atlas/` 是 Map Atlas 旗舰 Showcase；`coastal-cities/index.html` 是旧版完整面板，保留为「城市档案版（归档）」。
- `atlas-pilots/` 是早期两张试点与能力说明页，v1.0 起标注归档。
- OceanHub 是业务应用层：消费组件/公开或脱敏导出包，保留自身 RLS、审核与领域数据；其欧洲图集静态页位于 OceanHub 仓库。

## 2. 已决技术决策

| # | 决策 | 结论 |
| --- | --- | --- |
| D1 | 渲染栈 | MapLibre GL JS **6.22.0** + `pmtiles` 4.5.0（聚类气泡使用原生 MapLibre circle + DOM 标签，已移除 deck.gl）；旧 `shared/` 不进入新栈 |
| D2 | 目录与包管理 | 顶层分层目录 + 单一 npm 包 `atlas-engine/`；根不恢复 `package.json`；构建产物 `atlas-output/`（gitignored） |
| D3 | 静图导出 | Playwright Core + 无头 Chromium/Chrome（`ATLAS_BROWSER_CHANNEL` 可切 chromium）渲染同一 Web 引擎（1920×1080）；web 与 PNG 同源 |
| D4 | Skill 命名 | `map-atlas`（`skills/map-atlas/`），本机 junction 指向仓库 |
| D5 | 风格与复用 | 命名风格 `atlas-styles/registry.json`（9 种可渲染风格）+ `@token` 参数绑定（含 `@river`）；`atlas-layers/registry.json`（56 包）以 `{"use": "<id>"}` 组合；每份构建嵌入 9 种风格（`theme.options` + `layer.styleVariants`），统一由右上角**设置面板**切换 4 种投影 / 底图 / 辅助元素；左侧「图层 / 图例」页签默认只列图层并支持拖动重排 |
| D6 | 双语 | 每份 spec 强制声明 `i18n`（zh/en）；UI 与数据字段 `_en` 约定；`?lang=en`、`window.__atlas.setLocale()`；历史叙述保留中文并加说明 |
| D7 | 内嵌图版 | 静态 Showcase 页以 iframe 嵌入构建产物；引擎与宿主通过 `postMessage` 同步 `atlas-set-locale` / `atlas-locale`、`atlas-set-style` / `atlas-style`、`atlas-set-projection` 与 `atlas-ready` |
| D8 | Showcase 复用 | 编辑式图集页不做重框架：沉淀参考文档 + 最小骨架（`skills/map-atlas/templates/showcase-atlas.html`），旗舰页作为范例 |
| D9 | 离线与合规 | 不依赖商业底图/密钥，不热链外部瓦片；静态产物 0 外部请求；仅公开或确认脱敏数据入库 |

## 3. 目录结构（v1.0）

```text
atlas-data/
  registry.json             54 个数据集（Natural Earth / ETOPO1 / WDI / PMTiles / 专题公开汇编 / GEM GOGET & GGPT / CCUS Policy Hub / OWID / NASA / EEZ / OGIM / 公开矿权区块 / 海上风电 / 船舶密度等）
  scripts/lib/              共享的 GeoJSON/许可/投影/注册表/输入锁（sources.lock.json）
  DATA_AUDIT.md             自动生成的数据集与投影变体审计（--check 校验同步）
  datasets/                 本地数据文件（含 coastal-china、europe、world 等）
  scripts/                  prepare_europe_atlas.py、prepare_coastal_china.py、
                            prepare_global_oil_gas.py、stage_global_oil_gas.py、
                            extract_legacy_coastal_data.mjs、stage_coastal_atlas.py、
                            build_map_atlas_catalog.mjs（生成 map-atlas/catalog-data.js）
atlas-recipes/              7 配方契约：choropleth / bubble-cluster / polygons / lines / symbols / raster / labels
atlas-layers/               56 个可复用图层包（base 7 / geothermal 4 / tz-europe 4 / tz-world 3 / cee 4 / global-energy 16 / legacy 4 / coastal 13 / demo 1；带 catalogGroup/role/animation）
atlas-styles/               9 个可渲染 2D 风格 + 2 个叙事舞台目录条目
atlas-engine/
  schemas/                  map.spec / dataset-registry / layer-registry / style-registry schema
  specs/
    pilots/                 9 个规格：沿海 3 + 欧洲 3 + 全球油气 1 + 早期归档 2
    examples/               countries-population（含 infoCard 示例）、world-tz-overlay
    invalid/                5 个失败样例
  src/engine/
    themes.mjs / build.mjs / serve.mjs / export.mjs / qa.mjs
    recipes/                7 个配方实现
    browser/                main.js / state.js / map-layers.js / deferred.js /
                            chrome/ overlays/ cards/ + projections.json（4 投影）
    component/              OceanHub vendored 交互组件（M4）
  card-layouts/             infoCard 声明式布局与 coastal-city 预设
  release-specs.json        发布/QA 范围单一来源（8 图）
  tests/                    node:test 单元测试（含 chunks/state/info-card/serve/validate）
skills/map-atlas/           SKILL.md + references/（8 篇）+ templates/（Showcase 骨架）+ scripts/atlas.mjs
coastal-cities/
  atlas/                    旗舰 Showcase：index.html、plates/（3 图版）、data/dossiers.json、exports/、thumbs/、assets/
  index.html                城市档案版（归档）
map-atlas/                  Map Atlas 作品与资产目录：作品 / 图层 / 风格 / 配方与数据（catalog-data.js + 预览图）
global-oil-gas/             全球油气与能源转型图（20 图层：地形/国界/经纬网 + 船舶密度/盆地/EEZ/多国矿权区块 v3/夜间灯光/碳强度/GEM 油气/TZ 浅水/陆上油气/EMODnet/地热/CCUS/海上风电/碳流向/NOAA 近实时风场与洋流）
atlas-pilots/               早期试点与能力说明（归档）
scripts/verify-release.mjs  一键回归（26 步：76 引擎单测 + 13 Python 单测 + 10 规格 QA + 展示页新鲜度 + 联测 + 目录页 + Windy/搜索 + 崇祯 v2/player + 静态审计）
scripts/check-atlas-catalog.mjs  目录页 22 项浏览器检查
scripts/check-global-oil-gas.mjs 全球油气图 50 项检查（逐层开关 / tooltip / 风格 / 投影 / 移动端）
scripts/check-atlas-loading.mjs   延迟矢量 / 栅格加载、失败重试与关闭检查
scripts/check-staged-showcase.mjs 已提交展示页与当前引擎构建的逐文件一致性
scripts/package-atlas.mjs        确定性紧凑发布包（可选 --out 摘要文件）
scripts/verify-live.mjs          发布包哈希 / 浏览器复验 / 紧凑裁剪与地图点击检查
docs/evidence/map-atlas-m{2..6}/ + map-atlas-v1/（收敛清单、数据审计、v1.0 证据）
living-atlas/ chongzhen/    叙事案例（冻结；不改写）
```

## 4. 核心契约

### 4.1 `map.spec.json` v0.1

- 必填：`specVersion`、`id`、`i18n`（含 zh/en）、`title`、`view`、`layers`、`annotations.source`、`outputs`。
- 可选：`subtitle`、`description`、`tags`、`style`（命名风格 id 或 `{preset, overrides}`；覆盖旧 `theme`）、`styleSwitcher`（兼容字段；设置面板始终提供底图风格）、`infoCard`（声明式档案卡：`dataset / matchField / layers? / layout`，布局结构见 `atlas-engine/card-layouts/`）与兼容旧预设的 `cityCard`（`preset: "coastal-city"`）、`basemap`（none / pmtiles / local-style；禁止远程 style URL）、`legend`、`qa`。
- `layers[]` 可声明 `role`（basemap / context / graticule / theme / annotation）控制面板分组与行为；默认隐藏图层支持懒加载（raster 与矢量），发布包为数据填充 tooltip/匹配字段与渲染属性。
- `layers[]`：可直接声明 `recipe + data.dataset + params`，也可 `{ "use": "<package-id>" }` 引用图层包并用 `id / params / data / legend / tooltip / title / toggleable / visible` 覆盖；按声明顺序叠放。
- `view.fit: "bounds"` 可在加载后按 bounds 取景；`outputs.web / png / office` 至少启用一项。

### 4.2 数据集登记契约（`atlas-data/registry.json`）

每条记录：`id`、`title`、`description`、`format`（geojson / pmtiles / raster）、`path`、`crs`、`geometryTypes`、`fields`、`source`（title/publisher/url/accessedAt）、`license`（name/url/attribution/redistributable）、`version`、`checksum`（sha256）、`sizeBytes`、`caveats`、`tags`；栅格需 `bounds`。

校验器检查：登记结构、文件存在、大小与 sha256、GeoJSON 结构/几何类型兼容、raster bounds、spec 引用字段在真实属性中存在、card 布局字段（含嵌套列/body/数字类型）与默认投影/底图兼容；构建器要求 raster 的 `projectionVariants` 覆盖 manifest 全部 `rasterVariant` 投影。当前自动审计见 `atlas-data/DATA_AUDIT.md`（历史 v1.0 审计见 `docs/evidence/map-atlas-v1/DATA_AUDIT.md`）。

### 4.3 配方 / 图层包 / 风格 / 双语

- **配方（7）**：`choropleth`、`bubble-cluster`、`polygons`、`lines`、`symbols`、`raster`、`labels`。
- **图层包（56）**：基础底图 7（含 `world-rivers`）、地热 4、TZ 欧洲 4、TZ 全球 3、CEE 4、全球能源 16（含夜间灯光、碳强度、碳流向、EEZ、盆地、矿权区块 v3、海上风电、船舶密度、NOAA 风场/洋流等）、早期试点核心 4、沿海展示 13、示例 1；全部支持 `{ "use": "…" }`。
- **风格（9+2）**：可渲染 `silk`、`neutral`、`ocean-dark`、`ocean-light`、`atlas-warm`、`atlas-coast`、`blueprint`、`terrain`、`mono`；舞台目录 `silk-stage`、`silk-slip` 仅供命名一致性，不可选入 2D spec。支持 `extends`、`{preset, overrides}` 与 `@token`（`@land`、`@boundary`、`@muted`、`@surface` 等；未知 token 报 `STYLE_TOKEN_UNKNOWN`）。
- **运行时风格与地图设置面板（2026-12-22）**：所有构建始终嵌入 9 种可渲染风格到 `theme.options`（默认风格在前），并为含 `@token` 参数的图层预计算 `styleVariants[styleId]`。浏览器为每张地图生成右上角工具栏（设置齿轮、指北针、缩放 ±、全屏、重置视图、实时比例尺）与**设置面板**：4 种投影（墨卡托 / 三维地球 / 等距圆柱 / 等积圆柱，后两者由 manifest + MapLibre `addProjection` + worker 投影处理器注册）、9 种底图风格卡片与底图图层开关、经纬网（复用规格 `graticule` 图层或生成自适应 `atlas-graticule-dynamic`）、指北针显隐与回正北、比例尺、坐标读数、恢复默认设置；`?style= / ?projection= / ?graticule=0 / ?compass=0 / ?scale=0 / ?coords=1` 深链，`window.__atlas.getStyle()/setStyle()`、`getProjection()/setProjection()`、`getGraticule()/setGraticule()`、`getSettings()` 等 API。**栅格约定**：所有 raster WebP 由数据脚本按投影行距预校正并使用像素边缘 `bounds`（Mercator 基图 + equirectangular/equal-area 变体），否则 MapLibre `image` source 会沿投影线性拉伸导致与矢量海岸线错位。
- **双语**：规格 UI 文本与图层包文本用 `{zh,en}`；数据字段 `_en` 回退；QA 必须验证 `bilingual zh/en switch works`；页面层城市档案的原始叙述保留中文并明确提示。

## 5. CLI

```text
atlas validate <spec.json> [--json] [--data-root ... --layers-root ... --styles-root ...]
atlas build    <spec.json> [--out <dir>]
atlas export   <spec.json> [--out <dir>] [--width N] [--height N] [--filename name.png]
atlas qa       <spec.json> [--out <dir>]
atlas init     <dir> [--template <name>] [--force]
atlas add-data <file> --id <id> --title <title> --publisher <name> --source-url <url> \
               --license <name> --license-url <url> --attribution <text> \
               [--format geojson|pmtiles|raster] [--bounds w,s,e,n] ...
atlas list-templates | list-datasets | list-recipes | list-layers | list-styles [--json]
```

CLI 路径：`node atlas-engine/bin/atlas.mjs` 或 `node skills/map-atlas/scripts/atlas.mjs`。  
金标准回归：`node scripts/verify-release.mjs`。

## 6. 里程碑摘要

| 里程碑 | 内容 | 证据 |
| --- | --- | --- |
| M0–M3 | 基线、骨架、两试点、Skill 封装 | `docs/evidence/map-atlas-m{2,3}/`、`tasks/map-atlas/` |
| M4 | OceanHub 周报 PNG/PPTX + 交互组件接管；225 离线手册插图 | `docs/evidence/map-atlas-m4/` |
| M5 | 7 配方可叠加图层、双语强制、25→38 图层包、全球 TZ、6 命名风格 + token、OceanHub 欧洲图集 | `docs/evidence/map-atlas-m5/` |
| M6 | 中国沿海城市图集（3 图版 + 6 风格运行时切换 + 54 城完整档案） | `docs/evidence/map-atlas-m6-coastal-atlas/` |
| **v1.0 收敛** | 入口分层（叙事/旗舰/平台）、文档与 Skill 收口、数据审计、双语政策、一键回归 | `docs/evidence/map-atlas-v1/` |
| 2026-12-21 追加 | Map Atlas 作品与资产目录页；全球油气与能源转型图（5 个可开关图层、4 个全球能源图层包 + 4 个最终图层）；tooltip 顶层优先修复 | `docs/evidence/map-atlas-global-oil-gas/`、`docs/evidence/map-atlas-v1/CATALOG_PAGE.md` |
| 2026-12-23 全球能源第三轮 | 修正 night lights 纬度翻转；碳流向/风场/洋流流线加入粒子动画与 NOAA 近实时快照图层 | `atlas-data/datasets/global-layers/`、`atlas-data/scripts/refresh_ocean_weather.py` |
| 2026-12-22 工程升级 | 浏览器引擎模块化与状态 store；延迟矢量/栅格加载、内容哈希与几何共享紧凑发布包；声明式 infoCard；投影 manifest 校验；输入锁、数据审计、CI 矩阵与展示页新鲜度门禁 | `atlas-engine/README.md`、`atlas-data/PREPARATION.md`、`.github/workflows/atlas.yml` |

## 7. 兼容、冻结与演进

- **v1.0 冻结**：7 配方、spec 字段、v1.0 的 38 图层包、6+2 风格、CLI 子命令；只修 bug、清文档、补证据，不横向加功能。2026-12-21 至 2026-12-29 因全球油气、河流、公开矿权区块 v3 与海洋气象图层演进至 54 数据集、56 图层包、9+2 风格与 4 投影（已移除未使用的海上平台与油气船舶密度 2 层）。
- v1.1 候选需来自真实业务地图的重复缺口，而非展示性想法；新增配方/图层包必须同步 schema、测试、references 与 QA。
- 不改写 `living-atlas/`、`chongzhen/` 的冻结叙事与数据；旧 `shared/` 与外部字体链接仅存在于归档旧页，不复制进新栈。
- OceanHub 接入：仅通过 vendored 组件或静态导出包，不改其 `types.ts` / `repository.ts` / RLS / Edge Functions。
- 225 接入：只接收带来源与口径的 PNG / 来源说明，不直接写其知识库正文。
