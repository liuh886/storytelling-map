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
  const firstVisit = stored === null;
  dispatch('sourceCollapsed', stored === '1');
  let currentLocale = 'zh';
  let userToggled = false;
  let autoTimer = null;

  function updateCopy(locale = 'zh') {
    if (label) label.textContent = uiText(locale, state.sourceCollapsed ? 'sourceShow' : 'sourceHide');
    card.setAttribute('aria-label', uiText(locale, 'sourceCardLabel'));
    toggle.setAttribute('aria-label', uiText(locale, state.sourceCollapsed ? 'sourceShow' : 'sourceHide'));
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
    userToggled = true;
    if (autoTimer) {
      clearTimeout(autoTimer);
      autoTimer = null;
    }
    apply(!expanded, true);
    return true;
  }

  toggle.addEventListener('click', () => setExpanded(state.sourceCollapsed));
  apply(state.sourceCollapsed, false);
  if (firstVisit && !state.sourceCollapsed) {
    autoTimer = setTimeout(() => {
      autoTimer = null;
      if (!userToggled) apply(true, true);
    }, 4500);
  }
  return {
    get collapsed() {
      return state.sourceCollapsed;
    },
    setExpanded,
    updateText(locale) {
      currentLocale = locale;
      updateCopy(locale);
    },
  };
}
