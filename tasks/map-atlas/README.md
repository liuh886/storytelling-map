# Map Atlas — PM 执行看板

> 依据 PRD：`D:\Documents\zhihaol\100_Project\Storytelling_Map.PRD.md`
> 工作分支：`main`（v1.0 收敛基线 `73d6efd`；最新收敛基线 `42f03ee`）
> 更新：2026-12-29

## 角色分工（工作流）

| 角色 | 职责 | 交付证据 |
| --- | --- | --- |
| PM（本 agent） | 拆解里程碑、定契约与决策、验收检查点、维护看板与文档 | 看板状态、决策记录、验收报告 |
| Data Agent | `atlas-data/` 数据集登记、缓存、许可与校验 | registry、数据文件、sha256、字段说明 |
| Platform / CLI Agent | `atlas-engine/` 的 spec 校验、CLI、构建与导出 | 命令输出、测试、产物路径 |
| Recipe / Renderer Agent | 引擎渲染、配方实现、两图复用 | 试点截图、交互产物、PNG |
| QA Agent | 截图矩阵、外链/字段/链接 QA、回归 | QA 报告与失败样例 |
| Skill Agent | `skills/map-atlas/` 封装、references、空白目录复现 | SKILL.md、复现记录 |
| Integration Agent | OceanHub / 225 接入与各自 docs/tasks 记录 | 契约测试、接入说明 |

## 里程碑与当前状态

| 里程碑 | 状态 | 交付与证据 |
| --- | --- | --- |
| **M0 基线** | ✅ 完成 | [`00-baseline.md`](00-baseline.md)：`main@d4e42f2`；living QA 74/74、交互 38/38、chongzhen 53/53、证据编译通过、资产校验通过 |
| **M1 骨架** | ✅ 完成（本轮） | `atlas-data/registry.json`（Natural Earth 110m 已缓存）；`atlas-engine/schemas/map.spec.schema.json` + `dataset-registry.schema.json`；`atlas-engine/specs/examples/countries-population.spec.json` + 5 个失败样例；`node atlas-engine/bin/atlas.mjs validate ...` 可跑；`node --test atlas-engine/tests/*.test.mjs` 8/8；架构文档 `docs/MAP_ATLAS_ARCHITECTURE.md` |
| **M2 试点两图** | ✅ 完成（独立 QA 复核通过，修复后复验） | 两图产物与证据：`docs/evidence/map-atlas-m2/`；引擎/配方/CLI：`atlas-engine/`；数据集：`atlas-data/`；13 项单测通过；详见下文 M2 交付记录 |
| **M3 Skill 封装** | ✅ 完成 | `skills/map-atlas/SKILL.md` + 6 篇 references + 启动器；`atlas init/add-data/list-templates` 补齐；17 项单测；空白目录复现见 `docs/evidence/map-atlas-m3/` |
| **M4 接入** | ✅ 完成 | OceanHub 周报 PNG/PPTX + 交互地图由 Map Atlas `createAtlasMap` 组件接管（`npm run ci`、`test:opportunity-map` 通过）；225 离线手册插图与来源说明接入（`check.py` 通过）；详见 `docs/evidence/map-atlas-m4/README.md` |
| **M5 图层与欧洲图集** | ✅ 完成 | 新增 5 配方（polygons / lines / symbols / raster / labels，共 7）、强制 i18n、可复用图层包、全球 TZ 图层、6 命名风格 + `@token`、OceanHub 欧洲图集三张地图；证据 `docs/evidence/map-atlas-m5/README.md` |
| **M6 沿海图集与风格切换** | ✅ 完成 | 中国沿海城市图集旗舰 Showcase：13 个沿海图层包、10 个数据集、3 图版、6 风格运行时切换（`styleSwitcher` / `styleVariants` / iframe 桥）、54 城完整档案（111 人物 / 125 里程碑）；证据 `docs/evidence/map-atlas-m6-coastal-atlas/README.md` |
| **v1.0 收敛** | ✅ 完成 | 入口三段式（叙事 / 旗舰 / 平台）、早期试点与档案版归档标注、文档/PRD/看板对齐、数据与双语审计、Showcase 模板骨架、`scripts/verify-release.mjs` 一键回归与 tag `map-atlas-v1.0`；证据 `docs/evidence/map-atlas-v1/` |

## M0 / M1 任务记录

