# Map Atlas M6 · 中国沿海城市图集（炫技示例，2026-12-19）

把已有的 54 座沿海城市专题数据升级为一张 **Map Atlas 图集示例**：一份数据、一个命名风格、13 个可复用图层包、三张交互图版，以及一个可嵌入图版、支持中英文双向同步的编辑式图集页。

- 线上入口：<https://liuh886.github.io/storytelling-map/coastal-cities/atlas/>
- 独立图版（可 `?lang=en`）：
  - 图版 01 · 经济海岸：`/storytelling-map/coastal-cities/atlas/plates/coastal-china-overview/index.html`
  - 图版 02 · 人口流动：`/storytelling-map/coastal-cities/atlas/plates/coastal-china-people/index.html`
  - 图版 03 · 语言人文：`/storytelling-map/coastal-cities/atlas/plates/coastal-china-culture/index.html`
- 下载：`coastal-cities/atlas/exports/<id>.png`（1920×1080，同源导出）
- 原专题保留为「城市档案版」：`/storytelling-map/coastal-cities/index.html`

![图集首页](page-hero-zh.jpg)

## 交付内容

| 部分 | 路径 | 说明 |
| --- | --- | --- |
| 编辑式图集页 | `coastal-cities/atlas/index.html` | 单文件内联 CSS/JS，无外部字体/请求；首屏 + 图版切换 + 六区卡片 + 发现 + 方法与复用 |
| 三张图版 | `atlas-engine/specs/pilots/coastal-china-{overview,people,culture}.spec.json` | 同一数据集与 `atlas-coast` 风格的不同图层栈 |
| 静态图版 | `coastal-cities/atlas/plates/<id>/`、`assets/` | 共享引擎资源，路径改写为 `../../assets/`，总大小约 9.76 MB |
| 数据准备 | `atlas-data/scripts/extract_legacy_coastal_data.mjs`、`prepare_coastal_china.py` | 从旧专题抽取 54 城数据 → 双语 GeoJSON/WebP；分阶段可复现 |
| 数据集 | `atlas-data/datasets/coastal-china/` | 10 个新登记数据集（`atlas-data/registry.json` 共 35 个） |
| 图层包 | `atlas-layers/registry.json` | 13 个新包（`atlas-layers` 共 38 个） |
| 双语 iframe 桥 | `atlas-engine/src/engine/browser/main.js`、`style.css` | `atlas-locale` / `atlas-set-locale` postMessage；图例 `max-height: 54vh` |
| 技能沉淀 | `skills/map-atlas/references/showcase-coastal-china.md` | 可复用的图集做法与排障经验 |
| 门户 | `index.html`、`living-atlas/qa/interactions.mjs` | 沿海卡片主 CTA 指向图集页，保留城市档案版；交互联测增加链接断言 |

## 数据与图版

数据集（全部本地登记、带 sha256）：`coastal-china-cities`（54 面）、`coastal-china-points`（54 点）、`coastal-china-flows`（18 条弧线）、`coastal-china-base-labels`（12 标签）、`coastal-china-economy-labels`（9 标注）、`coastal-china-people-labels`（9 标注）、`coastal-china-culture-labels`（12 标注）、`china-provinces-50m`（29 面）、`china-coast-graticule-2deg`（30 线）、`china-coast-bathymetry`（ETOPO1 0.05° WebP，约 95 KB）。

- **图版 01 · 经济海岸**（`coastal-china-overview`）：ETOPO1 海底地形 + 省级边界 + 经纬网 + GDP 四级分级着色 + 行政中心 + 18 条弧线流 + 9 个龙头城市标注；`style: atlas-coast`。
- **图版 02 · 人口流动**（`coastal-china-people`）：人口趋势分类面 + 人口气泡聚类（deck.gl ScatterplotLayer）+ 两档流线 + 9 个代表城市标注。
- **图版 03 · 语言人文**（`coastal-china-culture`）：12 类汉语方言区分类面 + 行政中心符号 + 12 个方言代表城市引线标注。
- 关键数字：54 城、11 个省级行政区、6 大片区、GDP 合计 448,153 亿元（44.82 万亿元）、常住人口 32,740 万人（3.27 亿）、陆域 444,810 km²；GDP 十强占 55.2%（24.74 万亿元）；强流入 6 城；偏老/深度老龄化 20 城；12 个方言区。

### 数据说明与边界

- 城市统计数据、趋势分级、年龄结构与方言归属沿用仓库 `coastal-cities` 专题的公开资料汇编（2025 年统计公报 / 年鉴口径）；“常住人口增减趋势”“年龄结构”是原专题研判分级，非普查数值；“主要人口流入走廊”为示意联系，不是精确 OD 流量。
- 地理数据：NOAA ETOPO1（公共领域）、Natural Earth 1:50m（公共领域）；省界/国界与旧专题城市边界为简化几何。
- 全部为离线静态构建，不请求外部瓦片、不使用商业底图密钥；示例图集，非官方统计发布。
- 未引入任何 `D:/2025_New_Business` 内部原件、报价或 NDA 内容。

