import { byId, uiText, localize, svgNode } from '../ui.js';

/* --------------------------------------------------------------- legend */

function legendSwatch(item) {
  const shape = item.shape || 'square';
  const color = item.color || '#888888';
  if (shape === 'line') {
    const svg = svgNode('svg', { class: 'atlas-swatch-line', width: 28, height: 10, viewBox: '0 0 28 10', 'aria-hidden': 'true' });
    const attrs = { x1: 1, y1: 5, x2: 27, y2: 5, stroke: color, 'stroke-width': 2.2, 'stroke-linecap': 'round' };
    if (Array.isArray(item.dash) && item.dash.length) attrs['stroke-dasharray'] = item.dash.join(' ');
    svg.appendChild(svgNode('line', attrs));
    return svg;
  }
  if (shape === 'circle') {
    const swatch = document.createElement('span');
    swatch.className = 'atlas-swatch-circle';
    swatch.style.background = color;
    if (item.size) {
      const size = Math.max(8, Math.min(26, item.size));
      swatch.style.width = `${size}px`;
      swatch.style.height = `${size}px`;
    }
    return swatch;
  }
  if (shape === 'triangle' || shape === 'diamond' || shape === 'ring') {
    const svg = svgNode('svg', { class: 'atlas-swatch-icon', width: 16, height: 16, viewBox: '0 0 16 16', 'aria-hidden': 'true' });
    if (shape === 'triangle') {
      svg.appendChild(svgNode('polygon', { points: '8,2.2 14,13 2,13', fill: color, stroke: item.stroke || 'none', 'stroke-width': 1 }));
    } else if (shape === 'diamond') {
      svg.appendChild(svgNode('polygon', { points: '8,1.4 14.6,8 8,14.6 1.4,8', fill: color, stroke: item.stroke || 'none', 'stroke-width': 1 }));
    } else {
      svg.appendChild(svgNode('circle', { cx: 8, cy: 8, r: 5, fill: 'none', stroke: color, 'stroke-width': 2.4 }));
    }
    return svg;
  }
  const swatch = document.createElement('span');
  swatch.className = 'atlas-swatch';
  swatch.style.background = color;
  if (item.stroke) {
    swatch.style.borderColor = item.stroke;
    swatch.style.borderWidth = '1.5px';
  }
  return swatch;
}

export function isBasemapRasterLayer(layer) {
  return layer.recipe === 'raster' && layer.role === 'basemap';
}

export function isGraticuleLayer(layer) {
  return layer.recipe === 'lines' && layer.role === 'graticule';
}

export function panelLayerList(doc) {
  return doc.layers.filter((layer) => !isBasemapRasterLayer(layer) && !isGraticuleLayer(layer));
}

function layerPanelTitle(layer, locale, defaultLocale) {
  return (
    localize(layer.title || layer.legend?.title || layer.layerLegend?.title || layer.id, locale, defaultLocale) ||
    layer.id
  );
}

