# Visual QA harness

Headless, offline, one-command visual QA for the storytelling-map stage. It
drives the **real UI** (no app instrumentation and no source edits), captures a
fixed screenshot matrix, records page health / fps / pixel samples, and can
compare two runs pixel by pixel to catch visual regressions.

Everything lives under `living-atlas/qa/`. Other living-atlas source/docs and the
repository-root files are not modified by the harness.

---

## 1. Setup

Install the harness's own dependencies once. They are isolated in
`qa/package.json`, so the app's dependency tree is untouched:

```bash
npm install --prefix qa   # or from living-atlas/: npm run qa:install
```

This installs `playwright-core` and `pngjs` into `qa/node_modules/` (ignored by
git). `playwright-core` does **not** download a browser: the harness launches
the Chrome already installed on the machine via `channel: 'chrome'`.

The one-time install needs registry access. After that the harness itself is
fully offline: it reads local files, talks only to `localhost`, and aborts any
external page request.

Requirements:

- Node.js 20+ (tested with 24.3.0).
- Google Chrome installed (the harness uses the stable `chrome` channel).
- The built app (`npm run build`) for the default file:// mode.

## 2. Capture a run

Build first, then shoot:

```bash
npm run build
node qa/shoot.mjs
```

The default target is the built single-file page:

```
file:///<living-atlas>/dist/index.html
```

Other targets:

```bash
# Dev server (start it yourself first):
npm run dev
node qa/shoot.mjs --dev

# Explicit URL or local HTML file:
node qa/shoot.mjs --url http://127.0.0.1:5173/
node qa/shoot.mjs --url ./dist/index.html

# Debug visibly:
node qa/shoot.mjs --headed
```

Options:

| Option | Meaning |
| --- | --- |
| `--url <value>` | `http(s)://`, `file:///`, or a local HTML path. |
| `--dev` | Shorthand for `http://127.0.0.1:5173/`. Does not start Vite. |
| `--samples <path>` | Pixel-sample config (default `qa/samples.json`). |
| `--headed` | Show Chrome instead of running headless. |
| `-h`, `--help` | Print usage. |

### What gets captured

Exactly 26 screenshots per run:

- **20 shot images**: each shot level `全景 / 远景 / 中景 / 近景 / 特写` at each
  viewport `1600x1000`, `1440x900`, `390x844`, `844x390`.
- **6 chapter images** at `1600x1000`: `十三副甲 / 统一女真 / 建后金 / 七大恨 /
  萨尔浒 / 尾声`.

Controls are clicked through the real DOM: shot buttons in `#shots`, timeline
segments in `#timeline-track`. On narrow viewports the shot labels are hidden by
design, so the harness clicks the same buttons by their accessible name
(`aria-label`); on desktop it uses the visible label. The exact method used is
recorded per screenshot in `report.json` (`clickedBy`) and `report.md`.

The timeline's visible names are the app's `TIMELINE_SHORT_NAMES`; the harness
matches the requested prefixes, so `尾声` resolves to the segment labelled
`尾声·崇祯即位` (`clickedBy: visible-text-contains`).

If a control cannot be found or clicked, the run records a **FAIL** for that
matrix cell. It does not silently skip it, and the contact sheet shows a
`MISSING` placeholder.

### Readiness and render settling

The app exposes `window.__atlas.ready` and `window.__atlas.getState()` (read
only; nothing is added or modified). The harness waits for:

1. `window.__atlas.ready === true`;
2. `getState().transitioning === false` and `#hud` without `is-transitioning`;
3. an extra 1500 ms settle after the initial load, and 380 ms after each
   camera flight.

The HUD auto-idles after 4 s, so the harness wakes it with a pointer move
before every click and screenshot.

## 3. Outputs

Each run writes to `qa/runs/<timestamp>/`:

