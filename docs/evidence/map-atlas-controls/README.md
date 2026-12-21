# Map Atlas 地图设置面板升级与栅格投影修正（2026-12-21）

本轮同时完成两项相互关联的升级：

1. **所有 Map Atlas 地图面板统一加入设置按钮与地图工具栏**：投影切换（墨卡托 / 三维地球）、6 种底图风格、经纬网、指北针、实时比例尺、坐标读数、缩放、全屏、重置视图；桌面弹层 + 移动端底部抽屉，中英双语。
2. **修复全球海底地形“阴影 / 与海岸线对不上”的根因**：所有栅格图层（全球 / 欧洲 / 中国近海海底地形、欧洲热流、全球 TZ 浅水掩膜）由等距纬度行重采样为 **Web Mercator 行距**并使用像素边缘 `bounds`；全球海底地形同步升级为 ETOPO1 0.1° 四瓦片（3601×3093），TZ 浅水掩膜为 3601×1919。

## 截图

| 全球图 · 工具栏 + 设置面板 | 三维地球投影（同一面板切换） |
| --- | --- |
| ![全球图设置面板](global-settings.jpg) | ![全球图三维地球](global-globe.jpg) |
| 欧洲视角：海底地形 + TZ 浅水贴合海岸线 | 沿海图版（`atlas-coast` 浅色主题）设置面板 |
| ![海底地形对齐](bathymetry-aligned-europe.jpg) | ![沿海图版设置](coastal-settings.jpg) |

| 移动端 390×844 · 设置面板（底部抽屉） | 默认工具栏（桌面） |
| --- | --- |
| ![移动端设置](global-mobile-settings.jpg) | ![桌面工具栏](global-controls.jpg) |

## 1. 地图面板升级（引擎层面，覆盖所有规格）

共享实现：`atlas-engine/src/engine/browser/main.js`、`style.css`、`qa.mjs`、`serve.mjs`；无需在各 `map.spec.json` 重复声明。

- **右上角工具栏**：设置齿轮（桌面带“设置”文字）、指北针、缩放 + / −、全屏、重置视图；下方实时比例尺；可选坐标读数。
  - 指北针随 `map.getBearing()` 旋转（`--bearing` / SVG rotor），点击 `easeTo({bearing:0,pitch:0})` 回正北；设置面板可隐藏指北针。
  - 比例尺在每次移动 / 缩放后按视口中心距离计算 1-2-5 阶梯的 km / m 长度；移动端与桌面自适应。
  - 重置视图恢复加载完成时的初始相机（含 `fit: bounds` 结果，如全球图 `[-180,-58,180,74]`）。
  - 全屏按钮作用于 `#atlas-app`；浏览器不支持时自动隐藏。
- **设置面板（桌面右侧弹层 / 移动端底部抽屉）**：
  1. **投影方式**：墨卡托（平面 2D）/ 三维地球（MapLibre `projection: globe`，`setProjection({type})`）。构建时把 `view.projection` 写入初始 style；切换后重新同步 DOM 标注、deck.gl 气泡与比例尺。移动端全屏之外的低缩放全球图可看到球体；区域图在高缩放时 MapLibre 自动过渡回局部平面（属其 globe 投影设计）。
  2. **底图风格**：所有规格现在都会暴露 6 种命名风格卡片（`atlas-coast / atlas-warm / silk / neutral / ocean-dark / ocean-light`），不再要求 `styleSwitcher: true`；构建原本就为全部规格嵌入 `theme.options` 与 token 图层 `styleVariants`，本轮将其接入统一设置面板并移除标题卡内联风格条。样式卡片带 `sea / land / accent` 预览色，支持键盘焦点与 `aria-pressed`。
  3. **地图元素**：经纬网、指北针、比例尺、坐标读数 4 个开关（`role="switch"`）。有 `graticule` 线图层的规格复用既有图层；没有的规格（如 `me-market-225-pilot`）启用时生成自适应 `atlas-graticule-dynamic` 图层（按缩放 30°/10°/5°/2°/1°/0.5° 阶梯），并随风格 token 换色。
  4. **恢复默认设置**：恢复默认投影、风格、经纬网 / 指北针 / 比例尺 / 坐标状态并清空已写入 URL 的设置参数。
