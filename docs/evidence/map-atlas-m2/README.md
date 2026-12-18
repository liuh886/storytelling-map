# Map Atlas M2 — 试点证据（2026-12-18）

本目录存档 M2 试点的导出产物与 QA 报告，便于不安装 Node 依赖也能复核；完整构建产物位于 gitignored 的 `atlas-output/`，可按下列命令重新生成。

## 复现命令

在仓库根目录：

```bash
npm install --prefix atlas-engine
npm test --prefix atlas-engine

node atlas-engine/bin/atlas.mjs validate atlas-engine/specs/pilots/oceanhub-opportunity-pilot.spec.json
node atlas-engine/bin/atlas.mjs validate atlas-engine/specs/pilots/me-market-225-pilot.spec.json

node atlas-engine/bin/atlas.mjs export atlas-engine/specs/pilots/oceanhub-opportunity-pilot.spec.json --out atlas-output
node atlas-engine/bin/atlas.mjs export atlas-engine/specs/pilots/me-market-225-pilot.spec.json --out atlas-output

node atlas-engine/bin/atlas.mjs qa atlas-engine/specs/pilots/oceanhub-opportunity-pilot.spec.json --out atlas-output
node atlas-engine/bin/atlas.mjs qa atlas-engine/specs/pilots/me-market-225-pilot.spec.json --out atlas-output
```

产物：`atlas-output/<spec-id>/{web,exports,qa}/`。离线浏览：`python -m http.server 8000 --directory atlas-output/<spec-id>/web`。

## 试点 A：OceanHub 风格国家机会图

- 规格：`atlas-engine/specs/pilots/oceanhub-opportunity-pilot.spec.json`
- 数据集：`oceanhub-pilot-countries`（29 国）、`oceanhub-pilot-opportunities`（25 个有坐标机会点，23 个含估算金额用于气泡）
- 结果：`oceanhub-opportunity-pilot.png`（1920×1080）、`oceanhub-pilot-web-1440x900.png`、`oceanhub-pilot-mobile-390x844.png`、`oceanhub-pilot-qa-report.json`
- 来源：OceanHub 公开样例种子（`isSample=true`，非真实招标）+ Natural Earth 1:110m

## 试点 B：225 风格中东区域市场示意

- 规格：`atlas-engine/specs/pilots/me-market-225-pilot.spec.json`
- 数据集：`me-market-225`（11 国）、`me-market-225-points`（11 个标注锚点）、`me-region-protomaps`（离线 PMTiles 区域裁片，16.5 MB）
- 结果：`me-market-225-pilot.png`（1920×1080）、`me225-pilot-web-1440x900.png`、`me225-pilot-mobile-390x844.png`、`me225-pilot-qa-report.json`
- 来源：World Bank WDI（CC BY 4.0，snapshot 2026-12-16）+ Natural Earth 1:50m（Public Domain）+ Protomaps Basemap / OpenStreetMap（ODbL Produced Work，保留署名）
- 明确标注：「示意 · 非官方指数 / 非投资建议」；`illustrative_resource_market_score` 为示意合成字段，也门缺指标保留为无数据

两份试点共用同一 `atlas-engine` 渲染引擎、同一 `atlas-data/registry.json` 数据契约与 `atlas-recipes/`（`choropleth` + `bubble-cluster`）。

QA 报告当前每图 27/27 项通过（含信息面板不裁切、链接/锚点检查）；独立 QA 复核确认 web 与 PNG 像素一致、0 外部请求、6/6 数据集 sha256 匹配。
