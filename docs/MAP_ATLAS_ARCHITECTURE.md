# Map Atlas — 地图基础设施架构与契约（v0.1）

> 依据：`D:\Documents\zhihaol\100_Project\Storytelling_Map.PRD.md`（2026-12-18）
> 状态：M0 基线 ✅；M1 骨架 ✅；M2 试点两图 + 引擎/导出/QA ✅；M3 Skill 封装与空白目录复现 ✅；M4 接入 ✅（OceanHub 周报静图 + 交互地图组件接管；225 离线手册插图）
> 原则：配置驱动、本地优先、一源多端、案例不改写

## 1. 定位与边界

Map Atlas 是 `storytelling-map` 仓库内的**横向地图能力层**：

```text
atlas-data（数据集契约与本地缓存）
      │
atlas-recipes（参数化渲染配方）
      │
atlas-engine（map.spec 校验 / 渲染引擎 / 导出 / QA / CLI）
      │
skills/map-atlas（单 Skill + references，供 Agent 调用）
      │
      ├─► OceanHub（业务应用层，仅消费公开或脱敏导出包）
      └─► 225_Strategy（知识沉淀层，生成报告 / 离线手册插图）
```

现有三张地图是**案例/特例，不是基础设施本体**：

- `living-atlas/`：Vite + Three.js 电影级 3D 叙事特例；不改写冻结叙事、不迁入通用主干。
- `chongzhen/`：Atlas V2 声明式导演 / 证据编译案例；只抽取契约思路。
- `coastal-cities/`：MapLibre 2D 专题案例；`shared/` 的旧压缩 bundle 不进入新栈。

## 2. 已决技术决策（PM 记录，供 PRD 修订确认）

| # | 待定项 | 决定 | 依据 |
| --- | --- | --- | --- |
| D1 | MapLibre 锁 5.24.2 还是 6.22 | **MapLibre GL JS 6.22.0 + deck.gl 9.4.2** | `@deck.gl/maplibre@9.4.2` 的 peerDependencies 明确支持 `maplibre-gl ^6.0.0`；OceanHub 现用 `maplibre-gl ^6.20.0`，新栈与之同代；旧 `shared/` 5.24.1 作为冻结沿海地图案例不迁移 |
| D2 | `atlas` 包管理 / 目录命名 | **顶层分层目录 + 单一 npm 包**：`atlas-data/`、`atlas-recipes/`、`atlas-engine/`、`skills/map-atlas/`；构建产物统一写入 `atlas-output/`（gitignored） | 满足分层可审计，又避免多包 workspace 与根 `package.json` 再次干扰 `chongzhen/` 的 CJS 测试；CLI 可直接 `node atlas-engine/bin/atlas.mjs` 或通过 npm bin 调用 |
| D3 | 2D 静图导出 | **Playwright + 本机 Chrome 无头渲染同一 Web 引擎**（1920×1080 可配），暂不引入 maplibre-gl-native | 保证交互网页与静图共享同一 WebGL / deck.gl 渲染结果、图例与数字；避免原生链路的 deck.gl 不可用与跨平台构建成本；真实性能基线保留到 M2 实测 |
| D4 | Skill 最终命名 | 暂用 **`map-atlas`**（`skills/map-atlas/`），M3 封版前可再确认 | PRD 暂名；与本地技能命名风格一致；封装前不宣称已安装到本机技能库 |

### 数据与离线口径（沿用 PRD）

- 底图使用**本地缓存的 Protomaps PMTiles**，构建产物不请求外部瓦片；静态站可离线打开。
- 数据集必须登记 `source / license / version / crs / geometryTypes / fields / attribution`；缺项校验失败。
- 公开数据才可进入仓库与静态产物；业务盘原件、NDA、报价、内部未公开材料永不入库。
- 统一校验命令不改变原有案例：仓库内 `living-atlas` 与 `chongzhen` 继续使用各自命令与基线。

## 3. 目录结构（M1 已建立）

```text
atlas-data/
  README.md                 数据集契约、来源 / 许可 / 口径与缓存说明
  registry.json             数据集登记表（v0.1，当前 6 个数据集）
  datasets/                 Natural Earth 110m/50m、OceanHub 公开样例、World Bank WDI、PMTiles 区域裁片
atlas-recipes/
  README.md                 配方清单（available / planned）
  choropleth.json           分级着色配方契约（paramsSchema）
  bubble-cluster.json       点聚类 / 气泡配方契约
atlas-engine/
  package.json              CLI 包（@storytelling-map/atlas-engine@0.1.0，依赖版本锁定）
  bin/atlas.mjs             CLI 入口
  schemas/
    map.spec.schema.json    map.spec v0.1 JSON Schema (2020-12)
    dataset-registry.schema.json
  specs/
    examples/countries-population.spec.json   通过样例
    pilots/oceanhub-opportunity-pilot.spec.json  试点 A
    pilots/me-market-225-pilot.spec.json         试点 B
    invalid/*.spec.json                       失败样例（5 类）
  src/
    spec/validator.mjs      结构化 + 语义校验器
    data/registry.mjs       数据集登记表加载与校验
    recipes.mjs             配方加载与契约检查
    cli.mjs                 CLI 实现
    engine/
      themes.mjs            主题 tokens 与顺序色板
      recipes/choropleth.mjs / bubble-cluster.mjs
      build.mjs / serve.mjs / export.mjs / qa.mjs
      browser/main.js + style.css
      component/atlas-map-component.{js,d.ts}  交互地图组件（MapLibre 生命周期/basemap/主题/降级/声明式 layers）
  src/toolkit.mjs            init / add-data / 模板逻辑
  tests/validate.test.mjs + engine.test.mjs + toolkit.test.mjs   17 项 node:test 测试
skills/map-atlas/           SKILL.md + references/ + scripts/atlas.mjs 启动器
```

