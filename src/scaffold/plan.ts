import {existsSync, readFileSync, statSync} from 'node:fs';
import {basename, dirname, isAbsolute, join, posix, relative, resolve, sep} from 'node:path';
import type {BrainDB} from '../core/database.ts';
import {BrainError, type BrainRecord} from '../core/models.ts';
import {approval, hardeningState, parseHardening, readSections} from '../hardening/config.ts';
import {globMatch} from '../hardening/guard.ts';
import {detectLanguages, resolvePatterns, type RuleSet} from '../hardening/patterns.ts';
import {projectFiles, rulesFor} from '../hardening/rules.ts';
import {resolveProjectScope} from '../projects/project-scope.ts';
import {checkName, fillName, rename, variants, words} from './names.ts';

export type PlannedFile = {path: string; content: string; exists: boolean; basedOn?: string};
export type ScaffoldPlan = {
  mode: 'feature' | 'operation';
  template: {key: string; version: number; title: string} | null;
  sibling: {name: string; why: string; files: string[]; alternatives: string[]} | null;
  root: string;
  files: PlannedFile[];
  touchPoints: Array<{file: string; line: number; text: string}>;
  steps: string[];
  rules: Array<{id: string; tell: string}>;
  warnings: string[];
};

const SOURCE = /\.(m|c)?[jt]sx?$|\.(py|cs|java|kt|kts|go|dart|swift|vue|svelte|rb|php)$/;
const MAX_FILE = 64000;

/** The project's repository folder: approved, linked, or found from cwd. */
export function projectRoot(db: BrainDB, projectId: string, cwd?: string): string {
  db.project(projectId);
  const stored = db.db
    .prepare('SELECT value FROM meta WHERE key=?')
    .get('repository:' + projectId) as {value: string} | undefined;
  const fromCwd = (() => {
    try {
      const scope = cwd ? resolveProjectScope(undefined, cwd, '') : null;
      return scope?.projectId === projectId && scope.file ? dirname(scope.file) : undefined;
    } catch {
      return undefined;
    }
  })();
  const root = approval(db, projectId)?.root || fromCwd || stored?.value;
  if (!root || !existsSync(root)) {
    throw new BrainError('Link this project to its repository folder first (Repository setup).');
  }
  return root;
}

/** The code pattern in force (the default when none is chosen), or null if misconfigured. */
export function patternsInForce(db: BrainDB, projectId: string, root: string): RuleSet | null {
  try {
    const file = readSections(root);
    const chosen = file ? file.patterns : approval(db, projectId)?.sections.patterns;
    return resolvePatterns(db, chosen ?? null, root);
  } catch {
    return null;
  }
}

/** Global templates with a scaffold, plus this project's own. */
export function scaffoldTemplates(db: BrainDB, projectId?: string): BrainRecord[] {
  return db
    .list({limit: 300, ...(projectId ? {projectId} : {})})
    .filter(
      (r) =>
        r.kind === 'example' &&
        r.scaffold &&
        r.status === 'active' &&
        (!r.projectId || r.projectId === projectId),
    );
}

/** Templates for a mode that fit the pattern in force and the project's languages, best first. */
export function matchingTemplates(
  templates: BrainRecord[],
  mode: string,
  set: RuleSet | null,
  languages: string[],
) {
  const packs = set?.packs.map((p) => p.key) || [];
  return templates
    .filter((r) => r.scaffold!.mode === mode)
    .map((r) => {
      const a = r.scaffold!.appliesTo || {};
      const patternFit = !a.patterns?.length || a.patterns.some((p) => packs.includes(p));
      const languageFit = !a.languages?.length || a.languages.some((l) => languages.includes(l));
      return {
        record: r,
        fit: patternFit && languageFit,
        score: (a.patterns?.length ? 2 : 0) + (a.languages?.length ? 1 : 0) + (r.projectId ? 4 : 0),
      };
    })
    .filter((x) => x.fit)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.record);
}

