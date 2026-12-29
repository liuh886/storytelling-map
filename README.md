# 会讲故事的地图 · Storytelling Map

把文本 / 故事中的地理要素抽取出来，转成一张可交互的近 3D 地图，并让地图本身按幕、按场讲故事。

它不是静态插图，不是几张配图拼贴，也不是可以自由飞行的游戏地图。故事在地图上演，地图就是舞台。

## 第一个故事

建州女真 / 努尔哈赤崛起，到清军入关，整条线对照明朝的衰落来讲。

- **第一幕《赫图阿拉到萨尔浒》**：六场，萨尔浒六步，15 位支线人物，收在 1627 年崇祯登基。入口为 **活舆图 v5（`living-atlas/`）**：Vite + Three.js 单文件满屏舞台，真实 SRTM 高程 1536×1104 + 绢本青绿着色、六章光照、五档景别、演员行军与原创五声配乐；支持点击人物 → 镜头俯冲 → 人物卡 → 飞回，移动端触控与降级入口。旧版 v4 页面已删除。
- **《崇祯篇》**（`chongzhen/`）：1627 年登基到 1644 年北京易手，20 幕、54 拍导演稿、45 位支线人物；带史料证据层、2D / 3D 同一导演时钟与全篇战役存档；第 19 幕可进入《两京一纸书》角色推演，推演不写回史实。
- 第一幕收在 1627 年崇祯即位，崇祯篇从同一年接续；统一门户 `index.html` 按这条时间线组织两个入口。

## 中国沿海城市图集（旗舰 Showcase）

从丹东到三亚的 54 个沿海地级以上城市，覆盖经济 / 人口 / 语言三层，含人口、GDP、产业结构、最快与最慢子行业及代表企业、护城河、风险，以及 125 个大事记与 111 位有名人物。旧页面于 2026-12-10 并入本仓库；v1.0 起旧版 `coastal-cities/index.html` 保留为 **城市档案版（归档）**。

2026-12-19 上线的 **中国沿海城市图集（`coastal-cities/atlas/`）** 是 Map Atlas 的旗舰 Showcase：把同一份城市数据重构为三张 Map Atlas 交互图版——经济海岸、人口流动、语言人文——叠加 ETOPO1 海底地形、省级边界、分级着色、气泡聚类、弧线流与引线标注；支持图例开关与拖拽重排图层、悬停读数、点击城市展开城市档案卡片、全球河流图层、台湾地区汇总、9 种底图风格与 4 种投影（墨卡托 / 三维地球 / 等距圆柱 / 等积圆柱）及经纬网 / 指北针 / 比例尺设置（图集页风格条与地图设置面板双向同步）、中/EN 双向同步与全屏/PNG 下载，并内置 **54 城 + 台湾完整城市档案**（产业结构、增速最快/最慢细分行业与代表企业、护城河、风险、111 位人物与 125 件里程碑故事，可搜索/筛选/排序/展开）。作为 Map Atlas 的「炫技」示例页上线；原详细面板保留为城市档案版。

## 产品原则

- 按幕 / 按场组织，镜头、版图、人物都随场次推进。
- 时间非匀速，由戏剧性决定流速，关键战役放慢、拆步细讲。
- 五档景别有语义：全景讲疆域与大势，中 / 远景讲城池攻防与军队运动，近景讲阵形与兵种，特写讲细节。
- 每场先介绍主人公，再进入战场。
- 主线走镜头，支线人物只在地图上放标记，不抢主镜头。
- 真实地形是硬要求：SRTM DEM + OpenStreetMap，不用程序生成的假山。
- 文案与叙事数据冻结；换渲染层可以，改故事要先经用户确认。

## 仓库结构

