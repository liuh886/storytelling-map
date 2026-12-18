# 氛围层实现 · Atmosphere Implementation

> Spec: `docs/design/ATMOSPHERE.md` §2 / §6 / §7, night palette per
> `docs/design/ART_DIRECTION.md` §1.4「夜观舆图」.
> Scope: `src/stage/{shaders,scene,palette,atmosphere}.js`, `src/style.css`,
> `dev/atmosphere.html`. No narrative data, labels, markers, audio, director or
> `main.js` changes.

## 1. 结果概览

地图不再是单一明度：同一机位、同一地形，五个时刻有可测量的色温、明度与
雾程差异，但仍留在绢本青绿的颜料家族里（无霓虹、无 bloom、无光柱 sprite）。

- `stage.setLightProfile(name, { transitionBeats })` — 五个 profile，默认
  `morning`，3.5 拍（3500 ms）smootherstep 过渡，不硬切。
- 三层雾：原有远景入纸 + 谷雾（< 250 m，慢漂移）+ 中景墨洗带。
- 屏幕层：清晨横向侧光 ≤ 7.5%；风暴三层阴云（顶缘 / 中段 / 低垂）；无光柱 sprite。
- 近景/特写 pitch 40/34 → 29/26（掠地 24–32°），`setGrazingEnabled(bool)`
  可恢复 40/34。全景/远景/中景不变。
- **夜**是独立的一套暗纸 / 亮线语言：`uNight` 驱动地形薄墨化、满色金、
  亮等高线 / 山脊线、极暗墨蓝水；`body[data-light="night"]`（及
  `.is-night`）反转 HUD、标签与墨层。不是把同一张纸调灰。
- 默认 `morning` 是逐 uniform 的原始观感（原 sun / rim 向量、0.30 haze、
  0.20 vignette、exposure 1、contrast 1、白色 ambient tint）。

## 2. Profile 表

| profile | 章 | 色温 | 雾密度 | haze mix | 曝光 | 对比 | 谷雾 | 中景雾 | 硝烟 | 暗角 | 屏幕 / 投影 |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `dawn` | 一 清晨 | 4200K | 0.25 | 0.417 | 0.94 | 1.28 | 0.60 | 0.40 | 0 | 0.21 | 东侧光 0.075；影 1.15 |
| `morning` | 二/三 上午 | 5600K | 0.18 | 0.300 | 1.00 | 1.00 | 0 | 0 | 0 | 0.20 | 影 0.25（轻微） |
| `dusk` | 四 黄昏 | 3600K | 0.22 | 0.367 | 0.88 | 1.55 | 0.32 | 0.38 | 0 | 0.22 | 影 1.30 |
| `storm` | 五 萨尔浒 | 6500K | 0.45 | 0.750 | 0.72 | 1.50 | 0.82 | 0.70 | 0.72 | 0.23 | 三层阴云 0.36；影 0.50 |
| `night` | 六 尾声 | 7000K | 0.30 | 0.500 | 1.00 | 1.06 | 0.52 | 0.36 | 0 | 0.24 | 月侧光；影 0.55 / soft 2.6 / floor 0.40 |

- 雾密度按 `haze = fog / 0.18 * 0.30` 映射回旧的 far-haze mix，因此
  `morning` 的 0.18 恰好等于出厂的 0.30。
- 主光方向：dawn 东侧低角、dusk 西侧极低角、storm 近顶漫射、night 月侧光；
  morning 保留原始的 `(-0.557, 0.616, -0.557)`。
- 色温只作为太阳色 / 环境色的低强度乘子（`kelvinTint`，相对 5600K）。
- `morning` contrast = 1.00 是叠加分级的恒等值；底图原有 12 级水洗、墨脊
  与明暗交界线已提供中高对比，这样默认帧才能逐像素等价。
- storm 的纸色单独压到 `#dfe2db / #d3d6cf / #eceee7`（阴天冷纸），其余
  profile 用昼纸；night 纸色由 `uNight` 插值到 `#1b1710 / #12100b`。