function pickTemplate(
  db: BrainDB,
  projectId: string,
  mode: string,
  set: RuleSet | null,
  languages: string[],
  key?: unknown,
) {
  const all = scaffoldTemplates(db, projectId);
  if (typeof key === 'string' && key) {
    const named = all.find((r) => r.keyId === key && r.scaffold!.mode === mode);
    if (!named) {
      throw new BrainError(`No ${mode} template named ${key}`);
    }
    return named;
  }
  return matchingTemplates(all, mode, set, languages)[0] || null;
}

/** Folders of the project, to place glob settings such as "**\/Features". */
function folders(root: string) {
  const out = new Set<string>();
  for (const f of projectFiles(root)) {
    let d = posix.dirname(f);
    while (d !== '.' && !out.has(d)) {
      out.add(d);
      d = posix.dirname(d);
    }
  }
  return [...out].sort((a, b) => a.length - b.length);
}

/** Replaces {setting} and {setting.key} in a path; glob values resolve to an existing folder. */
function fillSettings(
  path: string,
  set: RuleSet | null,
  defaults: Record<string, string>,
  root: string,
) {
  let known: string[] | null = null;
  return path.replace(/\{([a-z][a-z0-9-]*)(?:\.([a-z][a-z0-9-]*))?\}/g, (whole, name, key) => {
    const id = key ? `${name}.${key}` : name;
    const raw = set?.settings[name];
    const group = raw && typeof raw === 'object' ? (raw as Record<string, string>) : {};
    let value = key ? group[key] : raw;
    if (typeof value === 'string' && /[*?]/.test(value)) {
      known ??= folders(root);
      const glob = value;
      value = known.find((d) => globMatch(glob, d)) || defaults[id];
    }
    value ??= defaults[id];
    if (typeof value !== 'string') {
      throw new BrainError(
        `The template uses ${whole}, which the code pattern does not define; pass a root folder`,
      );
    }
    return value.replace(/\/+$/, '');
  });
}

function protectedGlobs(db: BrainDB, projectId: string, root: string) {
  const state = hardeningState(db, projectId, root);
  return state.status === 'off'
    ? parseHardening({enabled: true}, root).protectedPaths
    : state.config.protectedPaths;
}

function finish(
  db: BrainDB,
  projectId: string,
  root: string,
  set: RuleSet | null,
  plan: ScaffoldPlan,
) {
  const guarded = protectedGlobs(db, projectId, root);
  const blocked = plan.files.filter((f) => guarded.some((g) => globMatch(g, f.path)));
  if (blocked.length) {
    throw new BrainError(
      `A template may not write protected files: ${blocked.map((f) => f.path).join(', ')}`,
    );
  }
  for (const f of plan.files) {
    f.exists = existsSync(join(root, f.path));
    if (f.exists) {
      plan.warnings.push(`${f.path} already exists: do not overwrite it; merge by hand if needed.`);
    }
  }
  const seen = new Set<string>();
  plan.rules = set
    ? plan.files
        .flatMap((f) => rulesFor(set, f.path))
        .filter((r) => !seen.has(r.id) && seen.add(r.id))
        .map((r) => ({id: r.id, tell: r.tell}))
    : [];
  if (!set) {
    plan.warnings.push(
      'The code pattern is misconfigured, so no rules were matched; the done gate reports it.',
    );
  }
  return plan;
}

const inside = (root: string, rel: string) => {
  const r = relative(root, resolve(root, rel));
  return r && !r.startsWith('..') && !isAbsolute(r) ? r.split(sep).join('/') : null;
};

