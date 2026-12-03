import {BrainError, type ScaffoldSpec} from './models.ts';

const bad = (why: string) => new BrainError('Invalid scaffold: ' + why);
const obj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

function strings(v: unknown, name: string, max = 30): string[] | undefined {
  if (v === undefined) {
    return undefined;
  }
  if (
    !Array.isArray(v) ||
    v.length > max ||
    !v.every((x) => typeof x === 'string' && x.trim() && x.length <= 1000)
  ) {
    throw bad(`${name} must be a list of up to ${max} non-empty strings`);
  }
  return v.map((x: string) => x.trim());
}

/** A relative path without "..": templates never write outside the project. */
function relativePath(v: unknown, name: string) {
  if (
    typeof v !== 'string' ||
    !v.trim() ||
    v.length > 300 ||
    v.startsWith('/') ||
    /^[a-z]:/i.test(v) ||
    v.split(/[\\/]/).includes('..')
  ) {
    throw bad(`${name} must be a relative path inside the project`);
  }
  return v.trim();
}

/** Validates a Template record's scaffold; undefined stays undefined. */
export function validateScaffold(raw: unknown): ScaffoldSpec | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (!obj(raw)) {
    throw bad('must be an object');
  }
  const keys = [
    'mode',
    'appliesTo',
    'root',
    'defaults',
    'files',
    'touch',
    'next',
    'create',
    'pattern',
    'styles',
    'hardening',
    'firstFeature',
  ];
  const extra = Object.keys(raw).find((k) => !keys.includes(k));
  if (extra) {
    throw bad(`unknown key "${extra}"`);
  }
  if (!['feature', 'operation', 'starter'].includes(String(raw.mode))) {
    throw bad('mode must be feature, operation or starter');
  }
  const files = raw.files;
  if (files !== undefined && (!Array.isArray(files) || files.length > 60)) {
    throw bad('files must be a list of up to 60 files');
  }
  const out: ScaffoldSpec = {
    mode: raw.mode as ScaffoldSpec['mode'],
    files: (files as unknown[] | undefined)?.map((f, i) => {
      if (!obj(f) || typeof f.content !== 'string' || f.content.length > 64000) {
        throw bad(`file ${i + 1} needs a path and content (at most 64 KB)`);
      }
      return {path: relativePath(f.path, `file ${i + 1} path`), content: f.content};
    }),
    touch: strings(raw.touch, 'touch'),
    next: strings(raw.next, 'next'),
  };
  if (raw.appliesTo !== undefined) {
    if (!obj(raw.appliesTo)) {
      throw bad('appliesTo must be an object');
    }
    out.appliesTo = {
      patterns: strings(raw.appliesTo.patterns, 'appliesTo.patterns'),
      languages: strings(raw.appliesTo.languages, 'appliesTo.languages'),
    };
  }
  if (raw.root !== undefined) {
    out.root = relativePath(raw.root, 'root');
  }
  if (raw.defaults !== undefined) {
    if (!obj(raw.defaults) || !Object.values(raw.defaults).every((v) => typeof v === 'string')) {
      throw bad('defaults must map setting names to folders');
    }
    out.defaults = raw.defaults as Record<string, string>;
  }
  if (out.mode === 'starter') {
    if (
      raw.create !== undefined &&
      (typeof raw.create !== 'string' || !raw.create.trim() || raw.create.length > 1000)
    ) {
      throw bad('create must be a command');
    }
    if (
      raw.pattern !== undefined &&
      (typeof raw.pattern !== 'string' || !/^[a-z][a-z0-9-]*@\d+$/.test(raw.pattern))
    ) {
      throw bad('pattern must be a pinned pattern such as modular-feature-slices@1');
    }
    if (raw.hardening !== undefined && !obj(raw.hardening)) {
      throw bad('hardening must be an object');
    }
    if (raw.firstFeature !== undefined && typeof raw.firstFeature !== 'string') {
      throw bad('firstFeature must name a feature template');
    }
    Object.assign(out, {
      create: raw.create as string | undefined,
      pattern: raw.pattern as string | undefined,
      styles: strings(raw.styles, 'styles'),
      hardening: raw.hardening as Record<string, unknown> | undefined,
      firstFeature: raw.firstFeature as string | undefined,
    });
  } else {
    if (!out.files?.length && out.mode === 'feature') {
      throw bad('a feature scaffold needs files');
    }
    if (raw.create !== undefined || raw.styles !== undefined || raw.hardening !== undefined) {
      throw bad('create, styles and hardening belong to starters only');
    }
  }
  return out;
}
