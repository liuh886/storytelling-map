# Map Atlas M4 — 外部接入证据（2026-12-18）

M4 已完成两条接入链路：OceanHub（周报静图 + 交互地图组件接管）与 225_Strategy 离线手册示意插图。

## OceanHub

- 交互地图组件源（storytelling-map）：`atlas-engine/src/engine/component/atlas-map-component.{js,d.ts}`；同步脚本 `atlas-engine/scripts/sync-oceanhub-component.mjs`；vendored 到 OceanHub `src/lib/opportunity-map/atlas-map-component.{js,d.ts}`。
- `client.ts` 不再直接 import MapLibre 运行时或创建 map/控件/主题监听/降级；`layers.ts` 仅构造声明式 layer specs，`mapStyle.ts` 仅提供主题样式配置；`report.ts` 使用组件门面。
- 截图：`oceanhub-interactive-takeover.png`（1280×800，真实 dev server 渲染：CARTO 底图 + 自建国界/聚类/气泡图层，0 控制台错误）。
- 周报静图与 PPTX（OceanHub 仓库内，分支 `feat/map-atlas-report-integration`）：
  - `docs/prd/assets/opportunity-atlas-report-sample.png`（1920×1080）
  - `docs/prd/assets/opportunity-atlas-report-sample.pptx`（单页 16:9，内嵌同一 PNG）
  - `docs/prd/assets/opportunity-atlas-report-sample-qa-report.json`（29/29 checks，0 外部请求）
  - 接入说明：`docs/prd/opportunity-atlas-report.md`；任务：`tasks/opportunity-map-atlas-integration.md`、`tasks/opportunity-map-todo.md`

### 验证记录

| 检查 | 结果 |
| --- | --- |
| 适配器契约测试 `node --test scripts/test-opportunity-atlas-report.mjs` | 3/3 通过 |
| 周报导出 `node scripts/opportunity-atlas-report.mjs --as-of 2026-12-04 --name opportunity-atlas-report-sample --qa --pptx` | PNG 1920×1080、PPTX 单页含媒体、QA PASS 29/29、0 外链 |
| `npm run ci` | 通过（astro check 0 errors；24 页构建） |
| `npm run test:opportunity-map` | 通过（28 opportunities / 25 countries；pageErrors=0、consoleErrorsFatal=0；3000 点渲染 258ms；report/live/local preview 契约通过） |
| 交互地图接管画面 | 截图见本目录；组件安装基础图层后页面 `data-ready=true`，无控制台错误 |

## 225_Strategy

- 插图：`_区域市场/中东.md#卡塔尔` 引用 `_资料/地图/me-market-225.png`（Map Atlas 试点 B 公开数据导出，1920×1080）。
- 说明与口径：`_资料/地图/README.md`、`使用与维护.txt`；`_资料/build.py` 支持本地 Markdown 图片路径重写。
- 验证：`python -I -B _资料/build.py`（Built 63 sections）与 `python -I -B _资料/check.py` 通过（Check OK；21 chapters、14 regions、402 links），离线 HTML 含 `src="_资料/地图/me-market-225.png"`。

## 边界

- OceanHub 交互地图的领域数据、筛选、深链、抽屉、Supabase/RLS、业务图层数据与样式仍由 OceanHub 负责；Map Atlas 组件负责地图渲染生命周期。详细边界见 OceanHub `docs/prd/opportunity-atlas-report.md`。
- 225 插图仅为示意背景，不替代知识库正文来源与证据；业务盘 / NDA / 内部数据未进入地图或静态产物。