function wireLayerReorder(listEl, initialOrder, onReorder, locale) {
  const rows = () => Array.from(listEl.querySelectorAll('.atlas-layer-row'));
  const currentOrder = () => rows().map((row) => row.dataset.layerId);
  const same = (a, b) => a.length === b.length && a.every((id, index) => id === b[index]);
  listEl.querySelectorAll('.atlas-layer-drag').forEach((handle) => {
    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== undefined && event.button !== 0) return;
      event.preventDefault();
      const row = handle.closest('.atlas-layer-row');
      if (!row) return;
      const state = { row, pointerId: event.pointerId };
      row.classList.add('is-dragging');
      listEl.classList.add('is-reordering');
      document.body.classList.add('atlas-is-reordering');
      try {
        handle.setPointerCapture(event.pointerId);
      } catch {
        /* ignore */
      }
      const onMove = (moveEvent) => {
        if (!state.row) return;
        const y = moveEvent.clientY;
        const others = rows().filter((item) => item !== state.row);
        let placed = false;
        for (const target of others) {
          const rect = target.getBoundingClientRect();
          if (y < rect.top + rect.height / 2) {
            if (state.row.nextSibling !== target) listEl.insertBefore(state.row, target);
            placed = true;
            break;
          }
        }
        if (!placed && listEl.lastElementChild !== state.row) listEl.appendChild(state.row);
      };
      const finish = () => {
        row.classList.remove('is-dragging');
        listEl.classList.remove('is-reordering');
        document.body.classList.remove('atlas-is-reordering');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);
        try {
          handle.releasePointerCapture(state.pointerId);
        } catch {
          /* ignore */
        }
        state.row = null;
        const nextOrder = currentOrder();
        if (!same(nextOrder, initialOrder)) onReorder(nextOrder);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', finish);
      window.addEventListener('pointercancel', finish);
    });
    handle.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      const row = handle.closest('.atlas-layer-row');
      if (!row) return;
      const ids = currentOrder();
      const index = ids.indexOf(row.dataset.layerId);
      const nextIndex = event.key === 'ArrowUp' ? index - 1 : index + 1;
      if (nextIndex < 0 || nextIndex >= ids.length) return;
      const target = rows()[nextIndex];
      if (event.key === 'ArrowUp') listEl.insertBefore(row, target);
      else listEl.insertBefore(row, target.nextSibling);
      onReorder(currentOrder(), { focusLayerId: row.dataset.layerId });
    });
  });
}

