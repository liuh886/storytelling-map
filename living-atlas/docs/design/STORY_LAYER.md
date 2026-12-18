# 故事层 · Story Layer

> 地图不是故事的插图，是故事的舞台；戏在台上走，镜头跟着走。

The story layer turns the map from a storyboard into a stage. It owns the
moving pieces — army columns, their march trails and dust, and the city
state machines — while the existing stage owns terrain, camera, ink overlay
and HUD. Nothing here writes narrative copy: every actor name is a phrase
already present in `CHAPTERS` / `SARHU_STEPS`, and every path vertex comes
from the frozen Act 1 geometry.

## Files

| file | role |
|---|---|
| `src/story/paths.js` | real lon/lat polylines + arc-length `samplePath()` |
| `src/story/choreography.js` | per-chapter beat scripts (verbs, actors, paths, cities) |
| `src/story/actors.js` | `createStoryLayer()` — pure evaluation + scene application |
| `dev/story.html` | standalone Vite demo (neutral ground, scrubber, seek test) |

## The one invariant

```
evaluate(beat) → { actors, cities }        // pure
update(dt, beat) → apply that state        // no integration
```

`evaluate` never reads wall time, `dt`, camera state or the previous frame.
Every position is a fold over `(chapter, beat)` and static data. The same beat
therefore produces the same world on a first play, a backward scrub, a jump
or a screenshot. `update` only reads the evaluated state; `dt` is accepted for
API symmetry and is not used to move anything.

Motion inside an action is eased with smoothstep and sampled by *arc length*
(`paths.samplePath`), so a column does not visibly speed up in long segments
or crawl in short ones.

## API

```js
const story = createStoryLayer({ scene, camera, renderer, sampleHeight, tokens });

story.setChapter(4);          // load the 萨尔浒 script
story.setBeat(34.2);          // deterministic seek, applies immediately
story.evaluate(34.2);         // { beat, chapter, window, actors, cities } — pure
story.update(dt, 34.2);       // apply (call once per frame)
story.getActors();            // last applied actor states (debug)
story.getCities();            // last applied city states (debug)
story.getStats();             // instances / draw calls / update ms
story.getMetrics();           // current soldier/flag/city screen sizes
story.measureScreenSizes();   // projected max px at this frame (debug)
story.dispose();
```

`sampleHeight(x, z)` must be the *displayed* height (terrain height ×
exaggeration), exactly the value already passed to the marker kit. The layer
adds a sub-pixel surface lift when it places trails, dust and figures.

`tokens` is optional. Pass `docs/design/tokens.json` (or the runtime token
bundle) and the layer reads silk / ink / gold / vermilion from it; without it
the same canonical values are used as fallbacks.

## Screen-constant sizing

The story world is roughly 1 unit ≈ 7.8 km. A human-scaled 3D body would be a
monster, and a world-scaled flag becomes a red billboard. Every story symbol is
therefore authored in **CSS pixels** and converted at its own depth:

```
worldPerPx = 2 * depth * tan(fov / 2) / canvasCssHeight
vf         = cos(pitch) + viewY * sin(pitch) / depth   // exact local scale
worldH     = screenH * worldPerPx / vf
```

`vf` is solved at each actor's actual screen position, so an off-centre column
does not shrink or grow. One soldier height is chosen for the whole cast from
the average actor depth, so near and far columns never differ by 2× in the
same frame. The stage's `framingFit()` puts the five shots at approximately
135 / 79 / 42 / 24 / 12 world units; the mapping is
**9 / 11 / 13 / 16 / 18 px** (hard cap 20px).

## Actor model

An actor is a spatial entity, not an icon:

- **column** — 12–24 **ink brush ticks**, 2.6–4px wide and 9–18px high, each
  tapered at the tip with a dry-brush foot. At 全景 one file reads as a moving
  queue line; 远景/中景 show two/three ranks; 近景/特写 show three. The column
  is 52–160px long on screen by `strength`, times the stance spacing, with a
  hard cap of 180px. Individual ticks get ±2px vertical noise, but the whole
  column uses one averaged ground height so terrain bumps never make the rank
  bob. Marching files lean up to 4° into the direction of travel and open
  their spacing (×1.10); `camp` stands upright and closes up (×0.84), so the
  difference reads at 全景;
- **banner** — a 1px ink pole (30–39px tall) plus an irregular vertical cloth
  (16–22px wide, 22–29px high, 80% fill, 0.6px ink border and folds); gold for
  Jin, vermilion for Ming/coalition. It sits at the column centre, 10px
  further back, so it stays clear of the DOM city label at the column front.
  It tilts forward on `march`, back on `retreat`, and stands upright at camp;
- **march trail** — a terrain-hugging ink ribbon, 8–10px wide at the head,
  fading from 55% to 0 over ~3 beats of travel. This is the far-zoom cue that
  the column is *moving*, not a dot that changed number;
