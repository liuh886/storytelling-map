# Map Atlas Showcase template (v1.0)

`showcase-atlas.html` is the **minimal reusable shell** extracted from the
Coastal China Atlas: plate tabs, a live style deck, iframe embedding, mobile
fallback and locale/style `postMessage` sync. It has no external dependencies
and no dossier/editorial sections — add those from the documented pattern when
a topic needs them.

## Use it

1. Build 2–3 specs that share datasets and layer packages (see
   `../references/showcase-coastal-china.md` for the multi-plate pattern).
2. Stage each built plate under `plates/<spec-id>/` (keep asset paths relative
   to the host page, e.g. rewrite `./assets/` → `../../assets/` when sharing
   one `assets/` folder), plus optional `exports/<id>.png` and
   `thumbs/<id>.jpg`.
3. Copy `showcase-atlas.html` to your site entry `index.html`.
4. Replace `PLATES`, `STYLES` and `DEFAULT_STYLE` in the inline script with
   your spec ids, localized labels, and the renderable style ids you want to
   offer. Every map now exposes basemap styles, projection and map elements in
   its settings panel; `"styleSwitcher": true` is optional/compatibility.
   The host style deck works through the engine's `atlas-set-style` message.
5. Serve locally and verify: plate tabs load each iframe, style deck and map
   title-card pills stay in sync, language switch syncs both ways, `?lang=en&style=ocean-dark`
   deep links work, mobile falls back to a thumbnail link and there are zero
   external requests.

## What stays bespoke

- Long-form editorial sections (hero stats, region cards, findings, craft
  notes) — design them per topic.
- Rich city/site dossiers (`coastal-cities/atlas/data/dossiers.json` +
  search/filter/tabs in the Coastal China page) — reuse the *pattern* and
  data-shaping rules from the reference, not the full page code.

Live example of a works/layers/styles catalog: `map-atlas/index.html` (generated from registries).

See also: `../references/showcase-coastal-china.md` (what was composed, QA
checklists, callout sizing, style variants, dossier policy).
