import { byId, uiText, localize, pickLocalizedProperty } from '../ui.js';

/* ----------------------------------------------------------- tooltips */

const GEOMETRY_RANK = Object.freeze({
  symbol: 3,
  circle: 2,
  line: 1,
  fill: 0,
});

function buildTooltipLines(entry, feature, locale, fallbackLocale) {
  const fields = entry.layer.tooltip || [];
  const lines = [];
  for (const item of fields) {
    const rawField = typeof item === 'string' ? item : item.field;
    const field = typeof rawField === 'string' ? rawField : localize(rawField, locale, fallbackLocale);
    if (!field) continue;
    const rawLabel = typeof item === 'string' ? item : item.label ?? rawField;
    const label = localize(rawLabel, locale, fallbackLocale) || field;
    const value = pickLocalizedProperty(feature.properties, field, locale, fallbackLocale);
    if (value === undefined || value === null || String(value).trim() === '') continue;
    lines.push(`${label}${uiText(locale, 'colon')}${value}`);
  }
  return lines;
}

export function setupTooltips(map, ctx, state, doc) {
  if (!ctx.tooltipLayers.length) return;
  const tip = document.createElement('div');
  tip.className = 'atlas-tooltip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  byId('atlas-app').appendChild(tip);

  let docLayersRef = null;
  let orderOf = new Map();
  let raf = 0;
  let pendingEvent = null;
  let moving = false;

  const getOrderMap = () => {
    const layers = doc?.layers || [];
    if (docLayersRef !== layers) {
      docLayersRef = layers;
      orderOf = new Map(layers.map((layer, index) => [layer.id, index]));
    }
    return orderOf;
  };

  const hide = () => {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    pendingEvent = null;
    tip.hidden = true;
  };

  const processMove = (event) => {
    if (!event || moving || event.originalEvent?.buttons) {
      tip.hidden = true;
      return;
    }
    const visible = ctx.tooltipLayers.filter((entry) => state.visibility[entry.layer.id] !== false);
    if (!visible.length) {
      tip.hidden = true;
      return;
    }
    const visibleByMlId = new Map(visible.map((entry) => [entry.mlId, entry]));
    let features = [];
    try {
      features = map.queryRenderedFeatures(event.point, { layers: [...visibleByMlId.keys()] });
    } catch {
      features = [];
    }
    if (!features.length) {
      tip.hidden = true;
      return;
    }
    const orders = getOrderMap();
    const ranked = [];
    for (const item of features) {
      const matched = visibleByMlId.get(item.layer.id);
      if (!matched) continue;
      ranked.push({
        feature: item,
        entry: matched,
        order: orders.get(matched.layer.id) ?? 0,
        typeRank: GEOMETRY_RANK[item.layer.type] ?? 0,
      });
    }
    if (!ranked.length) {
      tip.hidden = true;
      return;
    }
    ranked.sort((a, b) => (b.order - a.order) || (b.typeRank - a.typeRank));

    const locale = state.locale || state.defaultLocale || 'zh';
    const fallbackLocale = state.defaultLocale || 'zh';
    let winner = null;
    let lines = [];
    for (const candidate of ranked) {
      const candidateLines = buildTooltipLines(candidate.entry, candidate.feature, locale, fallbackLocale);
      if (candidateLines.length) {
        winner = candidate;
        lines = candidateLines;
        break;
      }
    }
    if (!winner) {
      tip.hidden = true;
      return;
    }
    tip.replaceChildren();
    const head = document.createElement('strong');
    head.textContent = localize(winner.entry.layer.title, locale, fallbackLocale) || winner.entry.layer.id;
    tip.appendChild(head);
    for (const line of lines) {
      const p = document.createElement('div');
      p.textContent = line;
      tip.appendChild(p);
    }
    tip.hidden = false;
    const rect = tip.getBoundingClientRect();
    const gap = 14;
    const pad = 8;
    let x = event.point.x + gap;
    let y = event.point.y + gap;
    if (x + rect.width > window.innerWidth - pad) x = event.point.x - gap - rect.width;
    if (y + rect.height > window.innerHeight - pad) y = event.point.y - gap - rect.height;
    x = Math.max(pad, Math.min(window.innerWidth - rect.width - pad, x));
    y = Math.max(pad, Math.min(window.innerHeight - rect.height - pad, y));
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  };

  const onMove = (event) => {
    if (moving || event.originalEvent?.buttons) {
      hide();
      return;
    }
    pendingEvent = event;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const next = pendingEvent;
      pendingEvent = null;
      processMove(next);
    });
  };

  map.on('mousemove', onMove);
  map.on('mouseout', hide);
  map.on('movestart', () => {
    moving = true;
    hide();
  });
  map.on('dragstart', () => {
    moving = true;
    hide();
  });
  map.on('zoomstart', () => {
    moving = true;
    hide();
  });
  map.on('moveend', () => {
    moving = false;
  });
  ctx.tooltipRoot = tip;
  ctx.hideTooltip = hide;
}