- **leading dot** — a 2.5–3px dot in the side colour (gold / vermilion),
  placed 5.5px ahead of a marching column so the eye reads the direction;
- **dust** — 7 puffs, 1.5–3px, only from 中景 in (none at 全景/远景).
  Intensity follows movement and decays over two beats.

Actor kinds supported: `army`, `envoy`. Envoys use one rider-sized banner and
no figure block.

## City state machine

```
安 (held) ──besiege──▶ 围 (besieged) ──fall──▶ 破 (broken)
                                      └─fall to:'降'─▶ 降 (surrendered)
raise ──▶ 安 (holder changes colour)
```

Visible changes only, no 3D buildings, all screen-sized:

- city ring radius 10–11px, tinted ink (安) → vermilion (围/破) → gold (降);
  the plane is scaled so the painted ring itself (66.25% of the texture)
  lands on the 10–11px radius;
- a tiny banner (14–17px pole, 7–8 × 9–11px cloth) sits **below-left** of the
  ring, clear of the DOM city label, and lowers/leans with state;
- 3–6 soft ink smoke puffs (3–6px) rise for 围 / 破 (thin wisp for 降);
- an 8 × 3px gate tick tints gold → vermilion → ink → silk;
- cloth colour follows the holder: gold for Jin, vermilion for Ming.

## Choreography

Action shape:

```js
{ atBeat, verb, actor, path?, target?, durBeats, to? }
```

- `atBeat` is **relative to the chapter start** (chapter starts 0 / 6 / 13 /
  19 / 27 / 71, the frozen cue-sheet values). `absoluteBeat()` resolves it.
- Verbs: only `march · camp · besiege · clash · volley · retreat · claim ·
  raise · fall`.
- `target` is an actor id for `clash`, a city id for `besiege` / `fall` /
  `raise`.
- `to` accepts the city outcomes `'破'` / `'降'` (default `'破'`).
- `path` is a key in `PATHS`.

Chapter 4 is authored around the six `battle-step` cues at absolute beats
35.5 / 41.5 / 47.5 / 53.5 / 59.5 / 65.5:

| step | action |
|---|---|
| 0 四路合围 | 明西/北/东/南 columns march from 沈阳 / 开原 / 宽甸 / 清河; 萨尔浒 is besieged |
| 1 西路覆没 | 八旗主力 counter-marches to 萨尔浒, clashes with 西路; 萨尔浒 falls |
| 2 北路再破 | 八旗主力 marches to 尚间崖, clashes with 北路 |
| 3 东路伏击 | 八旗主力 marches to 阿布达里冈, clashes with 东路 |
| 4 南路退兵 | 南路 retreats via 580,404; 后金哨骑 shadows and clashes |
| 5 结局 | 八旗主力 claims the field and raises the banner at 赫图阿拉 |

## Visual budget

Screen-sized, pooled once:

| pool | allocation |
|---|---|
| army poles / flags | 6 / 6 |
| lead dots | 6 |
| figure bodies / tips | 144 / 144 |
| dust puffs | 42 |
| city glyphs | 13 |
| city poles / flags / gates | 13 / 13 / 13 |
| smoke puffs | 78 |
| trail ribbon | 240 vertices (6 actors × 20 segments × 2) |

Allocated instances: 478. That is 12 draw calls for the whole story layer
(trail, dust, smoke, city glyph/gate/pole/flag, army pole/flag, lead dot,
figure body/tip). All materials are `toneMapped: false`; the palette is
limited to ink `#2b2417`, gold `#a5761a`, vermilion `#a33327` and silk
`#f3efe6` — no glow, no decorative gradients, no shadows. The trail is a tiny
custom shader carrying per-vertex alpha; every other mark is a canvas-painted
alpha texture tinted by material or instance colour.

## Integration notes (lead)

The layer deliberately does not touch `main.js`, `scene.js` or `style.css`.

1. Create it after the stage exists, passing the same height sampler used by
   the marker kit:
   ```js
   const story = createStoryLayer({
     scene: stage.scene,
     camera: stage.camera,
     renderer: stage.renderer,
     sampleHeight: (x, z) => terrain.sampleHeight(x, z) * stage.getExaggeration(),
   });
   ```
2. On `chapter-start`: `story.setChapter(cue.chapter)`.
3. On every director tick / seek: `story.update(dt, director.getVisualBeat())`
   (the layer only needs `beat`; `dt` is for API symmetry).
4. On a chapter seek: `story.setBeat(targetBeat)` after `setChapter`.
5. Camera-follow is a *reader* of the layer, not part of it:
   `story.getActors()` is already the evaluated state; pick the actor whose
   `mode` is `march` / `clash` and offset the camera focus by 0.5–0.7 as
   STORY_MOTION.md §6 requires.
