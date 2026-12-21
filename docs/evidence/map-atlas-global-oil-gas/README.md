# Global Oil, Gas & Energy Transition Map · 全球油气与能源转型图（2026-12-21）

一张面向全球尺度的可开关叠加能源图：**海底地形底图（ETOPO1 0.1°，行距预校正） + 4 个默认开启的核心专题图层**（GEM 全球油气开采区 / ETOPO1 0.1° TZ 浅水区域 / GEM 全球地热 / CCUS Policy Hub 全球 CCS），另加 **3 个默认关闭的专业图层**（NASA 全球灯光 2012 / OWID 全球碳排放强度 2022 / 全球碳流向·净贸易隐含碳配对示意）。全部可在左侧图层面板 / 设置面板独立开关与拖动重排；支持中英文、9 种底图风格、4 种投影（墨卡托 / 三维地球 / 等距圆柱 / 等积圆柱）、经纬网、指北针、比例尺、坐标读数与可折叠来源卡（首次打开呈现，随后自动折叠并记住状态）。

- 线上：<https://liuh886.github.io/storytelling-map/global-oil-gas/>
- 规格：`atlas-engine/specs/pilots/global-oil-gas.spec.json`（`style: ocean-dark`，`styleSwitcher: true`；设置面板对所有地图默认启用）
- 数据准备：`atlas-data/scripts/prepare_global_oil_gas.py`、`prepare_global_layers.py`（灯光 / 碳排放强度 / 碳流向）、`prepare_europe_atlas.py world registry`（全球海底地形）
- 静态发布：`atlas-data/scripts/stage_global_oil_gas.py` → `global-oil-gas/`
- 浏览器检查：`scripts/check-global-oil-gas.mjs`（39 项）

![全球油气与能源转型图（1920×1080）](global-oil-gas.jpg)

## 图层与数据来源

