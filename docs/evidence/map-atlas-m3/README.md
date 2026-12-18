# Map Atlas M3 — Skill 封装与空白目录复现证据（2026-12-18）

## 交付物

- `skills/map-atlas/SKILL.md`：单 Skill 说明、标准工作流、边界与参考索引。
- `skills/map-atlas/references/`：`commands.md`、`data-sources.md`、`engine-routing.md`、`recipes.md`、`outputs-and-qa.md`、`error-codes.md`。
- `skills/map-atlas/scripts/atlas.mjs`：Skill 启动器（解析 `MAP_ATLAS_ROOT` / 自身位置后转发到 `atlas-engine/bin/atlas.mjs`）。
- CLI 补齐：`atlas init`（模板建项）、`atlas add-data`（本地 GeoJSON/PMTiles 复制、自动字段/几何识别、checksum 与登记）、`atlas list-templates`；连同 M1/M2 的 `validate/build/export/qa/list-datasets/list-recipes`。
- 单测：`npm test --prefix atlas-engine` **17 / 17 通过**（新增 `tests/toolkit.test.mjs` 覆盖 init/add-data/技能启动器/空白目录 validate+build）。

## 空白目录复现记录

- 日志：[`repro-log.txt`](repro-log.txt)
- 起始：空白目录 `C:/Users/ZOZN109/AppData/Local/Temp/atlas-skill-repro-20261218`
- 模板：`me-market-225-pilot`
- 执行（按 `SKILL.md` 标准流程，使用 Skill 启动器）：

```text
node <repo>/skills/map-atlas/scripts/atlas.mjs init . --template me-market-225-pilot   → exit 0
node <repo>/skills/map-atlas/scripts/atlas.mjs validate map.spec.json                   → PASS, exit 0
node <repo>/skills/map-atlas/scripts/atlas.mjs build map.spec.json --out <out>         → BUILT, exit 0
node <repo>/skills/map-atlas/scripts/atlas.mjs export map.spec.json --out <out>        → EXPORTED, 1920×1080, exit 0
node <repo>/skills/map-atlas/scripts/atlas.mjs qa map.spec.json --out <out>            → QA PASS 27/27, exit 0
```

- 复现导出 PNG 存档：[`repro-me-market-225.png`](repro-me-market-225.png)（1920×1080，与 M2 试点 B 一致：0 外部请求、含离线 PMTiles 底图、图例/来源/示意标注）。
- 生成项目仅含 `map.spec.json` 与 `README.md`；数据集通过 `atlas-data/registry.json` 按 id 引用，没有复制引擎代码。

## 失败路径文档与样例

- 错误码与复现命令见 `skills/map-atlas/references/error-codes.md`。
- 实际输出存档：[`failure-examples.txt`](failure-examples.txt)
  - 5 个无效 spec：`SPEC_SCHEMA_ERROR` / `DATASET_NOT_FOUND` / `DATASET_FIELD_MISSING` / `RECIPE_NOT_FOUND` / `RECIPE_PARAMS_INVALID`，均 exit 1。
  - `init` 非空目录、未知模板：exit 2。
  - `add-data` 缺必填追溯参数：exit 2。
  - `add-data` 重复 id：exit 1（`--force` 可替换），见 `tests/toolkit.test.mjs`。

## Skill 安装状态

已在仓库内以显式路径（`skills/map-atlas/scripts/atlas.mjs`）与直接 CLI（`atlas-engine/bin/atlas.mjs`）验证调用；未修改本机全局技能目录。如需安装到本机技能库，可将 `skills/map-atlas/` 发布/复制并设置 `MAP_ATLAS_ROOT` 指向本仓库。
