import { byId, uiText, localize, svgNode } from '../ui.js';
import { formatAreaKm2 } from '../overlays/user-polygons.js';

/* --------------------------------------------------------------- legend */

const panelCache = new WeakMap();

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

function legendSignature(doc, orderedLayers, sections, locale, userPolygons = []) {
  const layerIds = orderedLayers.map((layer) => layer.id).join(',');
  const polySig = (userPolygons || []).map((p) => `${p.id}:${p.visible ? 1 : 0}:${p.color}:${p.name}`).join(',');
  const swatches = sections
    .map((layer) => {
      const legacy = layer.layerLegend || {};
      const itemSig = (legacy.items || []).map((item) => `${item.shape || 'sq'}:${item.color || ''}:${item.size || ''}`).join(';');
      return `${layer.id}[${itemSig}|${legacy.missing || 0}:${legacy.noDataColor || ''}]`;
    })
    .join('|');
  return `${locale}::${doc.spec.legend?.showNoData !== false ? '1' : '0'}::${layerIds}::${polySig}::${swatches}`;
}

function syncTabState(cache, activeTab) {
  cache.host.dataset.activeTab = activeTab;
  for (const [id, tabBtn] of Object.entries(cache.tabButtons)) {
    const selected = id === activeTab && !tabBtn.disabled;
    tabBtn.setAttribute('aria-selected', selected ? 'true' : 'false');
    tabBtn.tabIndex = selected ? 0 : -1;
  }
  cache.layersPanel.hidden = activeTab !== 'layers';
  cache.legendPanel.hidden = activeTab !== 'legend';
}

function syncVisibilityState(cache, isVisible) {
  for (const row of cache.layersPanel.querySelectorAll('.atlas-layer-row')) {
    const id = row.dataset.layerId;
    const visible = isVisible(id);
    row.classList.toggle('is-off', !visible);
    const input = row.querySelector('input[data-layer-toggle]');
    if (input) input.checked = visible;
  }
  for (const section of cache.legendPanel.querySelectorAll('.atlas-legend-section')) {
    section.classList.toggle('is-off', !isVisible(section.dataset.layerId));
  }
}