- **状态与深链**：`?style=`, `?projection=globe`, `?graticule=0`, `?compass=0`, `?scale=0`, `?coords=1`；用户修改会通过 `history.replaceState` 写回 URL（`file://` / 沙箱 iframe 失败时静默忽略）。`?style=` 与 `?lang=` 旧深链保持兼容。
- **API**：`window.__atlas.getProjection()/setProjection(type)`、`getGraticule()/setGraticule(bool)`、`setNorthArrow()`、`setScaleBar()`、`setCoordinates()`、`openSettings(bool)`、`getSettings()`；保留 `getStyle()/getStyles()/setStyle()` 与 `getLayerVisibility()/setLayerVisibility()`。
- **iframe 桥**：保留 `atlas-ready`、`atlas-locale` / `atlas-set-locale`、`atlas-style` / `atlas-set-style`，新增接受 `atlas-set-projection`。沿海图集宿主页风格条无需改动，仍可双向同步。
- **移动端**：工具栏变为标题卡下方的横向按钮条（`ResizeObserver` 读取标题卡高度写入 `--atlas-controls-top`），设置面板为底部抽屉（`max-height: min(72vh, 620px)`，内部滚动）；390×844 下无横向溢出。
- **可访问性**：按钮均带 `aria-label` / `title`；设置面板 `role="dialog"`、`aria-expanded`、`aria-controls`；Esc 与点击面板外关闭；开关使用原生 checkbox + `role="switch"`；`prefers-reduced-motion` 下关闭过渡与面板动画。

### 对既有面板的影响

- 标题卡不再有内联风格按钮行，标题 / 副标题 / 中英切换保持原位置；`.atlas-style-btn` 仍存在并位于设置面板内（测试与宿主页可继续按 `data-style-id` 操作）。
- 全部 9 个 pilot + 2 个 example 规格均自动获得新面板；本轮重建并发布本仓库静态页：`global-oil-gas/`、`coastal-cities/atlas/plates/coastal-china-{overview,people,culture}/` 及其导出 PNG / 缩略图；目录页两张作品预览图也同步刷新。
- 新浏览器检查：`atlas qa` 每个视口新增 `settings, projection, basemap, graticule & north arrow work`；`scripts/check-global-oil-gas.mjs` 扩展到 30 项（面板 / 投影 / 底图 / 经纬网 / 指北针 / 比例尺 / 坐标 / 恢复默认 / 移动端）。
- 测试工具修复：静态服务器随机端口若落到 Chromium 限制端口（本次遇到 `5060`，`ERR_UNSAFE_PORT`），会自动重新绑定安全端口，避免 release gate 偶发失败。

## 2. 海底地形“阴影 / 与海岸线对不上”的根因与修复

### 根因

- ETOPO1 栅格按等距纬度行存储（equirectangular / EPSG:4326 行列），而 MapLibre `image` source 将图片四角投到 Web Mercator 后，**在四角之间按 Web Mercator Y 线性插值贴图**。把等距纬度行直接当 Mercator 行使用，纬度越高非线性偏差越大。
- 旧全球海底地形为 0.2°、bounds `[-180,-80,180,84]`：按旧的线性贴图，纬度 30°N 的一行会显示在约 **55.7°N**，0° 显示在约 10.9°N，50°S 显示在约 63.6°S；同时旧 bounds 用格点中心而非像素边缘，再引入约半格（0.1°）偏移。于是浅海色带 / 地形纹理整体偏移到海岸线之外，视觉上像贴着海岸的“阴影 / 重影”。
- 同一个问题也影响旧的欧洲 / 中国近海海底地形（约 2.5–2.7° 偏移）、欧洲热流栅格以及与海底地形使用相同渲染方式的 TZ 浅水掩膜。

### 修复

- 在 `atlas-data/scripts/prepare_europe_atlas.py` 新增通用帮助函数：
  - `grid_edge_bounds(lat, lon)`：由格点中心计算像素边缘 bounds；
  - `mercator_pixel_centers(bounds, width)`：按 Web Mercator Y 等距行计算输出像素中心；
  - `resample_to_mercator(data, lat, lon, bounds, width, order)`：从等距经纬网格重采样到 Web Mercator 行距（输出第 0 行为北）；
  - `render_bathymetry(...)` 重写：先重采样再着色 / 计算 **仅基于海洋深度** 的柔和西北向晕渲（陆地钳制为 0，消除海岸悬崖带来的明暗伪影；全球图降低晕渲强度）；
  - `warp_rgba_to_mercator(...)`：用于欧洲热流等 RGBA 栅格（RGB 双线性、alpha 最近邻保持海岸清晰）。
