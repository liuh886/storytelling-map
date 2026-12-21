# Map Atlas 作品与资产目录页（2026-12-21 追加）

> 线上：<https://liuh886.github.io/storytelling-map/map-atlas/>
> 页面源码：`map-atlas/index.html` · 数据：`map-atlas/catalog-data.js` · 生成：`atlas-data/scripts/build_map_atlas_catalog.mjs` · 浏览器检查：`scripts/check-atlas-catalog.mjs`

## 页面结构

统一门户与早期试点页之间新增一个「作品与资产目录」入口（`map-atlas/`），沿用首页的绢本纸色、朱印与金赭视觉，内容分五段：

1. **首屏**：标题「把做过的图，变成可复用的资产。」+ 风格预览叠卡（图志·浅滩 / 墨海 / 图志·暖纸）+ 4 项资产统计（10 图版 / 42 图层包 / 6 风格 / 39 数据集 · 7 配方；初版为 9 / 38 / 35，2026-12-21 全球油气图追加后更新）。
2. **作品 Works**：旗舰 `中国沿海城市图集`（大图 + 3 图版直达 + 证据链接）；`全球油气与能源转型图`（2026-12-21 新作，5 个可开关图层）；`OceanHub 欧洲图集`（3 张应用实例缩略图与外链）；早期试点 A / B（归档）；`全球 TZ 叠加示例`（技术示例）；旧版入口归档条。
3. **可叠加图层 Layer Library**：42 个图层包按 9 组展示（通用底图 5 / 沿海城市 13 / 全球能源 4 / 地热 4 / TZ 欧洲 4 / TZ 全球 3 / 中东欧与乌克兰 4 / 早期试点 4 / 示例 1）；支持组筛选、搜索（名称、id、描述、数据集、配方、标签）、按 7 种渲染配方筛选、分组折叠、一键复制 `{ "use": "<id>" }`；每卡显示中英文名、id、描述、配方、数据集、可开关标记与图例色板。
4. **风格 Styles**：6 种可渲染命名风格卡片，使用中国沿海图版在对应 `?style=<id>` 下的真实 1920×1080 截图（960×540 JPEG）；显示色板、`extends` 基座与典型用途；点击图片或「用此风格打开示例图版 ↗」直接以该风格打开交互图版。另注明 2 个叙事舞台目录条目（`silk-stage`、`silk-slip`）。
5. **配方与数据 Recipes & Data**：7 个配方说明、39 个登记数据集概况（34 GeoJSON / 4 Raster WebP / 1 PMTiles）、数据审计 / 注册表链接；底部深色「开始制作」三步指南与 Skill / 脚手架模板 / 示例规格 / 架构文档入口。

## 数据与生成

- `atlas-data/scripts/build_map_atlas_catalog.mjs` 读取 `atlas-layers`、`atlas-styles`（通过引擎 `loadStyles` 解析 `extends` 后的 tokens）、`atlas-data` 与 `atlas-recipes`，把 42 个图层包、6+2 风格、7 配方与数据集统计写入 `map-atlas/catalog-data.js`（约 32 KB）。页面以普通 `<script>` 引入，HTTP / GitHub Pages / 本地 `file://` 均可运行，不需要 fetch。
- 脚本内置 9 组图层映射并校验：每个包必须且只能归属一个组；`--check` 检查目录文件是否与注册表同步，已接入 `scripts/verify-release.mjs` 静态体检。
- 风格与作品预览图位于 `map-atlas/assets/`：6 张风格图由沿海图版 `?style=<id>` 截取并压缩；欧洲三图与全球 TZ 来自 `docs/evidence/map-atlas-m5/`；两张早期试点由 `atlas-pilots/screenshots/` 缩放；旗舰图复用 `coastal-cities/atlas/thumbs/`；全球油气图缩略图由 `global-oil-gas/thumbs/` 复制。

## 验证

- `node scripts/check-atlas-catalog.mjs`：**22/22** 通过（1440×900 + 390×844）：标题、四段标题、统计数字、42 卡片 / 9 组、10 个筛选 chip、6 风格 + 2 舞台、5 作品卡、全部 17 张图片（含懒加载）加载成功、无横向溢出；沿海组筛选 13、搜索「热流」3 条、空结果清除、配方 `labels` 7 条、复制引用反馈、风格链接带 `?style=atlas-coast`；控制台/页面错误 0、外部请求 0、失败请求 0；移动端 390px 无溢出、卡片齐全。
- `living-atlas/qa/interactions.mjs`：**44/44**（门户新增 `map-atlas/index.html`、`global-oil-gas/index.html` 链接与 200、主 CTA 指向目录页）。
- `node scripts/verify-release.mjs`：**16/16** 全绿（含全球油气图 QA、图层开关检查、目录页检查与 `catalog-data.js` 同步检查）。
- 本地与上线后截图见同目录 `map-atlas-catalog-*.jpg`。

## 截图

| 首屏 | 作品 |
| --- | --- |
| ![目录首屏](map-atlas-catalog-hero.jpg) | ![作品](map-atlas-catalog-works.jpg) |

| 可叠加图层 | 风格 |
| --- | --- |
| ![图层](map-atlas-catalog-layers.jpg) | ![风格](map-atlas-catalog-styles.jpg) |

| 配方与数据 | 开始制作 |
| --- | --- |
| ![配方与数据](map-atlas-catalog-recipes.jpg) | ![开始制作](map-atlas-catalog-start.jpg) |

| 移动端首屏 | 移动端图层 |
| --- | --- |
| ![移动端首屏](map-atlas-catalog-mobile-hero.jpg) | ![移动端图层](map-atlas-catalog-mobile-layers.jpg) |
