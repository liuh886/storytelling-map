# Map Atlas v1.0 · 收敛证据与发布说明（2026-12-20）

> **2026-12-21 后续追加**：全球油气与能源转型图（5 个可开关图层）与目录页更新已加入，图层包 42 / 数据集 39 / 工作台 QA+检查共 16 步、交互联测 44/44。本文件以下 W1–W4 表格保留 v1.0 收敛当时的 38 图层 / 35 数据集 / 14 步基线；最新状态见 [`../map-atlas-global-oil-gas/README.md`](../map-atlas-global-oil-gas/README.md) 与 [`CATALOG_PAGE.md`](CATALOG_PAGE.md)。

> 收敛基线：`main@73d6efd` → v1.0 发布 tag `map-atlas-v1.0`
> 相关文档：[收敛资产清单](CONVERGENCE_MANIFEST.md) · [数据集与双语政策审计](DATA_AUDIT.md) · [PRD §5.7](file:///D:/Documents/zhihaol/100_Project/Storytelling_Map.PRD.md) · [架构 v1.0](../../MAP_ATLAS_ARCHITECTURE.md)

## 1. 收敛前后

| 维度 | 收敛前 | v1.0 收敛后 |
| --- | --- | --- |
| 定位 | 叙事地图 + 沿海专题 + Map Atlas 试验田 | 三层清晰结构：叙事特例（冻结）/ 旗舰 Showcase / Map Atlas 能力层 |
| 对外入口 | 门户同时混排时间线、平行地图、「图集」；`atlas-pilots/` 仍称上线图集；新旧沿海页并存 | 门户三段式：**叙事地图 · 两段讲述** / **图集示例 · 旗舰** / **Map Atlas 平台**；`atlas-pilots/` 标注早期试点归档；旧沿海页标注城市档案版归档并指向新图集 |
| 能力边界 | 配方/图层包/风格/交互持续增加 | **v1.0 冻结**：7 配方、38 图层包、6 可渲染风格（+2 舞台）、spec v0.1、CLI 子命令与双语/风格切换/iframe 桥；只修 bug、清文档、补证据 |
| 文档口径 | README / 架构 / 看板 / PRD 停在 M4 或旧计数 | 架构 v1.0、README、PRD §5.7、tasks 看板、SKILL references 全部对齐；`atlas-layers` 38 包分组速查 |
| Showcase 复用 | 沿海图集页一次性 12 万字符 | 参考文档 + 轻量骨架 `skills/map-atlas/templates/showcase-atlas.html`；档案浏览器作为可复用模式记录 |
| 数据与双语 | 35 数据集未集中审计；档案原文中文边界未明文 | [DATA_AUDIT.md](DATA_AUDIT.md)：35/35 完整性与许可审计；双语政策固定（地图强制双语，历史叙述保留原文并提示） |
| 验证 | 分散命令 | `node scripts/verify-release.mjs` 一条命令 14 步全绿（含目录页检查、链接/数据/收敛标记体检） |

## 2. 入口与原 URL（保持兼容）

| 入口 | 线上 URL | v1.0 定位 |
| --- | --- | --- |
| 统一门户 | https://liuh886.github.io/storytelling-map/ | 三段式主入口 |
| 中国沿海城市图集 | https://liuh886.github.io/storytelling-map/coastal-cities/atlas/ | **旗舰 Showcase**（3 图版 · 6 风格 · 54 城档案 · 中/EN） |
| 图版 01/02/03 | `…/coastal-cities/atlas/plates/coastal-china-{overview,people,culture}/` | 可独立打开/嵌入的交互图版 |
| 城市档案版 | https://liuh886.github.io/storytelling-map/coastal-cities/ | 旧版完整面板（归档，含指向新图集的横幅） |
| 早期试点与能力说明 | https://liuh886.github.io/storytelling-map/atlas-pilots/ | 早期两张试点 + v1.0 能力说明（归档） |
| 活舆图 v5 | https://liuh886.github.io/storytelling-map/living-atlas/ | 叙事特例（冻结） |
| 崇祯篇 | https://liuh886.github.io/storytelling-map/chongzhen/ | 叙事特例（冻结） |
| OceanHub 欧洲图集 | https://liuh886.github.io/OceanHub/europe-atlas/ | 应用实例（OceanHub 仓库） |

> 说明：W2 修复了图集页原有的相对链接（「返回总览」原先指向旧沿海页、早期试点链接少一层 `../`），现分别指向根门户与 `atlas-pilots/`；档案链接仍指向旧档案版。

## 3. W1–W4 交付清单

### W1 · 盘点与冻结
- `docs/evidence/map-atlas-v1/CONVERGENCE_MANIFEST.md`：三层目标、冻结范围、8 个 pilot + 2 个示例规格、35 数据集 / 38 图层包 / 6+2 风格 / 7 配方、全部页面入口与基线测试结果。
- 基线 commit `73d6efd`；v1.0 期间不新增功能。

### W2 · 入口与 IA
- `index.html`：门户主视觉与三段标题改为「叙事地图 · 两段讲述 / 图集示例 · 旗舰 / Map Atlas 平台」；沿海卡片加 OceanHub 应用实例链接；平台卡片改为「早期试点与能力说明」+ 旗舰示例链接，统计更新为 38 图层包 / 7 配方 / 6 风格 / 1 CLI。
- `atlas-pilots/index.html`：标题与定位改为「早期试点与能力说明（v1.0）」；新增「当前旗舰示例」区块；试点卡片标注「归档」；能力四项更新为 7 配方 / 38 图层包 / 6 风格 / 运行时切换 / 双语 / iframe 桥；修正 CLI 示例（`init` / `add-data` / `validate` / `build` / `export` / `qa` 实际参数）。
- `coastal-cities/index.html`：标题加「归档」，顶部加归档提示横幅并链接 `atlas/index.html`。
- `coastal-cities/atlas/index.html`：修复顶部/页脚返回总览（`../../index.html`）、早期试点（`../../atlas-pilots/index.html`）链接；页脚补「早期试点与能力说明」。

### W3 · 平台与 Skill 收口
- `docs/MAP_ATLAS_ARCHITECTURE.md` 重写为 v1.0：三层结构、D1–D9 决策、目录、`map.spec` / 数据 / 配方 / 图层包 / 风格 / 双语 / 运行时风格切换契约、CLI、里程碑与冻结边界。
- Vault `Storytelling_Map.PRD.md`：frontmatter 更新 2026-12-20，新增 §5.7 v1.0 收敛，修订历史补记。
- `tasks/map-atlas/README.md`：补齐 M5、M6、v1.0 W1–W4 状态、交付证据与冻结范围。
- 根 `README.md`：三层入口、归档标注、v1.0 收敛说明、一键回归命令、数据与双语政策链接。
- `skills/map-atlas/`：`SKILL.md` 增加模板引用；`references/commands.md` 更新 build payload / QA 计数（29 / 31）与 release gate；`references/outputs-and-qa.md` 更新 QA 检查、计数、回归命令、风格切换/iframe 桥/双语政策；新增 `templates/showcase-atlas.html` + `templates/README.md`；`showcase-coastal-china.md` 链接模板。
- `atlas-layers/README.md`：38 包按 8 组归类（5+4+4+3+4+13+4+1）与选择路径；`atlas-styles/README.md` 增加 v1.0 冻结说明。
- `scripts/verify-release.mjs`：新增仓库级一键回归（无需根 `package.json`）。

### W4 · 数据治理、证据与发布
- `docs/evidence/map-atlas-v1/DATA_AUDIT.md`：35 数据集完整性、许可分布与使用要求、逐项清单、示意几何/公开样例边界、双语政策表。
- 证据（本文件）、全量回归、git tag `map-atlas-v1.0` 与线上 smoke。

## 4. 验证（2026-12-20 实测）

### `node scripts/verify-release.mjs`（14/14，2026-12-21 追加目录页检查后）

| # | 步骤 | 结果 |
| --- | --- | --- |
| 1 | 引擎单元测试 `node --test atlas-engine/tests/*.test.mjs` | **30 passed, 0 failed** |
| 2–4 | 沿海三图版 `atlas qa`（overview / people / culture） | 各 **31/31**（含 style switch 断言） |
| 5–7 | 欧洲三图版 `atlas qa`（geothermal / tz / cee-ukraine-energy） | 各 **29/29** |
| 8 | `world-tz-overlay` QA | **16/16** |
| 9 | `living-atlas/qa/interactions.mjs` | **42 passed, 0 failed**（含门户到 Map Atlas 目录链接） |
| 10 | `scripts/check-atlas-catalog.mjs`（2026-12-21 追加） | **22/22**（Map Atlas 目录页） |
| 11 | `chongzhen/tests/*.test.cjs` | **53 passed, 0 failed** |
| 12 | `chongzhen/evidence/compile.cjs --check` | 通过 |
| 13 | `python tools/verify_assets.py` | `ALL CHECKS PASSED` |
| 14 | 静态体检（数据 / 本地链接 / 收敛标记 / 目录同步 / 无远程资源） | **35 数据集（文件/大小/sha256 0 缺口）· 38 图层包 · 8 风格（6 map）· 7 配方 · 85 条本地链接全通过 · catalog-data.js 与注册表同步**；门户/试点/图集页/旧页归档标记齐全；新页面无远程 script/img/link |

运行时长约 100–130 秒（需本机 Chrome；`living-atlas/dist/index.html` 需已由 `living-atlas` 构建存在）。完整输出见同目录 [`verify-release-v1.txt`](verify-release-v1.txt)（2026-12-21 目录页追加后重跑）。

### 其他验证
- `living-atlas` 截图矩阵 QA：74/74（W1 基线记录；`verify-release` 不含此慢速 Chrome 矩阵，沿用既有基线并在发布前抽查 42 项交互联测）。
- 图集页 Playwright 复验（2026-12-19，`atlas-output/coastal-atlas-work/verify_page_v2.mjs` 本地与上线复验）：风格条/标题卡双向切换、档案搜索/筛选/排序/分页/展开、EN 切换、移动端无溢出、0 错误 / 0 外部请求（详见 `docs/evidence/map-atlas-m6-coastal-atlas/README.md`）。
- W2 链接修复后 smoke：门户、`atlas-pilots/`、`coastal-cities/atlas/` 返回总览与早期试点链接均指向正确目标（静态体检 + 线上复验）。

## 5. v1.0 遗留与 v1.1 候选

**已知遗留（接受，不阻塞 v1.0）**
- 旧版城市档案页（归档）保留历史外部字体预连接，仅用于旧页；新图集与所有构建产物 0 外部请求。
- 早期试点两张图仍是旧版编辑风格，保留在 `atlas-pilots/` 归档。
- Showcase 骨架只覆盖外壳（图版 tab / 风格条 / iframe 桥 / 移动端回退）；城市档案浏览器与长文编辑部分仍按 `showcase-coastal-china.md` 模式定制。
- 城市档案叙述文本在 EN 模式下保留原文并提示（政策见 DATA_AUDIT.md）。

**v1.1 候选（必须由真实需求驱动）**
- 地图内指标切换（如 GDP/人均/增速/地均/三产占比原地换色）。
- 城市档案叙述的英文翻译或更多语言。
- 更多配方（flow-arc / route-story / raster-contour）或展示专用图层包。
- 交互式调参编辑器、服务端切片等（仍属 PRD 暂缓/非目标）。

## 6. 复现与发布

```bash
npm install --prefix atlas-engine
# 仅当 living-atlas/dist 不存在时：cd living-atlas && npm install && npm run build && cd ..
node scripts/verify-release.mjs            # 全量 14 步
node scripts/verify-release.mjs --quick    # 引擎单测 + 静态体检
```

发布：`git tag map-atlas-v1.0 && git push origin main --tags`；GitHub Pages 自动构建，线上 smoke 见收敛交付说明。


## 7. 2026-12-21 追加：Map Atlas 作品与资产目录页

新增 [`map-atlas/index.html`](../../../map-atlas/index.html)（线上 `/storytelling-map/map-atlas/`）：作品（旗舰/应用/早期试点/技术示例）、38 个可叠加图层包（8 组筛选、搜索、配方筛选、复制引用）、6 种命名风格真实预览、7 配方与 35 数据集概况；门户与早期试点页已接入。详见 [`CATALOG_PAGE.md`](CATALOG_PAGE.md)。回归：`check-atlas-catalog.mjs` 22/22、`interactions.mjs` 42/42、`verify-release.mjs` 14/14。

## 8. 收敛后页面截图

| 门户（三段式首屏） | 平台（早期试点归档 + 旗舰指引） |
| --- | --- |
| ![门户](portal-converged.jpg) | ![早期试点与能力说明](pilots-archive-gallery.jpg) |

![旧版城市档案页归档横幅](legacy-archive-banner.jpg)