```text
index.html                 统一门户（v1.0 三段式：叙事特例 / 旗舰图集 / Map Atlas 平台）
living-atlas/              第一幕 · 活舆图 v5 子工程
  index.html               发布副本（单文件，可由静态服务器直接打开；由 build 生成）
  app.html                 源码入口（Vite）
  src/                     舞台、着色器、叙事数据、配乐、导演层
  qa/                      截图矩阵 QA（74 项）与交互联测（44 项）
  docs/                    活舆图状态、路线图、导演谱、美术规范与设计文档
  ENGINEERING.md           工程基线与源码说明
chongzhen/                 崇祯篇：20 幕历史沙盘、证据编译、角色推演、Atlas V2 导演层与测试
coastal-cities/            沿海城市专题：atlas/（Map Atlas 图集示例页 + 三张图版 + 导出 PNG）与城市档案版 index.html、coast.geojson
shared/                    沿海地图与 map_helpers 共用底层（MapLibre 栈）
tools/                     活舆图真实地形 / OSM / 画像资产的可复现抓取与校验管线
scripts/                   崇祯篇发布打包与 Atlas V2 校验脚本
docs/                      项目交接、Atlas V2 规范、合并说明、Map Atlas 架构等文档
atlas-data/                地图基础设施：数据集登记与本地缓存（registry.json + datasets/）
atlas-recipes/             地图基础设施：参数化配方契约（choropleth、bubble-cluster、polygons、lines、symbols、raster、labels）
atlas-layers/              可复用图层包注册表（58 个图层包：核心专题层、全球 TZ 层、沿海图集层、全球能源层、全球河流/灯光/碳图层、底图）
atlas-styles/              命名底图风格注册表（9 个 Map Atlas 风格 + 2 个叙事舞台目录条目）
atlas-engine/              地图基础设施：map.spec schema / 校验器 / 渲染引擎（MapLibre + PMTiles）/ 构建导出 QA CLI / 测试
atlas-pilots/              Map Atlas 早期试点与能力说明（归档：OceanHub 机会 / 中东市场）
docs/evidence/map-atlas-v1/ v1.0 收敛清单、数据审计、双语政策与发布证据
skills/map-atlas/          Map Atlas Agent Skill（SKILL.md + 8 references + templates/ Showcase 骨架 + 启动器）
scripts/verify-release.mjs v1.0 一键回归（测试 + 金标准 QA + 联测 + 目录页检查 + 数据/链接体检）
tasks/map-atlas/           Map Atlas PM 执行看板与基线证据
```

### 共享与隔离

- `living-atlas/` 是独立 Vite + Three.js 子工程，拥有自己的 `package.json`、依赖与构建输出；根目录不再有 `package.json`，避免 `"type": "module"` 影响 `chongzhen/` 的 CommonJS 测试。
- 崇祯篇发布构建仍输出到根目录 `dist/`（gitignored）；活舆图的构建输出是 `living-atlas/dist/`（gitignored）并同步一份发布副本到 `living-atlas/index.html`（入库），两者互不覆盖。
- 活舆图源码资源位于 `living-atlas/src/assets/`，由根目录 `tools/` 管线生成与校验；旧版 v4 页面已下线并删除。
- 时间线组织与版本关系见 [`docs/V5_INTEGRATION.md`](docs/V5_INTEGRATION.md)。

### 地图基础设施 · Map Atlas（v1.0 · 2026-12-20 收敛）

