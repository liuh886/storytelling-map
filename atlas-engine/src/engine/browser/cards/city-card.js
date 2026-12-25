import { local, fieldValue, statValue } from './format.js';
import { pickReadableInk } from '../ui.js';

function fetchWithTimeout(url, timeoutMs = 30000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { signal: controller.signal }).finally(() => clearTimeout(timer));
}

export function setupCityCard(map, doc, state, bindings, hooks) {
  const { iconMarkup } = hooks;
  const config = doc.infoCard || doc.cityCard;
  if (!config || !Array.isArray(config.entries) || !config.entries.length) return null;
  const app = document.getElementById('atlas-app');
  if (!app) return null;
  const entries = config.entries;
  const layout = config.layout;
  const titleField = layout.titleField || config.matchField;
  const text = value => local(value, localeOf(), fallbackLocale);
  const valueOf = (entry, field) => fieldValue(entry, field, localeOf(), fallbackLocale);
  const matchField = config.matchField || 'name';
  const localeOf = () => state.locale || 'zh';
  const fallbackLocale = state.defaultLocale || 'zh';
  const reduceMotion = () =>
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const index = new Map();
  for (const entry of entries) {
    const keys = [entry[matchField], entry[`${matchField}_en`]];
    for (const key of keys) {
      if (key === undefined || key === null || String(key).trim() === '') continue;
      const normalized = String(key).trim();
      if (!index.has(normalized)) index.set(normalized, entry);
    }
  }

  const card = document.createElement('aside');
  card.id = 'atlas-city-card';
  card.className = 'atlas-city-card';
  card.hidden = true;
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'false');
  card.setAttribute('aria-labelledby', 'atlas-city-card-title');
  card.innerHTML = `
    <header class="atlas-city-head">
      <div class="atlas-city-heading">
        <p class="atlas-kicker" data-city-kicker></p>
        <h2 id="atlas-city-card-title" class="atlas-city-title"></h2>
        <p class="atlas-city-sub" data-city-sub></p>
      </div>
      <button type="button" class="atlas-city-close" data-control="city-close">${iconMarkup('close')}</button>
    </header>
    <div class="atlas-city-body" data-city-body></div>`;
  app.appendChild(card);
  const kickerEl = card.querySelector('[data-city-kicker]');
  const titleEl = card.querySelector('#atlas-city-card-title');
  const subEl = card.querySelector('[data-city-sub]');
  const bodyEl = card.querySelector('[data-city-body]');
  const closeBtn = card.querySelector('[data-control="city-close"]');
  let activeEntry = null;
  let lastFocus = null;

  function mk(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }

  function renderHeader(entry) {
    const name = valueOf(entry, titleField) || valueOf(entry, matchField);
    kickerEl.textContent = text(config.title || layout.title);
    titleEl.textContent = name;
    subEl.textContent = (layout.subtitle || []).map(key => valueOf(entry, key)).filter(Boolean).join(' · ');
    const closeLabel = text(layout.close || { zh: '关闭', en: 'Close' });
    closeBtn.setAttribute('aria-label', closeLabel);
    closeBtn.setAttribute('title', closeLabel);
    card.setAttribute('aria-label', [kickerEl.textContent, name].filter(Boolean).join(' · '));
  }

  function renderColumns(host, columns, item) {
    for (const { field, style } of columns) {
      const value = valueOf(item, field);
      if (value === '') continue;
      const tag = ['strong', 'small'].includes(style) ? style : 'span';
      const className = ['metric', 'year'].includes(style) ? 'atlas-city-' + style : '';
      host.appendChild(mk(tag, className, value));
    }
  }

  function renderEntry(entry) {
    bodyEl.replaceChildren();
    if (layout.stats?.length) {
      const stats = mk('div', 'atlas-city-stats');
      for (const stat of layout.stats) {
        const cell = mk('div', 'atlas-city-stat');
        cell.append(mk('span', 'atlas-city-stat-label', text(stat.label)));
        cell.append(mk('strong', 'atlas-city-stat-value', statValue(entry, stat, localeOf(), fallbackLocale)));
        if (stat.unit) cell.append(mk('small', 'atlas-city-stat-unit', text(stat.unit)));
        stats.appendChild(cell);
      }
      bodyEl.appendChild(stats);
    }
    if (layout.bar?.parts?.every(part => Number.isFinite(entry[part.field]))) {
      const normalized = layout.bar.parts.map((part) => ({
        ...part,
        raw: Number(entry[part.field]),
        safe: Math.max(0, Number(entry[part.field])),
      }));
      const total = normalized.reduce((sum, part) => sum + part.safe, 0);
      if (total > 0) {
        const sector = mk('div', 'atlas-city-sectors');
        sector.append(mk('span', 'atlas-city-sector-label', text(layout.bar.label)));
        const bar = mk('div', 'atlas-city-sector-bar');
        for (const { label, color, raw, safe } of normalized) {
          const share = (safe / total) * 100;
          const displayPct = Math.max(0, raw);
          const segment = mk('span', 'atlas-city-sector-seg', `${text(label)} ${displayPct}%`);
          segment.style.flex = `${share} 0 0`;
          segment.style.backgroundColor = color;
          segment.style.color = pickReadableInk(color, '#ffffff', '#09131e');
          bar.appendChild(segment);
        }
        sector.appendChild(bar);
        bodyEl.appendChild(sector);
      }
    }

    function sectionFor(block) {
      const section = mk('section', 'atlas-city-section');
      section.appendChild(mk('h3', 'atlas-city-section-title', text(block.label)));
      bodyEl.appendChild(section);
      return section;
    }
    for (const block of layout.lists || []) {
      const items = entry[block.field];
      if (!Array.isArray(items) || !items.length) continue;
      const list = mk('ul', 'atlas-city-list');
      for (const item of items) {
        const li = mk('li', 'atlas-city-list-item');
        renderColumns(li, block.columns, item);
        list.appendChild(li);
      }
      sectionFor(block).appendChild(list);
    }
    for (const block of layout.sections || []) {
      const value = valueOf(entry, block.field);
      if (value !== '') sectionFor(block).appendChild(mk('p', 'atlas-city-text', value));
    }
    for (const block of layout.stories || []) {
      const items = entry[block.field];
      if (!Array.isArray(items) || !items.length) {
        if (block.empty) sectionFor(block).appendChild(mk('p', 'atlas-city-empty', text(block.empty)));
        continue;
      }
      const section = sectionFor(block);
      for (const item of items) {
        const details = mk('details', 'atlas-city-story');
        const summary = document.createElement('summary');
        renderColumns(summary, block.columns, item);
        details.appendChild(summary);
        const body = valueOf(item, block.body);
        if (body) details.appendChild(mk('p', 'atlas-city-story-text', body));
        section.appendChild(details);
      }
    }
    if (layout.translatedNote && localeOf() !== fallbackLocale) {
      bodyEl.appendChild(mk('p', 'atlas-city-note', text(layout.translatedNote)));
    }
    const note = layout.noteField && valueOf(entry, layout.noteField);
    if (note) bodyEl.appendChild(mk('p', 'atlas-city-note', note));
    bodyEl.scrollTop = 0;
  }

  let pending;
  let failed = false;

  function renderActive() {
    if (!activeEntry) return;
    renderHeader(activeEntry);
    if (!config.detailsUrl) {
      renderEntry(activeEntry);
      return;
    }
    const en = localeOf() === 'en';
    bodyEl.textContent = en ? 'Loading…' : '加载中…';
    if (failed) {
      const retry = mk('button', 'atlas-city-retry', en ? 'Load failed. Retry' : '加载失败，点击重试');
      retry.addEventListener('click', () => openCard(activeEntry));
      bodyEl.replaceChildren(retry);
    }
  }

  async function loadDetails() {
    const response = await fetchWithTimeout(config.detailsUrl, 30000);
    if (!response.ok) throw new Error('Card HTTP ' + response.status);
    const rows = await response.json();
    if (!Array.isArray(rows) || rows.length !== entries.length ||
        entries.some((entry, i) => !rows[i] || rows[i][matchField] !== entry[matchField])) {
      throw new Error('Card index mismatch');
    }
    entries.forEach((entry, i) => Object.assign(entry, rows[i]));
    delete config.detailsUrl;
  }

  function openCard(entry, opts = {}) {
    if (!entry) return false;
    if (card.hidden && document.activeElement && document.activeElement !== document.body) {
      lastFocus = document.activeElement;
    }
    activeEntry = entry;
    failed = false;
    renderActive();
    if (config.detailsUrl && !pending) {
      pending = loadDetails().catch(error => {
        failed = true;
        console.warn('[atlas]', error);
      }).finally(() => {
        pending = null;
        renderActive();
      });
    }
    card.hidden = false;
    document.documentElement.dataset.cityCard = 'open';
    if (hooks.onOpen) hooks.onOpen(entry);
    if (opts.focus !== false) closeBtn.focus({ preventScroll: true });
    return true;
  }

  function closeCard(opts = {}) {
    if (card.hidden) return false;
    card.hidden = true;
    delete document.documentElement.dataset.cityCard;
    const previous = activeEntry;
    activeEntry = null;
    if (hooks.onClose) hooks.onClose(previous);
    const target = lastFocus;
    lastFocus = null;
    if (opts.focus !== false && target && target.isConnected && typeof target.focus === 'function') {
      target.focus({ preventScroll: true });
    }
    return true;
  }

  function matchEntry(props) {
    if (!props) return null;
    const keys = [props[matchField], props[`${matchField}_en`], matchField === 'name' ? props.label : null];
    for (const key of keys) {
      if (key === undefined || key === null) continue;
      const found = index.get(String(key).trim());
      if (found) return found;
    }
    return null;
  }

  function nearestEntry(point) {
    let best = null;
    let bestDist = 16;
    for (const entry of entries) {
      const lon = Number(entry.lon);
      const lat = Number(entry.lat);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      const projected = map.project([lon, lat]);
      const dist = Math.hypot(projected.x - point.x, projected.y - point.y);
      if (dist < bestDist) {
        bestDist = dist;
        best = entry;
      }
    }
    return best;
  }

  map.on('click', (event) => {
    if (!event || !event.point) return;
    const layerMeta = new Map(doc.layers.map((layer, idx) => [layer.id, { layer, order: idx }]));
    const allowedLayers = config.layers ? new Set(config.layers) : null;
    const interactive = [];
    for (const [layerId, mlIds] of bindings.entries()) {
      if (allowedLayers && !allowedLayers.has(layerId)) continue;
      if (state.visibility[layerId] === false) continue;
      const meta = layerMeta.get(layerId);
      if (!meta || meta.layer.recipe === 'raster' || meta.layer.recipe === 'labels') continue;
      for (const mlId of mlIds) {
        if (map.getLayer(mlId)) interactive.push({ layerId, mlId, order: meta.order });
      }
    }
    const byMl = new Map(interactive.map((item) => [item.mlId, item]));
    let features = [];
    try {
      features = map.queryRenderedFeatures(event.point, { layers: interactive.map((item) => item.mlId) });
    } catch {
      features = [];
    }
    features = features
      .filter((feature) => byMl.has(feature.layer?.id))
      .sort((a, b) => byMl.get(b.layer.id).order - byMl.get(a.layer.id).order);
    let cluster = null;
    for (const feature of features) {
      const props = feature.properties || {};
      if (Number(props.clusterCount) > 1) {
        if (!cluster) cluster = feature;
        continue;
      }
      const entry = matchEntry(props);
      if (entry) {
        openCard(entry);
        return;
      }
    }
    if (cluster && Array.isArray(cluster.geometry?.coordinates)) {
      const nextZoom = Math.min((doc.spec.view.maxZoom ?? 22), map.getZoom() + 1.6);
      map.easeTo({
        center: cluster.geometry.coordinates,
        zoom: nextZoom,
        duration: reduceMotion() ? 0 : 350,
      });
      closeCard();
      return;
    }
    const nearest = !config.layers && nearestEntry(event.point);
    if (nearest) {
      openCard(nearest);
      return;
    }
    closeCard();
  });

  closeBtn.addEventListener('click', () => closeCard());
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !card.hidden) closeCard();
  });

  return {
    open: openCard,
    close: closeCard,
    openByName(name) {
      const entry = index.get(String(name || '').trim());
      return entry ? openCard(entry) : false;
    },
    refresh() {
      renderActive();
    },
    get activeName() {
      return activeEntry ? activeEntry[matchField] ?? activeEntry[matchField + '_en'] ?? '' : null;
    },
  };
}
