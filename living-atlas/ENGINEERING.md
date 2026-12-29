# v5 活舆图 · Engineering Base

> **现状（2026-12-18）**：本文件最初写于工程脚手架阶段（2026-11-25），其中
> 的“temporary HUD / rendering not rebuilt”等描述已过时。活舆图现已完成六场
> 叙事舞台、着色器、配乐总谱、演员系统、人物档案与 QA，并迁入 `living-atlas/`
> 子工程并入仓库主线；最新状态以 `docs/STATUS.md` 与根 `docs/V5_INTEGRATION.md`
> 为准。下文保留的工程约束（数据冻结、单文件构建、资产来源）仍然有效。
>
> 路径说明：下文路径除非特别注明，均相对 `living-atlas/`；旧版参考
> `act-1/` 已于 2026-12-18 删除（`three.min.js` 迁至 `chongzhen/assets/`），
> 资产管线位于仓库根 `tools/`。

Status: **integrated** (originally an engineering scaffold; see status note above).

(Historical note: the legacy `act-1/` reference build was removed on 2026-12-18.) `README.md` and
`docs/HANDOVER.md` at the repository root belong to the project/design side and
are not maintained here.

## Requirements

- Node 24 / npm 11 (tested with Node v24.3.0, npm 11.4.2)
- Chrome for the headless screenshot check
- Installed versions: `three@0.186.0` (exact pin), `vite@8.3.8`,
  `vite-plugin-singlefile@2.3.4`

## Commands

```bash
npm install
npm install --prefix qa   # QA dependencies (playwright-core, pngjs)
npm run dev      # http://localhost:5173/app.html  (the entry is app.html, not /)
npm run build    # writes dist/index.html (QA) and publishes living-atlas/index.html
npm run preview  # serves dist/ (index.html at /)
npm run qa       # 26-shot matrix + 74 checks
npm run qa:interactions  # portal / person card / touch / WebGL fallback checks
```

`app.html` is the Vite entry. After the build a small Vite plugin renames
`dist/app.html` to `dist/index.html` and copies the self-contained file to
`living-atlas/index.html`, which the repository-root portal links as
`living-atlas/`.

## File map

```
app.html                 Vite entry: <canvas> + temporary HUD
vite.config.js           single-file build config (see below)
package.json             three pinned to 0.186.0
src/
  main.js                boots DEM, stage, temporary HUD and chapter wiring
  style.css              full-viewport stage + HUD/timeline
  stage/
    scene.js             Three.js renderer, lights, DEM-displaced terrain, camera
  data/
    chapters.js          CHAPTERS (6) + non-uniform timeline labels/widths/durations
    sarhu.js             SARHU_STEPS (6 battle steps, exact Act 1 HTML strings)
    people.js            FAC faction colours + PEOPLE (15 figures)
    geo.js               GEO frame, TW/TD/SEGX/SEGZ, W/D, DEM decode + heightAt
  assets/
    dem.png              SRTM DEM grid, 256 x 184 (historically copied from removed act-1/assets)
    basemap.jpg          OSM reference mosaic (reference only, not rendered)
    nurhaci.webp         portrait asset (not rendered in this slice)
dist/index.html          generated single file (gitignored; QA target)
index.html               published copy of the single file (committed)
```

## Where the data lives (do not reword)

All four modules were **extracted verbatim** from the historical `act-1/index.html` (removed 2026-12-18); each file
carries a header stating this. Chinese narrative strings are frozen product
content: do not paraphrase, translate or "improve" them.

- `src/data/chapters.js` — `CHAPTERS` (exact objects, including `weight`,
  `duration`, `focus`, `narr`, `facts`, `balance`), `TIMELINE_SHORT_NAMES`,
  `TIMELINE_YEAR_LABELS`, and derived `CHAPTER_TIMELINE` (index, labels,
  weight, duration in ms). Timeline segment width = `weight`; playback time =
  `duration`.
- `src/data/sarhu.js` — `SARHU_STEPS` (6 steps, exact `label`/`html`).
- `src/data/people.js` — `FAC` and `PEOPLE` (15, exact spots/locs/sts).
- `src/data/geo.js` — geographic/temporal frame and terrain helpers:
  `GEO = { lon0:118.6, lon1:128.4, lat0:39.2, lat1:44.4 }`,
  `TW=104, TD=74, SEGX=150, SEGZ=106`,
  `W(x)=(x-500)/10`, `D(y)=(y-350)/10`,
  and mirrored `loadDEM`, `elevAt`, `heightMetersAt`, `elevToH`, `heightAt`.
  Coordinates must stay in this frame so Act 1 content (cities, routes, people
  spots) lands in the same places.

The DEM is decoded as Act 1 does: R channel / 255 * 2800 metres, bilinearly
sampled between `(118.6E, 44.4N)` and `(128.4E, 39.2N)`. `heightAt()` keeps the
Act 1 vertical scale; `src/stage/scene.js` applies a display-only
`TERRAIN_Y_SCALE = 1.35` to the terrain geometry so relief reads.

## Single-file constraint

`npm run build` must produce exactly one self-contained `dist/index.html` that
opens correctly from `file://` with no server:

- `viteSingleFile()` inlines the JS and CSS (one inline `<script type="module">`).
- `build.cssCodeSplit: false` and `build.assetsInlineLimit` set to 8 MB.
- Every imported image becomes a `data:` URI (currently `dem.png`).
- `base: './'`.

Historical scaffold build (2026-11-25): **587,944 bytes**; the current integrated build is ~1.53 MB and verified by `npm run qa`. `dist/`
contains only `index.html`, zero `src`/`href` attributes, zero `assets/`
references, and one inline `data:image/png;base64` DEM. The only `http(s)` strings
in the output are comments/identifiers inside the bundled Three.js source, not
network requests.

Do not add a runtime fetch of a file next to the bundle; that breaks the
single-file / `file://` contract. Import assets so Vite inlines them.

## Verification

Headless Chrome verification (outside the repo, in `D:\tmp\sm-shot\`):

- `file:///D:/Documents/GitHub/storytelling-map/living-atlas/dist/index.html`
- launch: `playwright-core` with `channel: 'chrome'`, headless, `--use-gl=angle`
- screenshots: `v5-scaffold-desktop-1600x1000.png`,
  `v5-scaffold-mobile-390x844.png`, `v5-scaffold-mobile-chapter2.png`
- verified: WebGL 2.0 alive, canvas exactly 1600x1000 and 390x844, no page
  scroll, 16,157 terrain vertices, 6 timeline buttons, 0 page errors, 0 console
  errors, 0 failed requests, 0 HTTP >= 400.
- `npm run dev` was started on port 5199 and returned 200 for `app.html`,
  `src/main.js` and `src/assets/dem.png`, then was stopped.

## Known gaps / deferred (current, see `docs/STATUS.md`)

- 时间拖拽＝版图 / 行军 / 城池 / 人物同步连续变形（招牌交互 1）
- 近景城池真实体量（当前为墨线图记与已预留的 3D 通道）
- 墨笔树 / 林带、硝烟与雪等粒子
- 真人试讲、真机性能与静音理解验收
- 第二幕及后续由仓库根 `chongzhen/` 崇祯篇承接；活舆图当前范围仍为第一幕
- Portrait (390x844) crops the map to fill the stage rather than fitting the
  whole 104x74 world; no drag-orbit, wheel zoom or touch gestures yet.
- No automated test suite in-repo; the browser check script lives outside the
  repo. No commit or push has been made.