function wireLayerReorder(listEl, getCallbacks, announce) {
  const rows = () => Array.from(listEl.querySelectorAll('.atlas-layer-row'));
  const currentOrder = () => rows().map((row) => row.dataset.layerId);
  const same = (a, b) => a.length === b.length && a.every((id, index) => id === b[index]);
  const clearIndicators = () => {
    for (const row of rows()) row.classList.remove('is-drop-before', 'is-drop-after');
  };

  listEl.querySelectorAll('.atlas-layer-drag').forEach((handle) => {
    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== undefined && event.button !== 0) return;
      event.preventDefault();
      const row = handle.closest('.atlas-layer-row');
      if (!row) return;
      const pointerId = event.pointerId;
      const startOrder = currentOrder();
      const others = rows().filter((item) => item !== row);
      const rects = others.map((target) => {
        const rect = target.getBoundingClientRect();
        return { target, mid: rect.top + rect.height / 2 };
      });
      let dropTarget = null;
      let placeBefore = false;
      row.classList.add('is-dragging');
      listEl.classList.add('is-reordering');
      document.body.classList.add('atlas-is-reordering');
      try {
        handle.setPointerCapture(pointerId);
      } catch {
        /* ignore */
      }

      const onMove = (moveEvent) => {
        if (moveEvent.pointerId !== pointerId) return;
        const y = moveEvent.clientY;
        clearIndicators();
        dropTarget = null;
        placeBefore = false;
        if (!rects.length) return;
        for (const entry of rects) {
          if (y < entry.mid) {
            dropTarget = entry.target;
            placeBefore = true;
            entry.target.classList.add('is-drop-before');
            return;
          }
        }
        const last = rects[rects.length - 1];
        dropTarget = last.target;
        placeBefore = false;
        last.target.classList.add('is-drop-after');
      };

      const cleanup = () => {
        row.classList.remove('is-dragging');
        clearIndicators();
        listEl.classList.remove('is-reordering');
        document.body.classList.remove('atlas-is-reordering');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        try {
          handle.releasePointerCapture(pointerId);
        } catch {
          /* ignore */
        }
      };

      const onUp = (upEvent) => {
        if (upEvent.pointerId !== pointerId) return;
        cleanup();
        if (dropTarget) {
          if (placeBefore) listEl.insertBefore(row, dropTarget);
          else listEl.insertBefore(row, dropTarget.nextSibling);
        }
        const nextOrder = currentOrder();
        if (!same(nextOrder, startOrder)) {
          const { onReorder, locale } = getCallbacks();
          const title = row.querySelector('.atlas-layer-name')?.textContent || row.dataset.layerId;
          announce(uiText(locale, 'layerMoved', title, nextOrder.indexOf(row.dataset.layerId) + 1, nextOrder.length));
          if (onReorder) onReorder(nextOrder);
        }
      };

      const onCancel = (cancelEvent) => {
        if (cancelEvent.pointerId !== pointerId) return;
        cleanup();
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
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
      const nextOrder = currentOrder();
      const { onReorder, locale } = getCallbacks();
      const title = row.querySelector('.atlas-layer-name')?.textContent || row.dataset.layerId;
      announce(uiText(locale, 'layerMoved', title, nextIndex + 1, nextOrder.length));
      if (onReorder) onReorder(nextOrder, { focusLayerId: row.dataset.layerId });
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
  const userPolygons = Array.isArray(opts.userPolygons) ? opts.userPolygons : [];
  const canImportPolygon = typeof opts.onImportPolygonFile === 'function' || typeof opts.onOpenPolygonPaste === 'function';
  if (!orderedLayers.length && !sections.length && !userPolygons.length && !canImportPolygon) {
    host.hidden = true;
    panelCache.delete(host);
    return;
  }

  const signature = legendSignature(doc, orderedLayers, sections, locale, userPolygons);
  const existing = panelCache.get(host);
  if (existing && existing.signature === signature && existing.layersPanel.isConnected) {
    existing.callbacks.onToggle = onToggle;
    existing.callbacks.onTabChange = opts.onTabChange;
    existing.callbacks.onReorder = opts.onReorder;
    existing.callbacks.onImportPolygonFile = opts.onImportPolygonFile;
    existing.callbacks.onOpenPolygonPaste = opts.onOpenPolygonPaste;
    existing.callbacks.onUserPolygonToggle = opts.onUserPolygonToggle;
    existing.callbacks.onUserPolygonColor = opts.onUserPolygonColor;
    existing.callbacks.onUserPolygonZoom = opts.onUserPolygonZoom;
    existing.callbacks.onUserPolygonRemove = opts.onUserPolygonRemove;
    existing.callbacks.locale = locale;
    host.setAttribute('aria-label', uiText(locale, 'layersPanelLabel'));
    syncTabState(existing, activeTab);
    syncVisibilityState(existing, isVisible);
    host.hidden = false;
    return;
  }

  const callbacks = {
    onToggle,
    onTabChange: opts.onTabChange,
    onReorder: opts.onReorder,
    onImportPolygonFile: opts.onImportPolygonFile,
    onOpenPolygonPaste: opts.onOpenPolygonPaste,
    onUserPolygonToggle: opts.onUserPolygonToggle,
    onUserPolygonColor: opts.onUserPolygonColor,
    onUserPolygonZoom: opts.onUserPolygonZoom,
    onUserPolygonRemove: opts.onUserPolygonRemove,
    locale,
  };

  host.replaceChildren();
  host.setAttribute('aria-label', uiText(locale, 'layersPanelLabel'));

  const live = document.createElement('div');
  live.className = 'sr-only';
  live.setAttribute('aria-live', 'polite');
  live.setAttribute('aria-atomic', 'true');
  const announce = (msg) => {
    live.textContent = '';
    requestAnimationFrame(() => {
      live.textContent = msg;
    });
  };

  const tabs = document.createElement('div');
  tabs.className = 'atlas-panel-tabs';
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', uiText(locale, 'layersPanelLabel'));

  const tabButtons = {};
  const makeTab = (id, panelId, labelKey, count, disabled = false) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = `atlas-tab-${id}`;
    button.className = 'atlas-panel-tab';
    button.dataset.panelTab = id;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-controls', panelId);
    button.disabled = disabled;
    const label = document.createElement('span');
    label.textContent = uiText(locale, labelKey);
    const badge = document.createElement('span');
    badge.className = 'atlas-panel-count';
    badge.textContent = String(count);
    button.append(label, badge);
    if (!disabled) {
      button.addEventListener('click', () => {
        if (host.dataset.activeTab === id) return;
        syncTabState(cache, id);
        if (callbacks.onTabChange) callbacks.onTabChange(id);
      });
    }
    tabButtons[id] = button;
    return button;
  };

  const legendCount = sections.reduce((sum, layer) => {
    const legacy = layer.layerLegend || {};
    const missing =
      doc.spec.legend?.showNoData !== false && legacy.missing !== undefined && legacy.missing > 0 && legacy.noDataColor ? 1 : 0;
    return sum + (legacy.items?.length || 0) + missing;
  }, 0);

  tabs.appendChild(makeTab('layers', 'atlas-layer-list', 'layers', orderedLayers.length + userPolygons.length, false));
  tabs.appendChild(makeTab('legend', 'atlas-legend-items', 'legendTab', legendCount, !sections.length));

  tabs.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const enabled = Object.values(tabButtons).filter((btn) => !btn.disabled);
    if (!enabled.length) return;
    const currentIndex = Math.max(0, enabled.indexOf(document.activeElement));
    let nextIndex = currentIndex;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % enabled.length;
    else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + enabled.length) % enabled.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = enabled.length - 1;
    event.preventDefault();
    const target = enabled[nextIndex];
    target.focus({ preventScroll: true });
    target.click();
  });

  const layersPanel = document.createElement('div');
  layersPanel.id = 'atlas-layer-list';
  layersPanel.className = 'atlas-layer-list';
  layersPanel.setAttribute('role', 'tabpanel');
  layersPanel.setAttribute('aria-labelledby', 'atlas-tab-layers');
  layersPanel.tabIndex = 0;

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
    input.addEventListener('change', () => callbacks.onToggle(layer.id, input.checked));
    const name = document.createElement('span');
    name.className = 'atlas-layer-name';
    name.textContent = titleText;
    main.append(input, name);
    row.append(drag, main);
    layersPanel.appendChild(row);
  }
  if (!orderedLayers.length && !userPolygons.length) {
    const empty = document.createElement('p');
    empty.className = 'atlas-panel-empty';
    empty.textContent = uiText(locale, 'noLayers');
    layersPanel.appendChild(empty);
  }
  wireLayerReorder(layersPanel, () => callbacks, announce);

  if (userPolygons.length) {
    const polyGroup = document.createElement('div');
    polyGroup.className = 'atlas-user-poly-group';
    const groupHead = document.createElement('div');
    groupHead.className = 'atlas-user-poly-head';
    groupHead.textContent = uiText(locale, 'userPolygonsTitle');
    polyGroup.appendChild(groupHead);
    for (const poly of userPolygons) {
      const row = document.createElement('div');
      row.className = `atlas-user-poly-row${poly.visible ? '' : ' is-off'}`;
      row.dataset.userPolyId = poly.id;
      const main = document.createElement('label');
      main.className = 'atlas-user-poly-main';
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = poly.visible;
      check.addEventListener('change', () => callbacks.onUserPolygonToggle?.(poly.id, check.checked));
      const colorInput = document.createElement('input');
      colorInput.type = 'color';
      colorInput.className = 'atlas-user-poly-color';
      colorInput.value = poly.color;
      colorInput.setAttribute('aria-label', uiText(locale, 'userPolygonColor'));
      colorInput.setAttribute('title', uiText(locale, 'userPolygonColor'));
      colorInput.addEventListener('change', () => callbacks.onUserPolygonColor?.(poly.id, colorInput.value));
      const copy = document.createElement('span');
      copy.className = 'atlas-user-poly-copy';
      const nameEl = document.createElement('span');
      nameEl.className = 'atlas-user-poly-name';
      nameEl.textContent = poly.name;
      const metaEl = document.createElement('small');
      metaEl.className = 'atlas-user-poly-meta';
      const areaText = formatAreaKm2(poly.areaKm2, locale);
      metaEl.textContent = [uiText(locale, 'userPolygonCount', poly.featureCount), areaText].filter(Boolean).join(' · ');
      copy.append(nameEl, metaEl);
      main.append(check, copy);
      const actions = document.createElement('div');
      actions.className = 'atlas-user-poly-actions';
      const zoomBtn = document.createElement('button');
      zoomBtn.type = 'button';
      zoomBtn.className = 'atlas-user-poly-btn';
      zoomBtn.textContent = '⌖';
      zoomBtn.setAttribute('aria-label', uiText(locale, 'userPolygonZoom'));
      zoomBtn.setAttribute('title', uiText(locale, 'userPolygonZoom'));
      zoomBtn.addEventListener('click', () => callbacks.onUserPolygonZoom?.(poly.id));
      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'atlas-user-poly-btn is-danger';
      rmBtn.textContent = '×';
      rmBtn.setAttribute('aria-label', uiText(locale, 'userPolygonRemove'));
      rmBtn.setAttribute('title', uiText(locale, 'userPolygonRemove'));
      rmBtn.addEventListener('click', () => callbacks.onUserPolygonRemove?.(poly.id));
      actions.append(colorInput, zoomBtn, rmBtn);
      row.append(main, actions);
      polyGroup.appendChild(row);
    }
    layersPanel.appendChild(polyGroup);
  }

  if (canImportPolygon) {
    const bar = document.createElement('div');
    bar.className = 'atlas-poly-import-bar';
    if (typeof opts.onImportPolygonFile === 'function') {
      const fileBtn = document.createElement('button');
      fileBtn.type = 'button';
      fileBtn.className = 'atlas-poly-import-btn';
      fileBtn.textContent = `+ ${uiText(locale, 'importPolygon')}`;
      fileBtn.setAttribute('title', uiText(locale, 'importPolygonFile'));
      fileBtn.addEventListener('click', () => callbacks.onImportPolygonFile?.());
      bar.appendChild(fileBtn);
    }
    if (typeof opts.onOpenPolygonPaste === 'function') {
      const pasteBtn = document.createElement('button');
      pasteBtn.type = 'button';
      pasteBtn.className = 'atlas-poly-import-btn is-secondary';
      pasteBtn.textContent = uiText(locale, 'importPolygonPaste');
      pasteBtn.addEventListener('click', () => callbacks.onOpenPolygonPaste?.());
      bar.appendChild(pasteBtn);
    }
    layersPanel.appendChild(bar);
  }

  const legendPanel = document.createElement('div');
  legendPanel.id = 'atlas-legend-items';
  legendPanel.className = 'atlas-legend-items';
  legendPanel.setAttribute('role', 'tabpanel');
  legendPanel.setAttribute('aria-labelledby', 'atlas-tab-legend');
  legendPanel.tabIndex = 0;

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

  host.append(tabs, layersPanel, legendPanel, live);
  const cache = { host, signature, callbacks, tabButtons, layersPanel, legendPanel };
  panelCache.set(host, cache);
  syncTabState(cache, activeTab);
  host.hidden = false;
}
