# Global Oil, Gas & Energy Transition Map · 全球油气与能源转型图（2026-12-21）

一张面向全球尺度的可开关叠加能源图：**海底地形底图 + 4 个专题图层**（GEM 全球油气开采区 / ETOPO1 0.1° TZ 浅水区域 / GEM 全球地热 / CCUS Policy Hub 全球 CCS）全部可在图例中独立开关，支持中英文与 6 种底图风格实时切换。

- 线上：<https://liuh886.github.io/storytelling-map/global-oil-gas/>
- 规格：`atlas-engine/specs/pilots/global-oil-gas.spec.json`（`style: ocean-dark`，`styleSwitcher: true`）
- 数据准备：`atlas-data/scripts/prepare_global_oil_gas.py`（`vectors` / `registry` / `all`）
- 静态发布：`atlas-data/scripts/stage_global_oil_gas.py` → `global-oil-gas/`
- 浏览器检查：`scripts/check-global-oil-gas.mjs`（19 项）

![全球油气与能源转型图（1920×1080）](global-oil-gas.jpg)

## 图层与数据来源

| 图层（图例可开关） | 数据 / 来源 | 规模与口径 | 许可 |
| --- | --- | --- | --- |
| **底图 · 海底地形** `bathymetry` | 复用既有 `tz-bathymetry-world`（NOAA ETOPO1 0.2° 全球水深栅格） | 1 个图例项；取消勾选后移除水深栅格，海面 / 陆地改用当前风格 token 纯色，便于清楚看到 6 种底图风格差异 | 公共领域 |
| 全球油气区块（开采区）`oil-gas` | Global Energy Monitor — **Global Oil & Gas Extraction Tracker (GOGET) 2026-03** 官方 interim map GeoJSON（`goget_map_2026-03.geojson`） | 7,673 条 → **7,454 个油气开采区**（排除 213 条 `not found`、6 条地下储气库），覆盖 **95 国**；按运营中 6,481 / 发现·开发中 685 / 停产·取消·废弃 288 分类；含南美（哥伦比亚 284、阿根廷 203、巴西 164、委内瑞拉 137）与非洲（尼日利亚 264、埃及 86、安哥拉 75、阿尔及利亚 52、利比亚 50），解决 OGIM 许可区块/盆地在南美非洲覆盖严重不足的问题；tooltip 含产能（百万桶油当量/年）、作业者、投产年份与定位精度 | CC BY 4.0 |
| TZ 浅水区域（0–5 m）`tz-shallow` | NOAA **ETOPO1 0.1°** 四块经度瓦片拼接（`etopo1-world-01deg-lon{0..3}.nc`）→ 3,601×1,351 RGBA WebP 掩膜 | 28,402 个浅水像元（`-5 m ≤ elevation < 0`），文件仅 **21 KB**；取消 0.6° 粗聚合与 0.35° 缓冲扩张，近岸浅水带边界精细准确；按用户要求只表示浅水环境，**不代表项目机会或已批准区块** | 公共领域 |
| 全球地热项目 `geothermal` | Global Energy Monitor — **Global Geothermal Power Tracker 2026-03** 官方 interim map GeoJSON（`ggpt_map_2026-03.geojson`） | 834 条机组记录 → 按 `project-id` 聚合为 **483 个项目位置**；运营中 286 / 在建·规划 146 / 暂停·取消·退役 51；容量为机组容量合计（运营容量与 GEM 2026-03 摘要 16.6 GW 一致） | CC BY 4.0 |
| 全球 CCS 项目 `ccs` | **CCUS Policy Hub 2026-Q2** 公开设施数据 `data/facilities.json`（数据截至 2026-10-28） | 1,110 条记录 → 按同一坐标合并为 **416 个代表点**；运营·建设中 91 / 规划中 302 / 取消·退役·暂停 23；tooltip 含代表项目、合并项目数、估算合计产能（Mtpa）、定位精度（exact / state / country） | CCUS Policy Hub（MIT 代码；记录基于 IEA CCUS Projects Database 2026 + 人工整理，Zenodo 10.5281/zenodo.21110615） |
| 底图 `countries` / `graticule` | 复用 `world-countries-land`（Natural Earth 1:50m）、`world-graticule` | 不占图例；随 6 种风格换色 | 公共领域 |

### CCUS Policy Hub 公网接口

- 设施点位来自公开 `https://liuh886.github.io/ccus-policy-hub/data/facilities.json`；容量规则与总量核对照公开摘要 `https://liuh886.github.io/ccus-policy-hub/data/summary/facilities-distribution.json`（`estimated_capacity > 0` 优先，否则 `announced_capacity_min/max` 中点）：1,110 条记录一致，合并点合计 2,463.4 Mtpa vs 摘要 2,464.4 Mtpa（逐点 0.1 舍入差异）。
- `data/summary/index.json` 为摘要索引；`policies-index.json`、`countries-brief.json` 为政策 / 国家摘要，本图未直接使用；四个地址均验证 200 并已写入 `atlas-data/README.md` 与 Skill 参考。

