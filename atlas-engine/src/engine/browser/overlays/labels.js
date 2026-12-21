import { byId, TONES, localizedField, svgNode } from '../ui.js';

/* ------------------------------------------------------------- labels */

export function setupLabels(map, doc, ctx, state) {
  const layers = doc.layers.filter((layer) => layer.recipe === 'labels');
  if (!layers.length) return;
  const host = document.createElement('div');
  host.className = 'atlas-labels';
  host.setAttribute('aria-hidden', 'true');
  const svg = svgNode('svg', { class: 'atlas-leaders' });
  host.appendChild(svg);
  byId('atlas-map').appendChild(host);

  const entries = [];
  for (const layer of layers) {
    const labels = layer.data?.labels || [];
    const renderCfg = layer.render || {};
    for (const label of labels) {
      const el = document.createElement('div');
      const callout = Boolean(label.leader);
      const tone = String(label.tone || 'note');
      const size = ['xs', 'sm', 'md', 'lg'].includes(label.size) ? label.size : 'sm';
      if (callout) {
        el.className = `atlas-label atlas-label--callout atlas-label--${size}`;
        el.style.setProperty('--tone-color', TONES[tone] || TONES.note);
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
      let line = null;
      let lineEdge = null;
      if (callout) {
        line = svgNode('line', { class: 'atlas-leader', 'stroke-linecap': 'round' });
        line.setAttribute('stroke', TONES[tone] || TONES.note);
        svg.appendChild(line);
        lineEdge = svgNode('circle', { class: 'atlas-leader-anchor', r: 2.2, fill: TONES[tone] || TONES.note });
        svg.appendChild(lineEdge);
      }
      entries.push({
        layerId: layer.id,
        label,
        textField: renderCfg.textField || null,
        subField: renderCfg.subField || null,
        mainEl: main,
        subEl: sub,
        el,
        line,
        lineEdge,
        width: 0,
        height: 0,
      });
    }
  }

  let scheduled = false;
  const update = () => {
    scheduled = false;
    const bounds = byId('atlas-map').getBoundingClientRect();
    for (const entry of entries) {
      const visible = state.visibility[entry.layerId] !== false;
      if (!visible) {
        entry.el.style.display = 'none';
        if (entry.line) entry.line.style.display = 'none';
        if (entry.lineEdge) entry.lineEdge.style.display = 'none';
        continue;
      }
      const anchor = map.project(entry.label.position);
      const target = map.project(entry.label.labelPosition || entry.label.position);
      const margin = 60;
      const inView =
        target.x > -margin &&
        target.y > -margin &&
        target.x < bounds.width + margin &&
        target.y < bounds.height + margin;
      if (!inView) {
        entry.el.style.display = 'none';
        if (entry.line) entry.line.style.display = 'none';
        if (entry.lineEdge) entry.lineEdge.style.display = 'none';
        continue;
      }
      entry.el.style.display = '';
      const currentLocale = state.locale || state.defaultLocale || 'zh';
      const fallbackLocale = state.defaultLocale || 'zh';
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
      entry.subEl.style.display = subValue ? '' : 'none';
      entry.el.style.transform = `translate(${target.x}px, ${target.y}px) translate(-50%, -50%)`;
      if (!entry.width) {
        entry.width = entry.el.offsetWidth;
        entry.height = entry.el.offsetHeight;
      }
      const halfW = entry.width / 2;
      const halfH = entry.height / 2;
      const fullyInView =
        target.x - halfW >= 0 && target.y - halfH >= 0 && target.x + halfW <= bounds.width && target.y + halfH <= bounds.height;
      if (!fullyInView) {
        entry.el.style.display = 'none';
        if (entry.line) entry.line.style.display = 'none';
        if (entry.lineEdge) entry.lineEdge.style.display = 'none';
        continue;
      }
      if (entry.line && entry.label.leader) {
        const hw = halfW;
        const hh = halfH;
        const inBox = anchor.x >= target.x - hw && anchor.x <= target.x + hw && anchor.y >= target.y - hh && anchor.y <= target.y + hh;
        let ex = Math.max(target.x - hw, Math.min(anchor.x, target.x + hw));
        let ey = Math.max(target.y - hh, Math.min(anchor.y, target.y + hh));
        if (inBox) {
          ex = target.x;
          ey = target.y;
        }
        const dist = Math.hypot(ex - anchor.x, ey - anchor.y);
        const show = dist > 5;
        entry.line.style.display = show ? '' : 'none';
        if (entry.lineEdge) entry.lineEdge.style.display = show ? '' : 'none';
        if (show) {
          entry.line.setAttribute('x1', anchor.x.toFixed(1));
          entry.line.setAttribute('y1', anchor.y.toFixed(1));
          entry.line.setAttribute('x2', ex.toFixed(1));
          entry.line.setAttribute('y2', ey.toFixed(1));
          entry.line.setAttribute('stroke-width', '1.1');
          entry.line.setAttribute('stroke-opacity', '0.78');
          if (entry.lineEdge) {
            entry.lineEdge.setAttribute('cx', anchor.x.toFixed(1));
            entry.lineEdge.setAttribute('cy', anchor.y.toFixed(1));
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
  for (const event of ['move', 'zoom', 'resize', 'moveend', 'rotate', 'pitch']) map.on(event, schedule);
  map.once('idle', schedule);
  ctx.updateLabels = update;
  ctx.scheduleLabels = schedule;
  update();
}
