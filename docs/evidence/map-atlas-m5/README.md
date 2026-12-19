# Map Atlas M5 · 可叠加图层与欧洲图集三张示范地图（2026-12-19）

本阶段把 Map Atlas 从「单图配方」扩展为**可叠加图层系统**，并用同一套配方完成三张欧洲专题地图，发布到 OceanHub：

- 线上入口：<https://liuh886.github.io/OceanHub/europe-atlas/>
- 交互地图：
  - 欧洲地热资源与项目分布：`/OceanHub/europe-atlas/geothermal/`
  - 欧洲 TZ 机会图 · 浅滩海陆过渡带：`/OceanHub/europe-atlas/tz/`
  - 中东欧与乌克兰油气勘探机会图：`/OceanHub/europe-atlas/cee-ukraine/`

## 新增的通用图层配方（`atlas-recipes/`）

| 配方 | 用途 | 关键能力 |
| --- | --- | --- |
| `polygons` | 国界底图、盆地、极浅水带、项目区块 | 分类填充/不透明度/描边/虚线；按类别生成独立 fill+outline 组与图例 |
| `lines` | 输气走廊、经纬网 | 分类颜色/宽度/不透明度/虚线/线帽 |
| `symbols` | 地热项目、油气田/储气库/3D 区块 | `circle`/`square`/`triangle`/`diamond`/`ring` 分类符号点，像素级固定尺寸、无聚类 |
| `raster` | 热流表面、ETOPO1 水深 | 本地地理配准 PNG（`format: "raster"` + `bounds`），离线 image source，无外部瓦片/密钥 |
| `labels` | 普通标签与引线标注框 | 锚点与标签位置分离、引线 + 锚点圆点、tone/size、视口裁剪自动隐藏 |

原有 `choropleth`、`bubble-cluster` 保持兼容。任一 `map.spec.json` 可按绘制顺序叠加任意数量的不同配方图层，`toggleable: true` 的图层在图例里带复选框开关；`tooltip` 支持字段名或 `{field,label}` 并显示中文标签；`legend.position: "bottom-right"` 可交换图例与来源卡位置。引擎、校验器、CLI（含 `add-data --format raster --bounds`）、Skill 文档与 22 项单元测试同步更新。

## 三张试点规格与数据

规格位于 `atlas-engine/specs/pilots/`：

- `europe-geothermal.spec.json`：raster（IHFC 热流 IDW 示意）+ polygons（国界、盆地）+ lines（经纬网）+ symbols（3 类地热点）+ labels（12 个引线框 + 9 个地名）。
- `europe-tz.spec.json`：raster（ETOPO1 水深）+ polygons（陆地、0–5 m 极浅水带、TZ 项目 3 类）+ lines（经纬网）+ labels（丹麦集群/欧洲候选区/地名）。
- `cee-ukraine-energy.spec.json`：polygons（陆地、6 类盆地）+ lines（主干管廊 + 支线）+ symbols（油气田/储气库/3D 区块 3 类）+ labels（12 个引线框 + 10 个地名），图例在右下。

数据准备脚本 `atlas-data/scripts/prepare_europe_atlas.py`（缓存到 gitignored `.cache/europe-atlas/`，输出到 `atlas-data/datasets/europe/`，`registry` 阶段自动刷新 sha256/size）。共登记 14 个数据集：

- Natural Earth 1:50m 国界欧洲裁片 + 2° 经纬网（Public Domain）
- NOAA ETOPO1 1′ 水深（Public Domain）：`europe-bathymetry` RGBA 栅格（平方根深度色阶）+ `europe-shallow-0-5m`（2′ 网格聚合的 0–5 m 多边形 614 个）
- IHFC Global Heat Flow Database R2024（CC BY 4.0）：欧洲约 1.6 万条样点本地 32 邻域 IDW + 高斯平滑生成 `europe-heatflow`（示意，非官方 IHFC 热流图）
- 公开资料整理的示意几何（CC0）：地热盆地/点位/标注、欧洲 TZ 项目/标注、中东欧盆地/管廊/点位/标注

> 边界说明：盆地、项目多边形、管线与点位是展示图层叠加方法的**简化示意几何**，不是官方许可边界、资产坐标、工程路由或投资依据；PDF 原始文件与内部评述未进入仓库/公开站点。

## 验证（2026-12-19）