/** A new feature or module folder from the best matching template. */
export function featurePlan(
  db: BrainDB,
  projectId: string,
  root: string,
  args: {name: unknown; template?: unknown; root?: unknown},
): ScaffoldPlan {
  const name = checkName(args.name);
  const set = patternsInForce(db, projectId, root);
  const languages = detectLanguages(root);
  const template = pickTemplate(db, projectId, 'feature', set, languages, args.template);
  if (!template) {
    throw new BrainError(
      `No feature template fits this project (${set?.label || 'pattern unknown'}; ${languages.join(', ') || 'no language detected'}). Follow the code pattern rules and the reference feature instead.`,
    );
  }
  const s = template.scaffold!;
  const base =
    typeof args.root === 'string' && args.root
      ? (inside(root, args.root) ??
        (() => {
          throw new BrainError('root must be a folder inside the project');
        })())
      : fillName(
          fillSettings(s.root || '{features}/{{pb:name}}', set, s.defaults || {}, root),
          name,
        );
  const files = (s.files || []).map((f) => ({
    path: posix.join(base, fillName(fillSettings(f.path, set, s.defaults || {}, root), name)),
    content: fillName(f.content, name),
    exists: false,
  }));
  return finish(db, projectId, root, set, {
    mode: 'feature',
    template: {key: template.keyId!, version: template.version, title: template.title},
    sibling: null,
    root: base,
    files,
    touchPoints: [],
    steps: [
      ...(set?.referenceSlice
        ? [
            `Compare with the reference feature ${set.referenceSlice} and follow it where it differs.`,
          ]
        : []),
      ...(s.next || []).map((x) => fillName(x, name)),
    ],
    rules: [],
    warnings: [],
  });
}

const ROLE =
  /[.\-_]?(test|spec|tests|handler|command|query|schema|dto|validator|validation|model|types?|controller|endpoints?|service|repository|request|response)$/i;

/** Feature-level files that register or configure operations: touch points, never siblings. */
const WIRING = new Set([
  'routes',
  'router',
  'module',
  'providers',
  'container',
  'di',
  'registry',
  'config',
  'constants',
  'main',
  'app',
  'program',
  'startup',
  'mapper',
  'mappings',
]);

/** The operation a file belongs to: "create-order.handler.ts" and "CreateOrderHandler.cs" → create-order. */
export function operationKey(file: string) {
  let stem = basename(file).replace(/\.[^.]+$/, '');
  for (let i = 0; i < 3 && ROLE.test(stem) && stem.replace(ROLE, ''); i++) {
    stem = stem.replace(ROLE, '');
  }
  return words(stem).join('-');
}

function mentions(text: string, name: string) {
  const v = variants(name);
  const forms = [
    ...new Set([v['{{pb:name}}'], v['{{pb:Name}}'], v['{{pb:nameCamel}}'], v['{{pb:name_snake}}']]),
  ];
  return forms.map(
    (f) => new RegExp(`(?<![A-Za-z0-9])${f.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')}(?![a-z0-9])`),
  );
}

