import { byId, uiText, localize } from '../ui.js';

/* --------------------------------------------------------------- text */

export function renderText(doc, locale = 'zh', defaultLocale = 'zh', extraAttributions = []) {
  const { spec, basemap } = doc;
  const annotations = doc.annotations || spec.annotations || {};
  const title = byId('atlas-title');
  const subtitle = byId('atlas-subtitle');
  const source = byId('atlas-source');
  const notes = byId('atlas-notes');
  const asOf = byId('atlas-asof');
  const disclaimer = byId('atlas-disclaimer');
  const titleText = localize(spec.title, locale, defaultLocale);
  const subtitleText = localize(spec.subtitle, locale, defaultLocale);
  if (title) title.textContent = titleText;
  if (subtitle) {
    subtitle.textContent = subtitleText || '';
    subtitle.hidden = !subtitleText;
  }
  document.documentElement.lang = locale === 'zh' ? 'zh-CN' : locale;
  document.title = titleText ? `${titleText} · Map Atlas` : document.title;
  const sourceText = String(localize(annotations.source, locale, defaultLocale) || '');
  const attribution =
    basemap && basemap.attribution && !sourceText.includes(basemap.attribution)
      ? `${uiText(locale, 'basemapPrefix')}${basemap.attribution}`
      : '';
  let combinedSource = `${uiText(locale, 'sourcePrefix')}${sourceText}${attribution}`;
  for (const extra of extraAttributions) {
    const clean = String(extra || '').trim();
    if (clean && !combinedSource.includes(clean)) {
      combinedSource = combinedSource ? `${combinedSource} · ${clean}` : clean;
    }
  }
  if (source) source.textContent = combinedSource;
  if (notes) {
    notes.textContent = (annotations.notes || [])
      .map((note) => localize(note, locale, defaultLocale))
      .join(' ');
  }
  if (asOf) asOf.textContent = localize(annotations.asOf, locale, defaultLocale) || '';
  const disclaimerText = localize(annotations.disclaimer, locale, defaultLocale) || '';
  if (disclaimer) {
    disclaimer.textContent = disclaimerText;
    disclaimer.hidden = !disclaimerText;
  }
  const linksHost = byId('atlas-source-links');
  if (linksHost) {
    const seen = new Set();
    const entries = (doc.sources || []).filter((source) => {
      if (!source.url || !/^https?:/i.test(source.url) || seen.has(source.url)) return false;
      seen.add(source.url);
      return true;
    });
    if (!entries.length) {
      linksHost.hidden = true;
    } else {
      linksHost.hidden = false;
      linksHost.replaceChildren(document.createTextNode(uiText(locale, 'sourceLinks')));
      entries.forEach((source, index) => {
        if (index > 0) linksHost.append(document.createTextNode(' · '));
        const link = document.createElement('a');
        link.href = source.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = source.publisher || source.title;
        linksHost.appendChild(link);
      });
    }
  }
}
