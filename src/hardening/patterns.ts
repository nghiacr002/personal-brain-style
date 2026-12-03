import {readdirSync} from 'node:fs';
import {join} from 'node:path';
import type {BrainDB} from '../core/database.ts';
import {
  BrainError,
  PATTERN_DOMAIN,
  type BrainRecord,
  type PatternCheck,
  type PatternRule,
  type PatternSpec,
} from '../core/models.ts';
import {DEFAULT_PATTERN} from './catalog.ts';

type Settings = NonNullable<PatternSpec['settings']>;
export type EffectiveRule = Omit<PatternRule, 'id'> & {id: string; pack: string};
export type RuleSet = {
  label: string;
  isDefault: boolean;
  packs: Array<{key: string; version: number; title: string; style?: string}>;
  rules: EffectiveRule[];
  disabled: Array<{id: string; reason: string}>;
  languages: string[];
  referenceSlice?: string;
  /** Path settings after language links and overrides; the architecture's win on a clash. */
  settings: Settings;
};

const misconfigured = (why: string) => new BrainError('hardening misconfigured: ' + why);
const obj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const REF = /^([a-z][a-z0-9-]{0,59})@(\d{1,6})$/;

/** Global records in Code patterns that carry a rule pack: what the project picker lists. */
export function patternCatalog(db: BrainDB): BrainRecord[] {
  return db
    .list({limit: 300})
    .filter(
      (r) => r.domain === PATTERN_DOMAIN && !r.projectId && r.pattern && r.status === 'active',
    )
    .sort((a, b) => a.title.localeCompare(b.title));
}

function patternRecord(db: BrainDB, key: string) {
  const row = db.db
    .prepare(
      "SELECT id FROM records WHERE json_extract(snapshot,'$.keyId')=? AND json_extract(snapshot,'$.projectId') IS NULL AND domain=?",
    )
    .get(key, PATTERN_DOMAIN) as {id: string} | undefined;
  return row ? db.get(row.id) : null;
}

/** The pack at a pinned version; older versions come from the record's history. */
function loadPack(db: BrainDB, ref: string) {
  const m = REF.exec(ref);
  if (!m) {
    throw misconfigured(
      `"${ref}" must name a pattern and pin a version, for example clean-architecture@1`,
    );
  }
  const [, key, v] = m;
  const current = patternRecord(db, key);
  const version = Number(v);
  const snapshot =
    current?.version === version
      ? current
      : current && db.history(current.id).find((h) => h.version === version)?.snapshot;
  if (!snapshot) {
    throw misconfigured(`pattern ${ref} not found in Personal Brain`);
  }
  if (!snapshot.pattern) {
    throw misconfigured(`${key} is not a code pattern`);
  }
  return {key, version, title: snapshot.title, pattern: snapshot.pattern};
}

/** Languages detected from build files at the project root (and one level down). */
export function detectLanguages(root: string): string[] {
  const names = new Set<string>();
  const scan = (dir: string, depth: number) => {
    let entries;
    try {
      entries = readdirSync(dir, {withFileTypes: true});
    } catch {
      return;
    }
    for (const e of entries) {
      names.add(e.name);
      if (depth && e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') {
        scan(join(dir, e.name), depth - 1);
      }
    }
  };
  scan(root, 1);
  const markers: Array<[string, RegExp]> = [
    ['csharp', /\.(csproj|sln)$/],
    ['typescript', /^tsconfig\.json$/],
    ['javascript', /^package\.json$/],
    ['python', /^(pyproject\.toml|requirements\.txt|setup\.py)$/],
    ['dart', /^pubspec\.yaml$/],
    ['kotlin', /^build\.gradle(\.kts)?$/],
    ['swift', /^(Package\.swift|.*\.xcodeproj)$/],
    ['go', /^go\.mod$/],
    ['java', /^pom\.xml$/],
  ];
  const found = markers.filter(([, re]) => [...names].some((n) => re.test(n))).map(([l]) => l);
  return found;
}

