import {BrainError, type PatternCheck, type PatternRule, type PatternSpec} from './models.ts';

const ID = /^[a-z][a-z0-9-]{0,59}$/;
const CHECK_KINDS = ['path', 'imports', 'semgrep', 'command', 'review'] as const;

const bad = (why: string) => new BrainError('Invalid pattern: ' + why);
const obj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

function strings(v: unknown, name: string, max = 50, optional = true): string[] | undefined {
  if (v === undefined && optional) {
    return undefined;
  }
  if (
    !Array.isArray(v) ||
    v.length > max ||
    !v.every((x) => typeof x === 'string' && x.trim() && x.length <= 2000)
  ) {
    throw bad(`${name} must be a list of up to ${max} non-empty strings`);
  }
  return v.map((x: string) => x.trim());
}

function onlyKeys(x: Record<string, unknown>, keys: string[], name: string) {
  const extra = Object.keys(x).find((k) => !keys.includes(k));
  if (extra) {
    throw bad(`unknown key "${extra}" in ${name}`);
  }
}

function settings(v: unknown, name: string) {
  if (v === undefined) {
    return undefined;
  }
  if (!obj(v)) {
    throw bad(`${name} must be an object`);
  }
  for (const [k, value] of Object.entries(v)) {
    const ok =
      typeof value === 'string' ||
      (obj(value) && Object.values(value).every((x) => typeof x === 'string'));
    if (!ID.test(k) || !ok) {
      throw bad(`${name}.${k} must be a path or an object of paths`);
    }
  }
  return v as PatternSpec['settings'];
}

function check(v: unknown, rule: string): PatternCheck {
  if (!obj(v) || Object.keys(v).length !== 1 || !CHECK_KINDS.includes(Object.keys(v)[0] as never)) {
    throw bad(`rule ${rule} needs exactly one check: ${CHECK_KINDS.join(', ')}`);
  }
  const [kind, body] = Object.entries(v)[0];
  if (!obj(body)) {
    throw bad(`rule ${rule}: ${kind} check must be an object`);
  }
  if (kind === 'path') {
    onlyKeys(body, ['allow', 'deny', 'name'], rule);
    if (!body.allow && !body.deny && !body.name) {
      throw bad(`rule ${rule}: path check needs allow, deny or name`);
    }
    if (body.name !== undefined) {
      try {
        new RegExp(String(body.name));
      } catch {
        throw bad(`rule ${rule}: name is not a valid regular expression`);
      }
    }
    return {
      path: {
        allow: strings(body.allow, 'allow'),
        deny: strings(body.deny, 'deny'),
        name: body.name === undefined ? undefined : String(body.name),
      },
    };
  }
  if (kind === 'imports') {
    onlyKeys(body, ['forbid', 'allow', 'sameSlice'], rule);
    if (body.sameSlice !== undefined && typeof body.sameSlice !== 'string') {
      throw bad(`rule ${rule}: sameSlice must be a glob`);
    }
    return {
      imports: {
        forbid: strings(body.forbid, 'forbid', 50, false)!,
        allow: strings(body.allow, 'allow'),
        sameSlice: body.sameSlice as string | undefined,
      },
    };
  }
  if (kind === 'semgrep') {
    onlyKeys(body, ['rule'], rule);
    if (typeof body.rule !== 'string' || !body.rule.trim() || body.rule.length > 20000) {
      throw bad(`rule ${rule}: semgrep.rule must be the rule YAML`);
    }
    return {semgrep: {rule: body.rule}};
  }
  if (kind === 'command') {
    onlyKeys(body, ['run', 'script', 'sha256'], rule);
    if (typeof body.run !== 'string' || !body.run.trim() || body.run.length > 500) {
      throw bad(`rule ${rule}: command.run must be a command`);
    }
    if ((body.script === undefined) !== (body.sha256 === undefined)) {
      throw bad(`rule ${rule}: a command script needs its pinned sha256, and the reverse`);
    }
    if (body.sha256 !== undefined && !/^[0-9a-f]{64}$/.test(String(body.sha256))) {
      throw bad(`rule ${rule}: sha256 must be 64 hex characters`);
    }
    return {
      command: {
        run: body.run.trim(),
        script: body.script as string | undefined,
        sha256: body.sha256 as string | undefined,
      },
    };
  }
  onlyKeys(body, ['questions'], rule);
  return {review: {questions: strings(body.questions, 'questions', 20, false)!}};
}

/** Validates a record's pattern rule pack; undefined stays undefined. */
export function validatePattern(raw: unknown): PatternSpec | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (!obj(raw)) {
    throw bad('must be an object');
  }
  onlyKeys(
    raw,
    ['group', 'settings', 'rules', 'requires', 'conflictsWith', 'structureLinks', 'referenceSlice'],
    'pattern',
  );
  if (raw.group !== 'architecture' && raw.group !== 'add-on') {
    throw bad('group must be "architecture" or "add-on"');
  }
  if (!Array.isArray(raw.rules) || !raw.rules.length || raw.rules.length > 100) {
    throw bad('rules must list 1 to 100 rules');
  }
  const ids = new Set<string>();
  const rules = raw.rules.map((r: unknown, i: number): PatternRule => {
    if (!obj(r)) {
      throw bad(`rule ${i + 1} must be an object`);
    }
    onlyKeys(r, ['id', 'tell', 'applies_to', 'severity', 'check'], `rule ${i + 1}`);
    if (typeof r.id !== 'string' || !ID.test(r.id) || ids.has(r.id)) {
      throw bad(`rule ${i + 1} needs a unique id (lowercase letters, digits and dashes)`);
    }
    ids.add(r.id);
    if (typeof r.tell !== 'string' || !r.tell.trim() || r.tell.length > 1000) {
      throw bad(`rule ${r.id} needs "tell", the instruction shown to the agent`);
    }
    if (r.severity !== 'block' && r.severity !== 'warn') {
      throw bad(`rule ${r.id}: severity must be "block" or "warn"`);
    }
    return {
      id: r.id,
      tell: r.tell.trim(),
      applies_to: strings(r.applies_to, 'applies_to'),
      severity: r.severity,
      check: check(r.check, r.id),
    };
  });
  const links = raw.structureLinks;
  if (links !== undefined && (!Array.isArray(links) || links.length > 20)) {
    throw bad('structureLinks must be a list');
  }
  return {
    group: raw.group,
    settings: settings(raw.settings, 'settings'),
    rules,
    requires: strings(raw.requires, 'requires', 20),
    conflictsWith: strings(raw.conflictsWith, 'conflictsWith', 20),
    structureLinks: (links as unknown[] | undefined)?.map((l, i) => {
      if (!obj(l)) {
        throw bad(`structure link ${i + 1} must be an object`);
      }
      onlyKeys(l, ['languages', 'style', 'settings'], `structure link ${i + 1}`);
      return {
        languages: strings(l.languages, 'languages', 20, false)!,
        style: typeof l.style === 'string' ? l.style : undefined,
        settings: settings(l.settings, 'structure link settings') || {},
      };
    }),
    referenceSlice: typeof raw.referenceSlice === 'string' ? raw.referenceSlice : undefined,
  };
}