`CHAPTER_LIGHT` 给出章节 → profile 的既定映射，供上层在章节边界调用。
按文件归属要求，本次没有修改 `main.js` / `director.js`；接线只需：

```js
import { CHAPTER_LIGHT } from './stage/atmosphere.js';
stage.setLightProfile(CHAPTER_LIGHT[chapterIndex], { transitionBeats: 3.5 });
```

## 3. API 与夜档切换

```js
stage.setLightProfile(name, { transitionBeats = 3.5, immediate = false })
// name: 'dawn' | 'morning' | 'dusk' | 'storm' | 'night'
stage.getLightProfile()
stage.getLightState()      // 插值中的实时 uniform 摘要（含 night / silk / shadow）
stage.getLightProfiles()
stage.setGrazingEnabled(bool)
stage.getGrazingEnabled()
```

- 过渡从“当前屏幕上的值”起步，可被下一次调用中途接管；smootherstep 单调。
- `immediate: true` 只供 QA / dev 校准，不应在叙事中使用。
- `setLightProfile('night')` 同时同步 `document.documentElement.dataset.light`、
  `document.body.dataset.light` 与 `body.is-night`，所以即使调用方暂未接线，
  夜档 HUD 也会立刻反转；调用方（main.js）之后自行设置同名属性也不会冲突。
- `__atlas` 调试钩子同步暴露上述方法，便于无侵入验收。

## 4. Shader / 夜档实现

### 4.1 昼档扩展

`TERRAIN_FRAG` 新增：

```
uLightTint · uSmokeTint · uExposure · uContrast
uHaze · uValleyMist · uMidHaze · uSmoke
```

- 谷雾：`elev < 280 m` 权重 × 两层低频 world noise × 极慢漂移；颜色混向
  `uSilk`/`uShiqingLight`，不是白噪声。
- 中景墨洗带：`0.14–0.86` 雾程的柔边带，同样的低频漂移。
- 远景层保留原公式，仅把常量 0.30 换成 `uHaze`。
- 焦点追光 `spotlight()` 仍在最后；其后才做 contrast → exposure →
  lightTint，因此导演光与时刻光不互相打架。

### 4.2 夜档（ART_DIRECTION §1.4）

`uNight` 在 profile 过渡中 0→1 连续插值，所有夜版色都从 `palette.js` 的
夜 token 进入 uniform：

| 用途 | 值 |
|---|---|
| 夜绢 `uSilk` | `#1b1710` |
| 夜绢阴 `uSilkDeep` | `#12100b` |
| 月脊 `uSilkHigh` | `#8fa6b8` |
| 金 `uNightGold` | `#d9a83f` |
| 等高线 `uNightLine` | `#c08a5e`（zheshi.night） |
| 山脊 / 水线 `uNightRidge` | `#9fb8d6`（huaqing.night） |
| 水 `uNightWater` | `#131a1f`（极暗墨蓝） |

地形夜化不是灰滤镜：`nightTerrain = mix(luma, col, 1.04) * 0.55`，保留
石绿 / 赭石 / 石青的色相关系，只整体降明度并提饱和 4%；金、等高线、山脊
在夜化之后叠加，因此保持亮。月侧光用
`smoothstep(0.18, 0.52, dot(n, uSunDir))` 把 `#9fb8d6` 铺在朝月的坡面上，
在山脊出冷色轮廓；阴影更软更宽（soft 2.6、floor 0.40）。版图金在夜档
100% 覆盖（`uGold` 与 `uNightGold` 插值），水体先压到 `uNightWater`，再把
水波线提亮到 `uNightRidge`。

`POST_FRAG` 新增 `uVignette / uShaft / uCloud / uOverlay*`：

- 清晨侧光：沿 `uShaftDir` 的横向渐变 + 低频纸纹调制，峰值 7.5%。
- 风暴：三层低频阴云（顶缘 / 中段 / 低垂），`uCloud = 0.36`，深冷灰
  `#3a444b`，读作云体压下来，不是均匀灰罩。