function merge(into: Settings, from: Settings) {
  for (const [k, v] of Object.entries(from)) {
    into[k] = obj(v) && obj(into[k]) ? {...(into[k] as object), ...v} : v;
  }
}

function fill(text: string, settings: Settings, where: string) {
  return text.replace(/\{([a-z][a-z0-9-]*)(?:\.([a-z][a-z0-9-]*))?\}/g, (_, name, key) => {
    const value = settings[name];
    const group = obj(value) ? (value as Record<string, string>) : {};
    const resolved = key ? group[key] : value;
    if (typeof resolved !== 'string') {
      throw misconfigured(
        `${where} uses {${key ? name + '.' + key : name}}, which is not a setting`,
      );
    }
    return resolved.replace(/\/+$/, '');
  });
}

function fillCheck(check: PatternCheck, s: Settings, where: string): PatternCheck {
  const list = (v?: string[]) => v?.map((g) => fill(g, s, where));
  if ('path' in check) {
    return {path: {...check.path, allow: list(check.path.allow), deny: list(check.path.deny)}};
  }
  if ('imports' in check) {
    return {
      imports: {
        forbid: list(check.imports.forbid)!,
        allow: list(check.imports.allow),
        sameSlice: check.imports.sameSlice && fill(check.imports.sameSlice, s, where),
      },
    };
  }
  return check;
}

/**
 * The effective rule set for a project's "patterns" choice. Missing choice: the default pattern
 * at its current version. Throws "hardening misconfigured: …" for anything invalid.
 */
export function resolvePatterns(db: BrainDB, raw: unknown, root: string): RuleSet {
  const isDefault = raw === null || raw === undefined;
  let choice: Record<string, unknown>;
  if (isDefault) {
    const record = patternRecord(db, DEFAULT_PATTERN);
    if (!record?.pattern) {
      throw misconfigured(`the default pattern ${DEFAULT_PATTERN} is missing from Personal Brain`);
    }
    choice = {architecture: `${DEFAULT_PATTERN}@${record.version}`};
  } else if (!obj(raw)) {
    throw misconfigured('"patterns" must be an object');
  } else {
    choice = raw;
  }
  const extra = Object.keys(choice).find(
    (k) => !['architecture', 'addons', 'override', 'disable', 'referenceSlice'].includes(k),
  );
  if (extra) {
    throw misconfigured(`unknown key "patterns.${extra}"`);
  }
  if (typeof choice.architecture !== 'string') {
    throw misconfigured('choose one architecture pattern ("patterns.architecture")');
  }
  const addons = choice.addons ?? [];
  if (!Array.isArray(addons) || addons.length > 20 || !addons.every((a) => typeof a === 'string')) {
    throw misconfigured('"patterns.addons" must be a list of pinned patterns');
  }
  const packs = [choice.architecture, ...(addons as string[])].map((ref) => loadPack(db, ref));
  const keys = packs.map((p) => p.key);
  if (new Set(keys).size !== keys.length) {
    throw misconfigured('a pattern is selected twice');
  }
  if (
    packs[0].pattern.group !== 'architecture' ||
    packs.slice(1).some((p) => p.pattern.group === 'architecture')
  ) {
    throw misconfigured('choose one architecture pattern');
  }
  for (const p of packs) {
    for (const need of p.pattern.requires || []) {
      if (need !== 'group:architecture' && !keys.includes(need)) {
        throw misconfigured(`${p.key} requires ${need}`);
      }
    }
    const clash = (p.pattern.conflictsWith || []).find((k) => keys.includes(k));
    if (clash) {
      throw misconfigured(`${p.key} conflicts with ${clash}`);
    }
  }
  return assemble(packs, choice, root, isDefault);
}

type Pack = ReturnType<typeof loadPack>;

