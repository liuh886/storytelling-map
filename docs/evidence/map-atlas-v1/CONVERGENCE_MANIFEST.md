# Map Atlas v1.0 · 收敛资产清单（W1）

> 收敛基线：`main@73d6efd`（2026-12-20）
> 范围：仅冻结与盘点，不改功能。详细证据与回归结果见本目录 `README.md`（W4）。

## 1. 收敛目标

把仓库收敛为三层：

1. **能力层 · Map Atlas**：`atlas-data/`、`atlas-recipes/`、`atlas-layers/`、`atlas-styles/`、`atlas-engine/`、`skills/map-atlas/`。
2. **示范层 · Showcase**：中国沿海城市图集（旗舰，`coastal-cities/atlas/`）；OceanHub 欧洲图集（应用实例，外部站点）。
3. **案例层 · Cases**：`living-atlas/`、`chongzhen/`（叙事特例，冻结）；`coastal-cities/index.html`（城市档案版归档）；`atlas-pilots/`（早期试点归档）。

## 2. 冻结基线（Feature Freeze v1.0）

从本清单起至 `v1.0` 发布，只允许：修 bug、清文档、补证据、修入口与链接、补回归脚本。
**不新增**：渲染配方、spec 字段（除 bugfix）、图层包、页面功能、数据主题。新需求进入 v1.1 候选。

### 2.1 能力资产

| 资产 | 数量 | 位置 | 状态 |
| --- | --- | --- | --- |
| 配方 recipes | 7 | `atlas-recipes/registry.json`（choropleth / bubble-cluster / polygons / lines / symbols / raster / labels） | 冻结 |
| 命名风格 styles | 8（6 可渲染 map + 2 stage 目录） | `atlas-styles/registry.json`（silk、neutral、ocean-dark、ocean-light、atlas-warm、atlas-coast；silk-stage、silk-slip） | 冻结 |
| 可复用图层包 | 38 | `atlas-layers/registry.json` | 冻结；分组见 `atlas-layers/README.md` |
| 数据集 | 35 | `atlas-data/registry.json` + `atlas-data/datasets/` | 冻结；审计见 `DATA_AUDIT.md` |
| 引擎 / CLI | 1 包 | `atlas-engine/`（validate / build / export / qa / init / add-data / list-*） | 冻结 |
| 运行时能力 | — | 强制 zh/en、`@token` 风格绑定、`styleSwitcher` + `styleVariants`、iframe `postMessage` 语言/风格桥、离线构建、1920×1080 导出 | 冻结为 v1.0 |
| Skill | 1 + 8 references | `skills/map-atlas/`（另含轻量 showcase 模板骨架） | 冻结/同步 |

### 2.2 规格 inventory

**Pilots（8）**

| Spec | 用途 | 默认风格 | 备注 |
| --- | --- | --- | --- |
| `coastal-china-overview.spec.json` | 沿海图集 · 经济海岸 | `atlas-coast` | 旗舰；`styleSwitcher: true` |
| `coastal-china-people.spec.json` | 沿海图集 · 人口流动 | `atlas-coast` | 旗舰；`styleSwitcher: true` |
| `coastal-china-culture.spec.json` | 沿海图集 · 语言人文 | `atlas-coast` | 旗舰；`styleSwitcher: true` |
| `europe-geothermal.spec.json` | OceanHub 欧洲地热 | `atlas-warm` | 应用实例 |
| `europe-tz.spec.json` | OceanHub 欧洲 TZ | `atlas-coast` | 应用实例 |
| `cee-ukraine-energy.spec.json` | OceanHub 中东欧与乌克兰 | `atlas-warm` | 应用实例 |
| `oceanhub-opportunity-pilot.spec.json` | 早期 OceanHub 试点 | `ocean-dark` | 归档 |
| `me-market-225-pilot.spec.json` | 早期 225 试点 | `neutral` | 归档 |