- 装裱雾/颗粒的纸色使用 profile 的 `state.silk`，夜档自然变暗，不会出现亮边。
- 没有任何额外 render pass、bloom 或 sprite。

### 4.3 夜 CSS（`src/style.css`）

`body[data-light="night"]` 与 `body.is-night` 覆盖 ART_DIRECTION §1.4 的
全部 night token（`--silk #1b1710`、`--ink #ece2c8`、`--gold #d9a83f`、
`--vermilion #d96a55`、`--water #1a1d1c` 等），并：

- 地图标签：字色 `#ece2c8`，描边 / text-shadow 改为墨色 `#12100b`，
  `.sml-fade` 加 92% `#12100b` 薄墨垫（金版图上的城名也保住对比度）。
- 图例 / 字幕 / 来源 / 播放：`surface.night #201b11` 实色 + 亮字；
  位置、尺寸、手势均不变。
- 题签 / 景别 / 时间轴 / 域外条：墨色 halo。
- `#ink` 墨层：`brightness(1.45) saturate(1.08)`，让金色与朱砂边界在暗底上
  保持亮线（ink-overlay 颜色是硬编码，CSS 是唯一不改 data 层的提亮手段）。

### 4.4 投影缓存（性能）

阴影 pass 与主渲染共用同一相机 / 高程。静态帧（QA fps、暂停）的
screen-aligned 阴影图逐帧完全相同，因此 `scene.js` 记录
`camera × relief × sun × strength × target size` 的 key，key 不变时跳过
16-step march。相机飞行、sun/profile 变化、resize 时 key 变化，仍逐帧重算，
阴影视觉不变。`__atlas.getShadowRenderCount()` 可用于验收（2 s 静止计数不变）。

## 5. 掠地镜头

`SHOTS` 中近景/特写 pitch = 29 / 26；移动端 portrait 30 / 26；
`PITCH_MIN` 24。`setGrazingEnabled(false)` 在近景/特写会走一次 700 ms 的
短镜头过渡回到 40 / 34，而不是瞬移。全景/远景/中景的 preset 未改。

## 6. Dev 校准页

`dev/atmosphere.html`（Vite dev server）：

```bash
npm run dev
# http://127.0.0.1:5173/dev/atmosphere.html
```

真实 DEM 地形、无叙事层；五个 profile 按钮、0.5–8 拍过渡滑杆、实时
uniform 读数（色温/雾/曝光/对比/暗角/谷雾/中景雾/硝烟/晨光/阴云/进度）。
它直接实例化 `createStage` + `setLightProfile`，证明 API 不依赖主应用。

## 7. 验收证据

环境：Windows 11 · Chrome headless · `--use-gl=angle` · 1600×1000。

### 7.1 构建与回归

- `npm run build`：成功（`dist/app.html`，约 1.51 MB）。
- `node qa/shoot.mjs`：**PASS, 74 passed / 0 failed, 26/26 screenshots**
  （run `20261126-053542-596`）；四个视口的 console / page / network /
  crash 检查全部为 0。
- QA FPS：1600×1000 **59.8**，1440×900 68.1，390×844 90.1，844×390 90.0。
- 静止 2 s 的 shadow render count 保持 105→105（缓存生效）。

### 7.2 同一机位的四张对照

截图：`D:\tmp\sm-shot\night2-{dawn,dusk,storm,night}.png`
（另有 `night2-*-stage.png` 纯 canvas 版本，用于统计。）

| profile | mean RGB | mean luma | CCT (approx, McCamy) | p5 | p95 | p5–p95 |
|---|---|---|---:|---:|---:|---:|
| dawn | 159, 164, 143 | 161.2 | 5741 K | 76.5 | 230.9 | 154.4 |
| dusk | 146, 149, 124 | 146.4 | 5433 K | 55.2 | 223.2 | 168.1 |
| storm | 120, 131, 119 | 127.5 | 6400 K | 67.2 | 174.6 | 107.4 |
| night | 69, 74, 70 | **72.4** | 6600 K | 18.4 | 153.9 | **135.5** |

