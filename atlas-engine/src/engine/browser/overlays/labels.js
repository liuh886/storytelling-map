import { byId, TONES, localizedField, svgNode, hexToRgb } from '../ui.js';
import { isVisibleOnGlobe } from '../projections.js';

/* ------------------------------------------------------------- labels */

const DARK_TONES = Object.freeze({
  note: '#7cc9e6',
  blue: '#79b8f5',
  green: '#72d49c',
  red: '#f28b7e',
  orange: '#f2ad70',
  amber: '#ecc66c',
  teal: '#6ad0c9',
  purple: '#bfa9e6',
  slate: '#b4c2cc',
});

const SIZE_RANK = Object.freeze({ lg: 4, md: 3, sm: 2, xs: 1 });

function isDarkColor(color) {
  if (!color || typeof color !== 'string' || !color.trim().startsWith('#')) return false;
  const [r, g, b] = hexToRgb(color, 255);
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return lum < 0.42;
}

function resolvePalette(tokens = {}) {
  const dark = isDarkColor(tokens.surface || tokens.bg);
  return {
    dark,
    tones: dark ? DARK_TONES : TONES,
    halo: dark ? (tokens.sea || tokens.bg || '#0d1a26') : (tokens.surface || '#ffffff'),
    signature: `${dark ? 'd' : 'l'}|${tokens.sea || ''}|${tokens.surface || ''}|${tokens.bg || ''}`,
  };
}

function boxesOverlap(a, b, pad = 2) {
  return !(
    a.right + pad <= b.left ||
    a.left - pad >= b.right ||
    a.bottom + pad <= b.top ||
    a.top - pad >= b.bottom
  );
}