| 图层（图例可开关） | 数据 / 来源 | 规模与口径 | 许可 |
| --- | --- | --- | --- |
| **底图 · 海底地形** `bathymetry` | `tz-bathymetry-world`（NOAA ETOPO1 **0.1°** 四块经度瓦片，80°S–84°N，3601×3093 WebP，约 556 KB，bounds `-180.05,-80.05,180.05,84.05`） | **已按 Web Mercator 行距重采样并使用像素边缘 bounds**，修正此前 0.2° 等距纬度栅格被 MapLibre image source 沿墨卡托线性拉伸导致的海岸线错位与“阴影”赝象；海洋显示、陆地透明，柔和海洋地形晕渲；1 个图例项；取消勾选后移除水深栅格，海面 / 陆地改用当前风格 token 纯色 | 公共领域 |
| 全球油气区块（开采区）`oil-gas` | Global Energy Monitor — **Global Oil & Gas Extraction Tracker (GOGET) 2026-03** 官方 interim map GeoJSON（`goget_map_2026-03.geojson`） | 7,673 条 → **7,454 个油气开采区**（排除 213 条 `not found`、6 条地下储气库），覆盖 **94 国**（原始快照 95 国；Spain 仅出现在已排除的 `not found` 记录中）；按运营中 6,481 / 发现·开发中 685 / 停产·取消·废弃 288 分类；含南美（哥伦比亚 284、阿根廷 203、巴西 164、委内瑞拉 137）与非洲（尼日利亚 264、埃及 86、安哥拉 75、阿尔及利亚 52、利比亚 50），解决 OGIM 许可区块/盆地在南美非洲覆盖严重不足的问题；tooltip 含产能（百万桶油当量/年）、作业者、投产年份与定位精度 | CC BY 4.0 |
| TZ 浅水区域（0–5 m）`tz-shallow` | NOAA **ETOPO1 0.1°** 四块经度瓦片拼接（`etopo1-world-01deg-lon{0..3}.nc`）→ 3,601×1,919 RGBA WebP 掩膜（Web Mercator 行距预校正） | 28,402 个浅水像元（`-5 m ≤ elevation < 0`），无损 WebP 约 **22 KB**；取消 0.6° 粗聚合与 0.35° 缓冲扩张，近岸浅水带边界贴合矢量海岸线；按用户要求只表示浅水环境，**不代表项目机会或已批准区块** | 公共领域 |
| 全球地热项目 `geothermal` | Global Energy Monitor — **Global Geothermal Power Tracker 2026-03** 官方 interim map GeoJSON（`ggpt_map_2026-03.geojson`） | 834 条机组记录 → 按 `project-id` 聚合为 **483 个项目位置**；运营中 286 / 在建·规划 146 / 暂停·取消·退役 51；容量为机组容量合计（运营容量与 GEM 2026-03 摘要 16.6 GW 一致） | CC BY 4.0 |
| 全球 CCS 项目 `ccs` | **CCUS Policy Hub 2026-Q2** 公开设施数据 `data/facilities.json`（数据截至 2026-10-28） | 1,110 条记录 → 按同一坐标合并为 **416 个代表点**；运营·建设中 91 / 规划中 302 / 取消·退役·暂停 23；tooltip 含代表项目、合并项目数、估算合计产能（Mtpa）、定位精度（exact / state / country） | CCUS Policy Hub（MIT 代码；记录基于 IEA CCUS Projects Database 2026 + 人工整理，Zenodo 10.5281/zenodo.21110615） |
| 全球灯光 `night-lights`（**默认关闭**） | NASA Earth Observatory — **Earth at Night 2012** 全球夜景（公共领域）→ 暖色透明 RGBA WebP，投影变体 2400×2392 / 2400×1133 / 2400×1522 | 透明度由亮度与暖色通道提取，叠在深色海底地形上突出城市群与能源活动；非实时数据 | 公共领域 |
| 全球碳排放强度 `carbon-intensity`（**默认关闭**） | Our World in Data — CO2 and Greenhouse Gas Emissions（CC BY 4.0，Global Carbon Budget）`co2_per_gdp`（kg CO₂/国际元 PPP，最新 **2022** 年）；Natural Earth 1:50m 国界 | 241 个政区面中 164 国有强度值，5 档分位着色、其余灰色无数据；tooltip 附人均 CO₂、总排放、净贸易隐含碳；台湾中文标签为“台湾” | CC BY 4.0 / Natural Earth 公共领域 |
| 全球碳流向 `carbon-flows`（**默认关闭**） | OWID / Global Carbon Budget **2024** `trade_co2` 净贸易隐含碳（消费端 − 生产端），按最小地理距离在净出口国与净进口国间配对，取前 36 条弧线分 4 档线宽 | 头部走廊：中国→美国 518.5、中国→日本 183.5、俄罗斯→德国 182.3、中国→英国 176.7、中国→法国 137.4、印度→意大利 120.6 Mt CO₂ 等；**示意配对，非逐双边贸易统计或 MRIO 结果**，详情见 tooltip 与注记 | CC BY 4.0 |
| 底图 `countries` / `graticule` | 复用 `world-countries-land`（Natural Earth 1:50m）、`world-graticule` | 左侧图层面板显示 `countries`，经纬网在设置面板开关；随 9 种风格换色 | 公共领域 |

### CCUS Policy Hub 公网接口

- 设施点位来自公开 `https://liuh886.github.io/ccus-policy-hub/data/facilities.json`；容量规则与总量核对照公开摘要 `https://liuh886.github.io/ccus-policy-hub/data/summary/facilities-distribution.json`（`estimated_capacity > 0` 优先，否则 `announced_capacity_min/max` 中点）：1,110 条记录一致，合并点合计 2,463.4 Mtpa vs 摘要 2,464.4 Mtpa（逐点 0.1 舍入差异）。
- `data/summary/index.json` 为摘要索引；`policies-index.json`、`countries-brief.json` 为政策 / 国家摘要，本图未直接使用；四个地址均验证 200 并已写入 `atlas-data/README.md` 与 Skill 参考。

