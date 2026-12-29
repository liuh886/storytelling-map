// Observers receive immutable snapshots. Controllers keep a stable read-only view.
export function createStore(initial) {
  const listeners = new Set();
  let current = Object.freeze({
    ...initial,
    layerOrder: Object.freeze([...initial.layerOrder]),
    visibility: Object.freeze({ ...initial.visibility }),
    locales: Object.freeze([...initial.locales]),
    localeLabels: Object.freeze({ ...initial.localeLabels }),
  });
  const state = {};
  for (const key of Object.keys(current)) {
    Object.defineProperty(state, key, { enumerable: true, get: () => current[key] });
  }
  function dispatch(key, value, options = {}) {
    if (key === 'visibility') {
      const { id, visible } = value;
      const nextVisible = Boolean(visible);
      if (!Object.hasOwn(current.visibility, id) || current.visibility[id] === nextVisible) return false;
      value = Object.freeze({ ...current.visibility, [id]: nextVisible });
    } else if (key === 'layerOrder') {
      if (!validOrder(value, current.layerOrder)) return false;
      value = Object.freeze([...value]);
    } else if (!Object.hasOwn(current, key) || ['defaultLocale', 'locales', 'localeLabels'].includes(key)) {
      throw new Error('Unknown or constant state field: ' + key);
    }
    if (current[key] === value) return false;
    const previous = current;
    current = Object.freeze({ ...current, [key]: value });
    for (const notify of listeners) {
      try {
        notify(current, previous, key, options);
      } catch (error) {
        console.warn('[atlas] state listener error', error);
      }
    }
    return true;
  }
  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }
  return { state: Object.freeze(state), getState: () => current, dispatch, subscribe };
}

export function validOrder(ids, known) {
  return Array.isArray(ids) && ids.length === known.length && new Set(ids).size === known.length &&
    ids.every(id => known.includes(id));
}

// A shared URL represents a complete stack. Reject stale stacks atomically.
export function parseStack(value, known) {
  if (!value) return null;
  const parts = value.split(',');
  const ids = parts.map(part => part.replace(/^-/, ''));
  if (!validOrder(ids, known)) return null;
  return { ids, visible: parts.map(part => !part.startsWith('-')) };
}

const params = { projection: 'projection', style: 'style', locale: 'lang',
  graticule: 'graticule', northArrow: 'compass', scaleBar: 'scale', coordinates: 'coords',
  seascape: 'seascape', isobaths: 'isobaths' };

export function viewUrl(href, state, defaults, shareLayers = false) {
  const url = new URL(href);
  for (const [key, name] of Object.entries(params)) {
    if (state[key] === defaults[key]) url.searchParams.delete(name);
    else url.searchParams.set(name, typeof state[key] === 'boolean' ? Number(state[key]) : state[key]);
  }
  if (shareLayers) {
    url.searchParams.set('layers', state.layerOrder.map(id => state.visibility[id] ? id : '-' + id).join(','));
  }
  return url;
}

export function syncView(store, defaults, shared) {
  return store.subscribe((state, previous, key, options) => {
    if (options.silent || !(Object.hasOwn(params, key) || (shared && ['visibility', 'layerOrder'].includes(key)))) return;
    try {
      const url = viewUrl(window.location.href, state, defaults, shared);
      window.history.replaceState(window.history.state, '', url.href);
    } catch { /* URL updates are optional in sandboxed embeds. */ }
  });
}