根 `.gitignore` 增加 `atlas-engine/node_modules/`、`atlas-output/`、`atlas-data/.cache/`，不改变现有实时地图的忽略规则。

## 4. 核心契约

### 4.1 `map.spec.json` v0.1

声明式描述一份地图，新图默认只写 spec：

```json
{
  "specVersion": "0.1",
  "id": "countries-population-demo",
  "title": "世界人口估算示意",
  "view": { "center": [10, 25], "zoom": 1.6 },
  "basemap": { "mode": "none" },
  "layers": [
    {
      "id": "population",
      "recipe": "choropleth",
      "data": { "dataset": "ne-110m-countries" },
      "params": {
        "valueField": "POP_EST",
        "scale": { "type": "quantile", "classes": 5, "scheme": "mineral-green" }
      },
      "tooltip": ["ADMIN", "POP_EST"]
    }
  ],
  "annotations": { "source": "Natural Earth 1:110m（Public Domain）" },
  "outputs": {
    "web": { "enabled": true },
    "png": { "enabled": true, "width": 1920, "height": 1080 }
  }
}
```

字段域：

- `specVersion`、`id`、`title`、`subtitle`、`description`、`tags`
- `theme`（`silk` / `ocean-dark` / `ocean-light` / `neutral` 或 preset + overrides）
- `view`（center / zoom / minZoom / maxZoom / projection / bounds / pitch / bearing）
- `basemap`（`none` / `pmtiles` + 本地 dataset / `local-style` + 本地路径；**禁止远程 style URL**）
- `layers[]`（id、recipe、data.dataset、params、tooltip、legend、visible、layout）
- `annotations`（**必填 source**，asOf / notes / disclaimer）
- `outputs`（web / png / office 至少一项启用；png/office 需 width、height）
- `qa`（截图视口、禁止外链请求、字段校验）

### 4.2 数据集登记契约（`atlas-data/registry.json`）

每条记录登记：`id`、`title`、`format`（geojson/topojson/pmtiles/csv）、`path`、`crs`、`geometryTypes`、`fields`、`source`（title/publisher/url/accessedAt）、`license`（name/url/attribution/redistributable）、`version`、`checksum`（sha256）、`sizeBytes`、`caveats`、`tags`。

校验器会检查登记结构、文件存在、大小与 sha256、GeoJSON 结构、几何类型与配方的兼容性、以及 spec 引用字段在数据属性中真实存在。

### 4.3 配方（`atlas-recipes/`）

- 已可用：`choropleth`、`bubble-cluster`。
- 规划中：`flow-arc`、`route-story`、`raster-contour`。
- 每个配方文件含 `id / version / status / geometryTypes / paramsSchema`（JSON Schema），引擎与校验器共享同一份参数契约。

## 5. CLI 与里程碑映射

```text
atlas validate <spec.json> [--json]                # M1 已实现
atlas list-datasets / list-recipes                 # M1 已实现
atlas build / export / qa <spec.json> [--out ...]  # M2 已实现
atlas init / add-data / list-templates             # M3 已实现（Skill 封装见 skills/map-atlas/）
```

M1 验收证据见 `tasks/map-atlas/README.md` 与 `tasks/map-atlas/00-baseline.md`。

## 6. M2 实现与产物（已交付）