> 中间产物约束：原始 GOGET 12.6 MB、GEM 1.2 MB、CCUS 2.0 MB、四块 ETOPO 0.1° 瓦片（TZ 浅水与全球地形各一份）与历史 OGIM 导出只写入 gitignored 缓存（`atlas-data/.cache/global-oil-gas/`、`atlas-data/.cache/europe-atlas/`）；仓库仅保留 4 个最终专题图层（`atlas-data/datasets/global-oil-gas/`，合计约 3.2 MB：油气开采区 2.8 MB、TZ 浅水栅格 22 KB、地热 192 KB、CCS 176 KB）与既有世界底图数据集（海底地形 556 KB、国界、经纬网）。未保留 OGIM 中间导出的 3 GB gpkg 副本，也未复制任何 `D:/2025_New_Business` 内部文件。

## 交互与设计

- **左侧图层面板 + 图例页签**：左侧默认只列出 8 个图层行（可开关、拖动手柄或 ↑/↓ 调整叠放顺序，8 行紧凑高度约 316 px），不再铺陈符号/色阶；「图例」页签保留 22 项图例（8 段，含无数据项），按需查看。底图海底地形开关移入设置面板「底图图层」，经纬网开关位于「地图元素」。
- **底图切换**：设置面板「底图风格」提供 9 张风格卡片（新增蓝图、地形图志、素墨），实时重绘 CSS、海洋/陆地、边界、图例与气泡描边，并同步 `?style=<id>` 深链；「底图图层」可开关海底地形，关闭后海面与陆地使用当前风格 token 纯色。
- **地图设置面板（2026-12-22 升级）**：右上角工具栏含设置齿轮、指北针、缩放 ±、全屏与重置视图，下方为实时比例尺；设置面板支持 **4 种投影**（墨卡托 / 三维地球 / 等距圆柱 / 等积圆柱）、9 种底图风格、底图图层（海底地形）、经纬网、指北针、比例尺、坐标读数与恢复默认设置；左侧图层可拖动重排并同步 MapLibre 叠放顺序；右下角来源与说明卡首次打开展开，随后自动折叠为「声明徽标 + 来源与说明」紧凑条并记忆状态，也可随时手动展开/收起。
- **栅格投影修正**：原 0.2° ETOPO1 海底地形按等距纬度行存储，MapLibre `image` source 却在角点间按 Web Mercator Y 线性贴图，导致全球范围（80°S–84°N）中低纬偏移可达 10–25°，表现为海岸线旁的“阴影 / 重影”。现所有栅格由准备脚本先重采样到 Web Mercator 行距并使用像素边缘 bounds；全球海底地形升级为 0.1° 四瓦片（3601×3093），TZ 浅水掩膜与欧洲 / 中国近海地形、热流栅格同步修正，墨卡托与三维地球投影下均与海岸线对齐。
- **自定义图层开关**：油气、TZ 浅水、地热、CCS 4 个专题图层逐个开关，对应 MapLibre 子图层（symbol 分组 / raster）被设为 `visibility: none` 并可恢复。
- **来源与声明不被遮挡**：`.atlas-title-card` 与 `.atlas-bottom` z-index 高于 tooltip（8 > 6）；来源卡折叠时仍固定显示「示例图集 · 非官方矿权或项目清单」徽标与展开按钮，展开后可读全部来源、注记与声明。
- **Tooltip 顶层优先**：引擎按 spec 图层顺序选择最上层命中，悬停地热/CCS/油气点符号不会被底下的其他图层遮挡。
- 中 / EN 切换标题、图例、tooltip 与来源；所有注记与图例文本均为 `{zh,en}`。

## 验证（2026-12-21）