export function setupLabels(map, doc, ctx, state) {
  const layers = doc.layers.filter((layer) => layer.recipe === 'labels');
  if (!layers.length) return;
  const mapEl = byId('atlas-map');
  const host = document.createElement('div');
  host.className = 'atlas-labels';
  host.setAttribute('aria-hidden', 'true');
  const svg = svgNode('svg', { class: 'atlas-leaders' });
  host.appendChild(svg);
  mapEl.appendChild(host);

  let palette = resolvePalette(ctx.getTokens?.() || doc.theme?.tokens || {});
  const entries = [];
  for (const layer of layers) {
    const labels = layer.data?.labels || [];
    const renderCfg = layer.render || {};
    for (const label of labels) {
      const el = document.createElement('div');
      const callout = Boolean(label.leader);
      const tone = String(label.tone || 'note');
      const size = ['xs', 'sm', 'md', 'lg'].includes(label.size) ? label.size : 'sm';
      const toneColor = palette.tones[tone] || palette.tones.note;
      if (callout) {
        el.className = `atlas-label atlas-label--callout atlas-label--${size}`;
        el.style.setProperty('--tone-color', toneColor);
      } else {
        const plainTone = tone === 'sea' || tone === 'coord' ? tone : 'plain';
        el.className = `atlas-label atlas-label--plain atlas-label--tone-${plainTone} atlas-label--${size}`;
      }
      const main = document.createElement('span');
      main.className = 'atlas-label-main';
      main.textContent = label.text;
      el.appendChild(main);
      const sub = document.createElement('span');
      sub.className = 'atlas-label-sub';
      sub.textContent = label.sub || '';
      sub.style.display = label.sub ? '' : 'none';
      el.appendChild(sub);
      host.appendChild(el);
      let halo = null;
      let line = null;
      let lineEdge = null;
      if (callout) {
        halo = svgNode('line', {
          class: 'atlas-leader-halo',
          stroke: palette.halo,
          'stroke-width': '3',
          'stroke-opacity': palette.dark ? '0.72' : '0.82',
          'stroke-linecap': 'round',
        });
        svg.appendChild(halo);
        line = svgNode('line', {
          class: 'atlas-leader',
          stroke: toneColor,
          'stroke-width': '1.15',
          'stroke-opacity': palette.dark ? '0.92' : '0.82',
          'stroke-linecap': 'round',
        });
        svg.appendChild(line);
        lineEdge = svgNode('circle', {
          class: 'atlas-leader-anchor',
          r: 2.3,
          fill: toneColor,
          stroke: palette.halo,
          'stroke-width': '0.9',
        });
        svg.appendChild(lineEdge);
      }
      const tonePriority = callout ? 20 : tone === 'sea' || tone === 'coord' ? 0 : 10;
      entries.push({
        layerId: layer.id,
        label,
        callout,
        tone,
        priority: tonePriority + (SIZE_RANK[size] || 1),
        textField: renderCfg.textField || null,
        subField: renderCfg.subField || null,
        mainEl: main,
        subEl: sub,
        el,
        halo,
        line,
        lineEdge,
        width: 0,
        height: 0,
        hidden: false,
        leaderHidden: false,
        collided: false,
      });
    }
  }

  let boundsWidth = mapEl.clientWidth || 0;
  let boundsHeight = mapEl.clientHeight || 0;
  let lastCompact = (typeof window !== 'undefined' ? window.innerWidth : 1024) <= 700;
  let lastLocale = state.locale || state.defaultLocale || 'zh';

  const invalidateSizes = () => {
    for (const entry of entries) {
      entry.width = 0;
      entry.height = 0;
    }
  };

  const setEntryDisplay = (entry, hide) => {
    if (entry.hidden === hide) return;
    entry.hidden = hide;
    entry.el.style.display = hide ? 'none' : '';
  };

  const setLeaderDisplay = (entry, hide) => {
    if (entry.leaderHidden === hide) return;
    entry.leaderHidden = hide;
    const val = hide ? 'none' : '';
    if (entry.halo) entry.halo.style.display = val;
    if (entry.line) entry.line.style.display = val;
    if (entry.lineEdge) entry.lineEdge.style.display = val;
  };

  const applyThemeColors = () => {
    const nextPalette = resolvePalette(ctx.getTokens?.() || doc.theme?.tokens || {});
    if (nextPalette.signature === palette.signature) return;
    palette = nextPalette;
    for (const entry of entries) {
      if (!entry.callout) continue;
      const color = palette.tones[entry.tone] || palette.tones.note;
      entry.el.style.setProperty('--tone-color', color);
      if (entry.halo) {
        entry.halo.setAttribute('stroke', palette.halo);
        entry.halo.setAttribute('stroke-opacity', palette.dark ? '0.72' : '0.82');
      }
      if (entry.line) {
        entry.line.setAttribute('stroke', color);
        entry.line.setAttribute('stroke-opacity', palette.dark ? '0.92' : '0.82');
      }
      if (entry.lineEdge) {
        entry.lineEdge.setAttribute('fill', color);
        entry.lineEdge.setAttribute('stroke', palette.halo);
      }
    }
  };

  let scheduled = false;
  const update = () => {
    scheduled = false;
    if (!boundsWidth || !boundsHeight) {
      boundsWidth = mapEl.clientWidth || 0;
      boundsHeight = mapEl.clientHeight || 0;
    }
    applyThemeColors();

    const currentLocale = state.locale || state.defaultLocale || 'zh';
    const fallbackLocale = state.defaultLocale || 'zh';
    if (currentLocale !== lastLocale) {
      lastLocale = currentLocale;
      invalidateSizes();
    }

    // Pass 1: visibility, globe occlusion, rough culling & text writes (no layout reads).
    const candidates = [];
    const margin = 60;
    for (const entry of entries) {
      if (state.visibility[entry.layerId] === false) {
        setEntryDisplay(entry, true);
        setLeaderDisplay(entry, true);
        continue;
      }
      const targetPos = entry.label.labelPosition || entry.label.position;
      if (!isVisibleOnGlobe(map, targetPos[0], targetPos[1])) {
        setEntryDisplay(entry, true);
        setLeaderDisplay(entry, true);
        continue;
      }
      const anchor = map.project(entry.label.position);
      const target = map.project(targetPos);
      const inView =
        target.x > -margin &&
        target.y > -margin &&
        target.x < boundsWidth + margin &&
        target.y < boundsHeight + margin;
      if (!inView) {
        setEntryDisplay(entry, true);
        setLeaderDisplay(entry, true);
        continue;
      }
      if (!entry.width) setEntryDisplay(entry, false);
      const textValue = localizedField(entry.label.properties, entry.textField, entry.label.text, currentLocale, fallbackLocale);
      const subValue = localizedField(entry.label.properties, entry.subField, entry.label.sub || '', currentLocale, fallbackLocale);
      if (entry.mainEl.textContent !== textValue) {
        entry.mainEl.textContent = textValue;
        entry.width = 0;
        entry.height = 0;
      }
      if (entry.subEl.textContent !== subValue) {
        entry.subEl.textContent = subValue;
        entry.width = 0;
        entry.height = 0;
      }
      const nextSubDisplay = subValue ? '' : 'none';
      if (entry.subEl.style.display !== nextSubDisplay) entry.subEl.style.display = nextSubDisplay;
      candidates.push({ entry, anchor, target });
    }

    // Pass 2: batched layout reads for newly shown or invalidated entries only.
    for (const item of candidates) {
      const { entry } = item;
      if (!entry.width) {
        entry.width = entry.el.offsetWidth;
        entry.height = entry.el.offsetHeight;
      }
    }

    // Pass 3: full bounds check, priority AABB collision avoidance, transforms & SVG leaders.
    const visibleItems = [];
    for (const item of candidates) {
      const { entry, target } = item;
      const halfW = entry.width / 2;
      const halfH = entry.height / 2;
      const box = {
        left: target.x - halfW,
        top: target.y - halfH,
        right: target.x + halfW,
        bottom: target.y + halfH,
      };
      const fullyInView = box.left >= 0 && box.top >= 0 && box.right <= boundsWidth && box.bottom <= boundsHeight;
      if (!fullyInView) {
        setEntryDisplay(entry, true);
        setLeaderDisplay(entry, true);
        continue;
      }
      setEntryDisplay(entry, false);
      item.box = box;
      item.halfW = halfW;
      item.halfH = halfH;
      visibleItems.push(item);
    }

    visibleItems.sort((a, b) => b.entry.priority - a.entry.priority);
    const placed = [];
    for (const item of visibleItems) {
      const { entry, anchor, target, box, halfW, halfH } = item;
      let collided = false;
      if (!entry.callout) {
        for (const other of placed) {
          if (boxesOverlap(box, other, 2)) {
            collided = true;
            break;
          }
        }
      }
      if (!collided) placed.push(box);

      if (entry.collided !== collided) {
        entry.collided = collided;
        if (collided) {
          entry.el.dataset.collided = 'true';
          entry.el.style.opacity = '0';
        } else {
          delete entry.el.dataset.collided;
          entry.el.style.opacity = '';
        }
      }
      entry.el.style.transform = `translate3d(${target.x.toFixed(1)}px, ${target.y.toFixed(1)}px, 0) translate(-50%, -50%)`;

      if (entry.line && entry.label.leader) {
        const anchorVisible = isVisibleOnGlobe(map, entry.label.position[0], entry.label.position[1]);
        if (!anchorVisible) {
          setLeaderDisplay(entry, true);
          continue;
        }
        const inBox =
          anchor.x >= target.x - halfW &&
          anchor.x <= target.x + halfW &&
          anchor.y >= target.y - halfH &&
          anchor.y <= target.y + halfH;
        const ex = inBox ? target.x : Math.max(target.x - halfW, Math.min(anchor.x, target.x + halfW));
        const ey = inBox ? target.y : Math.max(target.y - halfH, Math.min(anchor.y, target.y + halfH));
        const show = Math.hypot(ex - anchor.x, ey - anchor.y) > 5;
        setLeaderDisplay(entry, !show);
        if (show) {
          const x1 = anchor.x.toFixed(1);
          const y1 = anchor.y.toFixed(1);
          const x2 = ex.toFixed(1);
          const y2 = ey.toFixed(1);
          if (entry.halo) {
            entry.halo.setAttribute('x1', x1);
            entry.halo.setAttribute('y1', y1);
            entry.halo.setAttribute('x2', x2);
            entry.halo.setAttribute('y2', y2);
          }
          entry.line.setAttribute('x1', x1);
          entry.line.setAttribute('y1', y1);
          entry.line.setAttribute('x2', x2);
          entry.line.setAttribute('y2', y2);
          if (entry.lineEdge) {
            entry.lineEdge.setAttribute('cx', x1);
            entry.lineEdge.setAttribute('cy', y1);
          }
        }
      }
    }
  };

  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(update);
  };

  const handleViewportChange = () => {
    boundsWidth = mapEl.clientWidth || boundsWidth;
    boundsHeight = mapEl.clientHeight || boundsHeight;
    const compact = window.innerWidth <= 700;
    if (compact !== lastCompact) {
      lastCompact = compact;
      invalidateSizes();
    }
    schedule();
  };

  let resizeObserver = null;
  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver((items) => {
      const rect = items[0]?.contentRect;
      if (rect) {
        boundsWidth = rect.width;
        boundsHeight = rect.height;
      } else {
        boundsWidth = mapEl.clientWidth || 0;
        boundsHeight = mapEl.clientHeight || 0;
      }
      const compact = window.innerWidth <= 700;
      if (compact !== lastCompact) {
        lastCompact = compact;
        invalidateSizes();
      }
      schedule();
    });
    resizeObserver.observe(mapEl);
  }
  window.addEventListener('resize', handleViewportChange);

  const mapEvents = ['move', 'zoom', 'resize', 'moveend', 'rotate', 'pitch'];
  for (const event of mapEvents) map.on(event, schedule);
  map.once('idle', schedule);

  ctx.updateLabels = update;
  ctx.scheduleLabels = schedule;
  ctx.destroyLabels = () => {
    if (resizeObserver) resizeObserver.disconnect();
    window.removeEventListener('resize', handleViewportChange);
    for (const event of mapEvents) map.off(event, schedule);
    host.remove();
  };
  update();
}