**Examples（2）**：`countries-population.spec.json`（入门示例）、`world-tz-overlay.spec.json`（全球 TZ 叠加示例/回归样例）。
**Invalid fixtures（5）**：`atlas-engine/specs/invalid/`（错误路径测试）。

### 2.3 页面与线上入口

| 入口 | 本地路径 | 线上 URL | v1.0 定位 |
| --- | --- | --- | --- |
| 统一门户 | `index.html` | https://liuh886.github.io/storytelling-map/ | 对外主入口（W2 重组为叙事 / 旗舰图集 / 平台三段） |
| 中国沿海城市图集（旗舰） | `coastal-cities/atlas/index.html` | https://liuh886.github.io/storytelling-map/coastal-cities/atlas/ | Showcase 旗舰 |
| 图版 01/02/03 | `coastal-cities/atlas/plates/coastal-china-{overview,people,culture}/` | `…/coastal-cities/atlas/plates/…/` | 可嵌入/全屏交互图版 |
| 图集导出图 | `coastal-cities/atlas/exports/*.png` | `…/coastal-cities/atlas/exports/*.png` | 1920×1080 |
| 城市档案版 | `coastal-cities/index.html` | https://liuh886.github.io/storytelling-map/coastal-cities/ | 旧版完整面板 · 归档 |
| 早期试点图集 | `atlas-pilots/index.html` + 2 pilots | https://liuh886.github.io/storytelling-map/atlas-pilots/ | 早期试点与能力说明 · 归档 |
| 活舆图 v5 | `living-atlas/index.html` | https://liuh886.github.io/storytelling-map/living-atlas/ | 叙事特例 · 冻结 |
| 崇祯篇 | `chongzhen/index.html`、`chongzhen/roleplay.html` | https://liuh886.github.io/storytelling-map/chongzhen/ | 叙事特例 · 冻结 |
| OceanHub 欧洲图集 | OceanHub 仓库 `public/europe-atlas/` | https://liuh886.github.io/OceanHub/europe-atlas/ | 应用实例（外部） |

### 2.4 文档 inventory

| 类型 | 文件 | 收敛动作 |
| --- | --- | --- |
| 战略 PRD | Vault `100_Project/Storytelling_Map.PRD.md` | W3 增补 M5/M6 与 v1.0 收敛章节 |
| 仓库入口 | `README.md` | W3 对齐当前水位与三层定位 |
| 架构 | `docs/MAP_ATLAS_ARCHITECTURE.md` | W3 增补图层包/风格/双语/风格切换/展示层边界 |
| PM 看板 | `tasks/map-atlas/README.md` | W3 补齐 M5/M6/v1.0 |
| Skill | `skills/map-atlas/SKILL.md` + 8 references + 轻量模板 | W3 去重与口径统一 |
| 图层/风格/数据说明 | `atlas-layers/README.md`、`atlas-styles/README.md`、`atlas-data/README.md` | W3 分组/政策 |
| 证据 | `docs/evidence/map-atlas-m{2..6}*/` | 保留；v1.0 汇总见 `docs/evidence/map-atlas-v1/` |

### 2.5 收敛前测试基线（2026-12-19/20 实测）

| 检查 | 结果 |
| --- | --- |
| `npm test --prefix atlas-engine` | 30/30 |
| 沿海三图版 `atlas qa` | 各 31/31 |
| `europe-tz` QA | 29/29 |
| `world-tz-overlay` QA | 16/16 |
| `living-atlas/qa/interactions.mjs` | 40/40 |
| `living-atlas` 截图矩阵 QA | 74/74（基线记录） |
| `chongzhen` 单元测试 / 证据编译 | 53/53 / `compile.cjs --check` 通过（W4 回归确认） |

## 3. 收敛完成状态

W2（入口与 IA）、W3（文档/平台/Skill/模板/验证脚本）、W4（数据审计/双语政策/证据/全量回归/发布）完成后，把结果与遗留写入本目录 `README.md`，并在 git 打 tag `map-atlas-v1.0`。