/** Effective rules for loaded packs: language paths, overrides, disables and filled globs. */
function assemble(
  packs: Pack[],
  choice: Record<string, unknown>,
  root: string,
  isDefault: boolean,
): RuleSet {
  const languages = detectLanguages(root);
  const settingsOf = new Map<string, Settings>();
  const styles = new Map<string, string>();
  for (const p of packs) {
    const s: Settings = {};
    merge(s, structuredClone(p.pattern.settings || {}));
    const link = p.pattern.structureLinks?.find((l) =>
      l.languages.some((x) => languages.includes(x)),
    );
    if (link) {
      merge(s, link.settings);
      if (link.style) {
        styles.set(p.key, link.style);
      }
    }
    settingsOf.set(p.key, s);
  }
  const ruleIds = new Set(packs.flatMap((p) => p.pattern.rules.map((r) => `${p.key}/${r.id}`)));
  const overrides = choice.override ?? {};
  if (!obj(overrides)) {
    throw misconfigured('"patterns.override" must be an object');
  }
  const ruleOverrides = new Map<string, Record<string, unknown>>();
  for (const [key, value] of Object.entries(overrides)) {
    const [pack, name] = key.split('/');
    const s = settingsOf.get(pack);
    if (ruleIds.has(key)) {
      if (!obj(value) || Object.keys(value).some((k) => !['severity', 'applies_to'].includes(k))) {
        throw misconfigured(`override "${key}" may change only severity or applies_to`);
      }
      ruleOverrides.set(key, value);
    } else if (s && name && name in s && (typeof value === 'string' || obj(value))) {
      merge(s, {[name]: value as string});
    } else {
      throw misconfigured(`override "${key}" names no rule or setting of the selected patterns`);
    }
  }
  const disable = choice.disable ?? [];
  if (!Array.isArray(disable)) {
    throw misconfigured('"patterns.disable" must be a list');
  }
  const disabled = disable.map((d) => {
    if (!obj(d) || typeof d.id !== 'string' || typeof d.reason !== 'string' || !d.reason.trim()) {
      throw misconfigured('every "patterns.disable" entry needs an id and a reason');
    }
    if (!ruleIds.has(d.id)) {
      throw misconfigured(`disable "${d.id}" names no rule of the selected patterns`);
    }
    return {id: d.id, reason: d.reason.trim()};
  });
  const off = new Set(disabled.map((d) => d.id));
  const rules: EffectiveRule[] = [];
  for (const p of packs) {
    const s = settingsOf.get(p.key)!;
    for (const r of p.pattern.rules) {
      const id = `${p.key}/${r.id}`;
      if (off.has(id)) {
        continue;
      }
      const o = ruleOverrides.get(id) || {};
      const severity = o.severity ?? r.severity;
      if (severity !== 'block' && severity !== 'warn') {
        throw misconfigured(`override "${id}": severity must be block or warn`);
      }
      const applies = (o.applies_to as string[] | undefined) ?? r.applies_to;
      rules.push({
        id,
        pack: `${p.key}@${p.version}`,
        tell: fill(r.tell, s, id),
        severity,
        applies_to: applies?.map((g) => fill(g, s, id)),
        check: fillCheck(r.check, s, id),
      });
    }
  }
  const reference =
    typeof choice.referenceSlice === 'string'
      ? choice.referenceSlice
      : packs.find((p) => p.pattern.referenceSlice)?.pattern.referenceSlice;
  if (reference?.split('/').includes('..')) {
    throw misconfigured('referenceSlice must be a path inside the project');
  }
  const settings: Settings = {};
  for (const p of [...packs].reverse()) {
    Object.assign(settings, settingsOf.get(p.key));
  }
  return {
    settings,
    label: packs.map((p) => `${p.key}@${p.version}`).join(', '),
    isDefault,
    packs: packs.map((p) => ({
      key: p.key,
      version: p.version,
      title: p.title,
      style: styles.get(p.key),
    })),
    rules,
    disabled,
    languages,
    referenceSlice: reference,
  };
}

/**
 * The rules of one pack that is not saved yet, as they would apply to this repository. Used to
 * show whether a proposed pattern actually describes the code.
 */
export function ruleSetForSpec(key: string, pattern: PatternSpec, root: string): RuleSet {
  return assemble(
    [{key, version: 0, title: key, pattern}],
    {architecture: `${key}@0`},
    root,
    false,
  );
}
