# 定向投影 · Directional Shadowing

> Spec: `docs/design/ATMOSPHERE.md` §2 / §6 / §7, `docs/design/ART_DIRECTION.md` §3.2.
> Scope: `src/stage/{shaders,scene,palette,atmosphere}.js`, `dev/shadow.html`.
> No narrative data, labels, markers, ink overlay, audio, director or `main.js` changes.

## 1. 结果

地形不再是"被时刻染色的平面"：低日时，真实 DEM 向主光方向投射长影，
穿过辽河平原；阴影向冷墨（#3a4a4a）偏色，但保留 `#6f7f70` 相对明度地板，
不压成黑块。dawn / dusk 的山影在 全景 可直接读出"低日"；morning 只有
极短、极淡的影；storm 为宽而软的漫射阴影；night 为很软的月影。

同一机位（全景 pitch 58°，distance 134.78，focus 0/−3.5）五张对照：

| profile | mean luma | p5 | p95 | p5–p95 |
|---|---:|---:|---:|---:|
| dawn | 163.7 | 76.7 | 234.1 | **157.4** |
| morning | 166.8 | 90.0 | 230.9 | 140.9 |
| dusk | 146.4 | 55.1 | 223.7 | **168.6** |
| storm | 159.6 | 78.6 | 227.9 | **149.3** |
| night | 118.0 | 54.3 | 165.5 | 111.1 |

dusk / storm 均 ≥140（改造前约 117 / 119）。统计取自 1600×1000 的
`#stage` 视口截图（含可见 HUD）。

## 2. 算法：真正的射线行进（不是屏幕空间假影）

阴影来自高程纹理行进，不是把坡向调暗：

1. **专用阴影 pass**（`SHADOW_FRAG`）：用与地形相同的 mesh / 世界坐标，
   从每个片元向 `uSunDir` 的水平方向行进，比较射线高度与高度纹理。
   命中更高地形即遮挡。**16 步**，步长按地形起伏与太阳仰角缩放：
   `maxDist = 4.6·uExag / max(marchY, 0.045)`。
2. **长度**：`marchY = 0.62 · uSunDir.y`。方向仍是 profile 的真实主光方位；
   只把行进的"有效仰角"压低一点，让低日影子拉过平原。坡向明暗仍用真实
   `uSunDir`，因此明暗交界与投影方向一致，不会互相打架。
3. **软笔**：`smoothstep(-soft, soft, occ)`，`soft` 约为 1–2 个步长的高度差；
   storm / night 的 `uShadowSoft` 更大（2.2 / 2.0），dawn / dusk 更利（0.95 / 0.85）。
4. **抖动**：起手相位用 interleaved gradient noise（IGN，
   `fract(52.9829189·fract(dot(gl_FragCoord, …)))`）。屏固、确定性、不闪烁；
   循环无 `break`、越界样本用 mask，方便编译器展开并重叠 fetch。
5. **成本控制**：阴影 pass 渲到 **1/4 分辨率**（1600×1000 → 400×250，
   即 1/16 片元）；随后 3×3 高斯模糊，再由主地形 shader 以屏幕 UV 线性采样。
   主地形片元只多一次 8-bit 纹理读取，真正的 16 步行进只在
   1/16 的片元上发生。这就是本实现的 LOD（而非把全景步数减半）。
6. **高度纹理**：从 `terrain.heights` 生成 1/8 分辨率的 **R8 单通道**
   平均池化高度图（`SHADOW_MIN_H=-0.6`, `SHADOW_MAX_H=4.0`），线性过滤。
   只保留大地形，避免低日下的小起伏把平原打成噪点。8-bit 量化由 penumbra 吸收。

### 为什么不是"每片元 8 步"

在 1600×1000、AMD Radeon iGPU（ANGLE / D3D11）上实测：主地形每片元多
8–16 次 fetch 会把 64 fps 的底子压到 37–52 fps。改成 1/4 分辨率阴影 pass
后，dawn 64.6 fps / storm 64.0 fps，且行进仍是逐世界点、16 步的真实射线。

## 3. Profile 参数

| profile | shadowStrength | shadowSoft | rimStrength | contrast | exposure |
|---|---:|---:|---:|---:|---:|
| `dawn` | 1.15 | 0.95 | 1 | 1.28 | 0.94 |
| `morning` | 0.25 | 1.10 | 0 | 1.00 | 1.00 |
| `dusk` | 1.30 | 0.85 | 1 | 1.55 | 0.88 |
| `storm` | 0.50 | 2.20 | 0 | 1.55 | 0.86 |
| `night` | 0.45 | 2.00 | 0 | 1.38 | 0.68 |

- 低日强而长（dawn/dusk），上午弱（0.25），风暴软而宽（0.50 / soft 2.2），
  夜很软（0.45 / soft 2.0）。
- contrast 在 `ATMOSPHERE_IMPL.md` 的 1.05–1.26 基础上推高：
  dawn 1.05→1.28、dusk 1.18→1.55、storm 1.18→1.55、night 1.26→1.38；
  exposure 同步微调，使 p5–p95 达到 ≥140 而高光不裁切（clipHi = 0.00%）。
- 焦点追光、暗角、绢本调色板均保留，未新增 bloom / 光柱 / 额外全屏 pass。

## 4. 去双重压暗（slope / ridge 重新配平）

原来的坡向/坡度项已经编码了一部分光。加入真实投影后，改为：