6. City marker glyphs already exist in the marker kit; the story layer's city
   marks are the *state* layer (banner, smoke, gate tint), so they read as an
   addition rather than a duplicate. If the lead prefers no duplicate glyph,
   pass a filter or hide the 13 instance slots — the state marks still work.

## Demo

`npm run dev`, open `dev/story.html`.

- keys `1–6` switch chapters, `Space` play/pause, arrows nudge the beat;
- the scrubber seeks anywhere; the city labels show live 安/围/破/降;
- “seek 校验” evaluates the same beat twice, seeks forward, then backward,
  then far away and back, and compares deep JSON snapshots;
- URL parameters `?chapter=4&beat=34&play=0` make screenshot runs deterministic.
- `window.__storyDemo` exposes `seek()`, `evaluate()`, `getStats()`,
  `getActors()`, `getCities()`, `runSeekTest()` for verification.

## Verification (recorded)

Run on 2026-11-26 against the real built app:
`file:///D:/Documents/GitHub/storytelling-map/dist/index.html`, Chrome (ANGLE
WebGL), 1600×1000, chapter 4 (萨尔浒), 0 console errors.

**Required screenshots** (D:\tmp\sm-shot, beat 32 — all four Ming columns are
marching under the current cue timing)

| file | shot | what it shows |
|---|---|---|
| `actors2-overview.png` | 全景 | four 9px tick lines with 23px banners and 10px ink trails; city labels unobstructed |
| `actors2-far.png` | 远景 | 11px ticks, 25px banners, trails and lead dots clearly separated from the city marks |
| `actors2-mid.png` | 中景 | 13px ticks, 26px banners; the west column and its trail are legible from 沈阳 to 抚顺 |

**Motion pair** (same 全景, 1.5 beats apart)

| file | beat |
|---|---|
| `actors2-motion-a.png` | 31.0 |
| `actors2-motion-b.png` | 32.5 |

Actor displacement between the pair (world units): 明西 2.21, 明北 1.76,
明东 5.42, 明南 1.35; all four are still `march`. The column positions, trail
tails and lead dots visibly differ.

A shot matrix at beat 44 measured with `measureScreenSizes()`:

| shot | soldier max | flag cloth max | pole max | trail max | column max | labels |
|---|---|---|---|---|---|---|
| 全景 | 9.14px | 22.85px | 30.93px | 9.83px | 145.7px | 12 |
| 远景 | 11.15px | 24.38px | 32.90px | 9.83px | 143.3px | 11 |
| 中景 | 13.18px | 25.93px | 34.89px | 9.84px | 140.3px | 12 |
| 近景 | 16.23px | 28.06px | 37.68px | 9.86px | 130.4px | 11 |
| 特写 | 18.11px | 29.54px | 39.58px | 9.92px | 127.6px | 7 |

Soldiers stay 9–18px (cap 20), flag cloth 22–30px, poles 30–40px, and the
trail 9.8–9.9px in every shot. Within a frame the per-actor min and max differ
by <0.1px because the vertical scale is solved at each actor's actual screen
position. City banners sit at the column centre, 10px further back, so the
visible city labels stay clear. The authored trail starts at 55% opacity and
fades to 0 over 3 beats.

**Determinism** (chapter 4, beats 29 / 33 / 37 / 42 / 47 / 53 / 60 / 66)

- `evaluate(b)` twice at the same b, JSON deep-equal: 8/8 true;
- seek backwards 66 → 29 and compare to forward snapshots: true;
- jump to 29 then 77, return to 42: byte-identical to the first evaluation;
- across all six chapters: no NaN, no cross-chapter divergence; chapter 3
  ends with `fushun:降 / qinghe:破`, chapter 5 has
  `kaiyuan/tieling/yehe:破` and `shenyang/liaoyang` re-raised under Jin.

**Budget**

- actors: 6 (chapter 4 cast), cities: 13;
- allocated instances: 478; active at 中景: 262;
- story-layer draw calls: 12;
- `update` (evaluate + all scene writes) on the real terrain: 0.41 ms per
  call;
- QA: 26/26 screenshots, 74/74 checks, 0 console errors;
- `npm run build` succeeds (31 modules, `dist/index.html` 1.52 MB).

## Limitations / next hooks

- No 3D buildings; city marks are the state layer only.
- Camera-follow is intentionally not implemented inside the layer; the lead
  reads `getActors()` and offsets the focus.
- Territory expansion (`claim`) is represented by the actor's stance; the
  existing terrain shader / ink overlay remains the territory renderer.
- Screen sizes are derived from the average actor depth, matching the stage's
  five shot distances; if the camera language changes, update
  `soldierPxFromDepth()` in one place.