按 [`Storytelling_Map.PRD`](file:///D:/Documents/zhihaol/100_Project/Storytelling_Map.PRD.md) 的新定位，本仓库同时承载**配置驱动的地图基础设施 + Agent Skill**：`atlas-data/` 登记并本地缓存公开数据集，`atlas-recipes/` 沉淀参数化渲染配方，`atlas-engine/` 用 `map.spec.json` 驱动校验、离线静态页构建、1920×1080 PNG 导出与 QA。现有 `living-atlas`、`chongzhen`、`coastal-cities` 保持为案例与特例，不改写冻结叙事。

- 当前进度：M0–M6 全部完成 ✅，**v1.0 收敛完成**（功能冻结、入口分层、文档/数据/双语收口、一键回归与 tag）。进展见 [`tasks/map-atlas/README.md`](tasks/map-atlas/README.md)，收敛清单见 [`docs/evidence/map-atlas-v1/CONVERGENCE_MANIFEST.md`](docs/evidence/map-atlas-v1/CONVERGENCE_MANIFEST.md)，发布证据见 [`docs/evidence/map-atlas-v1/README.md`](docs/evidence/map-atlas-v1/README.md)。
- **可叠加大图层配方（2026-12-19）**：在 `choropleth` / `bubble-cluster` 之外新增 `polygons`（分类填充/描边/虚线）、`lines`（管廊/经纬网）、`symbols`（圆/方/三角/菱形/环分类符号点）、`raster`（本地地理配准栅格，离线无外部瓦片）与 `labels`（普通标签 + 引线标注框）；同一份 `map.spec.json` 可按绘制顺序叠加任意图层，`toggleable` 图层在图例中带开关，支持悬停提示与 1920×1080 同源导出。
- **中英文切换（2026-12-19）**：每份 `map.spec.json` 强制声明 `i18n`（zh/en），地图标题卡内置 `中 / EN` 开关；标题、副标题、图层、图例、来源与声明、地图标注、tooltip 均可实时切换（数据字段用 `_en` 约定），`?lang=en` 可直接打开英文版；QA 增加双语切换断言。
- **可复用图层包（`atlas-layers/registry.json`）**：每个专题地图的核心数据层都注册为独立图层包，其他地图用 `{"use": "<package-id>"}` 即可叠加（`atlas list-layers` 可查）；TZ 核心图层已扩展到全球——`tz-bathymetry-world`（ETOPO1 0.1°，Web Mercator 行距预校正）、`tz-shallow-world`（0–5 m 全球浅水带概览）、`tz-projects-world`（丹麦 + 欧洲 + 27 个全球候选区，共 44 个示意多边形），参考 `specs/examples/world-tz-overlay.spec.json`。
- **统一地图设置面板（2026-12-21）**：所有由 Map Atlas 引擎产出的地图右上角新增工具栏（地图设置、指北针、缩放 ±、全屏、重置视图、实时比例尺），设置面板提供 **投影切换（首轮墨卡托 / 三维地球，后续扩展为 4 种投影与 9 种风格）**、底图风格、经纬网、指北针、比例尺与坐标读数开关，并支持 `?projection= / ?style= / ?graticule= / ?compass= / ?scale= / ?coords=` 深链与 iframe `atlas-set-projection` 消息；面板中英双语、桌面弹层与移动端底部抽屉适配。同步修正全部栅格图层（全球 / 欧洲 / 中国近海海底地形、热流与 TZ 浅水掩膜）的投影叠加：先重采样到 Web Mercator 行距并使用像素边缘 bounds，使海底地形与浅水带和矢量海岸线逐像素对齐；全球海底地形升级为 ETOPO1 0.1°（四块经度瓦片，3601×3093），TZ 浅水掩膜为 3601×1919。证据见 [`docs/evidence/map-atlas-controls/README.md`](docs/evidence/map-atlas-controls/README.md)。
- **地图面板第二轮升级（2026-12-22）**：① 右下角来源 / 声明卡默认折叠为「声明徽标 + 来源与说明」紧凑条（首次访问展开约 4.5 秒后自动折叠并写入 localStorage，之后默认折叠，可随时手动展开）；② 投影扩展至 **4 种**（墨卡托 / 三维地球 / 等距圆柱 / 等积圆柱，新增等距圆柱与等积圆柱平面 CRS + worker 投影处理器 + 各栅格投影变体）；③ 底图扩展至 **9 种**（新增蓝图、地形图志、素墨）并连同底图图层开关一起移入设置面板；左侧面板改为「图层 / 图例」页签，默认只列图层（开关 + 拖动手柄 / ↑↓ 重排并同步 MapLibre 叠放顺序），图例按需查看；④ 经济海岸图新增 **点击城市展开城市档案卡片**（三张沿海图版均接入）、**台湾地区汇总**（55 个单元 + 省级面 + 底图标签）与可全球复用的 **Natural Earth 1:10m 全球河流图层包 `world-rivers`**（数据集 `world-rivers-10m`）；⑤ 全球油气图新增 3 个默认关闭图层：**全球灯光**（NASA Earth at Night 2012）、**全球碳排放强度**（OWID / Global Carbon Budget 2022，kg CO₂/国际元）、**全球碳流向**（OWID/GCP 2024 净贸易隐含碳，按最小距离配对的前 36 条弧线，明确标注为示意配对而非双边贸易统计）。证据见 [`docs/evidence/map-atlas-controls/README.md`](docs/evidence/map-atlas-controls/README.md) 与 [`docs/evidence/map-atlas-global-oil-gas/README.md`](docs/evidence/map-atlas-global-oil-gas/README.md)。
- **工程架构升级（2026-12-22）**：浏览器引擎由 3,000 行单体拆为 `main.js` + `state.js` / `map-layers.js` / `deferred.js` / `chrome/` / `overlays/` / `cards/` 模块，增加只读可订阅状态与统一 `__atlas.ensureLayer(id)` 异步图层 API；默认隐藏的矢量与栅格图层按需加载（含失败重试），资源内容哈希，紧凑发布包共享几何与大图层并裁剪未使用属性（8 图发布包约 33.7 MB → 14.2 MB，确定性可复现）；`infoCard` 支持声明式 `card-layouts/*.json`（保留旧 `cityCard` 预设入口），校验器补齐嵌套布局字段、数字类型与投影/底图兼容性；数据准备抽出共享库、输入锁 `sources.lock.json` 与自动生成的 `DATA_AUDIT.md`；新增 GitHub Actions 矩阵（单元测试、8 图 QA、延迟加载、living-atlas 交互、示例 infoCard、目录页、确定性发布包与 `verify-live` 复验并上传 artifact）。验证：`node scripts/verify-release.mjs`（含已提交展示页新鲜度检查）。
- **全球能源图第三轮（2026-12-23）**：修正 NASA 全球灯光源图纬度轴反向导致的南北翻转（Mercator/Globe/等距圆柱一致）；碳流向新增沿净出口→净进口方向运动的发光粒子流；新增默认关闭的 **NOAA 近实时海面风场**（Metop-C ASCAT 3 天合成 10 m，仅海洋，5 档风速）与 **近实时表层洋流**（NOAA CoastWatch 地转流，4 档流速）流线图层（离线 GeoJSON 快照，`refresh_ocean_weather.py` 可刷新，注明地转流/非预报/非航海用途边界）；来源说明卡增加高度上限与内部滚动，避免长说明遮挡右侧地图控件。
- **欧洲图集三张可复用示范地图**：`atlas-engine/specs/pilots/` 新增 `europe-geothermal`（热流栅格 + 国界 + 盆地 + 项目符号 + 引线）、`europe-tz`（水深栅格 + 0–5 m 极浅水带 + TZ 项目/候选区 + 标注）、`cee-ukraine-energy`（盆地 + 管廊 + 油气田/储气库/3D 区块 + 标注）；公开数据准备脚本 `atlas-data/scripts/prepare_europe_atlas.py` 可重复生成并登记 14 个数据集（Natural Earth、NOAA ETOPO1、IHFC R2024 与公开资料整理的示意几何），并已发布到 [OceanHub 欧洲能源图集](https://liuh886.github.io/OceanHub/europe-atlas/)（证据与复现见 [`docs/evidence/map-atlas-m5/README.md`](docs/evidence/map-atlas-m5/README.md)）。
- **中国沿海城市图集（2026-12-19，Map Atlas 炫技示例）**：`coastal-cities/atlas/index.html` 以同一份 54 城公开数据叠出三张双语交互图版（`coastal-china-overview` / `-people` / `-culture`），新增 10 个沿海数据集与 13 个可复用图层包（共 38 个），统一使用 `atlas-coast` 命名风格与 `@token` 底图；规格声明 `styleSwitcher: true`，构建期为 6 种命名风格生成配色变体，页面风格条与地图设置面板通过 `postMessage`（语言 + 风格）双向同步并支持 `?lang=en&style=…` 深链、全屏、PNG 下载与移动端缩略图回退；页面内置 54 城完整档案（`data/dossiers.json`，保留原专题产业/护城河/风险/111 人物/125 里程碑故事，支持搜索、片区筛选、排序与折叠展开）。做法沉淀见 [`skills/map-atlas/references/showcase-coastal-china.md`](skills/map-atlas/references/showcase-coastal-china.md)，证据见 [`docs/evidence/map-atlas-m6-coastal-atlas/README.md`](docs/evidence/map-atlas-m6-coastal-atlas/README.md)。
- **v1.0 收敛（2026-12-20）**：仓库对外收敛为三层——叙事特例（活舆图 / 崇祯篇，冻结）、旗舰 Showcase（中国沿海城市图集）、Map Atlas 平台（能力层 + 早期试点归档 + Docs/Skill）；`atlas-pilots/` 与 `coastal-cities/index.html` 标注归档但仍保留 URL；Showcase 做法沉淀为 `skills/map-atlas/references/showcase-coastal-china.md` + 轻量模板 `skills/map-atlas/templates/showcase-atlas.html`；新增 `scripts/verify-release.mjs` 一键回归；35 个数据集完成来源/许可审计；双语政策固定为「规格与 UI 双语，历史叙述保留原文并提示」；发布 tag `map-atlas-v1.0`。
- M2–M4 证据见 [`docs/evidence/map-atlas-m2/README.md`](docs/evidence/map-atlas-m2/README.md)、[`map-atlas-m3/README.md`](docs/evidence/map-atlas-m3/README.md)、[`map-atlas-m4/README.md`](docs/evidence/map-atlas-m4/README.md)；M5 见 [`map-atlas-m5/README.md`](docs/evidence/map-atlas-m5/README.md)；M6 见 [`map-atlas-m6-coastal-atlas/README.md`](docs/evidence/map-atlas-m6-coastal-atlas/README.md)。
- 当前入口：[**Map Atlas 作品与资产目录**](map-atlas/index.html)（作品 / 可叠加图层 / 风格 / 配方与数据）· 旗舰 [`coastal-cities/atlas/index.html`](coastal-cities/atlas/index.html) · 新作 [`global-oil-gas/index.html`](global-oil-gas/index.html)（全球油气与能源转型图）· 应用实例 [OceanHub 欧洲图集](https://liuh886.github.io/OceanHub/europe-atlas/) · 早期试点归档 [`atlas-pilots/index.html`](atlas-pilots/index.html) · 城市档案版归档 [`coastal-cities/index.html`](coastal-cities/index.html)。
- 架构、契约与已决技术决策见 [`docs/MAP_ATLAS_ARCHITECTURE.md`](docs/MAP_ATLAS_ARCHITECTURE.md)。

```bash
npm install --prefix atlas-engine
node scripts/verify-release.mjs          # v1.0 一键回归（金标准 QA + 联测 + 数据/链接体检）
node atlas-engine/bin/atlas.mjs validate atlas-engine/specs/examples/countries-population.spec.json
```

## 本地运行

### 统一门户与崇祯篇

```bash
python -m http.server 8000
# 打开 http://localhost:8000/ 浏览门户、活舆图、崇祯篇、中国沿海城市图集与 Map Atlas 平台
```

崇祯篇发布包（根目录 `dist/`）：

```bash
node scripts/build-release.cjs
node scripts/build-release.cjs --campaign
```

### 活舆图 v5

```bash
cd living-atlas
npm install          # 依赖隔离在 living-atlas/node_modules
npm run qa:install   # 安装 qa/ 独立测试依赖（playwright-core / pngjs）
npm run dev          # http://localhost:5173/app.html
npm run build        # 生成 living-atlas/dist/index.html 并同步 living-atlas/index.html
npm run qa           # 26 张截图矩阵 + 74 项检查（需本机 Chrome）
npm run qa:interactions  # 门户 / 人物卡 / 触控 / WebGL 降级 42 项联测
```

活舆图页面中的「总览」「续读 · 崇祯篇」使用相对路径，按仓库目录整体静态托管或本地直接打开即可。旧版第一幕页面已删除。

### 验证

```bash
node --test chongzhen/tests/*.test.cjs        # 53 项通过
node chongzhen/evidence/compile.cjs --check   # 生成物与证据源一致
node scripts/check-atlas-v2.cjs
node scripts/check-atlas-player-gate.cjs
```

仓库根目录的 `.gitattributes` 固定文本文件为 LF，确保证据编译的逐字节校验与脚本测试在各平台一致。

## 数据来源

- 第一幕地形：SRTM DEM（Terrain Tiles / OpenDEM 同源数据，1536×1104 高分辨率舞台网格），底图数据 © OpenStreetMap contributors（只作数据参考，不作为可见贴图）。
- 崇祯篇地形：Mapzen / Tilezen Terrain Tiles（上游混用 SRTM、GMTED2010、ETOPO1 等，归属见 `chongzhen/SOURCES.md` 与 PRD）；Natural Earth 1:50m 物理地理数据。
- 沿海地图与图集：城市数据取自最新年鉴与 2025 年统计公报；城市几何见 `coastal-cities/coast.geojson`；海底地形为 NOAA ETOPO1（公共领域），国界/省界为 Natural Earth 1:50m（公共领域）；“人口趋势”“年龄结构”为原专题研判分级，流入走廊为示意联系；港澳台未纳入本版。初始 35 个数据集的来源、许可、可再分发标记与双语政策汇总见 [`docs/evidence/map-atlas-v1/DATA_AUDIT.md`](docs/evidence/map-atlas-v1/DATA_AUDIT.md)。
- 全球油气与能源转型图：油气区块（开采区）为 Global Energy Monitor《Global Oil & Gas Extraction Tracker》2026-03（CC BY 4.0，7,454 个开采区，覆盖 94 国，含南美与非洲）；TZ 浅水区域为 NOAA ETOPO1 0.1° 全球 0–5 m 栅格掩膜（公共领域，3601×1919 Web Mercator 行距无损 WebP 约 22 KB，无 0.6° 粗聚合/缓冲扩张）；海底地形为 ETOPO1 0.1° 四瓦片全球水深（公共领域，Web Mercator 行距预校正，3601×3093）；地热项目为 Global Energy Monitor《Global Geothermal Power Tracker》2026-03（CC BY 4.0，483 项目点）；CCS 项目为 CCUS Policy Hub 2026-Q2 设施数据（数据截至 2026-10-28，1,110 记录合并为 416 坐标点；MIT 代码 / 记录来自 IEA CCUS Projects Database 2026 + 人工整理，Zenodo 10.5281/zenodo.21110615）；新增图层数据：全球灯光为 NASA Earth Observatory Earth at Night 2012（公共领域），全球碳排放强度与碳流向基于 Our World in Data CO2 数据集（CC BY 4.0，Global Carbon Budget；碳流向为净贸易差额按距离配对的示意弧线，非逐双边贸易统计或 MRIO 结果）；河流为 Natural Earth 1:10m 河流与湖泊中线（公共领域，简化 0.01°）；均为示意汇总，不构成投资/许可/选址依据。

## 状态（2026-12-21）

- 本地 v5 活舆图已并入 `main`，统一门户 `index.html` 完成；旧版 v4 页面已删除。
- 活舆图补齐「点击人物 → 镜头俯冲 → 人物卡 → 飞回」；新增总览 / 续读崇祯篇入口、WebGL 失败降级面板、触控点击修复。
- 活舆图行军升级（2026-12-18）：密集墨色人形方阵（全景 3 排 → 近景 5 排，24–48 人）、行进步态起伏与错步、前导 / 殿后副旗、加宽淡墨拖尾与从全景起可见的扬尘。
- 崇祯篇统一到第一幕绢本青绿风格：新增 `chongzhen/assets/relief-silk.jpg` 重映射地形、V5 token 全站换肤、地图标签与图集页面同色系；全部功能保持不变。
- 活舆图 QA：74/74 通过（1600×1000、1440×900、390×844、844×390 截图矩阵）；交互联测 **44/44** 通过（含门户到旗舰图集、Map Atlas 目录、全球油气图与早期试点链接检查）。
- Map Atlas（2026-12-22）：43 项单元测试与 5 项 Python 数据测试通过；9 种风格、4 种投影、46 个可复用图层包（13 沿海 + 7 全球能源 + 6 通用底图/河流 + 其余核心/底座）与 44 个登记数据集已落地；欧洲三张地图及 2 视口规格 QA 各 31/31、全球 TZ 叠加示例 QA 17/17、全球油气图 QA 33/33、示例 infoCard 33/33、沿海三图版 QA 各 35/35（含城市档案卡片点击与产业结构条检查），图集页 0 错误 / 0 外部请求；发布门禁 20/20，城市档案 54 城 + 台湾 / 111 人物 / 125 里程碑完整保留。
- 崇祯篇：53 项单元测试通过，`compile.cjs --check` 通过，浏览器冒烟通过（WebGL / 2D / 20 幕 / 45 人 / 移动端）。
- **Map Atlas v1.0（2026-12-20）**：`node scripts/verify-release.mjs` 全绿；入口收敛为叙事特例 / 旗舰图集 / Map Atlas 平台；tag `map-atlas-v1.0`；OceanHub 欧洲图集与本仓库沿海图集线上可达。
- **Map Atlas 作品与资产目录（2026-12-21，2026-12-22 更新）**：新增 [`map-atlas/index.html`](map-atlas/index.html) 与生成脚本 `atlas-data/scripts/build_map_atlas_catalog.mjs`：罗列 10 张专题图版 / 5 类作品卡、46 个可叠加图层包（按 9 组筛选、搜索、按配方筛选、复制 `{ "use": "…" }`）、9 种命名风格（真实示例图版预览，点击带 `?style=` 打开）与 7 配方 / 44 数据集概况；门户与早期试点页已接入，新增 `scripts/check-atlas-catalog.mjs`（22 项浏览器检查）并纳入 `verify-release`；交互联测 44/44。
- **全球油气与能源转型图（2026-12-21，2026-12-21 修订）**：新增 [`global-oil-gas/index.html`](global-oil-gas/index.html)（规格 `global-oil-gas.spec.json`，默认 `ocean-dark` + `styleSwitcher`）。同一张全球图可开关 **底图与 4 个专题图层**：海底地形（ETOPO1 0.1°，Web Mercator 行距预校正，可关闭后切换 6 种风格纯色底图）；GEM 2026-03 全球油气开采区（7,454 个、94 国，哥伦比亚 284 / 尼日利亚 264 / 阿根廷 203 / 巴西 164 / 安哥拉 75 等，替代覆盖不足的 OGIM 区块/盆地）；ETOPO1 0.1° TZ 浅水区域（0–5 m 细栅格掩膜，Web Mercator 行距预校正，3601×1919 约 22 KB，按用户要求只表示浅水环境而非项目机会）；GEM 2026-03 全球地热项目（834 机组 → 483 项目点）；CCUS Policy Hub 2026-Q2 全球 CCS 项目（1,110 记录 → 416 坐标合并点，容量规则对照公网 summary 校验）。新增 4 个全球能源图层包（共 42 图层包 / 39 数据集；最终图层约 3.2 MB，原始下载仅进 gitignored 缓存）；修复引擎 tooltip 最上层图层优先，并将标题/图例/来源卡置于 tooltip 之上，保证来源、注记与「示例图集 · 非官方矿权或项目清单」声明不被遮挡。新增 `scripts/check-global-oil-gas.mjs`（39/39，含 9 层开关、3 个默认关闭新图层、4 投影、9 风格、来源折叠、图层页签与键盘重排、设置面板 / 经纬网 / 指北针 / 比例尺 / 坐标与移动端）与证据 [`docs/evidence/map-atlas-global-oil-gas/README.md`](docs/evidence/map-atlas-global-oil-gas/README.md)；全量 `verify-release` **16/16**。
- **架构体检加固（2026-12-29）**：清理误提交嵌套构建并重新 stage 展示页；`chunks.mjs` 紧凑裁剪保留 `search` 字段并由 `verify-live.mjs` 强校验；修复 Seascape 降级永久锁死与 ODbL 署名覆盖；收紧 `postMessage` origin 校验、用户导入体积/顶点数上限与 KML 线性解析（消除正则 ReDoS）；补齐 `basemap.seascape`/`bathymetry.customIsobaths` schema；`.pmtiles` 改为内容哈希不可变 key、`upload-r2.mjs` 补 header 校验、`serve.mjs` 补投影变体缓存与 400/405/nosniff；抽取 `browser/core/shared.js` 公共纯函数库并将 `windy-field.js` 改为动态按需分包；GitHub Actions 全部固定到已验证 commit SHA，`refresh-weather.yml` 改为自动开 PR（不直推 `main`）且 `build_vector_fields.py` 无更新不改写时间戳；`verify-release.mjs` 纳入 PMTiles、Windy、Search、Chongzhen v2 与 `vector-fields/` 校验。
- 尚未验收（仍需真人确认）：活舆图与崇祯篇的真实浏览器质感 / 讲述者试讲、真人静音理解、中端真机性能、活舆图剩余路线图项（时间拖拽连续变形、近景城池体量、墨笔树、第二幕另见崇祯篇）。
