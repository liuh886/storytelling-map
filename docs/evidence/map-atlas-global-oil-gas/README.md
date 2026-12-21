# Global Oil, Gas & Energy Transition Map · 全球油气与能源转型图（2026-12-21）

一张面向全球尺度的可开关叠加能源图：油气区块 / 含油气盆地 / TZ 浅水区域 / 全球地热 / 全球 CCS 项目五类专题图层全部可在图例中独立开关，支持中英文与 6 种底图风格实时切换。

- 线上：<https://liuh886.github.io/storytelling-map/global-oil-gas/>
- 规格：`atlas-engine/specs/pilots/global-oil-gas.spec.json`（`style: ocean-dark`，`styleSwitcher: true`）
- 数据准备：`atlas-data/scripts/prepare_global_oil_gas.py`（`vectors` / `registry` / `all`）
- 静态发布：`atlas-data/scripts/stage_global_oil_gas.py` → `global-oil-gas/`
- 浏览器检查：`scripts/check-global-oil-gas.mjs`（19 项）

![全球油气与能源转型图（1920×1080）](global-oil-gas.jpg)

## 图层与数据来源

| 图层（图例可开关） | 数据 / 来源 | 规模 | 许可与口径 |
| --- | --- | --- | --- |
| 全球油气区块 `oil-blocks` | 本地 `D:/map_source/OGIM_v2.5.1.gpkg` → `Oil_and_Natural_Gas_License_Blocks` | 2,795 个 MultiPolygon；海上 2,204 / 陆上 257 / 海陆复合 334 | Oil and Gas Infrastructure Mapping (OGIM) database v2.5.1，**CC BY 4.0**（Zenodo 10.5281/zenodo.24505991）；简化 0.06° 并坐标舍入 3 位；覆盖随来源国而异，不是完整矿权登记 |
| 全球含油气盆地 `basins` | 同上 → `Oil_and_Natural_Gas_Basins` | 690 个（排除南极洲 19 个） | OGIM v2.5.1，CC BY 4.0；简化 0.14°、坐标舍入 2 位；低透明度背景 |
| TZ 浅水区域（0–5 m）`tz-shallow` | 复用既有 `world-shallow-0-5m` 数据集与 `tz-shallow-world` 图层包 | 683 个面 | NOAA ETOPO1 0–5 m 浅水带 0.6° 概览聚合（公共领域）；按用户要求表示浅水环境，**不代表项目机会或已批准区块** |
| 全球地热项目 `geothermal` | Global Energy Monitor《Global Geothermal Power Tracker》2026-03 官方 interim-map GeoJSON（`ggpt_map_2026-03.geojson`） | 834 条机组记录 → 聚合为 483 个项目位置；运营 286 / 在建·规划 146 / 暂停·取消·退役 51 | **CC BY 4.0**（Global Energy Monitor）；按 `project-id` 聚合，容量为机组容量合计，坐标取均值；2026-03 运营容量 16.6 GW |
| 全球 CCS 项目 `ccs` | CCUS Policy Hub 设施数据 `https://liuh886.github.io/ccus-policy-hub/data/facilities.json`（2026-Q2，数据截至 2026-10-28） | 1,110 条记录 → 按同一坐标合并为 416 个代表点；运营·建设中 91 / 规划中 302 / 取消·退役·暂停 23 | CCUS Policy Hub（MIT 代码；数据记录来自 IEA CCUS Projects Database 2026 + 人工整理；Zenodo 10.5281/zenodo.21110615）；同址合并保留项目数与估算产能合计（Mtpa）；定位精度分 exact / state / country 并在 tooltip 显示 |
| 底图 `bathymetry` / `countries` / `graticule` | 复用 `tz-bathymetry-world`（ETOPO1 0.2°，公共领域）、`world-countries-land`（Natural Earth 1:50m，公共领域）、`world-graticule` | — | 不占图例；随 6 种风格自动换色 |

> 中间产物约束：原始 gpkg / 下载 JSON / ogr2ogr 导出只写入 gitignored `atlas-data/.cache/global-oil-gas/`；仓库仅保留 4 个最终简化图层（`atlas-data/datasets/global-oil-gas/`，合计约 1.8 MB）与静态产物。未复制任何 `D:/2025_New_Business` 内部文件。

