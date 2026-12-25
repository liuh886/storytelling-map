/** Pick a localized value from a plain value or `{ zh, en }` object. */
export function local(value, locale, fallback = 'zh') {
  if (value && typeof value === 'object') return value[locale] ?? value[fallback] ?? value.en ?? '';
  return value ?? '';
}

/** Read a record field, preferring `<field>_en` when locale is English. */
export function fieldValue(row, field, locale, fallback = 'zh') {
  if (!row || !field) return '';
  const alt = row[`${field}_en`];
  const translated = locale === 'en' && alt != null && String(alt).trim() !== '';
  return local(translated ? alt : row[field], locale, fallback);
}

/** Format a declarative card stat while preserving zero and distinguishing missing values. */
export function statValue(row, stat, locale, fallback = 'zh') {
  let value = fieldValue(row, stat.field, locale, fallback);
  if (value === '') value = fieldValue(row, stat.fallback, locale, fallback);
  if (value === '') return '—';
  if (!stat.number) return String(value);
  if (!Number.isFinite(value)) return '—';
  const options = local(stat.number, locale, fallback);
  const n = value * (options.scale ?? 1);
  const digits = options.digits;
  const formatted = options.group
    ? n.toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
    : digits === undefined ? String(n) : n.toFixed(digits);
  return `${options.prefix || ''}${formatted}${options.suffix || ''}`;
}