夜档满足：平均明度 **72.4**（目标 60–90），p5–p95 **135.5**（目标 ≥130），
冷色（CCT 6600K），暗底亮线，且金版图是主要视觉重心。storm 的冷度
（6400K）与三层云带把阴云压下来，但 mean 127.5 仍不是黑天。

### 7.3 夜档金色与文字可读性

- 金色区域（按金色色相分类）：mean RGB **184, 147, 57**，luma **148.2**；
  背景 p50 RGB **68, 73, 61**，luma **71.1**；WCAG 相对亮度对比
  **3.20:1**（金色区域占采样像素 1.4%，是画面最亮的连续面）。
- 地图标签「锦州」（暗底）：字色 `#ece2c8`；原始画布 p50 对比 **6.79:1**，
  平均背景 5.6:1，薄墨垫有效背景 **14.06:1**。
- 最坏情况「赫图阿拉」压在金版图上：原始画布 p50 **4.58:1**，薄墨垫
  **13.88:1**；截图 `D:\tmp\sm-shot\night2-label-readability.png`。
- 夜档 HUD / 字幕 / 图例同样为暗纸亮字（`--ink #ece2c8` on
  `--silk-96 #201b11`），位置不变。

### 7.4 3.5 拍过渡（morning → storm），10 帧采样

| t (ms) | progress | K | fog | haze | exposure | valley | mid | cloud |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0 | 0.000 | 5600 | 0.180 | 0.300 | 1.000 | 0.000 | 0.000 | 0.000 |
| 400 | 0.114 | 5611 | 0.183 | 0.306 | 0.997 | 0.010 | 0.009 | 0.004 |
| 778 | 0.222 | 5669 | 0.201 | 0.334 | 0.979 | 0.063 | 0.053 | 0.027 |
| 1178 | 0.336 | 5793 | 0.238 | 0.397 | 0.940 | 0.176 | 0.150 | 0.077 |
| 1556 | 0.444 | 5957 | 0.287 | 0.478 | 0.889 | 0.325 | 0.278 | 0.143 |
| 1945 | 0.555 | 6143 | 0.343 | 0.571 | 0.831 | 0.495 | 0.422 | 0.217 |
| 2333 | 0.667 | 6311 | 0.393 | 0.655 | 0.779 | 0.648 | 0.553 | 0.284 |
| 2733 | 0.781 | 6434 | 0.430 | 0.717 | 0.741 | 0.760 | 0.648 | 0.333 |
| 3111 | 0.889 | 6490 | 0.447 | 0.745 | 0.723 | 0.811 | 0.692 | 0.356 |
| 3511 | 1.000 | 6500 | 0.450 | 0.750 | 0.720 | 0.820 | 0.700 | 0.360 |

色温 / 雾 / 谷雾 / 中景雾 / 阴云单调上升，曝光单调下降；无回弹、无跳变
（总时长 3511 ms，1 拍 = 1000 ms）。

### 7.5 掠地镜头实测 pitch

| 景别 | 默认（grazing on） | `setGrazingEnabled(false)` |
|---|---:|---:|
| 近景 | **29°** | **40°** |
| 特写 | **26°** | **34°** |
| 全景 | 58° | 58°（不受影响） |

关闭后均通过既有 700 ms 镜头过渡完成，重新开启回到 29 / 26。

### 7.6 最坏帧率

1600×1000、静止全景、5 s rAF 计数（shadow cache 生效）：

| profile | fps |
|---|---:|
| morning | 59.9 |
| storm | **61.4** |
| night | **60.0**（关闭 `#ink` 滤镜 60.5） |

同一构建 QA 的 1600×1000 全景为 **59.8 fps**（另一轮为 60.2）。夜档的
全屏墨层提亮滤镜成本约 0.5 fps，保留它以保住朱砂边界亮度。

### 7.7 Dev 页

`dev/atmosphere.html` 在 Vite 下加载：console/page errors 0；五 profile
按钮与过渡读数工作正常。