| File | Contents |
| --- | --- |
| `report.json` | Full machine-readable report: checks, page diagnostics, fps, screenshots, samples, failures. |
| `report.md` | Human-readable PASS/FAIL report. |
| `contact-sheet.html` | Labeled grid of every capture, grouped by viewport and shot. Opens from `file://` with relative image paths. Missing cells are shown as `MISSING`. |
| `contact-sheet.png` | A full-page screenshot of the contact sheet, proving it renders. |
| `samples.json` | Copy of the sample config used, for provenance. |
| `*.png` | The 26 matrix screenshots. |
| `viewport-*-not-ready.png` | Only on failure: diagnostic frame when the app never became ready. |

`qa/runs/` is git-ignored.

### Page-health checks (all gated)

For every viewport/page load the harness records and fails on:

- console errors (`console.error`);
- uncaught page errors;
- failed network requests;
- HTTP responses with status >= 400;
- external network requests (anything not `file:`, `data:`, `blob:`, `about:`,
  `127.0.0.1`, `localhost` or `::1`) — these are aborted at the route level, so
  the page cannot phone home;
- canvas not filling the viewport, or a scrollable page;
- blank-looking frames (fewer than 8 unique sampled colours);
- missing or non-activating shot/chapter controls;
- fewer than 26 captured images;
- contact sheet failing to write or render.

### FPS

At `全景` on every viewport, the harness counts `requestAnimationFrame` frames
for 3 s and records frames, elapsed time and fps. The check fails below
**15 fps** (a floor that catches a frozen stage, not a performance target).
Headless Chrome's rAF can run above the display rate, so treat the number as a
relative regression signal rather than a real display refresh rate.

### Pixel samples

Samples are decoded from the PNG **outside the app** — nothing is exposed by
the page. For every screenshot the harness reports the sRGB hex at each
configured point.

Default `qa/samples.json`:

```json
{
  "samples": [
    { "name": "center",      "x": 0.5,  "y": 0.5 },
    { "name": "upper-left",  "x": 0.15, "y": 0.2 },
    { "name": "lower-right", "x": 0.85, "y": 0.8 },
    { "name": "sky-top",     "x": 0.5,  "y": 0.08 }
  ]
}
```

Coordinates are normalized `0..1` relative to each screenshot: `(0,0)` is the
top-left, `(1,1)` the bottom-right. Because captures use
`deviceScaleFactor: 1`, one normalized unit maps directly to CSS pixels.
A bare array of `{name,x,y}` objects is also accepted.

To add a sample, edit `qa/samples.json` (or pass `--samples <file>`) and use a
unique `name`, `x` and `y` in `0..1`. Out-of-range points, duplicate names or
missing names are rejected and reported as a FAIL; valid entries are still
used. Hex values are sRGB (`#rrggbb`) as stored in the screenshot.

### Exit codes (`shoot.mjs`)

| Code | Meaning |
| --- | --- |
| `0` | Every PASS/FAIL check passed (including the full 26-image matrix and contact sheet render). |
| `1` | At least one check failed, including a fatal harness/app error, missing build, unreachable page, missing control, blank frame, console/page error, bad request or incomplete matrix. |

A report and contact sheet are written even when the page crashes or the
target is unreachable.

## 4. Compare two runs

```bash
node qa/compare.mjs qa/runs/<runA> qa/runs/<runB>
```

It compares **same-named PNGs**, including `contact-sheet.png`. For each image
it reports:

- **mean absolute pixel difference** on sRGB channels:
  `sum(|dR| + |dG| + |dB|) / (pixels x 3)`, range 0–255;
- **% of pixels changed** by more than **8/255** on any RGB channel;
- **REGRESSION** when more than **2%** of pixels changed.

Size mismatches and decode errors are regressions. Images present in only one
run are reported as missing.

Output: `qa/runs/<timestamp>-diff/diff.md`, plus a console table.

Compare exit codes:

| Code | Meaning |
| --- | --- |
| `0` | No regressions and no missing images. |
| `1` | At least one regression or missing image. |
| `2` | Usage error, unreadable directory, or no same-named PNGs. |

### PNG decoding

`compare.mjs` uses **pngjs** (pure JavaScript, declared in `qa/package.json`).
No Python or Pillow is required; no external image tool is invoked.

Because shots contain live 3D rendering plus a time-driven film grain, tiny
pixel noise exists even with no app change. The >8/255 and >2% thresholds are
deliberate noise filters; a real layout, colour, camera or missing-element
change typically moves far more than 2% of pixels.

