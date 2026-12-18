# atlas-engine

Map Atlas 的配置驱动引擎与 CLI（`@storytelling-map/atlas-engine`，MIT-style 内部包，private）。

## 安装与测试

```bash
npm install --prefix atlas-engine
npm test --prefix atlas-engine
```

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