| ID | 任务 | 负责 | 状态 | 证据 |
| --- | --- | --- | --- | --- |
| M0-01 | 记录基线 commit 与四组测试输出 | PM / QA | ✅ | `tasks/map-atlas/00-baseline.md` |
| M1-01 | 建立分层目录与根忽略规则 | Platform | ✅ | `atlas-data/`、`atlas-recipes/`、`atlas-engine/`、`skills/map-atlas/`、根 `.gitignore` |
| M1-02 | 数据契约 + registry schema + 首个公开数据集缓存 | Data | ✅ | `atlas-engine/schemas/dataset-registry.schema.json`、`atlas-data/registry.json`、`atlas-data/datasets/natural-earth-110m/countries.geojson` |
| M1-03 | `map.spec` v0.1 schema + 校验器（结构 + 语义） | Platform | ✅ | `atlas-engine/schemas/map.spec.schema.json`、`atlas-engine/src/spec/validator.mjs` |
| M1-04 | 示例 spec + 通过/失败样例 | Platform | ✅ | `atlas-engine/specs/examples/`、`atlas-engine/specs/invalid/` |
| M1-05 | 稳定 CLI 入口：`validate`、`list-datasets`、`list-recipes` + 单测 | Platform | ✅ | `atlas-engine/bin/atlas.mjs`、`atlas-engine/tests/validate.test.mjs`（8/8） |
| M1-06 | 架构、契约、配方清单、迁移说明归档 | PM | ✅ | `docs/MAP_ATLAS_ARCHITECTURE.md`、`atlas-recipes/README.md`、`atlas-data/README.md` |

## M2 任务包（已交付）

| ID | 任务 | 负责角色 | 依赖 | 交付 / 验收证据 |
| --- | --- | --- | --- | --- |
| M2-01 | 补齐公开数据缓存：≥3 个公开来源（Natural Earth 已有 + GEBCO/ETOPO 或 World Bank Boundaries 等）+ 1 个区域 Protomaps PMTiles 底图；登记 source/license/version/attribution/checksum | Data Agent | M1-02 | registry 新增条目、本地文件、sha256、无外链构建前置条件 |
| M2-02 | 实现浏览器引擎：MapLibre GL JS 6.22.0 + `@deck.gl/maplibre` 9.4.2（注：M5/v1.0 后已移除 deck.gl，改用原生 MapLibre circle + DOM 标签）；读取 spec/registry；本地 PMTiles 协议；主题 tokens | Platform / Renderer | M1-03、M2-01 | 引擎源码、构建命令、离线加载日志（0 外部瓦片请求） |
| M2-03 | 实现配方 `choropleth` + `bubble-cluster`，web 与 PNG 共用同一类 breaks / 图例 / 数字 | Renderer | M2-02 | 配方运行输出、图例与数据一致性测试 |
| M2-04 | 试点 A：OceanHub 风格国家机会图（公开种子；分级填充 + 点聚类 + 图例 + 来源栏） | Renderer + Data | M2-01、M2-03 | spec、data、静态页面、截图、无外部请求日志、QA 报告 |
| M2-05 | 试点 B：225 风格区域/国家市场图（中东–卡塔尔资源/机会示意，标注来源与“示意”） | Renderer + Data | M2-01、M2-03 | spec、data、静态页面、截图、来源/示意标注、QA 报告 |
| M2-06 | `atlas build` + `atlas export`：生成静态站与 1920×1080 PNG（Playwright + 本机 Chrome） | Platform / Export | M2-02、M2-03 | CLI 输出、产物路径、PNG 尺寸断言 |
| M2-07 | QA 自动化：截图矩阵、外链请求断言、字段/图例/链接检查；与 living/chongzhen 回归 | QA Agent | M2-06 | QA 报告、失败样例、回归结果 |

**M2 出口门槛**：两图共用同一 engine / datasets 契约 / recipes；无外部瓦片请求；PNG 1920×1080 与 web 同源；`npm test --prefix atlas-engine` 与新增 QA 全绿；`living-atlas` QA 74 项与交互 38 项、`chongzhen` 53 项仍通过。

## M2 交付记录（2026-12-18）