**CCUS Policy Hub 公网口径**：设施点位来自公开 `https://liuh886.github.io/ccus-policy-hub/data/facilities.json`；容量计算与总量核对按公开摘要 `data/summary/index.json`、`data/summary/facilities-distribution.json` 的方法学（`estimated_capacity` > 0 优先，否则 `announced_capacity_min/max` 中点）执行，脚本自动交叉核对 1,110 条记录与总容量（2463.4 合并点四舍五入合计 vs 摘要 2464.4 Mtpa，差异来自逐点 0.1 舍入）。`policies-index.json` 与 `countries-brief.json` 为政策/国家摘要接口，本图未直接使用。

## 交互与设计

- **5 个可开关专题图层**：图例内每个图层带复选框；关闭后对应 MapLibre fill / outline / symbol 子图层全部 `visibility: none`，重新打开恢复；`window.__atlas.getLayerVisibility()` 可读取状态。
- **图例 11 项 / 5 段**，在 1440×900 下高度 480px，无内部滚动裁切；移动端 390px 无溢出。
- 默认 `ocean-dark`（墨海）；标题卡内 6 个风格按钮可实时切换（暖纸 / 绢本 / 素笺 / 浅滩 / 冰海）；中 / EN 同切标题、图例、tooltip 与来源。
- **Tooltip 修复**：引擎此前按查询结果首项显示 tooltip，导致面图层遮住点图层；现改为按 spec 图层顺序取最上层命中，地热 / CCS 点符号悬停可正确显示项目信息（含容量、项目数、定位精度等）。
- 所有图例文本、tooltip 标签均 `{zh,en}`；数据字段 `_en` 回退；来源栏与 4 条注记完整披露聚合口径、示意边界与非官方声明。

## 验证（2026-12-21）

- `atlas validate global-oil-gas.spec.json`：PASS（8 图层，4 新数据集 + 4 既有世界图层）。
- `atlas qa`：**31/31**（1440×900 + 390×844；无外部请求、无页面/控制台错误、11 图例项、面板无裁切、双语切换、风格切换 6 按钮）；报告见 `global-oil-gas-qa-report.json`。
- `atlas export`：**1920×1080**（`global-oil-gas.png` 同源导出）。
- `node scripts/check-global-oil-gas.mjs`：**19/19** 通过：5 个图层复选框逐个关闭时对应 MapLibre 子图层变 `none` 并恢复；悬停地热符号显示「全球地热项目」tooltip（含装机容量 150 MW、3 机组、双循环）；中/EN 标题切换；风格切换 `atlas-coast` 生效；0 页面/控制台错误、0 外部请求、0 失败请求；移动端 390px 无溢出且 5 个开关齐全。
- 目录页 `scripts/check-atlas-catalog.mjs`：**22/22**（作品卡 5、图层 42 / 9 组、数据集 39）；`living-atlas/qa/interactions.mjs`：**44/44**（门户新增全球油气图链接）。
- 全量发布门 `node scripts/verify-release.mjs`：**16/16**（新增 global-oil-gas QA 与图层开关检查）。
- 上线后复验（GitHub Pages，2026-12-21）：`/global-oil-gas/` 200，5 个图层开关 / 11 图例项 / 6 风格；关闭 `oil-blocks` 状态 `true → false` 且子图层 `visibility: none`，重新打开恢复；悬停地热符号显示项目 tooltip；目录页 42 图层 / 10 个筛选 chip（含全球能源 4）/ 5 作品卡 / 头部统计 10 张 · 42 个 · 6 种 · 39 个；门户「新作：全球油气图」链接生效；页面/控制台错误 0、外部请求 0、失败请求 0。

## 截图

| 桌面 QA 截图 | 移动端 QA 截图 |
| --- | --- |
| ![全球油气图桌面](global-oil-gas-ui.jpg) | ![全球油气图移动端](global-oil-gas-mobile.jpg) |

## 已知边界

- OGIM 许可区块集中在挪威、澳大利亚、印度、哈萨克斯坦等有公开空间数据的国家，**不是全球完整油气区块清单**；其他含油气区域由盆地图层补充背景。
- CCUS 项目大量坐标为州/省级或国家级近似；同坐标合并后的点与容量为「代表点 + 合计」而非单个精确项目；来源中含 IEA 派生记录，引用时请保留 CCUS Policy Hub 与 IEA 归属。
- TZ 浅水带为 0.6° 概览聚合，视觉上呈块状边界；仅表达 0–5 m 浅水环境，不代表项目机会。
- 所有内容为公开数据整理展示，不构成投资、许可或工程选址依据。
