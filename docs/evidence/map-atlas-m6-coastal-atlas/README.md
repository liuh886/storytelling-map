# Map Atlas M6 · 中国沿海城市图集（炫技示例，2026-12-19）

把已有的 54 座沿海城市专题数据升级为一张 **Map Atlas 图集示例**：一份数据、一个命名风格、13 个可复用图层包、三张交互图版、6 种可实时切换的底图风格，以及一个内嵌图版、支持中英文与风格双向同步、并完整保留 54 城丰富档案的编辑式图集页。

- 线上入口：<https://liuh886.github.io/storytelling-map/coastal-cities/atlas/>
- 独立图版（可 `?lang=en&style=ocean-dark`）：
  - 图版 01 · 经济海岸：`/storytelling-map/coastal-cities/atlas/plates/coastal-china-overview/index.html`
  - 图版 02 · 人口流动：`/storytelling-map/coastal-cities/atlas/plates/coastal-china-people/index.html`
  - 图版 03 · 语言人文：`/storytelling-map/coastal-cities/atlas/plates/coastal-china-culture/index.html`
- 下载：`coastal-cities/atlas/exports/<id>.png`（1920×1080，同源导出）
- 原专题保留为「城市档案版」：`/storytelling-map/coastal-cities/index.html`

![图集首页](page-hero-zh.jpg)

## 交付内容

| 部分 | 路径 | 说明 |
| --- | --- | --- |
| 编辑式图集页 | `coastal-cities/atlas/index.html` | 单文件内联 CSS/JS，无外部字体/请求；首屏 + 图版（风格条/图层开关/双语）+ 六区 + **54 城完整档案** + 发现 + 方法与复用 |
| 三张图版 | `atlas-engine/specs/pilots/coastal-china-{overview,people,culture}.spec.json` | 同一数据集与 `atlas-coast` 默认风格；`styleSwitcher: true` |
| 静态图版 | `coastal-cities/atlas/plates/<id>/`、`assets/` | 共享引擎资源，路径改写为 `../../assets/`，总大小约 10.1 MB |
| 城市档案数据 | `coastal-cities/atlas/data/dossiers.json` | 54 城 / 111 位人物 / 125 件里程碑（约 196 KB，由 `prepare_coastal_china.py dossiers` 生成） |
| 数据准备 | `atlas-data/scripts/extract_legacy_coastal_data.mjs`、`prepare_coastal_china.py`、`stage_coastal_atlas.py` | 抽取旧专题数据 → 双语 GeoJSON/WebP + 档案 JSON；分阶段可复现 |
| 数据集 | `atlas-data/datasets/coastal-china/` | 10 个新登记数据集（`atlas-data/registry.json` 共 35 个） |
| 图层包 | `atlas-layers/registry.json` | 13 个新包（`atlas-layers` 共 38 个） |
| 运行时风格切换 | `atlas-engine/src/engine/build.mjs`、`browser/main.js`、`style.css`、schema | `styleSwitcher` + `theme.options` + `layer.styleVariants`；`?style=`、`setStyle()`、`atlas-set-style` / `atlas-style` 消息；标题卡风格按钮组 |
| 双语/风格 iframe 桥 | `atlas-engine/src/engine/browser/main.js` | `atlas-locale` / `atlas-set-locale`、`atlas-style` / `atlas-set-style`、`atlas-ready` |
| 技能沉淀 | `skills/map-atlas/references/showcase-coastal-china.md`、`atlas-styles/README.md`、`styles.md` | 图集做法、运行时风格切换与排障经验 |
| 门户/测试 | `index.html`、`living-atlas/qa/interactions.mjs`、`atlas-engine/tests/styles.test.mjs` | 沿海卡片指向图集页；30 项单元测试；交互联测 40 项 |

## 数据与图版