- `atlas validate global-oil-gas.spec.json`：PASS（7 图层：2 raster + polygons + lines + 3 symbols；4 新数据集 + 3 既有世界图层）。
- `atlas qa`：**33/33**（1440×900 + 390×844；无外部请求、无页面/控制台错误、22 图例项、面板无裁切、双语切换、风格切换、设置面板 / 投影 / 底图 / 经纬网 / 指北针检查）；报告见 `global-oil-gas-qa-report.json`。
- `atlas export`：**1920×1080**（`global-oil-gas.png` 同源导出）。
- `node scripts/check-global-oil-gas.mjs`：**39/39** 通过：9 个图层开关（含 3 个默认关闭的新图层）逐个切换并恢复对应 MapLibre 子图层；新图层默认关闭；22 项图例；9 个底图风格按钮；设置面板开关与 4 种投影切换（含等距圆柱 / 等积圆柱及对应栅格变体）；底图风格重绘；经纬网、指北针、比例尺、坐标、恢复默认；来源卡折叠/展开；图层 / 图例页签切换；键盘重排图层并同步 MapLibre 层序；悬停地热符号 tooltip；中/EN 切换；移动端 390px 无溢出、9 个开关与设置面板在视口内；0 错误 / 0 外部请求 / 0 失败请求。
- 目录页 `scripts/check-atlas-catalog.mjs`：**22/22**（作品卡 5、图层 42 / 9 组、数据集 39）；`living-atlas/qa/interactions.mjs`：**44/44**；全量 `node scripts/verify-release.mjs`：**16/16**（含 global-oil-gas QA 与图层开关检查）。
- 投影对齐专项：修复前欧洲视角可见北海陆架与 TZ 浅水带大幅偏北、远离海岸；修复后北海浅滩紧贴英国 / 荷兰 / 丹麦海岸，TZ 浅水 0–5 m 像元沿中国与欧洲海岸线连续分布（见 `docs/evidence/map-atlas-controls/bathymetry-aligned-europe.jpg`）。
- 上线后复验（GitHub Pages，Playwright，`--disable-http2`）：`/global-oil-gas/` 200；线上 `data/map.json` 的海底地形 bounds 为 `[-180.05,-80.05,180.05,84.05]`、图例为 `ETOPO1 0.1°`；工具栏 6 控件、设置面板（2 投影 / 6 风格 / 4 开关）、墨卡托 ↔ 三维地球切换、底图风格切换、恢复默认清空 URL 全部通过；0 页面错误 / 0 失败请求；目录页 42 图层 / 5 作品卡；沿海图版已载入设置面板与新的中国近海地形 bounds。详见 `docs/evidence/map-atlas-controls/README.md` 与 `live-verify.txt`。

## 截图

| 桌面导出（1920×1080） | 桌面 UI（1440×900） | 移动端（390×844） |
| --- | --- | --- |
| ![全球油气图导出](global-oil-gas.jpg) | ![全球油气图桌面](global-oil-gas-ui.jpg) | ![全球油气图移动端](global-oil-gas-mobile.jpg) |

## 已知边界

- GOGET 最终图层覆盖 94 国（原始快照 95 国），含南美、非洲、中东、北美、欧洲、亚太，但部分国家（如委内瑞拉、土库曼斯坦等）点位较少或缺失；点位为油气开采区代表点，不是许可区块多边形或完整矿权登记。
- TZ 浅水区域为 ETOPO1 0.1°（赤道约 11 km）栅格掩膜，适合全球尺度；不代表项目机会、许可或航道；近景工程用途请使用更高分辨率水深数据。
- CCUS 项目为同坐标合并代表点，许多坐标为州/省级或国家级近似；合并点产能为组内合计，可能含多个阶段/类型记录；来源含 IEA 派生记录，引用请保留 CCUS Policy Hub 与 IEA 归属。
- 全部内容为公开数据整理展示，不构成投资、许可或工程选址依据。
