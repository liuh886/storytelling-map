import { byId, uiText, localize, pickLocalizedProperty } from '../ui.js';

/* ----------------------------------------------------------- tooltips */

export function setupTooltips(map, ctx, state, doc) {
  if (!ctx.tooltipLayers.length) return;
  const tip = document.createElement('div');
  tip.className = 'atlas-tooltip';
  tip.hidden = true;
  byId('atlas-app').appendChild(tip);
  let anchorEl = tip;
  const onMove = (event) => {
    const visible = ctx.tooltipLayers.filter((entry) => state.visibility[entry.layer.id] !== false);
    if (!visible.length) {
      tip.hidden = true;
      return;
    }
    let features = [];
    try {
      features = map.queryRenderedFeatures(event.point, { layers: visible.map((entry) => entry.mlId) });
    } catch {
      features = [];
    }
    if (!features.length) {
      tip.hidden = true;
      return;
    }
    // Pick the topmost spec layer among hits so point symbols / later overlays
    // win over broad polygons underneath them.
    const orderOf = new Map((doc?.layers || []).map((layer, index) => [layer.id, index]));
    let ranked = [];
    for (const item of features) {
      const matched = visible.find((candidate) => candidate.mlId === item.layer.id);
      if (!matched) continue;
      ranked.push({ feature: item, entry: matched, order: orderOf.get(matched.layer.id) ?? 0 });
    }
    if (!ranked.length) {
      tip.hidden = true;
      return;
    }
    ranked.sort((a, b) => b.order - a.order);
    const feature = ranked[0].feature;
    const entry = ranked[0].entry;
    const fields = entry.layer.tooltip || [];
    const lines = [];
    const locale = state.locale || state.defaultLocale || 'zh';
    const fallbackLocale = state.defaultLocale || 'zh';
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
    if (!lines.length) {
      tip.hidden = true;
      return;
    }
    tip.replaceChildren();
    const head = document.createElement('strong');
    head.textContent = localize(entry.layer.title, locale, fallbackLocale) || entry.layer.id;
    tip.appendChild(head);
    for (const line of lines) {
      const p = document.createElement('div');
      p.textContent = line;
      tip.appendChild(p);
    }
    tip.hidden = false;
    const x = Math.max(8, Math.min(window.innerWidth - 270, event.point.x + 14));
    const y = Math.max(8, Math.min(window.innerHeight - 96, event.point.y + 14));
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  };
  map.on('mousemove', onMove);
  map.on('mouseout', () => {
    tip.hidden = true;
  });
  ctx.tooltipRoot = anchorEl;
  ctx.hideTooltip = () => {
    tip.hidden = true;
  };
}