| ID | 交付 | 证据 |
| --- | --- | --- |
| M2-01 | 公开数据源登记与缓存：Natural Earth 110m / 50m、World Bank WDI（CC BY 4.0，快照 2026-12-16）、OceanHub 公开样例种子、Protomaps PMTiles 区域裁片（16.5 MB）；全部含 source / license / version / checksum | `atlas-data/registry.json`、`atlas-data/README.md`、`atlas-data/datasets/**` |
| M2-02 | 浏览器引擎：MapLibre GL JS 6.22.0 + `@deck.gl/maplibre` 9.4.2 overlay + `pmtiles` 4.5.0；本地 worker 随构建复制；主题 tokens；离线静态产物 | `atlas-engine/src/engine/**`、`atlas-engine/package.json` |
| M2-03 | 配方实现：`choropleth`（分位/等距/阈值、缺失值、图例）与 `bubble-cluster`（气泡比例、屏幕像素聚类、DOM 计数标签）；web 与 PNG 共用同一 breaks/图例/数据 | `atlas-engine/src/engine/recipes/*.mjs`、`atlas-engine/tests/engine.test.mjs` |
| M2-04 | 试点 A：OceanHub 风格国家机会图（29 国分级填充 + 25 个坐标点/23 个金额气泡 + 聚类 + 图例 + 来源栏 + 样例免责声明） | `atlas-engine/specs/pilots/oceanhub-opportunity-pilot.spec.json`；`docs/evidence/map-atlas-m2/oceanhub-opportunity-pilot.png` 及截图/QA 报告 |
| M2-05 | 试点 B：225 风格中东区域市场图（11 国示意分填充 + 标注点气泡 + 离线 PMTiles 底图 + 来源/示意标注） | `atlas-engine/specs/pilots/me-market-225-pilot.spec.json`；`docs/evidence/map-atlas-m2/me-market-225-pilot.png` 及截图/QA 报告 |
| M2-06 | CLI `atlas build` / `atlas export` / `atlas qa`：静态 web 目录 + 1920×1080 PNG + 本地静态服务（Range 支持） | `atlas-engine/src/engine/{build,export,qa,serve}.mjs`、`atlas-engine/bin/atlas.mjs` |
| M2-07 | QA：截图矩阵（1440×900 / 390×844）、外链请求断言（0 外部请求）、标题/来源/图例/溢出断言；两试点 QA PASS 27/27（含信息面板不裁切断言）；独立 QA Agent 复核：条件通过 → 移动端裁切与文档项已修复 | `atlas-output/<id>/qa/*-qa-report.json`、`docs/evidence/map-atlas-m2/*-qa-report.json`；独立 QA 复核记录见最终交付说明 |

## M3 任务包（已交付）

| ID | 任务 | 负责角色 | 交付 / 验收证据 |
| --- | --- | --- | --- |
## M3 / M4 交付记录（2026-12-18）

| 任务 | 状态 | 证据 |
| --- | --- | --- |
| M3-01 全命令 CLI | ✅ | `atlas init/add-data/list-templates` 实现于 `atlas-engine/src/toolkit.mjs` + `cli.mjs`；`tests/toolkit.test.mjs` 覆盖 |
| M3-02 Skill + references | ✅ | `skills/map-atlas/SKILL.md`、`references/{commands,data-sources,engine-routing,recipes,outputs-and-qa,error-codes}.md`、`scripts/atlas.mjs` |
| M3-03 空白目录复现 | ✅ | `docs/evidence/map-atlas-m3/repro-log.txt`、`repro-me-market-225.png`（init → validate → build → export → QA 27/27，全 exit 0） |
| M3-04 失败路径 | ✅ | `docs/evidence/map-atlas-m3/failure-examples.txt`、`skills/map-atlas/references/error-codes.md` |
| M3-05 Skill 调用验证 | ✅（显式路径） | 启动器 `skills/map-atlas/scripts/atlas.mjs` 在空白目录复现中调用成功；未改本机全局技能库 |
| M4-01 OceanHub 交互地图接管 | ✅ | `atlas-engine/src/engine/component/atlas-map-component.{js,d.ts}` + `scripts/sync-oceanhub-component.mjs`；OceanHub `client.ts`/`report.ts` 使用组件门面，`layers.ts`/`mapStyle.ts` 仅保留声明式配置；`npm run ci`、`test:opportunity-map` 通过 |
| M4-02 OceanHub 周报静图 | ✅ | `scripts/opportunity-atlas-report.mjs` + `scripts/lib/opportunity-atlas-adapter.mjs`；样例 `docs/prd/assets/opportunity-atlas-report-sample.{png,pptx}`；适配器 3/3 测试、QA 29/29、`npm run ci` 与 `npm run test:opportunity-map` 通过 |
| M4-03 225 离线手册插图 | ✅ | `_区域市场/中东.md` 卡塔尔章节插图 + 来源/示意说明；图 `_资料/地图/me-market-225.png`；说明 `_资料/地图/README.md`；`_资料/build.py` 支持本地图片路径重写；`build.py` 与 `check.py` 通过（Check OK，21 章 / 402 链接） |
| M4-04 PRD 修订 | ✅ | Vault `Storytelling_Map.PRD.md` §5.6 与修订历史已记录 M3/M4 阶段状态 |

