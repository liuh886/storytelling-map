# 地图标签层 · `src/stage/labels.js`

DOM 排版的地名层，叠在 WebGL 舞台之上。真实字体（衬线）、屏幕空间碰撞、按景别控制密度；只有 `three` 与 `src/data/geo.js` 两个依赖。

## API

```js
const layer = createLabelLayer({ camera, renderer, domElement, tokens });
layer.setItems([
  { id:'hetu', text:'赫图阿拉', lon:124.08, lat:41.88,
    kind:'capital', priority:100, sub:'都城 · 建州' },
]);
layer.setShot(0);   // 0 全景 … 4 特写
layer.update();    // 每帧一次，相机之后、渲染之前/之后皆可
layer.dispose();
```

- `kind`: `capital` 16px / `city` 14px / `place` 12px / `person` 14px；副题 10px，任何标签不小于 10px，字距 `.08em`。
- 可选参数：`container`（调用方容器；缺省创建全屏 fixed 层）、`mount`、`theme`（`light|dark`）、`getHeightAt(x,z)`（返回世界 y；缺省用 `geo.heightAt` 并接受默认夸张系数）。
- `getStats()` 返回 `{ items, visible, admitted, shot, vertical, updateMs }`，用于调试与性能验收。

## 密度规则（按景别）

`priority` 越大越重要。`DENSITY.thresholds = [80, 60, 40, 20, 0]`，`caps = [16, 26, 40, 60, 80]`：

| 景别 | 0 全景 | 1 远景 | 2 中景 | 3 近景 | 4 特写 |
|---|---|---|---|---|---|
| 准入门槛 | `≥80` | `≥60` | `≥40` | `≥20` | `≥0` |
| 上限 | 16 | 26 | 40 | 60 | 80 |

每近一档只多放行下一层重要度；上限在按优先级排序后、碰撞前截断。数据方应按叙事重要性分层给 `priority`（例：都城 80–100、主线城池 60–79、一般地名 40–59、人物 20–39）。

## 碰撞与显隐

- 屏幕空间 AABB，排序键：`priority` ↓ → `kind`（都城>城池>人物>地名）→ 相机深度 ↑ → 稳定序号。
- 依次贪心放置；与已放置标签距离不足 `6px` 的候选**直接隐藏**，不推挤、不旋转、不缩字。
- 路线／军旗／印章的 8px 避让需要调用方提供障碍框（当前版本只做标签互撞）。
- 相机背后、深度 > 360、或未完整落在画布内（留 8px 边距，保住 4px 光晕）的标签剔除；不把标签往画面里推。不做 raycast 地形遮挡（用深度剔除与距离淡化代替）。
- 远处标签整体透明度降到约 0.65，近处 1.0；这是深度线索，不改变字号。
- 可见/隐藏只动 `opacity`，`180ms`（`ease-silk`）；`prefers-reduced-motion` 下无过渡。
- 竖排题签：仅 `shot ≤ 1` **且**视口宽度 `≥ 600px`、且 `kind ≠ person`、文字 `≤ 6` 字时启用 `vertical-rl`；其余一律横排（含移动端与人物）。
- 光晕：`silk 96%`、`4px` 描边 + 同色双圈 `text-shadow`，无方向投影；主文字 `ink`，副题 `ink2`。

## 接入（3 行）

```js
import { createLabelLayer } from './stage/labels.js';
const labels = createLabelLayer({ camera: stage.camera, renderer: stage.renderer, domElement: canvas, tokens });
// 数据/景别变化时: labels.setItems(items); labels.setShot(stage.getShot());
// 每帧: labels.update();  （相机与投影矩阵更新之后）
```

高程序列：`getHeightAt: (x, z) => heightAt(x, z) * stage.getExaggeration()` 可让标签贴合地形夸张；离开舞台时调用 `dispose()`。
