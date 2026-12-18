# V5 活舆图并入主线 · 合并说明

> 日期：2026-12-18
> 基线：`main@d113c6a`（崇祯篇 / Atlas V2 主线）+ 本地未提交的 v5 活舆图（第一幕重做）
> 集成分支：`integration/v5-living-atlas`

## 一、目标

把两条各自成立、但此前互不相通的路线合并成一个仓库、一个产品入口：

- **远端主线（崇祯篇）**：20 幕历史沙盘、45 位支线人物、史料证据层、2D/3D 双渲染、角色推演、统一战役与三步抉择、发布打包与 53 项自动化测试。
- **本地 V5 活舆图**：第一幕《赫图阿拉到萨尔浒》的满屏绢本青绿舞台，真实 SRTM 高程 1536×1104、电影光、五档景别、演员行军、程序化五声配乐，以及 26 图 / 74 项截图 QA。

合并后不是二选一，而是：**远端主线继续作为产品主干；V5 成为第一幕的默认体验与美术引擎标杆；两者由统一门户和 1627 年叙事节点连接；旧版第一幕保留为兼容回退。**

## 二、结构决策

### 1. V5 收进 `living-atlas/` 子工程

原始 V5 工作在仓库根目录展开，带根 `package.json`（`"type": "module"`）与根 `dist/`，会在合并后：

- 让 Node 把 `chongzhen/*.js` 按 ESM 解析，导致 53 项 CJS 单元测试全部失败；
- 与崇祯篇 `scripts/build-release.cjs` 共用根 `dist/` 而互相覆盖。

因此整体迁入 `living-atlas/`，保持目录内相对关系不变：

```text
living-atlas/
  app.html, vite.config.js, package.json, package-lock.json
  src/            舞台源码（路径不变）
  qa/             截图 QA + 新增 interactions.mjs
  dev/            开发探针页面（相对 ../src 引用保持有效）
  docs/           V5 自己的 DIRECTOR / ROADMAP / STATUS / STORY_MOTION 与 design/
  ENGINEERING.md  工程基线说明
  index.html      构建时自动同步的发布副本（单文件）
  dist/           构建输出（gitignored；QA 默认目标）
```

- 根目录 `tools/` 留在原处，作为活舆图资产（DEM / OSM / 画像 / 高分辨率舞台图）的可复现抓取与校验管线，输出到 `living-atlas/src/assets/`；冻结旧版 `act-1/assets/` 保持提交原样，不被脚本改写。
- 根 `.gitignore` 统一覆盖两边：根 `dist/`、`/.release-stage-*/`、`living-atlas/dist/`、`node_modules`、`qa/runs`、`tools/.cache`、`__pycache__` 等。
- 冻结保护：`act-1/` 下全部文件（含 v4 原始 DEM / OSM 底图 / 画像）保持与 `main` 提交完全一致。
- 根 `.gitattributes` 固定文本文件 `eol=lf`，图片 / 音频标为 binary。全局 `core.autocrlf=true` 导致的 CRLF 检出会使 `compile.cjs --check` 逐字节比较失败；本仓库本地配置为 `core.autocrlf=false` 并重新以 LF 检出后通过。

### 2. 构建与发布

- `living-atlas/vite.config.js`：`vite build` 先产出 `living-atlas/dist/index.html`（QA 与开发用），再由同一插件复制为 `living-atlas/index.html` 入库；静态服务器访问 `/living-atlas/` 即可直接打开，无需先构建。
- 崇祯篇 `scripts/build-release.cjs` 输出仍在根 `dist/`，与活舆图互不干扰；发布包不包含活舆图页面，保持崇祯篇独立站点的边界。

### 3. 统一门户

根 `index.html` 重做为绢本青绿风格门户（自包含、无外链、响应式、支持键盘与减弱动效）：

- 主叙事线按 1583—1644 组织：第一幕（活舆图 v5，主入口 + 旧版回退）→ 1627 崇祯即位衔接 → 崇祯篇（20 幕 + 角色试玩）。
- 平行专题：沿海城市地图（54 城 / 125 事 / 111 人）。
- 数据来源与文档入口置于页脚。

## 三、取两者之长的具体落点

| 来源 | 被合并进最终状态的内容 |
|---|---|
| V5 | 第一幕默认满屏舞台；绢本青绿视觉体系成为门户美术语言；真实高程着色、电影光、五档景别、演员行军、配乐与字幕；截图矩阵 QA 工具链。 |
| 远端 | 崇祯篇全部内容与 20 幕 / 54 拍 / 证据层 / 角色推演 / 战役存档；发布与校验脚本；53 项测试与严谨证据纪律；门户中作为第一幕之后的叙事续章。 |
| 新增融合 | 统一门户与时间线衔接；V5 内「返回总览」「续读 · 崇祯篇」「旧版第一幕（兼容回退）」入口；WebGL / 地形失败时的降级面板直达旧版与崇祯篇；V5 人物卡补齐路线图遗留的「点人物 → 镜头俯冲 → 人物卡 → 飞回」；触控点击人物修复；跨工程测试与文档。 |