数据集（全部本地登记、带 sha256）：`coastal-china-cities`（54 面）、`coastal-china-points`（54 点）、`coastal-china-flows`（18 条弧线）、`coastal-china-base-labels`（12 标签）、`coastal-china-economy-labels`（9 标注）、`coastal-china-people-labels`（9 标注）、`coastal-china-culture-labels`（12 标注）、`china-provinces-50m`（29 面）、`china-coast-graticule-2deg`（30 线）、`china-coast-bathymetry`（ETOPO1 0.05° WebP，约 95 KB）。

- **图版 01 · 经济海岸**（`coastal-china-overview`）：ETOPO1 海底地形 + 省级边界 + 经纬网 + GDP 四级分级着色 + 行政中心 + 18 条弧线流 + 9 个龙头城市标注；`style: atlas-coast`。
- **图版 02 · 人口流动**（`coastal-china-people`）：人口趋势分类面 + 人口气泡聚类（deck.gl ScatterplotLayer）+ 两档流线 + 9 个代表城市标注。
- **图版 03 · 语言人文**（`coastal-china-culture`）：12 类汉语方言区分类面 + 行政中心符号 + 12 个方言代表城市引线标注。
- **6 种可切换底图风格**：`atlas-coast` 图志·浅滩（默认）、`atlas-warm` 图志·暖纸、`silk` 绢本、`neutral` 素笺、`ocean-dark` 墨海、`ocean-light` 冰海。Token 绑定的省界、国界、经纬网、城市描边与面板 CSS 同步换色；数据驱动的专题配色保持语义不变。
- 关键数字：54 城、11 个省级行政区、6 大片区、GDP 合计 448,153 亿元（44.82 万亿元）、常住人口 32,740 万人（3.27 亿）、陆域 444,810 km²；GDP 十强占 55.2%（24.74 万亿元）；强流入 6 城；偏老/深度老龄化 20 城；12 个方言区。

### 完整保留的城市档案

`coastal-cities/atlas/data/dossiers.json` 由旧专题数据直接生成，**54 城均包含**：

- 六项基础指标（常住人口、陆域面积、GDP、增速、人均 GDP、地均 GDP）与三次产业结构条；四座城市保留原专题的 GDP 约数标注，漳州保留原统计口径说明。
- **增速最快 Top 5 / 增速最慢 Top 3** 细分行业、指标描述、代表性企业（项目），以及原专题的规模与口径背景；不足 3 条时保留“不凑数”说明。
- 竞争优势护城河（三句话）、最大的风险（原专题研判文本）。
- **111 位有名人物**（生卒 / 年代、简介、完整故事）与 **125 件发展里程碑**（年份排序、事件、完整故事、重要事件标记，含 6 条 `EXTRA_MILES`）。
- 英文城市名、省份、片区、方言组、趋势、年龄与行政层级标签；**原始叙述文本保留中文表述**，EN 模式下在档案面板内明确提示，不编造翻译。
- 交互：搜索（城市 / 省份 / 方言 / 人物名 / 事件）、六片区筛选、按 GDP / 人口 / 人均 / 增速 / 自北向南排序、沿海岸前后切换、四个分页（属性 / 人口 / 有名人物 / 里程碑）、原生 `<details>` 折叠展开故事；深链 `?city=汕头&dtab=milestones`，并链接回原档案版对应城市分页。

### 数据说明与边界

- 城市统计数据、趋势分级、年龄结构、方言归属与城市档案（产业、代表企业、护城河、风险、人物与里程碑故事）沿用仓库 `coastal-cities` 专题的公开资料汇编（2025 年统计公报 / 年鉴口径）；“常住人口增减趋势”“年龄结构”是原专题研判分级，非普查数值；“主要人口流入走廊”为示意联系，不是精确 OD 流量。
- 地理数据：NOAA ETOPO1（公共领域）、Natural Earth 1:50m（公共领域）；省界/国界与旧专题城市边界为简化几何。
- 全部为离线静态构建，不请求外部瓦片、不使用商业底图密钥；示例图集，非官方统计发布。
- 未引入任何 `D:/2025_New_Business` 内部原件、报价或 NDA 内容。