/** A new operation inside an existing feature: the closest sibling first, else a template. */
export function operationPlan(
  db: BrainDB,
  projectId: string,
  root: string,
  args: {feature: unknown; name: unknown; like?: unknown; template?: unknown},
): ScaffoldPlan {
  const name = checkName(args.name);
  if (typeof args.feature !== 'string' || !args.feature.trim()) {
    throw new BrainError('feature must be the feature folder, for example src/features/orders');
  }
  const feature = inside(root, args.feature.replace(/\/+$/, ''));
  if (
    !feature ||
    !existsSync(join(root, feature)) ||
    !statSync(join(root, feature)).isDirectory()
  ) {
    throw new BrainError(`No feature folder ${args.feature} in the project`);
  }
  const set = patternsInForce(db, projectId, root);
  const all = projectFiles(root);
  const own = all.filter(
    (f) => f.startsWith(feature + '/') && SOURCE.test(f) && !/(^|\/)index\.[^/]+$/.test(f),
  );
  const featureKey = words(basename(feature)).join('-');
  const groups = new Map<string, string[]>();
  for (const f of own) {
    const key = operationKey(f);
    if (key && key !== featureKey && !WIRING.has(key)) {
      groups.set(key, [...(groups.get(key) || []), f]);
    }
  }
  // Same revision, same plan: most files first, ties by name (never by file times).
  const ranked = [...groups.entries()].sort(
    (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]),
  );
  const wanted = typeof args.like === 'string' && args.like ? words(args.like).join('-') : null;
  const sibling = wanted ? ranked.find(([k]) => k === wanted) : ranked[0];
  if (wanted && !sibling) {
    throw new BrainError(
      `No operation ${args.like} in ${feature}; found: ${ranked.map(([k]) => k).join(', ') || 'none'}`,
    );
  }
  const template = pickTemplate(
    db,
    projectId,
    'operation',
    set,
    detectLanguages(root),
    args.template,
  );
  const newName = variants(name);
  const plan: ScaffoldPlan = {
    mode: 'operation',
    template: template
      ? {key: template.keyId!, version: template.version, title: template.title}
      : null,
    sibling: null,
    root: feature,
    files: [],
    touchPoints: [],
    steps: [],
    rules: [],
    warnings: [],
  };
  if (sibling) {
    const [key, files] = sibling;
    plan.sibling = {
      name: key,
      why: wanted
        ? 'the operation you asked for'
        : `the operation with the most files (${files.length})${ranked.length > 1 ? '; pass like to copy another' : ''}`,
      files,
      alternatives: ranked
        .slice(0, 6)
        .map(([k]) => k)
        .filter((k) => k !== key),
    };
    plan.files = files.map((f) => ({
      path: rename(f, key, newName),
      content: (() => {
        const text = readFileSync(join(root, f), 'utf8');
        return text.length > MAX_FILE ? '' : rename(text, key, newName);
      })(),
      exists: false,
      basedOn: f,
    }));
    const patterns = mentions('', key);
    for (const f of all.filter((x) => SOURCE.test(x) && !files.includes(x))) {
      if (plan.touchPoints.length >= 30) {
        break;
      }
      let text: string;
      try {
        text = statSync(join(root, f)).size > 1048576 ? '' : readFileSync(join(root, f), 'utf8');
      } catch {
        continue;
      }
      text.split('\n').forEach((line, i) => {
        if (plan.touchPoints.length < 30 && patterns.some((re) => re.test(line))) {
          plan.touchPoints.push({file: f, line: i + 1, text: line.trim().slice(0, 200)});
        }
      });
    }
    if (plan.touchPoints.length >= 30) {
      plan.warnings.push(
        'Touch points stop at 30: search the project for the rest before finishing.',
      );
    }
    plan.steps.push(
      `Each draft is ${key} renamed to ${name}: keep its structure and conventions, but rewrite the business logic for ${name}; never keep ${key}'s logic.`,
      `At each touch point, add the equivalent line for ${name} next to the line for ${key}.`,
    );
    if (/\.(cs|java|kt|kts)$/.test(files[0] || '')) {
      plan.warnings.push(
        'Touch points come from name search here: registration by reflection or attributes may be missed.',
      );
    }
  } else if (template) {
    plan.files = (template.scaffold!.files || []).map((f) => ({
      path: posix.join(feature, fillName(f.path, name)),
      content: fillName(f.content, name),
      exists: false,
    }));
    plan.warnings.push(
      `${feature} has no operation yet, so the ${template.keyId} template is used.`,
    );
  } else {
    throw new BrainError(
      `${feature} has no operation to copy and no operation template fits; follow the code pattern rules.`,
    );
  }
  plan.steps.push(
    ...[...(template?.scaffold!.touch || []), ...(template?.scaffold!.next || [])].map((x) =>
      fillName(x, name),
    ),
  );
  plan.steps.push(
    `Add or extend tests for ${name}, including each business rule and edge case agreed in the clarify table.`,
  );
  return finish(db, projectId, root, set, plan);
}
