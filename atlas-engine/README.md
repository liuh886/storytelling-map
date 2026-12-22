# atlas-engine

Map Atlas 的配置驱动引擎与 CLI（`@storytelling-map/atlas-engine`，MIT-style 内部包，private）。

## 安装与测试

```bash
npm install --prefix atlas-engine
npm test --prefix atlas-engine
```

## 静态构建与升级兼容性

- 图层包和 spec 可指定 `role`。底图栅格使用 `basemap`，经纬网线使用 `graticule`。未声明时，标注默认为 `annotation`，其他图层默认为 `theme`。自定义旧 spec 需要显式标记原先靠名称识别的图层。
- 默认隐藏的 polygons、lines、symbols、choropleth 数据以及默认隐藏的 raster 图片在首次启用时加载（经纬网除外）。矢量构建时仅在几何和顺序完全一致时复用内联图层的几何，不要单独编辑产物中的要素顺序；棘手的 raster 加载失败会复位开关并允许重新勾选重试。城市卡首屏保留匹配键和位置，首次打开后缓存整组详情。
- 默认隐藏图层的 `doc.layers[].data` 在首次启用前不是同步可用的；外部调用请使用 `await window.__atlas.ensureLayer(id)` 获取 `data`，或用 `window.__atlas.getLayerData(id)` 检查当前已加载内容。`setLayerVisibility(id, true)` 仍同步返回是否接受操作；`await window.__atlas.whenLayersReady()` 等待当前在途请求落定（失败不会让该 Promise 拒绝），截图前还需等地图渲染完成。
- 校验器会检查自定义预设布局的 schema 与字段（包括 lists/stories 的嵌套列和 body）、数字统计字段必须为数值、默认投影必须与底图模式兼容；构建器要求每个 raster 数据集的 `projectionVariants` 覆盖 manifest 中所有 `rasterVariant` 投影。`projections.json` 在加载时会校验 id、图标、双语标签键、公式与 basemap 模式。
- `lines` 图层支持声明式 `animation: { type: "flow", particles, trail, speed, trailGap, size, opacity }`，浏览器以 GeoJSON 粒子流沿路径运动（`overlays/flows.js`；自动暂停隐藏图层，`prefers-reduced-motion` 下固定静态帧以利于 QA/导出）。碳流向与近实时风场/洋流流线共用该机制。
- JS、CSS、Worker、栅格和延迟加载的 JSON 文件使用内容哈希。通过本地 HTTP 服务打开页面，部署时同步整个 web 目录。保持 HTML、data/map.json 和静态资源版本一致。默认省略 generatedAt，需要时间戳可指定整数秒环境变量 SOURCE_DATE_EPOCH。
- CI 在 Node 24 下执行快速检查（含已提交展示页新鲜度）、`release-specs.json` 全部浏览器 QA、示例图 infoCard QA、living-atlas 交互回归、chongzhen 测试、数据单测与静态资产校验；发布包通过 `verify-live.mjs` 复验后上传 artifact。本机默认调用 Chrome，设置 `ATLAS_BROWSER_CHANNEL=chromium` 可使用由当前 playwright-core 安装的 Chromium。
- `scripts/check-staged-showcase.mjs` 会重建 global-oil-gas 与沿海三图版并与已提交的 GitHub Pages 静态目录逐文件比对；改动引擎、spec、图层或数据后需重新导出并运行 `stage_global_oil_gas.py` / `stage_coastal_atlas.py`。

在仓库根目录运行以下命令验证加载、失败重试和关闭行为。近实时海面风场与洋流快照由 `atlas-data/scripts/refresh_ocean_weather.py` 刷新（详见 `../atlas-data/PREPARATION.md`）。

```bash
node scripts/verify-release.mjs --quick
node atlas-engine/bin/atlas.mjs qa atlas-engine/specs/pilots/global-oil-gas.spec.json --out atlas-output
node scripts/check-atlas-loading.mjs atlas-output/global-oil-gas/web
node atlas-engine/bin/atlas.mjs qa atlas-engine/specs/pilots/coastal-china-overview.spec.json --out atlas-output
node scripts/check-atlas-loading.mjs atlas-output/coastal-china-overview/web
```

## 多图发布与复验

在仓库根目录运行。Node 24、Python 3.12 和 Chrome 为本地验证环境。

```powershell
npm ci --prefix atlas-engine
node scripts/verify-release.mjs
node scripts/package-atlas.mjs --out atlas-output/package.json
$package = Get-Content atlas-output/package.json | ConvertFrom-Json
node scripts/verify-live.mjs $package.directory
python -m http.server 8000 --bind 127.0.0.1 --directory $package.directory
```

浏览器打开 http://127.0.0.1:8000/ 。发布范围由 [release-specs.json](release-specs.json) 统一管理。完整检查使用独立的 gate 目录并在成功时清理；失败时保留现场。打包命令在 atlas-output/releases 下按内容生成独立目录，同一输入重复构建会逐文件比对现有副本；`--out` 将摘要写入文件，避免构建日志污染 stdout JSON。上传或复制时保留完整目录结构，单个图版目录依赖同级的 assets 和 shared。发布后可向 verify-live.mjs 传入该目录的 HTTPS 根网址（远程模式自动附加 `--disable-http2`）。脚本核对清单哈希、图层加载（含延迟栅格）、紧凑 tooltip 字段、档案卡与地图点击、外部请求和分享链接，不执行发布。