## 页面设计与交互

![图版页与风格条](page-plates-zh.jpg)

- 视觉：沿用 `atlas-coast` 色板（纸蓝 `#edf3f4`、暖白 `#fffdf8`、墨 `#1f303a`、青 `#1f6f8a`、金 `#a5761a`、印泥红 `#b23a2b`），衬线标题 + 无衬线正文 + 细颗粒纸纹；满幅图版卡（`min(1440px, 100vw - 32px)`）比正文栏更宽，保持图版设计比例。
- 图版浏览：三枚可键盘切换的 tab；**风格条**列出 6 种底图风格并即时重绘 iframe 地图；动态标题、读图要点、图层栈、全屏/PNG 链接与移动端缩略图同步更新。
- 地图内风格切换：地图标题卡内也有一排风格按钮；在页面切换风格会通过 `postMessage` 下发，在地图内切换会反向同步页面风格条与 `?style=` 深链，不重载 iframe。
- 城市档案：双栏浏览器（286px 列表 + 详情面板）；桌面列表固定高度滚动，窄屏堆叠并让列表/分页横向可滚动；所有内容来自 `dossiers.json`。
- 语言：页头中/EN 切换同步 `html lang`、标题、URL `?lang=en`、localStorage 与 iframe 语言；图版标题卡内切换语言会反向同步整页；档案 UI 标签、城市名、指标单位与分类全部随语言切换，原始叙述保留中文并加说明。
- 移动端：`≤1279px` 隐藏 iframe 与风格条、显示缩略图卡片并链接到独立图版（独立图版内仍可在标题卡切换 6 种风格与语言）；`390px` 下无横向溢出，按钮 ≥44px。
- 可访问性：skip link、tablist 键盘方向键、`:focus-visible`、`aria-pressed`、`aria-selected`、`aria-live`、原生 `<details>`、`prefers-reduced-motion` 关闭入场动画。

| 证据 | 内容 |
| --- | --- |
| `page-hero-zh.jpg` / `page-hero-en.jpg` | 中英文首屏 |
| `page-plates-zh.jpg` / `page-plates-en.jpg` | 图版区：风格条 + 地图标题卡风格按钮组 |
| `page-style-ocean-dark.jpg` / `page-style-atlas-warm.jpg` | 运行时切换至墨海 / 图志·暖纸后的整页效果 |
| `coastal-china-overview.jpg` / `-people.jpg` / `-culture.jpg` | 三张 1920×1080 导出缩略图（1200×675） |
| `page-plate-people.jpg` / `page-plate-culture.jpg` | 图版 02 / 03 页内嵌截图 |
| `page-dossier-overview.jpg` | 城市档案 · 上海属性页（六项指标、产业结构、最快/最慢行业、护城河、风险） |
| `page-dossier-figures.jpg` / `page-dossier-milestones.jpg` | 有名人物故事展开 / 汕头里程碑与重要事件故事展开 |
| `page-dossier-en.jpg` | 英文模式下的城市档案（标签英文、原始叙述中文提示） |
| `page-regions.jpg` / `page-findings.jpg` / `page-craft.jpg` | 六区卡片、数字发现、方法与复用 |
| `page-mobile-hero.jpg` / `page-mobile-dossier.jpg` | 390px 首屏与档案浏览器 |
| `*-qa-report.json` | 三张图版最新的 `atlas qa` 报告（31/31） |

## 验证（2026-12-19，实际运行结果）

