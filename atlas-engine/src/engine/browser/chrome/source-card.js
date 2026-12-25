import { byId, uiText } from '../ui.js';

export function setupSourceCard(doc, { state, dispatch }) {
  const card = byId('atlas-source-card');
  const toggle = byId('atlas-source-toggle');
  const detail = byId('atlas-source-detail');
  const label = byId('atlas-source-toggle-label');
  if (!card || !toggle || !detail) return null;
  const storageKey = `atlas-source-collapsed:${doc.spec.id || 'map'}`;
  let stored = null;
  try {
    stored = window.localStorage.getItem(storageKey);
  } catch {
    stored = null;
  }
  // Collapse by default on first visit so initial renders keep the map unobstructed.
  const initialCollapsed = stored === null ? true : stored === '1';
  dispatch('sourceCollapsed', initialCollapsed);
  let currentLocale = state.locale || state.defaultLocale || 'zh';

  function updateCopy(locale = currentLocale) {
    const text = uiText(locale, state.sourceCollapsed ? 'sourceShow' : 'sourceHide');
    if (label) label.textContent = text;
    card.setAttribute('aria-label', uiText(locale, 'sourceCardLabel'));
    toggle.setAttribute('aria-label', text);
  }

  function apply(nextCollapsed, persist = true) {
    dispatch('sourceCollapsed', Boolean(nextCollapsed));
    card.classList.toggle('is-collapsed', state.sourceCollapsed);
    card.dataset.collapsed = state.sourceCollapsed ? 'true' : 'false';
    detail.hidden = state.sourceCollapsed;
    toggle.setAttribute('aria-expanded', state.sourceCollapsed ? 'false' : 'true');
    if (persist) {
      try {
        window.localStorage.setItem(storageKey, state.sourceCollapsed ? '1' : '0');
      } catch {
        /* private mode / file:// */
      }
    }
    updateCopy(currentLocale);
  }

  function setExpanded(expanded) {
    apply(!expanded, true);
    return true;
  }

  toggle.addEventListener('click', () => setExpanded(state.sourceCollapsed));
  apply(initialCollapsed, false);
  return {
    get collapsed() {
      return state.sourceCollapsed;
    },
    setExpanded,
    updateText(locale) {
      currentLocale = locale || state.defaultLocale || 'zh';
      updateCopy(currentLocale);
    },
  };
}
