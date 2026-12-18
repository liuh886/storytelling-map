# Outputs, QA and regression

## Build layout

`atlas-output/<spec-id>/` (gitignored; override with `--out`):

```text
web/
  index.html
  assets/engine.js          bundled MapLibre + deck.gl + PMTiles runtime (ESM)
  assets/engine.css         MapLibre CSS + report UI styles
  assets/maplibre-gl-worker.mjs
  data/map.json             spec, theme tokens, prepared layer data, legends, stats, sources
  data/basemap.pmtiles      only when basemap.mode = "pmtiles"
exports/<filename>.png      default 1920×1080 from outputs.png (or outputs.office)
qa/<spec-id>-<w>x<h>.png    viewport screenshots
qa/<spec-id>-qa-report.json
```

Web page narrative elements: title card (title/subtitle), legend with layer
titles/classes/no-data, source card with `annotations.source`, optional source
links (desktop), notes, as-of, disclaimer badge. Cards are plain text/semantic
HTML; map canvas is `#atlas-map`.

## Static serving & export

- `atlas export` builds and serves the web output from a temporary
  `127.0.0.1` server supporting `Range` (required for local PMTiles), waits for
  `window.__atlas.ready`, then screenshots the page at the spec's PNG dimensions.
- `python -m http.server 8000 --directory atlas-output/<spec-id>/web` for manual
  preview; use a server with Range support for PMTiles maps.
- Exported PNG and the web page use the same built payload; a 1920×1080
  screenshot of the built page should match the export pixel-for-pixel.

## QA command checks (`atlas qa`)

Per configured viewport (spec `qa.screenshotViewports`, default 1440×900 and
390×844):

1. HTTP 200 for `index.html`, assets and data.
2. `window.__atlas.ready === true`; map idle wait before screenshot.
3. Title equals spec title; source annotation text visible.
4. DOM legend item count ≥ planned items (including no-data item when present).
5. No page errors, no console errors.
6. `requireNoExternalRequests` (default true): zero requests off localhost.
7. No horizontal overflow (`scrollWidth <= innerWidth + 1`).
8. Links/anchors syntactically valid and local targets resolvable.
9. `.atlas-legend` and `.atlas-source-card` stay inside the viewport and are
   not internally clipped (`scrollHeight <= clientHeight + 1`).

QA writes `ok`, `failed`, `checks` and per-viewport state details (including
captured external request lists) to the report JSON; exit code 1 on any fail.

## Regression baseline (existing cases)

After any Map Atlas change, run and record:

```bash
npm test --prefix atlas-engine
(cd living-atlas && node qa/shoot.mjs)             # 74/74
(cd living-atlas && node qa/interactions.mjs)      # 38/38
node --test chongzhen/tests/*.test.cjs             # 53/53
node chongzhen/evidence/compile.cjs --check
python tools/verify_assets.py                      # ALL CHECKS PASSED
```

Archived M2 evidence: `docs/evidence/map-atlas-m2/` (Pilot A/B exports,
screenshots, QA reports). M3 reproduction log: `docs/evidence/map-atlas-m3/`.
