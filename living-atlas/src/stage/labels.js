/*
 * Screen-space map labels — DOM typography over the WebGL stage.
 *
 * See docs/design/LABELS.md for the API and the density / collision rules.
 * Design constraints come from ART_DIRECTION.md §3.4, §4.3, §4.4 and §8:
 *   - real type, never canvas sprites;
 *   - silk halo, 2.5px, no directional shadow;
 *   - 16 / 14 / 12 px by kind, sub-labels never below 10px;
 *   - vertical 题签 at 全景 / 远景 on wide screens, and at 全景 on narrow
 *     screens (the only way seven key cities fit 390px without overlaps);
 *   - a collision loser is hidden — never pushed off-screen, rotated or shrunk.
 *
 * The only runtime dependency is three (for the camera matrices) plus the
 * shared geographic frame in ../data/geo.js (which must not be redefined).
 */

import { GEO, TW, TD, heightAt } from '../data/geo.js';

/* Shot 0 全景 .. 4 特写. A label is admitted when priority >= threshold.
 *
 * The composite feeds the Act 1 narrative tiers directly (capital 4 · battle 3
 * · fort 3 · town 2 · person 1; off-frame people 1.8), so 全景 admits all city
 * labels — including the three key towns 开原/铁岭/宁远 — while people wait for
 * 中景. Collision still decides which of the admitted labels can actually sit
 * on the silk; the thresholds only choose the tier.
 *
 * Caps are a second safety net so a data-rich chapter cannot turn 全景 into
 * mush; the cap is applied after priority sorting, before collision. */
export const DENSITY = Object.freeze({
  thresholds: Object.freeze([2, 2, 1, 0, 0]),
  caps: Object.freeze([16, 26, 40, 60, 80]),
});

export const KIND_SIZE = Object.freeze({
  capital: 16,
  city: 14,
  place: 12,
  person: 14,
});

const KIND_RANK = { capital: 4, city: 3, person: 2, place: 1 };
const KIND_CLASS = {
  capital: 'is-capital',
  city: 'is-city',
  place: 'is-place',
  person: 'is-person',
};

const FADE_MS = 180;
const LABEL_LIFT = 10;      /* label baseline sits 10px above the anchor */
const COLLISION_GAP = 6;    /* minimum screen-space breathing room */
const EDGE_PAD = 8;         /* keep the 2.5px halo + stroke inside the frame */
const MAX_DEPTH = 360;      /* cheap fog/depth cull, no raycasting */
const MIN_FONT_PX = 10;

/* ------------------------------------------------------------------ frame */

/** lon/lat -> world x/z, using exactly the frame in src/data/geo.js. */
export function lonLatToWorld(lon, lat) {
  return {
    x: (lon - GEO.lon0) / (GEO.lon1 - GEO.lon0) * TW - TW / 2,
    z: (GEO.lat1 - lat) / (GEO.lat1 - GEO.lat0) * TD - TD / 2,
  };
}

function hexToRgba(hex, alpha) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return `rgba(243,239,230,${alpha})`;
  let h = m[1];
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function clamp(n, lo, hi) { return n < lo ? lo : n > hi ? hi : n; }

/* Resolve the light/dark palette out of docs/design/tokens.json without
 * assuming more than the documented shape. opts.theme overrides. */
function resolvePalette(tokens, theme) {
  const colors = (tokens && tokens.colors) || {};
  const which = theme || 'light';
  const themeColors = colors[which] || colors.light || {};
  const support = themeColors.support || {};
  const serif =
    (tokens && tokens.type && tokens.type.families && tokens.type.families.serif) ||
    '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", serif';
  return {
    ink: (support.ink && support.ink.hex) || '#2b2417',
    ink2: (support.ink2 && support.ink2.hex) || '#5c5340',
    silk: (support.silk && support.silk.hex) || '#f3efe6',
    font: serif,
  };
}

/* -------------------------------------------------------------- style sheet */