> 中间产物约束：原始 GOGET 12.6 MB、GEM 1.2 MB、CCUS 2.0 MB、四块 ETOPO 瓦片与历史 OGIM 导出只写入 gitignored `atlas-data/.cache/global-oil-gas/`；仓库仅保留 4 个最终图层（`atlas-data/datasets/global-oil-gas/`，合计约 3.2 MB：油气开采区 2.8 MB、TZ 浅水栅格 21 KB、地热 192 KB、CCS 176 KB）与静态产物。未保留 OGIM 中间导出的 3 GB gpkg 副本，也未复制任何 `D:/2025_New_Business` 内部文件。

## 交互与设计

- **图例 11 项 / 5 段**：底图·海底地形（1）+ 全球油气开采区（3）+ TZ 浅水区域（1）+ 全球地热（3）+ 全球 CCS（3）；1440×900 下高度约 486 px（引擎 `.atlas-legend` max-height 调至 60vh），无内部滚动裁切；移动端 390px 完整显示。
- **底图切换**：`底图 · 海底地形` 复选框关闭后，海面与陆地使用当前样式 token 纯色（例如 `ocean-dark` 深海军蓝 / `atlas-coast` 纸蓝与暖白），标题卡 6 个风格按钮实时重绘 CSS、海洋/陆地、边界、图例与气泡描边；`?style=<id>` 深链。
- **自定义图层开关**：油气、TZ 浅水、地热、CCS 4 个专题图层逐个开关，对应 MapLibre 子图层（symbol 分组 / raster）被设为 `visibility: none` 并可恢复。
- **来源与声明不被遮挡**：引擎将 `.atlas-title-card` 与 `.atlas-bottom`（图例、来源信息卡）z-index 提升到 tooltip 之上（8 > 6），来源说明、数据注记与「示例图集 · 非官方矿权或项目清单」始终展开可见，不被悬停提示或地图图层覆盖。
- **Tooltip 顶层优先**：引擎按 spec 图层顺序选择最上层命中，悬停地热/CCS/油气点符号不会被底下的其他图层遮挡。
- 中 / EN 切换标题、图例、tooltip 与来源；所有注记与图例文本均为 `{zh,en}`。

## 验证（2026-12-21）

- `atlas validate global-oil-gas.spec.json`：PASS（7 图层：2 raster + polygons + lines + 3 symbols；4 新数据集 + 3 既有世界图层）。
- `atlas qa`：**31/31**（1440×900 + 390×844；无外部请求、无页面/控制台错误、11 图例项、面板无裁切、双语切换、风格切换）；报告见 `global-oil-gas-qa-report.json`。
- `atlas export`：**1920×1080**（`global-oil-gas.png` 同源导出）。
- `node scripts/check-global-oil-gas.mjs`：**19/19** 通过：5 个开关（海底地形底图 + 4 专题层）逐个关闭时对应 MapLibre 子图层变 `none` 并恢复；悬停地热符号显示 project tooltip（装机容量 150 MW、3 机组、双循环）；中/EN 标题切换；风格切换 `atlas-coast` 生效；0 页面/控制台错误、0 外部请求、0 失败请求；移动端 390px 无溢出且 5 个开关齐全。
- 目录页 `scripts/check-atlas-catalog.mjs`：**22/22**（作品卡 5、图层 42 / 9 组、数据集 39）；`living-atlas/qa/interactions.mjs`：**44/44**；全量 `node scripts/verify-release.mjs`：**16/16**（含 global-oil-gas QA 与图层开关检查）。
- 上线后复验（GitHub Pages）：`/global-oil-gas/` 200；关闭 `bathymetry` 底图 / 切换 `atlas-coast` 风格可见海陆纯色切换；关闭 `oil-gas` 时 symbol 子图层 `visibility: none` 并恢复；地热 tooltip 正确显示；目录页 42 图层 / 9 组 / 5 作品卡；门户「新作：全球油气图」链接生效；页面/控制台错误 0、外部请求 0、失败请求 0。

## 截图

| 桌面导出（1920×1080） | 桌面 UI（1440×900） | 移动端（390×844） |
| --- | --- | --- |
| ![全球油气图导出](global-oil-gas.jpg) | ![全球油气图桌面](global-oil-gas-ui.jpg) | ![全球油气图移动端](global-oil-gas-mobile.jpg) |

## 已知边界

- GOGET 覆盖 95 国（含南美、非洲、中东、北美、欧洲、亚太），但部分国家（如委内瑞拉、土库曼斯坦等）点位较少或缺失；点位为油气开采区代表点，不是许可区块多边形或完整矿权登记。
- TZ 浅水区域为 ETOPO1 0.1°（赤道约 11 km）栅格掩膜，适合全球尺度；不代表项目机会、许可或航道；近景工程用途请使用更高分辨率水深数据。
- CCUS 项目为同坐标合并代表点，许多坐标为州/省级或国家级近似；合并点产能为组内合计，可能含多个阶段/类型记录；来源含 IEA 派生记录，引用请保留 CCUS Policy Hub 与 IEA 归属。
- 全部内容为公开数据整理展示，不构成投资、许可或工程选址依据。