## 5. Recommended CI use

```bash
npm install
npm install --prefix qa   # or from living-atlas/: npm run qa:install
npm run build
node qa/shoot.mjs
node qa/compare.mjs qa/runs/<baseline-run> "$(ls -dt qa/runs/*/ | grep -v diff | head -1)"
```

Keep a known-good run directory as the baseline (or archive the PNGs in CI
artifacts). `shoot.mjs` is deterministic in viewport/DPR and matrix coverage,
but not frame-perfect: capture timing, GPU/ANGLE/driver, font availability and
the app's grain can vary between machines.

If another process may rebuild `dist/` while you capture two runs, snapshot the
build first and point both runs at that exact file, so the comparison isolates
app changes from build churn:

```bash
cp dist/index.html /tmp/baseline/index.html
node qa/shoot.mjs --url /tmp/baseline/index.html
node qa/shoot.mjs --url /tmp/baseline/index.html
node qa/compare.mjs qa/runs/<first> qa/runs/<second>
```

`report.json` records the target file's `meta.build.bytes` and `mtime` so two
runs can be proven to use the same artifact.

## 6. Known limitations

- **Chrome required.** The harness uses `channel: 'chrome'`; there is no
  bundled Chromium download. `--headed` exists only for debugging.
- **File:// mode needs the build.** With the default target, run
  `npm run build` first. Missing `dist/index.html` is a FAIL with a report.
- **Dev mode expects a server.** `--dev` does not start Vite; start
  `npm run dev` first. HMR/network timing can make dev captures less stable
  than dist captures.
- **Mobile controls are icon-only by design.** At 390 px wide the visible shot
  text is hidden by CSS, so the harness uses the buttons' `aria-label`. This is
  the same real button a user taps, not a synthetic shortcut.
- **Chapters only at 1600x1000**, per the brief. The other viewports capture
  shot levels only.
- **Timing-sensitive comparisons.** Screenshots happen after transitions settle,
  but camera easing, the opening flight, grain phase and HUD opacity transitions
  are not frame-locked. Very small diffs are expected; treat the >2% rule as the
  signal.
- **FPS is rAF-based.** In headless Chrome rAF may exceed 60 Hz, so absolute fps
  is not a monitor refresh measurement. Use it to compare the same machine and
  same mode over time.
- **Pixel comparison is exact-name and same-size.** Renaming screenshots or
  changing the matrix makes images look "missing"; viewport/DPR changes are
  regressions.
- **Raw pixel diff is not semantic.** It catches visual change, not whether the
  change is desired. Review `contact-sheet.png` for intent.
- **Network isolation is page-level.** External page requests are aborted and
  reported. The Chrome binary itself is launched with the brief's exact flags;
  the harness does not add enterprise/telemetry policies.
- **One browser at a time.** Runs are sequential by viewport (no parallelism),
  keeping CPU/GPU load and fps measurements stable.
- **Contact sheet is part of the comparison.** It embeds all screenshots, so a
  change to any capture also changes `contact-sheet.png`.

## 7. Merged-site interaction checks

`qa/interactions.mjs` (also `npm run qa:interactions` from `living-atlas/`) runs
after `npm run build`. It starts a temporary static server at the repository root
and verifies the parts of the merged product that screenshots do not cover:

- root portal links / CTAs resolve (200) to `living-atlas/index.html`,
  `chongzhen/index.html`, `chongzhen/roleplay.html`, `act-1/index.html` and
  `coastal-cities/index.html`, with no horizontal overflow at 1440 and 390 px;
- real mouse click on a person marker opens the chapter-specific card, dives to
  特写, pauses nothing implicitly (no playback active) and `Esc` / 回到原镜头
  restores the previous shot;
- off-frame people open the card without moving the camera;
- touch tap opens the card on 390×844 with 44 px controls inside the viewport;
- with WebGL disabled the fallback panel exposes links to the legacy Act 1,
  Chongzhen chapter and portal.

It prints PASS/FAIL lines and exits non-zero on any failure (38 checks at last
run, 2026-12-18).