function cssForLayer() {
  return `
.sml-label {
  position: absolute;
  left: 0;
  top: 0;
  width: max-content;
  max-width: none;
  padding: 0;
  margin: 0;
  pointer-events: none;
  visibility: hidden;
  transition: visibility 0s linear ${FADE_MS}ms;
  transform: translate3d(-9999px, -9999px, 0) translate(-50%, -100%);
  will-change: transform;
  backface-visibility: hidden;
  font-family: var(--sml-font);
  font-synthesis: none;
  font-style: normal;
  font-weight: 400;
  font-size: var(--sml-size);
  line-height: 1.4;
  letter-spacing: .08em;
  text-align: center;
  white-space: nowrap;
  color: var(--sml-ink);
}
.sml-label.is-visible {
  visibility: visible;
  transition-delay: 0s;
}
.sml-fade {
  display: block;
  opacity: 0;
  transition: opacity ${FADE_MS}ms cubic-bezier(.22,.61,.21,1);
}
.sml-label.is-visible .sml-fade { opacity: 1; }
.sml-main {
  display: block;
  paint-order: stroke fill;
  -webkit-text-stroke: 2.5px var(--sml-halo);
  text-shadow: 0 0 .16em var(--sml-halo), 0 0 .38em var(--sml-halo);
}
.sml-sub {
  display: block;
  margin-top: .16em;
  font-size: ${MIN_FONT_PX}px;
  line-height: 1.2;
  letter-spacing: .06em;
  color: var(--sml-ink2);
  paint-order: stroke fill;
  -webkit-text-stroke: 3px var(--sml-halo);
  text-shadow: 0 0 .2em var(--sml-halo);
}
.sml-label.is-capital .sml-main { font-weight: 700; }
.sml-label.is-city .sml-main { font-weight: 600; }
.sml-label.is-person .sml-main { font-weight: 500; }
.sml-label.is-vertical .sml-fade {
  writing-mode: vertical-rl;
  text-orientation: upright;
  line-height: 1;
}
.sml-label.is-vertical .sml-sub { display: none; }
.sml-reduced .sml-label { transition: none; }
.sml-reduced .sml-fade { transition: none; }
`;
}

/* ------------------------------------------------------------------- layer */

/**
 * @param {object} opts
 * @param {THREE.PerspectiveCamera} opts.camera
 * @param {THREE.WebGLRenderer}    opts.renderer
 * @param {HTMLCanvasElement}      opts.domElement  canvas the camera renders to
 * @param {object}                 opts.tokens      docs/design/tokens.json
 * @param {HTMLElement} [opts.container] overlay container; created if omitted
 * @param {HTMLElement} [opts.mount]     host for the created container
 * @param {'light'|'dark'} [opts.theme]
 * @param {(x:number,z:number)=>number} [opts.getHeightAt] world y of terrain
 */