- 数据集重生成（全部保留在 gitignored 缓存的原始公开数据）：
  - `world-bathymetry`：改用 4 块 ETOPO1 0.1° 经度瓦片（80°S–84°N），`bounds [-180.05,-80.05,180.05,84.05]`，3601×3093 WebP，约 556 KB；0.6° 浅水概览矢量仍由旧 0.2° 概览格网生成（不改其口径）。
  - `world-tz-shallow-water`：0.1° 掩膜（-60..75°N）重采样到 Web Mercator，3601×1919 无损 RGBA WebP（约 22 KB），恢复 `order=0` 最近邻保持掩膜清晰。
  - `europe-bathymetry`（3361×3081）、`europe-heatflow`（1681×1505）、`china-coast-bathymetry`（1601×1059）同步修正并刷新 registry 的 bounds / checksum / size。
- 图层与规格文案同步：`atlas-layers/registry.json`、`atlas-data/registry.json`、`global-oil-gas.spec.json`（ETOPO1 0.1°、Web Mercator 预校正说明）、目录页与 Skill 文档。
- 三维地球投影下验证：预校正栅格与矢量海岸线在 MapLibre `globe` 投影下同样对齐（见 `global-globe.jpg`）。

## 3. 验证

- `node --test atlas-engine/tests/*.test.mjs`：**31/31**（新增 `all specs embed basemap style options and honor view projection`；更新热流 / 世界 TZ 像素边缘 bounds 断言）。
- `atlas qa`：沿海三图版各 **33/33**；欧洲三图 + 其余 2 视口规格各 **31/31**；`world-tz-overlay` **17/17**；`global-oil-gas` **33/33**（均含设置面板检查）。
- `node scripts/check-global-oil-gas.mjs`：**30/30**（含投影切换、经纬网图层 `visibility: none`、指北针 32° → 回 0、比例尺 / 坐标、恢复默认清空 URL、移动端设置面板在视口内）。
- `node living-atlas/qa/interactions.mjs`：**44/44**；`node scripts/check-atlas-catalog.mjs`：**22/22**。
- `node scripts/verify-release.mjs`：**16/16**（日志见 `verify-release.txt`）。
- 投影对齐人工核对：欧洲视角北海陆架紧贴英国 / 荷兰 / 丹麦海岸、TZ 浅水 0–5 m 像元沿中国与欧洲海岸线连续分布；修复前 / 后对比见 `bathymetry-aligned-europe.jpg` 与 `docs/evidence/map-atlas-global-oil-gas/README.md` 说明。
- 上线后复验（GitHub Pages，Playwright）：**11/11** 通过——`/global-oil-gas/` 200 且载入 ETOPO1 0.1° 预校正海底地形（bounds `[-180.05,-80.05,180.05,84.05]`）；工具栏 6 个控件齐全；设置面板打开且不压住齿轮、含 2 个投影按钮 / 6 个风格按钮 / 4 个开关；墨卡托 ↔ 三维地球切换与底图风格切换生效；恢复默认清空 URL 并回到 `ocean-dark`/`mercator`；0 页面错误 / 0 失败请求；目录页 42 图层 / 5 作品卡；沿海图版已带设置面板与新的中国近海地形 bounds（`74.975,4.975,155.025,50.025`）。日志见 `live-verify.txt`。

## 4. 已知边界

- `globe` 投影在低缩放（全球图）可见球体，在高缩放区域图会按 MapLibre 默认设计过渡为局部平面视角，因此区域图上的视觉差异主要在缩小时体现；投影状态、API 与 URL 切换均正常。
- 没有 `graticule` 图层的规格其动态经纬网默认关闭（沿用规格默认视觉），在设置中开启后显示；有 `graticule` 图层的规格默认保持开启。
- 设置面板打开时作为临时弹层会覆盖其下方的来源信息卡部分区域，关闭后恢复；不会像 tooltip 那样在悬停时遮挡来源或声明。
- 本仓库已重建并发布 `global-oil-gas/` 与沿海三图版；OceanHub 欧洲图集是独立仓库的静态产物，需在其仓库用新版引擎重新构建后才会带上同一设置面板与栅格修正。
- 栅格仍是展示级分辨率（全球 0.1°、中国近海 0.05°、欧洲 1′），非导航或工程选址用途；后续新增栅格必须遵循 Web Mercator 行距 + 像素边缘 bounds 约定。