紧凑包按 tooltip、档案匹配字段和渲染属性裁剪矢量数据。大于 32 KiB 的首屏图层按内容共享并并行请求，默认关闭的可切换矢量图层与隐藏 raster 保留按需加载行为。独立 build 继续保留完整属性。两个构建模式均使用同一份 spec 和本地数据。来源署名汇总在紧凑包 attribution.txt。

## 状态与交互

浏览器入口 main.js 组装 chrome、overlays、cards 与 map-layers。state.js 维护可订阅的只读快照。读取 window.__atlas.getState() 可检查图层、设置、卡片和语言。通过 setLayerOrder(ids) 提交完整且无重复的图层顺序。getShareUrl() 生成带 layers 参数的地址，以逗号分隔并用减号前缀标记关闭图层。顺序从底到顶。新版本增删图层后，旧链接的无效图层组合会整体回退到当前 spec。经纬网显隐由 graticule 参数决定。普通浏览不主动写入 layers。

[通用档案卡示例](card-layouts/README.md) · [输入快照与数据准备](../atlas-data/PREPARATION.md) · [当前数据审计](../atlas-data/DATA_AUDIT.md)

## 新投影验收

1. 在 src/engine/browser/projections.json 声明 id、MapLibre 类型、图标、翻译键、适用底图和是否需要栅格变体。在 ui.js 提供双语标签。
2. 自定义投影在 projections.js 注册正逆函数。浏览器和 projection-worker.js 共享定义。检查投影原点、尺度和域。Python 端在 atlas-data/scripts/lib/projections.py 增加对应变换，运行 Python 跨语言测试和 Node 端回环测试。
3. 当前预校正栅格仅适用于能由矩形四角表达的自定义投影。非矩形投影应显式禁用不支持的栅格组合，或先提供像素反投影或投影瓦片方案。Mercator 和 Globe 由 MapLibre 原生处理。
4. 生成并登记投影变体，执行目录审计、离线浏览器切换、PNG 导出和发布包校验。底图不兼容时检查按钮禁用与 URL 回退。

## 已实现命令（M1 校验 + M2 构建 / 导出 / QA）

```bash
node atlas-engine/bin/atlas.mjs validate atlas-engine/specs/examples/countries-population.spec.json
node atlas-engine/bin/atlas.mjs validate atlas-engine/specs/invalid/missing-dataset.spec.json
node atlas-engine/bin/atlas.mjs validate <spec> --json
node atlas-engine/bin/atlas.mjs build atlas-engine/specs/pilots/oceanhub-opportunity-pilot.spec.json --out atlas-output
node atlas-engine/bin/atlas.mjs export atlas-engine/specs/pilots/me-market-225-pilot.spec.json --out atlas-output
node atlas-engine/bin/atlas.mjs qa atlas-engine/specs/pilots/me-market-225-pilot.spec.json --out atlas-output
node atlas-engine/bin/atlas.mjs init ./my-map --template oceanhub-opportunity-pilot
node atlas-engine/bin/atlas.mjs add-data ./new.geojson --id my-layer --title "My layer" --publisher "Publisher" --source-url "https://..." --license "CC0" --license-url "https://..." --attribution "..."
node atlas-engine/bin/atlas.mjs list-templates
node atlas-engine/bin/atlas.mjs list-datasets
node atlas-engine/bin/atlas.mjs list-recipes
```

试点规格：
- `specs/pilots/oceanhub-opportunity-pilot.spec.json` — OceanHub 风格国家机会图（公开样例：分级填充 + 点聚类 + 图例 + 来源栏）
- `specs/pilots/me-market-225-pilot.spec.json` — 225 风格中东区域市场示意（离线 PMTiles 底图 + World Bank WDI + Natural Earth）

产物写入 `atlas-output/<spec-id>/`（gitignored）：`web/` 为静态站，`exports/` 为 1920×1080 PNG，`qa/` 为截图与报告。用 `python -m http.server 8000 --directory atlas-output/<spec-id>/web` 可离线浏览。

`validate` 执行四层检查：

1. `map.spec.json` JSON Schema（`schemas/map.spec.schema.json`）
2. 数据集登记表结构 + 被引用数据集文件存在性、大小、sha256、GeoJSON 结构
3. recipe 参数（`atlas-recipes/*.json` 的 `paramsSchema`）+ 几何类型兼容性
4. 字段存在性（`valueField` / `labelField` / `tooltip` 等必须在真实数据属性中出现）与输出/视口语义

退出码：`0` 通过、`1` 校验 / 构建 / 导出 / QA 失败、`2` 用法错误。M3 已补齐 `init`、`add-data`、`list-templates`；Skill 见 `../skills/map-atlas/SKILL.md`，复现证据见 `../docs/evidence/map-atlas-m3/`。

## Interactive map component

`src/engine/component/atlas-map-component.{js,d.ts}` provides `createAtlasMap`, a MapLibre
map-lifecycle component used by OceanHub: it owns map creation, flat-view constraints,
controls, worker URL, theme basemap swap/fallback, declarative sources/images/layers
installation, event forwarding and a facade over the native map. Sync into OceanHub with:

```bash
node atlas-engine/scripts/sync-oceanhub-component.mjs
```

See `docs/MAP_ATLAS_ARCHITECTURE.md`, `skills/map-atlas/`, and `tasks/map-atlas/README.md`.
