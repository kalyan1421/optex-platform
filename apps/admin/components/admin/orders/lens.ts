/**
 * `order_items.lens_option` is free-form jsonb chosen on the storefront
 * (frame colour, lens type, coating, …). There is no fixed schema, so it is
 * rendered generically as "Label: value" pairs rather than guessed at.
 */

function humanize(key: string): string {
  return key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase());
}

function formatValue(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number' || typeof value === 'string') return String(value);
  if (Array.isArray(value)) {
    const parts = value.map(formatValue).filter(Boolean);
    return parts.length ? parts.join(', ') : null;
  }
  if (typeof value === 'object') {
    const parts = describeLensParts(value);
    return parts.length ? parts.map(([k, v]) => `${k} ${v}`).join(', ') : null;
  }
  return null;
}

export function describeLensParts(option: unknown): [string, string][] {
  if (option == null) return [];
  if (typeof option !== 'object') {
    const v = formatValue(option);
    return v ? [['Option', v]] : [];
  }
  const out: [string, string][] = [];
  for (const [key, value] of Object.entries(option as Record<string, unknown>)) {
    const v = formatValue(value);
    if (v) out.push([humanize(key), v]);
  }
  return out;
}

/** One-line description, or `null` when the line has no lens option. */
export function describeLensOption(option: unknown): string | null {
  const parts = describeLensParts(option);
  return parts.length ? parts.map(([k, v]) => `${k}: ${v}`).join(' · ') : null;
}
