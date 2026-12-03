import {BrainError} from '../core/models.ts';

/** Words of a name in any case: "cancel-order", "CancelOrder", "cancel_order" → [cancel, order]. */
export function words(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
}

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

/** Every case of a name, keyed by its placeholder. */
export function variants(name: string): Record<string, string> {
  const w = words(name);
  if (!w.length) {
    throw new BrainError('Name must contain letters or digits');
  }
  return {
    '{{pb:name}}': w.join('-'),
    '{{pb:Name}}': w.map(cap).join(''),
    '{{pb:nameCamel}}': w[0] + w.slice(1).map(cap).join(''),
    '{{pb:name_snake}}': w.join('_'),
    '{{pb:NAME_SNAKE}}': w.join('_').toUpperCase(),
  };
}

export function checkName(name: unknown): string {
  if (typeof name !== 'string' || !/^[A-Za-z][A-Za-z0-9 _-]{0,59}$/.test(name.trim())) {
    throw new BrainError('Name must start with a letter and use letters, digits, spaces, - or _');
  }
  return name.trim();
}

/** Replaces the name placeholders. */
export function fillName(text: string, name: string) {
  let out = text;
  for (const [placeholder, value] of Object.entries(variants(name))) {
    out = out.split(placeholder).join(value);
  }
  return out;
}

/**
 * Replaces every case of one concrete name with another, longest form first so "CreateOrder"
 * is not half-replaced by "create". Used for siblings (rename) and for saving a template.
 */
export function rename(text: string, from: string, to: Record<string, string>) {
  const source = variants(from);
  const pairs = Object.entries(source)
    .map(([placeholder, value]) => [value, to[placeholder]] as const)
    .filter(([value]) => value)
    .sort((a, b) => b[0].length - a[0].length);
  let out = text;
  const seen = new Set<string>();
  for (const [value, replacement] of pairs) {
    if (seen.has(value)) {
      continue;
    }
    seen.add(value);
    // Whole-word for lowercase starts ("order" not inside "border"); a following capital is a
    // camelCase boundary, so "createOrderHandler" still matches "createOrder".
    const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const before = /^[a-z0-9]/.test(value) ? '(?<![A-Za-z0-9])' : '';
    const after = /[a-z0-9]$/.test(value) ? '(?![a-z0-9])' : '(?![A-Z0-9])';
    out = out.replace(new RegExp(before + escaped + after, 'g'), () => replacement);
  }
  return out;
}

/** Placeholders for a name: what "Save as template" writes into stored files. */
export const placeholders = () =>
  Object.fromEntries(Object.keys(variants('x')).map((p) => [p, p])) as Record<string, string>;