**M4 边界说明**：Map Atlas 组件已接管 OceanHub 周报静图渲染导出与交互地图的地图生命周期（地图创建、basemap/主题/降级、控件、基础 sources/图标/layers 安装、事件转发与统一门面）；OceanHub 仍保留领域数据、筛选、深链、抽屉、Supabase/RLS 与业务图层数据/样式。225 插图仅为示意背景，不替代正文来源与证据。

## M4 任务包（待 OceanHub / 225 协同）

| ID | 任务 | 负责角色 | 交付 / 验收证据 |
| --- | --- | --- | --- |
| M4-01 | OceanHub 地图生命周期接入评估与组件边界 | Integration + Platform | 接入说明写入 OceanHub `docs/`/`tasks/` |
| M4-02 | OceanHub 周报静图导出样例（接现有 `html2pptx` 管线） | Integration | 1920×1080 PNG、契约测试 |
| M4-03 | 225 离线手册接入一张公开/脱敏地图插图与来源说明 | Integration + Data | 插图、来源标注、`check.py` 通过记录 |
| M4-04 | PRD 修订记录与里程碑复盘 | PM | PRD 修订条目、验收报告 |



## M5 / M6 / v1.0 收敛记录（2026-12-19 — 2026-12-20）

| 阶段 | 交付 | 证据 |
| --- | --- | --- |
| M5 | 7 配方可叠加图层、强制双语、可复用图层包、全球 TZ、命名风格 + token；OceanHub 欧洲图集三张地图（geothermal / tz / cee-ukraine） | `docs/evidence/map-atlas-m5/README.md`；`https://liuh886.github.io/OceanHub/europe-atlas/` |
| M6 | 中国沿海城市图集：3 图版、13 个沿海图层包、10 个沿海数据集、`styleSwitcher` 运行时 6 风格切换、iframe 语言/风格双向桥、`dossiers.json` 完整城市档案 | `docs/evidence/map-atlas-m6-coastal-atlas/README.md`；`https://liuh886.github.io/storytelling-map/coastal-cities/atlas/` |
| v1.0-W1 | 收敛基线与资产清单（功能冻结） | `docs/evidence/map-atlas-v1/CONVERGENCE_MANIFEST.md` |
| v1.0-W2 | 根门户三段式（叙事特例 / 旗舰图集 / Map Atlas 平台）；`atlas-pilots/` 标注早期试点归档；旧沿海页加档案版归档横幅并指向新图集 | `index.html`、`atlas-pilots/index.html`、`coastal-cities/index.html` |
| v1.0-W3 | 文档真源收口：PRD、架构、看板、README、Skill references、`atlas-layers` 分组说明、轻量 Showcase 模板、`scripts/verify-release.mjs` | `docs/MAP_ATLAS_ARCHITECTURE.md`、`skills/map-atlas/`、`scripts/verify-release.mjs` |
| v1.0-W4 | 35 数据集审计、双语政策、证据汇总、全量回归、发布 tag `map-atlas-v1.0` | `docs/evidence/map-atlas-v1/` |
| 2026-12-21 追加 | Map Atlas 作品与资产目录页 `map-atlas/index.html`：作品卡（含后续新增全球油气图）、42 图层包（9 组筛选 / 搜索 / 配方筛选 / 复制引用）、6 风格真实预览、7 配方与 39 数据集概况；`catalog-data.js` 由 `build_map_atlas_catalog.mjs` 生成；门户与试点页接入；`check-atlas-catalog.mjs` 22/22 纳入回归 | `map-atlas/`、`docs/evidence/map-atlas-v1/CATALOG_PAGE.md` |
| 2026-12-21 全球油气图 | `global-oil-gas/index.html`：可开关底图（海底地形）+ GEM 油气开采区（7,454，94 国）、ETOPO1 0.1° TZ 浅水栅格、GEM 地热（483）、CCUS Policy Hub CCS（416 合并点）；4 个新全球能源图层包 + 4 个最终图层（共 42 图层包 / 39 数据集）；准备/发布脚本、tooltip 顶层优先与面板 z-index 修复；`check-global-oil-gas.mjs` 30/30、QA 33/33、联测 44/44、release gate 16/16 | `docs/evidence/map-atlas-global-oil-gas/README.md`、`skills/map-atlas/references/global-energy-map.md` |
| 2026-12-21 地图面板升级 | 所有 Map Atlas 地图新增统一右上角工具栏与设置面板：墨卡托 / 三维地球投影、6 种底图风格（不再依赖 `styleSwitcher`）、经纬网（含无图层规格的动态经纬网）、指北针、实时比例尺、坐标读数、缩放、全屏、重置视图、恢复默认设置；深链与 `window.__atlas` API 扩展；全部栅格重采样到 Web Mercator 行距并修正像素边缘 bounds（全球海底地形升级 ETOPO1 0.1° 3601×3093；TZ 浅水掩膜 3601×1919；欧洲地形 / 热流、中国近海地形同步修正）；重建并发布 `global-oil-gas/` 与沿海三图版；单元测试 31/31、QA 31–33/33、`check-global` 30/30、`verify-release` 16/16 | `docs/evidence/map-atlas-controls/README.md`、`atlas-engine/src/engine/browser/main.js` |