- `npm test --prefix atlas-engine`：**22/22** 通过（含新配方单元测试与三张欧洲规格的栈式构建测试）。
- 三张地图各自 `atlas qa`：**27/27** 通过（1440×900 + 390×844，0 外部请求、0 页面/控制台错误、图例数量匹配、面板无遮挡）；QA 报告见本目录 `*-qa-report.json`。
- `atlas export`：三张 PNG 均为 **1920×1080**，与网页同源构建；预览图见本目录 `geothermal.jpg` / `tz.jpg` / `cee-ukraine.jpg`。
- 交互验证：图层开关（含 raster 图层）可隐藏 MapLibre 子图层并同步图例状态；悬停符号/多边形显示 tooltip；标签与引线随地图移动/缩放更新、边缘自动隐藏；OceanHub 基路径 `/OceanHub/europe-atlas/...` 下加载正常、无外部请求。
- OceanHub 侧：`npm run ci`（astro check / theme mapping / sourcing data / build 25 页）通过；浏览器合同测试 `test:theme`、`test:conversion`、`test:opportunity-map`、`test:oceanhub-data-ui`、`test:deployed` 本地通过。

## 复现

```bash
python atlas-data/scripts/prepare_europe_atlas.py all
npm test --prefix atlas-engine
for s in europe-geothermal europe-tz cee-ukraine-energy; do
  node atlas-engine/bin/atlas.mjs qa "atlas-engine/specs/pilots/$s.spec.json"
  node atlas-engine/bin/atlas.mjs export "atlas-engine/specs/pilots/$s.spec.json"
done
```


## 2026-12-19 追加：中英文切换、图层包与全球 TZ 图层

- **中英文切换（强制）**：`map.spec.json` 必须声明 `i18n`（含 zh/en）；标题卡内置 `中 / EN` 开关，标题/图例/来源/标注/tooltip/`html lang`/`document.title` 实时切换；数据字段 `_en` 约定（labels `text_en/sub_en`，tooltip `name_en/summary_en/status_label_en/country_en` 等）与 `?lang=en` 均已接入。所有 shipped specs（3 张欧洲地图、2 张旧试点、世界示例、starter 示例）均已双语。
- **可复用图层包**：`atlas-layers/registry.json` 共 **25** 个图层包（含核心专题层、底图、旧试点核心层、全球 TZ 层）；spec 以 `{"use":"<id>"}` 引用，支持 `id/params/data/legend/tooltip` 覆盖；新增 CLI `atlas list-layers`；跨地图叠加测试（geothermal + TZ + CEE 同图）通过。
- **TZ 全球图层能力**：`atlas-data/scripts/prepare_europe_atlas.py world` 生成 `world-countries-50m`、`world-graticule-30deg`、`world-bathymetry.webp`（ETOPO1 0.2°，160 KB）、`world-shallow-0-5m`（0.6° 聚合圆角，683 面）、`world-tz-projects`（44 面）；对应图层包 `tz-bathymetry-world`、`tz-shallow-world`、`tz-projects-world`，`specs/examples/world-tz-overlay.spec.json` 验证世界范围叠加；原有欧洲 TZ 地图标题与内容保持不变。
- **QA/测试**：`npm test --prefix atlas-engine` **25/25**；三张欧洲地图与旧两张试点 QA 均 **29/29**（新增双语切换检查），`world-tz-overlay` QA **16/16**；所有 `*-qa-report.json` 与预览图已在本地重新生成（本目录旧报告已同步为最新版本）。


## 2026-12-19 追加二：命名风格与 token 复用

- **`atlas-styles/registry.json`**：命名并固化 6 个 Map Atlas 2D 风格（`silk` 绢本、`neutral` 素笺、`ocean-dark` 墨海、`ocean-light` 冰海、`atlas-warm` 图志·暖纸、`atlas-coast` 图志·浅滩）+ 2 个叙事舞台目录条目（`silk-stage` 活舆图立体舞台、`silk-slip` 崇祯纸签沙盘，仅目录不可用于 2D spec）；支持 `extends` 继承与 `{preset, overrides}`。
- **规格迁移**：三张欧洲图分别改用 `style: "atlas-warm"`（地热、CEE）与 `style: "atlas-coast"`（TZ）；旧两张试点、世界示例与 starter 也迁移到对应 `style`；`theme` 字段保留兼容。
- **token 引用**：基础图层包（欧洲/世界陆地、国界、经纬网）改为 `@land`、`@boundary`、`@muted` 等 token，构建时从当前风格解析；验证器报告 `STYLE_TOKEN_UNKNOWN`，同一底图包在 ocean-dark / neutral 等风格下自动换色（测试覆盖）。
- **CLI/Skill**：新增 `atlas list-styles`、`--styles-root`、`skills/map-atlas/references/styles.md`、`atlas-styles/README.md`；单元测试 **29/29**；三张欧洲图 QA 各 **29/29**、世界 TZ 示例 **16/16**。