## 页面设计与交互

![图版 02 · 人口流动嵌入效果](page-plate-people.jpg)

- 视觉：沿用 `atlas-coast` 色板（纸蓝 `#edf3f4`、暖白 `#fffdf8`、墨 `#1f303a`、青 `#1f6f8a`、金 `#a5761a`、印泥红 `#b23a2b`），衬线标题 + 无衬线正文 + 细颗粒纸纹；满幅图版卡（`min(1440px, 100vw - 32px)`）比正文栏更宽，保持图版设计比例。
- 图版浏览：三枚可键盘切换的 tab；切换时更新标题、读图要点、图层栈、全屏链接、PNG 下载链接与移动端缩略图。
- 语言：页头中/EN 切换同步 `html lang`、标题、URL `?lang=en`、localStorage 与 iframe 语言；在图版标题卡内切换语言会通过 `atlas-locale` 反向同步整页（不重载地图）。
- 移动端：`≤1279px` 隐藏 iframe、显示缩略图卡片并链接到独立图版；`390px` 下无横向溢出，按钮 ≥44px。
- 可访问性：skip link、tablist/tab 键盘方向键、`:focus-visible`、`aria-pressed`、`prefers-reduced-motion` 关闭入场动画。

| 证据 | 内容 |
| --- | --- |
| `page-hero-zh.jpg` / `page-hero-en.jpg` | 中英文首屏 |
| `coastal-china-overview.jpg` / `-people.jpg` / `-culture.jpg` | 三张 1920×1080 导出缩略图（1200×675） |
| `page-plate-people.jpg` / `page-plate-culture.jpg` | 图版页内嵌截图 |
| `page-regions.jpg` / `page-findings.jpg` / `page-craft.jpg` | 六区卡片、数字发现、方法与复用 |
| `page-mobile.jpg` | 390px 移动端回退 |
| `*-qa-report.json` | 三张图版的 `atlas qa` 报告 |

## 验证（2026-12-19，实际运行结果）

- `npm test --prefix atlas-engine`：**29/29** 通过。
- 三张图版 `atlas qa`：各 **29/29** 通过（1440×900 + 390×844，0 外部请求、0 页面/控制台错误、图例数量、面板适配、双语切换），报告见本目录。
- 三张图版 `atlas export`：均 **1920×1080**。
- 页面交互脚本（`atlas-output/coastal-atlas-work/capture_atlas_page.mjs`，本地 Chrome）：
  - 首屏 iframe `1406×922`，图例 `clientHeight = scrollHeight = 462` 无截断；页面 1440 宽无横向溢出（文档高 4814px）。
  - 切换到人口/语言图版重新加载 iframe 成功；语言初始 `zh`。
  - 页面点击 EN：`html data-lang=en`、标题变英文、iframe locale 变 `en`；在图版标题卡点击「中」：整页回到 `zh`、iframe locale `zh`。
  - 图层复选框切换：`bathymetry true → false`。
  - 控制台/页面错误 `[]`；外部请求 **0**。
  - 移动端 390px：iframe 隐藏、缩略图回退可见、无横向溢出、无错误；深链 `?lang=en`：页面与 iframe 均为 `en`。
  - 宽度扫描（1201/1280/1366/1440/1920）：`1280+` 图版内无标签与图例/来源卡重叠；`<1280` 使用静态缩略图回退。
- `node living-atlas/qa/interactions.mjs`：**40/40** 通过（新增 coastal atlas / pilots / 档案版链接与 200 检查）。
- 门户 1440 / 390 截图无横向溢出、无页面错误。
- 上线后复验（GitHub Pages，Playwright）：页面与三张图版、`data/map.json`、导出 PNG 均 200；iframe `1406×922`、首屏中文 locale；页面切 EN 后 iframe 同步 `en`；切到人口图版（`?lang=en`，9 图层）正常加载；在图版标题卡切回「中」后整页同步 `zh`；文化图版 PNG 下载返回 200（1,026,178 bytes）；控制台/页面错误 `[]`，外部请求 **0**。

## 复现

```bash
python atlas-data/scripts/prepare_coastal_china.py all
for s in coastal-china-overview coastal-china-people coastal-china-culture; do
  node atlas-engine/bin/atlas.mjs build  "atlas-engine/specs/pilots/$s.spec.json" --out atlas-output
  node atlas-engine/bin/atlas.mjs export "atlas-engine/specs/pilots/$s.spec.json" --out atlas-output
  node atlas-engine/bin/atlas.mjs qa     "atlas-engine/specs/pilots/$s.spec.json" --out atlas-output
done
# 静态图版与缩略图由 atlas-data/scripts/stage_coastal_atlas.py 复制到 coastal-cities/atlas/
```

方法沉淀见 [`skills/map-atlas/references/showcase-coastal-china.md`](../../../skills/map-atlas/references/showcase-coastal-china.md)。