| 2026-12-22 面板与图层第二轮升级 | 来源/声明卡默认折叠并记忆；投影扩至 4 种（新增等距圆柱 / 等积圆柱及栅格投影变体）；底图扩至 9 种（蓝图 / 地形图志 / 素墨）并移入设置；左侧改图层/图例页签、支持拖动与键盘重排；经济海岸新增城市档案卡片、台湾地区汇总、全球复用河流图层包 `world-rivers`；全球油气图新增默认关闭的全球灯光（NASA 2012）、碳排放强度（OWID 2022）与碳流向（净贸易隐含碳配对示意） | 单测 31/31、沿海 QA 35/35、欧洲/试点 QA 31/31、全球 TZ 17/17、global QA 33/33、check-global 39/39、catalog 22/22、interactions 44/44、release 16/16 | `docs/evidence/map-atlas-controls/README.md`、`docs/evidence/map-atlas-global-oil-gas/README.md` |
| 2026-12-23 — 2026-12-29 海洋气象、矿权 v3 与架构收敛 | 修正灯光纬度翻转、新增 NOAA 近实时风场/洋流（`refresh-weather.yml` 直推 `main`）；补入 EEZ、盆地、海上风电、船舶密度与多国公开矿权区块 v3（8,144 多边形 / 50 国），移除未使用的海上平台与油气船舶密度 2 层（现 54 数据集 / 56 图层包 / 全球油气图 20 图层）；深度架构体检加固安全/R2/分包（`core/shared.js`、`windy-field.js` 动态按需加载）与 Actions SHA 固定；清理无用缓存、CRLF、死导出与过期文档引用 | 76 引擎单测、13 Python 单测、53 崇祯单测、`check-global` 50/50、`catalog` 22/22、`verify-release` 26 步 | `atlas-engine/README.md`、`.github/workflows/refresh-weather.yml`、`docs/MAP_ATLAS_ARCHITECTURE.md` |

### v1.0 冻结范围

- 冻结：7 配方、`map.spec` v0.1 字段、v1.0 的 38 图层包（后续因全球能源/河流/海洋气象演进至 **56** 图层包 / **54** 数据集，已删 2 个无用层）、6+2 风格（已扩至 **9+2**）、CLI 子命令与运行时能力（双语、token、`styleSwitcher`、iframe 桥）。
- 允许：bugfix、文档/证据/链接修正、新增测试与验证脚本。
- 新需求进入 v1.1 候选：必须来自真实业务地图的重复缺口（例如地图内指标切换、更多档案语言）再评估。

## 本轮已决事项

- D1–D4 与完整契约见 `docs/MAP_ATLAS_ARCHITECTURE.md` §2；**已解** PRD 待定项“MapLibre 版本”（M2 曾用 6.22.0 + deck.gl 9.4.2；现行原生 MapLibre 6.22.0 + `pmtiles` 4.5.0，已移除 deck.gl）、“目录与包管理”（顶层分层 + 单 npm 包）、“静图导出”（Playwright/Chromium 同引擎）、“Skill 暂名”（`map-atlas`）。
- 2026-12-20：以上决策与 M5/M6/v1.0 收敛已回写 Vault PRD §5.7 与修订历史。
