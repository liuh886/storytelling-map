# 地图标记套件 · MARKERS

`src/stage/markers.js` — cities, armies, people as painted map symbols; near shots turn the city dot into a hand-drawn 舆图 glyph. Only `three`.

## API
```js
const kit = createMarkerKit({ scene, camera, renderer, tokens,
  sampleHeight, onPersonHover, onPersonSelect });
kit.setCities([{ id, name, lon, lat, kind: 'capital' | 'city' }]);
kit.setArmies([{ id, side: 'jin' | 'ming', lon, lat, heading? }]);
kit.setPeople([{ id, name, lon, lat, visible }]);
kit.setShot(level);  // 0 全景 … 4 特写
kit.update(dt);      // per frame, after the camera moves
kit.dispose();
```

Debug: `getMarker`, `getGlyphRect`, `getDetailState`, `getStats`, `getCounts`.

## Screen size (P1)
One geometry unit = one CSS pixel, scaled per frame by
`worldPerPx = 2·depth·tan(fov/2)/canvasCssHeight` (manual `sizeAttenuation=false`),
then by shot `scaleBias`: 全景 1.25 · 远景 1.15 · 中景/近景/特写 1.0, constant
inside a shot. Billboards yaw around Y only; local Y ×`1/cos(pitch)` preserves
the authored pixel height. Poles: 12/15/18/22/24px; cloth fixed 12×8. Symbols
are `toneMapped=false`, so ink/leaf are not re-lit by ACES.

## Near-shot city glyph (P0)
At 中景 and wider only the 5/7/9px dot exists. On approach, once the nearest
marker is genuinely near, a **400ms** crossfade runs: dot alpha `1−g`, glyph
alpha `g`, same anchor; opacities always sum to 1. The glyph is canvas-2D,
screen-constant **64px** (**84px** capital): irregular 8–10-side wall, 1.5–2px
ink; gate gap + two-stroke gate tower; 3 roof-ridge strokes; a very light ochre
seep inside the wall (no fill). Capital adds a dashed outer 郭 + one gold dot.
No shadow. `getGlyphRect()` returns the box + `labelX/labelY`. Armies keep only
the banner; 近景/特写 add a 30×2px ink 列阵短线 (7 ticks), no soldiers. The 3D
city / spear / silhouette code remains but its three shot arrays are all zero,
so none is drawn. People stay 5px dots, 30% → 100% hover; reduced-motion 120ms.

## Cost / draw calls
New active layers: glyphs in **4 instanced draw calls** (3 normal variants +
capital), ranks in **1 instanced call**. The retained 3D city (27 potential)
and spears (2 potential) issue **0** calls by default; kit update ≈0.04ms.

## Exact sizes & tints
| Mark | Screen pixels | Tint |
|---|---|---|
| 都城 / 城池 | 9×9 square / 3px dot + 7px ring | gold `#a5761a` / vermilion `#a33327` |
| 城图记 | 64px (都城 84px) | ink `#2b2417`, ochre wash `#9a5a2f`, gold centre |
| 军旗 | pole 12–24px, cloth 12×8 | 后金 `#c9962e`; 明 `#a33327` |
| 列阵线 | 30×2px, 7 ticks | ink `#2b2417` @70% |
| 支线人物 | 5px dot + 1px silk ring | ink `#2b2417` / silk `#f3efe6`, 30% |
| 墨晕 | ≤6×3px, 10% ink | ink `#2b2417` |

## Integration (3 lines)
```js
const kit = createMarkerKit({ scene, camera, renderer, tokens, sampleHeight: (x, z) => terrain.sampleHeight(x, z) * stage.getExaggeration() });
kit.setCities(cities); kit.setArmies(armies); kit.setPeople(people);
// rAF, after camera update: kit.update(dt); kit.setShot(stage.getShot());
```