- **引擎**：`atlas-engine/src/engine/browser/main.js` 以 MapLibre GL JS 6.22.0 渲染底图与 `choropleth`，以 `@deck.gl/maplibre` 9.4.2 的 `MapLibreOverlay` + `ScatterplotLayer` 叠加 `bubble-cluster` 气泡与聚类（按当前缩放做屏幕像素聚类，DOM 渲染计数标签）；`pmtiles` 4.5.0 协议读取本地 PMTiles 文件，静态产物不请求公网。
- **构建**：`atlas build <spec>` 在 Node 中校验 spec、计算分级 / 气泡计划（web 与 PNG 共用同一份 breaks、图例与统计），用 esbuild 打包引擎（含 MapLibre worker 本地副本），输出 `atlas-output/<spec-id>/web/`（`index.html`、`assets/engine.js|css`、`assets/maplibre-gl-worker.mjs`、`data/map.json`、可选 `data/basemap.pmtiles`）。
- **导出**：`atlas export <spec>` 用 Playwright + 本机 Chrome 无头加载同一构建，输出 PNG（1920×1080 由 spec 指定）到 `atlas-output/<spec-id>/exports/`。
- **QA**：`atlas qa <spec>` 在配置视口加载构建，输出截图与 JSON 报告；断言 HTTP 200、地图 ready、标题、来源、图例数量、无页面/控制台错误、无外部请求、无横向溢出。
- **试点 A（OceanHub 风格）**：`atlas-engine/specs/pilots/oceanhub-opportunity-pilot.spec.json`；数据集 `oceanhub-pilot-countries`（29 国）、`oceanhub-pilot-opportunities`（25 个有坐标点）；主题 `ocean-dark`；国家按 `openOpportunityCount` 阈值分级着色，机会点按 `valueUsdEst` 气泡 + 聚类（zoom≤4）；图例 + 来源栏 + 「公开样例数据 · 非真实招标」标记。
- **试点 B（225 风格）**：`atlas-engine/specs/pilots/me-market-225-pilot.spec.json`；数据集 `me-market-225`（11 国）、`me-market-225-points`（11 个标注锚点）、`me-region-protomaps`（离线 PMTiles 16.5 MB，z0–8，bbox 24,11–65,40）；主题 `neutral`；`illustrative_resource_market_score` 分级着色 + `gdp_per_capita_usd_2023` 气泡聚类；标注 World Bank WDI / Natural Earth / Protomaps 来源与「示意 · 非官方指数 / 非投资建议」。
- **验证证据**：`docs/evidence/map-atlas-m2/`（导出 PNG、1440×900 / 390×844 截图、QA 报告）；独立 QA Agent 复核确认 web 与 PNG 像素一致（diffPixels=0）、0 外部请求（Pilot B 3 次本地 PMTiles Range 206）、6/6 数据集 sha256 匹配；`atlas-engine/tests/` 共 13 项通过；两图 QA 各 27/27 项通过（含信息面板不裁切断言）；现有 `living-atlas` 74 项 QA + 38 项交互、`chongzhen` 53 项测试与证据编译保持通过。
- **产物运行**：`atlas-output/` 已 gitignore；用 `python -m http.server 8000 --directory atlas-output/<spec-id>/web` 本地静态托管即可离线查看（PMTiles 走本地 Range 请求）。

## 6.1 M3 / M4 交付摘要（2026-12-18）

- **M3**：`atlas init/add-data/list-templates` 与 Skill 封装完成；`skills/map-atlas/SKILL.md` 与 6 篇 references 固化数据、命令、引擎路由、配方、输出 QA 与错误码；空白目录按 SKILL.md 复现试点 B 全流程 exit 0（`docs/evidence/map-atlas-m3/`）；unit tests 17/17。
- **M4 接入（完成）**：
  - OceanHub 周报静图：`scripts/opportunity-atlas-report.mjs` + `scripts/lib/opportunity-atlas-adapter.mjs` 将 OceanHub 公开数据集转换为 Map Atlas spec，由 Map Atlas 引擎导出 1920×1080 PNG，并经 `html2pptx` 生成单页 PPTX；样例与 QA 在 `docs/prd/assets/`。
  - OceanHub 交互地图接管：`atlas-engine/src/engine/component/atlas-map-component.{js,d.ts}` 通过 `scripts/sync-oceanhub-component.mjs` vendored 到 OceanHub；组件接管地图创建/平面约束/控件/worker/basemap 主题切换与降级/声明式 sources、SDF 图标与 layers 安装/事件转发与统一门面。OceanHub `client.ts` 不再直接 import MapLibre 运行时；`layers.ts` 与 `mapStyle.ts` 保留为声明式层/样式配置；领域数据、筛选、深链、抽屉、Supabase/RLS 与业务图层仍在 OceanHub。`npm run ci` 与 `npm run test:opportunity-map` 通过。
  - 225_Strategy：`_区域市场/中东.md` 卡塔尔市场基本情况插入 `_资料/地图/me-market-225.png` 示意插图（来源、示意口径与来源说明）；`_资料/build.py` 增加本地图片路径重写，重建离线手册并通过 `check.py`；说明见 `_资料/地图/README.md` 与 `使用与维护.txt`。
  - 证据与接入说明：`docs/evidence/map-atlas-m4/README.md`、OceanHub `docs/prd/opportunity-atlas-report.md`、`tasks/opportunity-map-atlas-integration.md`。

## 7. 兼容与迁移说明

- 不改写 `living-atlas/`、`chongzhen/`、`coastal-cities/` 的冻结叙事、数据与现有测试；新增目录与根 README 的入口说明即可。
- 根 `package.json` 仍不恢复，避免 `"type": "module"` 影响 `chongzhen/` CJS 测试；`atlas-engine/` 为独立 ESM 包。
- 后续若接入 OceanHub：仅以组件或导出包方式替换 `layers.ts` / `mapStyle.ts` / `client.ts` 的地图生命周期组装；不改 `types.ts` / `repository.ts` / RLS / Edge Functions。
- 225 接入：优先导出带来源与口径的 PNG / 来源说明，再由其离线手册构建链引用；不直接写其知识库正文。