## 四、V5 本轮补齐与修复

1. **人物卡（P3 遗留项）**
   - 复用 `markers.js` 已有 `onPersonSelect` 钩子：点击地图上在画面内的人物标记，暂停播放、镜头飞至特写、打开侧栏（移动端底部）人物档案，展示当前幕的「姓名 / 身份 / 此时所在 / 此刻」逐字数据。
   - 关闭（收 / 回到原镜头 / Esc）后飞回打开前的章 / 战役步镜头；不修改任何冻结叙事文本。
   - 域外人物条（≤6 人逐条显示时）可点击打开人物卡，不移动镜头；>6 人合并为地区时保持静态。
   - 修复触摸屏点按人物无效：`markers.js` 的 `onPointerUp` 在 `hovered` 为空时按释放点重新命中测试。
   - 打开档案时隐藏字幕与域外条，避免移动端重叠；人物卡、按钮与焦点态遵循 44px 触控目标与对比度规则。
2. **总览与续读**
   - HUD 图例 / 移动端图例面板加入「返回总览」「续读 · 崇祯篇（1627—1644）」「旧版第一幕（兼容回退）」；桌面右上增加「总览」快捷入口。
3. **降级路径**
   - `showFatal()` 改为纸签式降级面板，在 WebGL 初始化失败或地形载入失败时提供旧版第一幕、崇祯篇、总览三个入口（替代原先的纯文本提示）。
4. **审查后的体验 / 无障碍与冻结保护修复**
   - 字幕取消三行截断，长句在桌面与手机完整显示；移动端萨尔浒战况板上移避让字幕。
   - 全局快捷键不再抢占聚焦按钮的 Space / 方向键，人物卡或图例打开时不触发；播放按钮状态与导演同步；Esc 按顶层顺序关闭。
   - 人物卡：横屏 / 矮窗口自适应并保持 44px 触控控件；关闭后焦点返回触发按钮；域外人物按钮文案改为「收起档案」；与图例互斥；打开时域外条 inert。
   - 图例面板可滚动（矮屏可访问全部导航链接）；矮屏 / 横屏显示图例按钮；域外人物条移出 `aria-hidden` 容器，320px 下不再裁切第 6 人。
   - 冻结保护：`tools/` 资产管线改指向 `living-atlas/src/assets/`，校验脚本把预览图视为可选；`act-1/` 下全部文件（含 v4 原始 DEM / OSM / 画像）保持与 `main` 提交一致。
   - 已知保留项：画面内人物标记仍只支持指针点击（键盘可经域外条或后续人物名录补齐）；影院模式状态同步、隐藏 HUD 控件的 Tab 顺序等 V5 既有行为留待后续统一。

## 五、验证记录（2026-12-18）

| 检查 | 命令 | 结果 |
|---|---|---|
| 崇祯篇证据编译 | `node chongzhen/evidence/compile.cjs --check` | 通过（exit 0） |
| 崇祯篇单元测试 | `node --test chongzhen/tests/*.test.cjs` | 53 / 53 通过 |
| 活舆图构建 | `cd living-atlas && npm run build` | 通过，`dist/index.html` 与 `index.html` 同步（约 1.54 MB） |
| 资产校验 | `python tools/verify_assets.py` | ALL CHECKS PASSED（校验 living-atlas/src/assets） |
| 活舆图截图矩阵 | `cd living-atlas && npm run qa` | 74 / 74 通过，26 张截图（1600×1000、1440×900、390×844、844×390） |
| 门户与交互联测 | `cd living-atlas && npm run qa:interactions` | 38 / 38 通过：门户链接 200、人物点击 / 触控、飞回镜头、域外人物真实按钮、移动端 / 横屏布局、键盘 Space 不抢占、WebGL 降级面板、dist 相对链接 |
| Atlas V2 校验 | `node scripts/check-atlas-v2.cjs`、`node scripts/check-atlas-player-gate.cjs` | 均通过（exit 0） |
| 崇祯篇发布构建 | `node scripts/build-release.cjs`、`node scripts/build-release.cjs --campaign` | 通过（36 / 34 个公共文件） |

仍需真人 / 真实设备确认（自动化不替代）：画面质感与讲述者试讲、真人静音理解盲测（Atlas V2 目标 ≥80%）、中端真机性能、正式配音与逐拍史核、V5 路线图未完成项（时间拖拽连续变形、近景城池体量、墨笔树）。

## 六、后续建议

1. 视觉反哺：把 V5 的绢本着色、光照 / 自阴影与 HUD 纸签语言，逐步移植到崇祯篇的 2D/3D 渲染层与意匠，而不是另起第三套引擎。
2. 内容继续：V5 的时间拖拽连续变形需要让事件层支持按任意拍求值；近景城池真实体量可在 `markers.js` 已预留的 3D city 通道上继续。
3. 远端 `review/atlas-v2-historical-film` 分支（影片 / 课堂声画候选）仍未合入；待其评审结论明确后，再决定是否纳入主线发布。
