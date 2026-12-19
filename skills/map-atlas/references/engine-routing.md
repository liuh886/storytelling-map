# Engine routing and case boundaries

## Stack locks (verified 2026-12-18)

| Layer | Choice | Notes |
| --- | --- | --- |
| MapLibre | **6.22.0** exact | 2D/vector basemap + choropleth fill/line; worker copied beside bundle so no CDN request |
| deck.gl | **9.4.2** (`@deck.gl/core`, `@deck.gl/layers`, `@deck.gl/maplibre`) | `MapLibreOverlay` + `ScatterplotLayer` for bubble-cluster overlay; screen-pixel clustering is deterministic in browser |
| PMTiles | **4.5.0** | `pmtiles://` protocol; local static server must support Range requests (206) |
| Build | esbuild 0.28.2 via CLI | Bundles ESM `assets/engine.js` + CSS; copies `maplibre-gl-worker.mjs` |
| Export/QA | Playwright Core 1.66.1 + local Chrome (`channel: 'chrome'`) | Same engine/page as web; no maplibre-gl-native |
| Validator | Ajv 8.20.0 (draft 2020-12) | JSON Schema + semantic checks in `atlas-engine/src/spec/validator.mjs` |

## Routing rule

1. **Use composable recipes** (`choropleth`, `bubble-cluster`, `polygons`, `lines`, `symbols`, `raster`, `labels`) when the map is a 2D
   thematic map/static report figure. New maps should be a `map.spec.json`.
2. **Add/extend a recipe** only when a proven need cannot be expressed with
   existing params; update `atlas-recipes/*.json` paramsSchema, engine recipe
   module, `atlas-engine/tests/engine.test.mjs`, and docs.
3. **Do not port these cases into the generic engine**:
   - `living-atlas/` — Vite + Three.js cinematic 3D narrative stage (real DEM,
     shaders, director clock, audio); keep frozen as a story/3D special case.
   - `chongzhen/` — Atlas V2 evidence/declarative narrative player; keep its
     evidence gates and tests intact.
   - `coastal-cities/` — existing MapLibre 2D case; `shared/` is a frozen
     third-party bundle and legacy external references; new infrastructure does
     not depend on it.

## Interactive map component (MapLibre lifecycle)

`atlas-engine/src/engine/component/atlas-map-component.js` exports `createAtlasMap(options)` and owns the browser map lifecycle for interactive hosts (currently OceanHub): map creation with flat-view constraints, navigation/scale/attribution controls, worker URL, aria label, basemap style per theme + theme observation + error/timeout fallback, declarative base `sources` / SDF `images` / `layersForTheme`, event forwarding, and a facade (`getSource`, `getLayer`, `setFilter`, `setPaintProperty`, `setLayoutProperty`, `setFeatureState`, `queryRenderedFeatures`, camera, resize, etc.). Hosts pass plain MapLibre layer specs; they do not import MapLibre runtime themselves. Sync the vendored copy to OceanHub with `node atlas-engine/scripts/sync-oceanhub-component.mjs`.

## Offline and security boundaries

- No remote tiles/styles/fonts at runtime; `basemap.mode: "local-style"` must
  point at a local JSON file, remote URLs are rejected in validation.
- Export/QA start an ephemeral `127.0.0.1` static server with Range support.
- Data files stay local in `atlas-data/`; generated output goes to
  `atlas-output/` (gitignored).
- Bundled third-party code may contain unused documentation URL literals; QA
  asserts actual network requests, not string absence. Never add runtime
  loaders that fetch remote resources.


Reusable layer packages live in `atlas-layers/registry.json` and are resolved by `src/layers.mjs` before validation/build. Bilingual runtime (`i18n`, `_en` field fallback, language switch, `?lang=`) lives in `src/engine/browser/main.js`; add `i18n` and layer packages for every new map.


Named styles live in `atlas-styles/registry.json` and are resolved by `src/styles.mjs` (`loadStyles`, `resolveSpecTheme`, `resolveParamTokens`) before validation/build; base-layer packages use `@token` references so one package recolours across styles. `style` takes precedence over legacy `theme`.