export function renderLegend(doc, onToggle, locale, defaultLocale, opts = {}) {
  const host = byId('atlas-legend');
  if (!host) return;
  const activeTab = opts.activeTab === 'legend' ? 'legend' : 'layers';
  const isVisible = (layerId) => (opts.getVisibility ? opts.getVisibility(layerId) : true);
  const orderedLayers = panelLayerList(doc);
  const sections = doc.layers.filter((layer) => {
    if (layer.legend?.visible === false) return false;
    const legacy = layer.layerLegend || {};
    const hasMissing =
      doc.spec.legend?.showNoData !== false &&
      legacy.missing !== undefined &&
      legacy.missing > 0 &&
      Boolean(legacy.noDataColor);
    return (legacy.items && legacy.items.length > 0) || hasMissing;
  });
  if (!orderedLayers.length && !sections.length) {
    host.hidden = true;
    return;
  }
  host.replaceChildren();
  host.setAttribute('aria-label', uiText(locale, 'layersPanelLabel'));
  host.dataset.activeTab = activeTab;

  const tabs = document.createElement('div');
  tabs.className = 'atlas-panel-tabs';
  tabs.setAttribute('role', 'tablist');
  const makeTab = (id, labelKey, count, disabled = false) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'atlas-panel-tab';
    button.dataset.panelTab = id;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', activeTab === id ? 'true' : 'false');
    button.disabled = disabled;
    const label = document.createElement('span');
    label.textContent = uiText(locale, labelKey);
    const badge = document.createElement('span');
    badge.className = 'atlas-panel-count';
    badge.textContent = String(count);
    button.append(label, badge);
    if (!disabled) {
      button.addEventListener('click', () => {
        if (opts.onTabChange && activeTab !== id) opts.onTabChange(id);
      });
    }
    return button;
  };
  tabs.appendChild(makeTab('layers', 'layers', orderedLayers.length, false));
  const legendCount = sections.reduce((sum, layer) => {
    const legacy = layer.layerLegend || {};
    const missing =
      doc.spec.legend?.showNoData !== false && legacy.missing !== undefined && legacy.missing > 0 && legacy.noDataColor ? 1 : 0;
    return sum + (legacy.items?.length || 0) + missing;
  }, 0);
  tabs.appendChild(makeTab('legend', 'legendTab', legendCount, !sections.length));
  host.appendChild(tabs);

  const layersPanel = document.createElement('div');
  layersPanel.id = 'atlas-layer-list';
  layersPanel.className = 'atlas-layer-list';
  layersPanel.setAttribute('role', 'tabpanel');
  layersPanel.hidden = activeTab !== 'layers';
  for (const layer of orderedLayers) {
    const titleText = layerPanelTitle(layer, locale, defaultLocale);
    const visible = isVisible(layer.id);
    const row = document.createElement('div');
    row.className = `atlas-layer-row${visible ? '' : ' is-off'}`;
    row.dataset.layerId = layer.id;
    row.dataset.testid = 'atlas-layer-' + layer.id;
    const drag = document.createElement('button');
    drag.type = 'button';
    drag.className = 'atlas-layer-drag';
    drag.setAttribute('aria-label', uiText(locale, 'dragLayer', titleText));
    drag.setAttribute('title', uiText(locale, 'layerOrderHint'));
    drag.innerHTML =
      '<svg viewBox="0 0 12 16" aria-hidden="true" focusable="false"><circle cx="3.2" cy="3.2" r="1.2"/><circle cx="8.8" cy="3.2" r="1.2"/><circle cx="3.2" cy="8" r="1.2"/><circle cx="8.8" cy="8" r="1.2"/><circle cx="3.2" cy="12.8" r="1.2"/><circle cx="8.8" cy="12.8" r="1.2"/></svg>';
    const main = document.createElement('label');
    main.className = 'atlas-layer-main';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = visible;
    input.dataset.layerToggle = layer.id;
    input.setAttribute('aria-label', uiText(locale, 'toggleLayer', titleText));
    input.addEventListener('change', () => onToggle(layer.id, input.checked));
    const name = document.createElement('span');
    name.className = 'atlas-layer-name';
    name.textContent = titleText;
    main.append(input, name);
    row.append(drag, main);
    layersPanel.appendChild(row);
  }
  if (!orderedLayers.length) {
    const empty = document.createElement('p');
    empty.className = 'atlas-panel-empty';
    empty.textContent = uiText(locale, 'legend');
    layersPanel.appendChild(empty);
  }
  host.appendChild(layersPanel);
  wireLayerReorder(layersPanel, orderedLayers.map((layer) => layer.id), (nextOrder, meta) => {
    if (opts.onReorder) opts.onReorder(nextOrder, meta);
  }, locale);

  const legendPanel = document.createElement('div');
  legendPanel.id = 'atlas-legend-items';
  legendPanel.className = 'atlas-legend-items';
  legendPanel.setAttribute('role', 'tabpanel');
  legendPanel.hidden = activeTab !== 'legend';
  for (const layer of sections) {
    const legacy = layer.layerLegend || {};
    const section = document.createElement('section');
    section.className = `atlas-legend-section${isVisible(layer.id) ? '' : ' is-off'}`;
    section.dataset.layerId = layer.id;
    const layerHead = document.createElement('h2');
    layerHead.textContent =
      localize(layer.legend?.title || legacy.title || layer.title || layer.id, locale, defaultLocale) || layer.id;
    section.appendChild(layerHead);
    const list = document.createElement('ul');
    list.className = 'atlas-legend-list';
    for (const item of legacy.items || []) {
      const li = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = localize(item.label, locale, defaultLocale);
      li.append(legendSwatch(item), label);
      list.appendChild(li);
    }
    if (
      doc.spec.legend?.showNoData !== false &&
      legacy.missing !== undefined &&
      legacy.missing > 0 &&
      legacy.noDataColor
    ) {
      const li = document.createElement('li');
      const swatch = document.createElement('span');
      swatch.className = 'atlas-swatch';
      swatch.style.background = legacy.noDataColor;
      const label = document.createElement('span');
      label.textContent = uiText(locale, 'noData', legacy.missing);
      li.append(swatch, label);
      list.appendChild(li);
    }
    section.appendChild(list);
    legendPanel.appendChild(section);
  }
  host.appendChild(legendPanel);
  host.hidden = false;
}