| 项 | 改造前 | 改造后 |
|---|---:|---:|
| 坡度压暗 | `1 - 0.23·smoothstep` | `1 - 0.17·smoothstep` |
| 山脊提亮 | `0.055·ridgeLit` | `0.065·ridgeLit` |
| 交界淡墨 | `0.12·inkShade` | `0.095·inkShade` |
| 直射光 | `0.86 + 0.20·lam + 0.06·n.y` | `0.90 + 0.15·lamEff + 0.05·n.y` |
| 日照色 | `0.12·lam` | `0.12·lamEff` |

`lamEff = lam · (1 − 0.88·shadowAmt)`：阴影里直射光先被移除，再叠加冷墨，
同一处不会被坡度项和投影项各压一次。

## 5. 投影色与明度地板

- `uShadowTint` 由 token `shadowInk #3a4a4a` 得到，归一化到亮度 0.46 的
  乘子；只做乘色，不混黑。
- 权重 `shadowTintW = min(shadowAmt,1)·(0.72 + 0.28·lam)`：
  平地也保留足够权重，长影才读得出来。
- 在**所有雾层之后**应用；否则平原谷雾会把长影洗掉。
- 相对明度地板 `uShadowFloor = 0.55`：`col = max(shadowed, col·0.55)`。
  平原 `#e6d8bd`（luma ≈ 0.85）× 0.55 ≈ `#6f7f70`（luma ≈ 0.48），
  即 ART_DIRECTION §3.2 的 `#6f7f70` 下限；山体最重处仍能看见等高线。

## 6. 金色掠边（dawn/dusk）

在坡向明暗之后、雾之前：

```
lowSun   = smoothstep(0.55, 0.05, uSunDir.y)      // 只在低日
sunFace  = smoothstep(0.58, 0.92, dot(n, uSunDir))
goldRim  = uRimStrength · lowSun · sunFace
         · smoothstep(0.05, 0.32, slope) · (1 − shadowAmt)
col += uRimWarm · (0.12 · goldRim)                 // #c9962e, 12%
```

只在 `rimStrength=1` 的 dawn / dusk 出现，落在朝向太阳的山脊面，
不是轮廓描边；morning / storm / night 为 0。

## 7. API

`atmosphere.js` 新增（`scene.js` 透传）：

```js
stage.setSunDirectionOverride(azimuthDeg, elevationDeg) // 0=north, 90=east
stage.setShadowStrength(value)
stage.setShadowSoftness(value)
stage.clearLightOverride()
// getLightState() 另含 shadowStrength / shadowSoft / rimStrength /
// sunOverride / shadowOverride；getLightProfiles() 另含 sunDir。
```

这些是 dev 校准口，叙事导演不调用；profile 仍是唯一叙事入口。

## 8. Dev 校准页

```bash
npm run dev
# http://127.0.0.1:5173/dev/shadow.html
```

真实 DEM、无叙事层。五个 profile 按钮、方位 0–360°、仰角 0–85°、
影强 0–1.2、羽化 0.3–3；全景 / 中景 / 近景三个机位；实时读数
（太阳方向 / 影强 / 对比 / 曝光）。改滑杆 = 手动覆盖并显示「手动」，
选 profile = 清除覆盖并走 0.8 拍过渡。实测 console / page errors = 0。

## 9. 验收证据

环境：Windows 11 · Chrome headless · `--use-gl=angle` · 1600×1000 · DPR 1。

### 9.1 构建与回归

- `npm run build`：成功，`dist/app.html` 1,478.83 kB（gzip 768.84 kB）。
- `node qa/shoot.mjs`：**PASS，74 passed / 0 failed，26/26 截图**
  （run `20261126-042255-178`）；四个视口的 console / page / network / crash
  检查全部为 0。

### 9.2 同一机位的五个时刻

截图：`D:\tmp\sm-shot\shadow-{dawn,morning,dusk,storm,night}.png`
（全景，shot 0，pitch 58°，distance 134.78，focus 0/−3.5）。
dawn / dusk 的平原上可见自东/西侧山体压过来的长影；morning 阴影短而淡；
storm 宽软；night 更软更冷。

### 9.3 帧率（1600×1000，全景，3 s rAF）

| profile | frames / elapsed | fps |
|---|---:|---:|
| dawn（最坏） | 197 / 3010 ms | **65.4** |
| storm | 192 / 3017 ms | **63.6** |

60 fps 达标。实施 LOD：阴影 pass 1/4 分辨率（1/16 片元）+ 16 步恒定 +
1/8 平均池化 R8 高度 + 3×3 模糊；没有在全景把步数减到 8 以下。

### 9.4 无条带

做法：16 步恒定循环、IGN 起手相位抖动、越界 mask（无 `break`）、
1–2 步 smoothstep penumbra、1/4 分辨率 3×3 高斯、线性上采样。
近景 dawn 阴影边缘的 420×280 原始像素裁切：
`D:\tmp\sm-shot\shadow-banding-crop.png`（全图 `shadow-dawn-close.png`），
边缘为连续渐变，无台阶/等高线式条带。

### 9.5 影子的实际强度（同一帧开/关对比）

同一 profile、同一机位，`setShadowStrength(0)` 对照：

| profile | meanAbsRGB | p95 | p99.9 |
|---|---:|---:|---:|
| dawn | 11.26 | 55.7 | 107.3 |
| dusk | 14.17 | 75.7 | 124.3 |
| storm | 10.87 | 22.0 | 26.0 |

dawn/dusk 的 p95 有 ~22% / ~30% 的逐通道差异，足以在无 UI 提示时读出长影；
storm 的差异小且分布宽，符合"漫射、软"的设定。

### 9.6 错误

五 profile 截图与帧率测试：console 0、pageerror 0、failed request 0。
dev/shadow.html：console / page errors 0，五个 profile、三个机位、
四个滑杆均生效。