- `npm test --prefix atlas-engine`：**30/30** 通过（新增 `styleSwitcher embeds all map styles and token-bound layer variants`）。
- 三张图版 `atlas qa`：各 **31/31** 通过（1440×900 + 390×844；0 外部请求、0 页面/控制台错误、图例数量、面板适配、双语切换、**风格切换**），报告见本目录。
- 三张图版 `atlas export`：均 **1920×1080**（标题卡包含风格按钮组）。
- 回归：`europe-tz` QA **29/29**、`world-tz-overlay` QA **16/16** 仍通过。
- 页面交互脚本（`atlas-output/coastal-atlas-work/verify_page_v2.mjs`，本地 Chrome）：
  - 初始：iframe `?lang=zh&style=atlas-coast`，locale `zh`，style `atlas-coast`；城市档案默认上海，列表 54 行，计数「显示 54 / 54 座城市」。
  - 页面风格条点「墨海」：iframe `getStyle()` 与 `data-theme` 均为 `ocean-dark`，`--atlas-surface` → `#0d1b2a`、`--atlas-bg` → `#06111e`，页面按钮 `aria-pressed=true`，URL → `?style=ocean-dark`。
  - 在图版标题卡点「图志·暖纸」：iframe → `atlas-warm`，页面风格条「图志·暖纸」高亮，URL → `?style=atlas-warm`；切回默认恢复 `atlas-coast`。
  - 城市档案：点深圳 → 标题「深圳 Shenzhen」，标签含「三万亿级 / 计划单列市 / 粤语·普通话（移民城市）/ 强流入 / 年轻」；人物页 2 人，邓小平故事可展开；搜索「汕头」→ 1/54，里程碑 3 条，2000 年重要事件展开 4 段故事；搜索「鲁迅」→ 上海、绍兴 2 城；筛选「粤港澳」→ 14 城首项深圳；按自北向南排序 → 首项潮州。
  - 切 EN：页面 `data-lang=en`，iframe locale `en`，档案标题 `Shenzhen 深圳`、计数 `Showing 54 of 54 cities`、分页与片区按钮英文、显示原始中文叙述提示。
  - 深链 `?lang=en&city=汕头&dtab=milestones&style=ocean-dark`：页面 `en`、风格条选中 `ocean-dark`、城市 汕头、分页 Milestones（3 条）、iframe style `ocean-dark` / locale `en`；错误 `[]`、外部请求 0。
  - 移动端 390px：无横向溢出，风格条与 iframe 隐藏，城市列表单列滚动，无错误。
  - 全程控制台/页面错误 `[]`，外部请求 **0**，失败请求 **0**。
- 宽度扫描（1201/1280/1366/1440/1920）：`1280+` 图版内无标签与图例/来源卡重叠；`<1280` 使用静态缩略图回退。
- `node living-atlas/qa/interactions.mjs`：**40/40** 通过（新增 coastal atlas / pilots / 档案版链接与 200 检查）。
- 门户 1440 / 390 截图无横向溢出、无页面错误。
- 上线后复验（GitHub Pages，Playwright）：页面与三张图版、`data/dossiers.json`、`data/map.json`、导出 PNG 均 200；页面风格条切墨海与图版标题卡切暖纸双向同步；城市档案搜索/分页/展开与深链正常；控制台/页面错误 `[]`、外部请求 **0**。

## 复现

```bash
python atlas-data/scripts/prepare_coastal_china.py all
npm test --prefix atlas-engine
for s in coastal-china-overview coastal-china-people coastal-china-culture; do
  node atlas-engine/bin/atlas.mjs build  "atlas-engine/specs/pilots/$s.spec.json" --out atlas-output
  node atlas-engine/bin/atlas.mjs export "atlas-engine/specs/pilots/$s.spec.json" --out atlas-output
  node atlas-engine/bin/atlas.mjs qa     "atlas-engine/specs/pilots/$s.spec.json" --out atlas-output
done
python atlas-data/scripts/stage_coastal_atlas.py
```

方法沉淀见 [`skills/map-atlas/references/showcase-coastal-china.md`](../../../skills/map-atlas/references/showcase-coastal-china.md)。