export function createLabelLayer(opts = {}) {
  const camera = opts.camera;
  const renderer = opts.renderer || null;
  const domElement = opts.domElement || (renderer && renderer.domElement);
  if (!camera || !domElement) {
    throw new TypeError('createLabelLayer: opts.camera and opts.domElement are required');
  }

  const palette = resolvePalette(opts.tokens, opts.theme);
  const halo = hexToRgba(palette.silk, 0.88);
  const reduceQuery = typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

  let container = opts.container || null;
  const ownsContainer = !container;
  if (!container) {
    container = document.createElement('div');
    Object.assign(container.style, {
      position: 'fixed',
      inset: '0',
      overflow: 'hidden',
      pointerEvents: 'none',
      zIndex: '4',
    });
    (opts.mount || document.body).appendChild(container);
  }
  container.setAttribute('data-label-layer', '');
  container.setAttribute('aria-hidden', 'true');
  container.style.setProperty('--sml-font', palette.font);
  container.style.setProperty('--sml-ink', palette.ink);
  container.style.setProperty('--sml-ink2', palette.ink2);
  container.style.setProperty('--sml-halo', halo);

  const styleEl = document.createElement('style');
  styleEl.setAttribute('data-label-layer-style', '');
  styleEl.textContent = cssForLayer();
  container.appendChild(styleEl);

  /* ---------------------------------------------------------- local state */

  let items = [];
  let shot = 0;
  let disposed = false;
  let reduced = !!(reduceQuery && reduceQuery.matches);
  let lastVisible = 0;
  let admitted = 0;
  let lastUpdateMs = 0;
  let verticalState = false;

  const viewport = { width: 1, height: 1, left: 0, top: 0 };

  const candidates = [];
  const placed = [];

  /*
   * HUD chrome is a collision obstacle too. Without this, a camera move can
   * slide a place name under the seal or the title and it reads as a bug.
   * Rects are re-measured every few frames (cheap, 12 nodes).
   */
  const OBSTACLE_SELECTORS = [
    '#seal',
    '#tiqian',
    '#close-chapter',
    '#chapter-mobile',
    '#legend',
    '#legend-toggle',
    '#shots',
    '#speed',
    '#mute',
    '#subtitle',
    '#timeline',
    '#source',
    '#overture',
  ];
  const OBSTACLE_GAP = 6;
  const obstacleRects = [];
  let obstacleTick = 9;

  function measureObstacles() {
    obstacleRects.length = 0;
    if (typeof document === 'undefined') return;
    for (let i = 0; i < OBSTACLE_SELECTORS.length; i += 1) {
      const el = document.querySelector(OBSTACLE_SELECTORS[i]);
      if (!el) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      if (parseFloat(cs.opacity || '1') < 0.12) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      obstacleRects.push({ x: r.left, y: r.top, w: r.width, h: r.height });
    }
  }

  function hitsObstacle(bx, by, bw, bh) {
    for (let i = 0; i < obstacleRects.length; i += 1) {
      const o = obstacleRects[i];
      if (
        bx < o.x + o.w + OBSTACLE_GAP &&
        bx + bw + OBSTACLE_GAP > o.x &&
        by < o.y + o.h + OBSTACLE_GAP &&
        by + bh + OBSTACLE_GAP > o.y
      ) {
        return true;
      }
    }
    return false;
  }

  /* ------------------------------------------------------------- viewport */

  function measureViewport() {
    if (disposed || !domElement.isConnected) return;
    const cr = domElement.getBoundingClientRect();
    const qr = container.getBoundingClientRect();
    viewport.width = Math.max(1, cr.width);
    viewport.height = Math.max(1, cr.height);
    viewport.left = cr.left - qr.left;
    viewport.top = cr.top - qr.top;
    for (let i = 0; i < items.length; i += 1) items[i]._viewDirty = true;
  }

  const ro = typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver(() => { measureViewport(); })
    : null;
  if (ro) {
    ro.observe(domElement);
    ro.observe(container);
  }
  function onWindowResize() { measureViewport(); }
  function onWindowScroll() { measureViewport(); }
  window.addEventListener('resize', onWindowResize);
  window.addEventListener('scroll', onWindowScroll, true);

  if (reduceQuery) {
    const onReduce = (e) => {
      reduced = e.matches;
      container.classList.toggle('sml-reduced', reduced);
    };
    if (reduceQuery.addEventListener) reduceQuery.addEventListener('change', onReduce);
    else if (reduceQuery.addListener) reduceQuery.addListener(onReduce);
    container.classList.toggle('sml-reduced', reduced);
  }

  /* --------------------------------------------------------------- labels */

  function makeElement(it) {
    const el = document.createElement('div');
    el.className = `sml-label ${KIND_CLASS[it.kind] || 'is-place'}`;
    el.dataset.labelId = it.id;
    el.dataset.kind = it.kind;
    el.dataset.visible = '0';
    el.style.setProperty('--sml-size', `${it.size}px`);
    el.setAttribute('aria-hidden', 'true');

    const fade = document.createElement('span');
    fade.className = 'sml-fade';
    const main = document.createElement('span');
    main.className = 'sml-main';
    main.textContent = it.text;
    fade.appendChild(main);
    if (it.sub) {
      const sub = document.createElement('span');
      sub.className = 'sml-sub';
      sub.textContent = it.sub;
      fade.appendChild(sub);
    }
    el.appendChild(fade);
    container.appendChild(el);
    return el;
  }

  function wantsVertical(it, level, width) {
    const maxLevel = width >= 600 ? 1 : 0;
    return (
      level <= maxLevel &&
      it.kind !== 'person' &&
      Array.from(it.text).length <= 6
    );
  }

  /* Apply writing-mode + measure every label once. Reading offset boxes in a
   * batch (after all class writes) keeps this off the per-frame path. */
  function applyOrientationAndMeasure() {
    if (disposed) return;
    const wasHidden = container.style.visibility;
    container.style.visibility = 'hidden';
    let changed = false;
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      const vertical = wantsVertical(it, shot, viewport.width);
      if (vertical !== it.vertical) {
        it.vertical = vertical;
        it.el.classList.toggle('is-vertical', vertical);
        changed = true;
      }
    }
    verticalState = shot <= (viewport.width >= 600 ? 1 : 0);
    /* Reads after writes; one layout flush for the whole batch. */
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      const r = it.el.getBoundingClientRect();
      it.w = Math.max(1, r.width);
      it.h = Math.max(1, r.height);
      it._viewDirty = true;
      it._tx = NaN;
      it._ty = NaN;
    }
    container.style.visibility = wasHidden || '';
    return changed;
  }

  function measureAll() {
    if (disposed) return;
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      it.vertical = undefined; /* force class application */
      it._tx = NaN;
      it._ty = NaN;
    }
    applyOrientationAndMeasure();
  }

  function hideElement(it) {
    if (!it.visible) return;
    it.visible = false;
    it.el.classList.remove('is-visible');
    it.el.dataset.visible = '0';
  }

  function destroyItems() {
    for (let i = 0; i < items.length; i += 1) {
      if (items[i].el && items[i].el.parentNode) items[i].el.parentNode.removeChild(items[i].el);
    }
    items = [];
  }

  /* --------------------------------------------------------------- public */

  function setItems(list) {
    if (disposed) return;
    destroyItems();
    const next = [];
    const src = Array.isArray(list) ? list : [];
    for (let i = 0; i < src.length; i += 1) {
      const it = src[i];
      if (!it) continue;
      const kind = Object.prototype.hasOwnProperty.call(KIND_SIZE, it.kind) ? it.kind : 'place';
      const itemOpacity = Number(it.opacity);
      const lon = Number(it.lon);
      const lat = Number(it.lat);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      const world = lonLatToWorld(lon, lat);
      const text = String(it.text == null ? '' : it.text);
      if (!text) continue;
      const item = {
        id: String(it.id == null ? `label-${i}` : it.id),
        index: i,
        text,
        sub: it.sub == null ? '' : String(it.sub),
        kind,
        priority: Number.isFinite(Number(it.priority)) ? Number(it.priority) : 0,
        /* optional per-item ceiling, used by the 60% off-frame people */
        opacity: Number.isFinite(itemOpacity) ? clamp(itemOpacity, 0, 1) : 1,
        size: KIND_SIZE[kind],
        lon,
        lat,
        wx: world.x,
        wz: world.z,
        wy: 0,
        vertical: undefined,
        visible: false,
        w: 1,
        h: 1,
        _sx: 0,
        _sy: 0,
        _depth: 0,
        _show: false,
        _tx: NaN,
        _ty: NaN,
        _opacity: -1,
        _viewDirty: true,
      };
      item.wy = (typeof opts.getHeightAt === 'function'
        ? Number(opts.getHeightAt(item.wx, item.wz))
        : heightAt(item.wx, item.wz)) + 0.32;
      if (!Number.isFinite(item.wy)) item.wy = 0.32;
      item.el = makeElement(item);
      next.push(item);
    }
    items = next;
    measureViewport();
    measureAll();
    lastVisible = 0;
  }

  function setShot(level) {
    const next = clamp(Math.round(Number(level) || 0), 0, 4);
    if (next === shot) return;
    shot = next;
    /* Orientation is settled lazily in update(), once the camera is current. */
    for (let i = 0; i < items.length; i += 1) items[i]._viewDirty = true;
  }

  function ensureCameraMatrices() {
    camera.updateMatrixWorld();
    if (camera.matrixWorldInverse && camera.matrixWorld) {
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    }
  }

  function update() {
    if (disposed) return;
    const t0 = performance.now();
    if (!items.length) {
      lastUpdateMs = performance.now() - t0;
      return;
    }

    /* Re-orient when the shot / viewport crosses the 题签 rule. */
    const verticalWanted = shot <= (viewport.width >= 600 ? 1 : 0);
    if (verticalWanted !== verticalState) applyOrientationAndMeasure();

    ensureCameraMatrices();
    obstacleTick = (obstacleTick + 1) % 10;
    if (obstacleTick === 0) measureObstacles();
    const m = camera.matrixWorldInverse.elements;
    const p = camera.projectionMatrix.elements;
    const near = camera.near || 0.5;
    const width = viewport.width;
    const height = viewport.height;
    const left = viewport.left;
    const top = viewport.top;
    const threshold = DENSITY.thresholds[shot];
    const cap = DENSITY.caps[shot];
    const getHeight = typeof opts.getHeightAt === 'function' ? opts.getHeightAt : null;

    candidates.length = 0;
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      it._show = false;
      if (it.priority < threshold) {
        hideElement(it);
        continue;
      }
      if (getHeight) {
        const y = Number(getHeight(it.wx, it.wz)) + 0.32;
        if (Number.isFinite(y)) it.wy = y;
      }
      const x = it.wx;
      const y = it.wy;
      const z = it.wz;

      /* View space first: cheap behind-camera / depth cull. */
      const vx = x * m[0] + y * m[4] + z * m[8] + m[12];
      const vy = x * m[1] + y * m[5] + z * m[9] + m[13];
      const vz = x * m[2] + y * m[6] + z * m[10] + m[14];
      if (vz > -near) {
        hideElement(it);
        continue;
      }
      const depth = -vz;
      if (depth > MAX_DEPTH) {
        hideElement(it);
        continue;
      }

      /* Then projection. */
      const cx = vx * p[0] + vy * p[4] + vz * p[8] + p[12];
      const cy = vx * p[1] + vy * p[5] + vz * p[9] + p[13];
      const cw = vx * p[3] + vy * p[7] + vz * p[11] + p[15];
      if (!(cw > 1e-6)) {
        hideElement(it);
        continue;
      }
      const sx = (cx / cw * 0.5 + 0.5) * width + left;
      const sy = (-(cy / cw) * 0.5 + 0.5) * height + top;
      const w = it.w;
      const h = it.h;
      const bx = sx - w / 2;
      const by = sy - LABEL_LIFT - h;
      /* Cull partial boxes rather than clipping a glyph at the viewport edge.
       * The pad also covers the 2.5px paint-order stroke, which lives outside
       * getBoundingClientRect's layout box. Nothing is nudged inward. */
      if (
        bx < left + EDGE_PAD ||
        bx + w > left + width - EDGE_PAD ||
        by < top + EDGE_PAD ||
        by + h > top + height - EDGE_PAD
      ) {
        hideElement(it);
        continue;
      }

      /* Never let a place name slide under the HUD chrome. */
      if (hitsObstacle(bx, by, w, h)) {
        hideElement(it);
        continue;
      }

      it._sx = sx;
      it._sy = sy;
      it._depth = depth;
      candidates.push(it);
    }

    admitted = candidates.length;
    candidates.sort((a, b) => (
      b.priority - a.priority ||
      (KIND_RANK[b.kind] || 0) - (KIND_RANK[a.kind] || 0) ||
      a._depth - b._depth ||
      a.index - b.index
    ));

    /* Greedy screen-space AABB. Losers are simply not marked visible. */
    placed.length = 0;
    const limit = Math.min(cap, candidates.length);
    for (let i = 0; i < candidates.length && placed.length < limit; i += 1) {
      const it = candidates[i];
      const bx = it._sx - it.w / 2;
      const by = it._sy - LABEL_LIFT - it.h;
      let clear = true;
      for (let j = 0; j < placed.length; j += 1) {
        const q = placed[j];
        const qx = q._sx - q.w / 2;
        const qy = q._sy - LABEL_LIFT - q.h;
        if (
          bx < qx + q.w + COLLISION_GAP &&
          bx + it.w + COLLISION_GAP > qx &&
          by < qy + q.h + COLLISION_GAP &&
          by + it.h + COLLISION_GAP > qy
        ) {
          clear = false;
          break;
        }
      }
      if (clear) {
        it._show = true;
        placed.push(it);
      }
    }

    /* Batch writes: visibility/fade class, transform, depth opacity. */
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      if (!it._show) {
        hideElement(it);
        continue;
      }
      if (!it.visible) {
        it.visible = true;
        it.el.classList.add('is-visible');
        it.el.dataset.visible = '1';
        it._opacity = -1;
      }
      const x = it._sx;
      const y = it._sy - LABEL_LIFT;
      if (!(Math.abs(x - it._tx) < 0.05 && Math.abs(y - it._ty) < 0.05)) {
        it._tx = x;
        it._ty = y;
        it.el.style.transform =
          `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) translate(-50%, -100%)`;
      }
      /* Depth cue: distant labels recede without ever dropping to invisible.
       * `it.opacity` is the per-item ceiling (off-frame people use 0.6). */
      const t = clamp((it._depth - 40) / 320, 0, 1);
      const smooth = t * t * (3 - 2 * t);
      const opacity = (1 - 0.35 * smooth) * it.opacity;
      if (Math.abs(opacity - it._opacity) > 0.02) {
        it._opacity = opacity;
        it.el.style.opacity = opacity.toFixed(3);
      }
    }

    lastVisible = placed.length;
    lastUpdateMs = performance.now() - t0;
  }

  function getStats() {
    return {
      items: items.length,
      visible: lastVisible,
      admitted,
      shot,
      vertical: verticalState,
      updateMs: lastUpdateMs,
      reducedMotion: reduced,
      viewport: { width: viewport.width, height: viewport.height },
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (ro) ro.disconnect();
    window.removeEventListener('resize', onWindowResize);
    window.removeEventListener('scroll', onWindowScroll, true);
    destroyItems();
    if (styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);
    if (ownsContainer && container.parentNode) container.parentNode.removeChild(container);
    else {
      container.removeAttribute('data-label-layer');
      container.removeAttribute('aria-hidden');
    }
  }

  /* Initial viewport + reduced-motion class. */
  measureViewport();
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      if (disposed) return;
      measureViewport();
      if (items.length) measureAll();
    }).catch(() => {});
  }

  return {
    setItems,
    setShot,
    update,
    dispose,
    getStats,
    container,
  };
}
