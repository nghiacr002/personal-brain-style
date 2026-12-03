import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, join, posix} from 'node:path';
import {globMatch} from './guard.ts';
import type {EffectiveRule, RuleSet} from './patterns.ts';

export type Violation = {
  rule: string;
  severity: 'block' | 'warn';
  tell: string;
  file?: string;
  line?: number;
  detail: string;
};
export type RuleRun = {
  violations: Violation[];
  /** Rules whose checker could not run: "Not verified"; a block rule then blocks the gate. */
  unavailable: Array<{rule: string; severity: 'block' | 'warn'; reason: string}>;
  questions: string[];
};

export const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  'vendor',
  '.next',
  'target',
  'bin',
  'obj',
  '.venv',
  'venv',
]);
const MAX_FILES = 100000;
/** Largest file the checks read; bigger ones are reported as not checked. */
export const MAX_TEXT = 8 * 1024 * 1024;

/** Project files plus whether the walk stopped at MAX_FILES. */
export function listFiles(root: string): {files: string[]; truncated: boolean} {
  const out: string[] = [];
  let truncated = false;
  const walk = (rel: string) => {
    for (const e of readdirSync(join(root, rel), {withFileTypes: true})) {
      if (out.length >= MAX_FILES) {
        truncated = true;
        return;
      }
      const path = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) {
        if (!IGNORED_DIRS.has(e.name)) {
          walk(path);
        }
      } else if (e.isFile()) {
        out.push(path);
      }
    }
  };
  walk('');
  return {files: out, truncated};
}

/** Project files (relative, "/"-separated), skipping dependency and build folders. */
export const projectFiles = (root: string) => listFiles(root).files;

const appliesTo = (rule: EffectiveRule, file: string) =>
  !rule.applies_to || rule.applies_to.some((g) => globMatch(g, file));

const SOURCE = /\.(m|c)?[jt]sx?$|\.(py|cs|java|kt|kts|scala|go|dart|swift|vue|svelte)$/;
const EXT = /\.(m|c)?[jt]sx?$|\.(py|dart)$/;

/** Import targets with their line numbers, by plain-text matching per language. */
export function importsOf(path: string, text: string): Array<{spec: string; line: number}> {
  const patterns: RegExp[] = [];
  if (/\.(m|c)?[jt]sx?$|\.(vue|svelte)$/.test(path)) {
    patterns.push(
      /(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]/g,
      /\bimport\s*['"]([^'"]+)['"]/g,
      /\b(?:require|import)\(\s*['"]([^'"]+)['"]\s*\)/g,
    );
  } else if (path.endsWith('.py')) {
    patterns.push(/^\s*from\s+([\w.]+)\s+import/gm, /^\s*import\s+([\w.]+)/gm);
  } else if (path.endsWith('.cs')) {
    patterns.push(/^\s*(?:global\s+)?using\s+(?:static\s+)?([\w.]+)\s*;/gm);
  } else if (/\.(java|kt|kts|scala)$/.test(path)) {
    patterns.push(/^\s*import\s+(?:static\s+)?([\w.]+)/gm);
  } else if (path.endsWith('.go')) {
    patterns.push(/^\s*(?:import\s+)?(?:[\w.]+\s+)?"([^"\s]+)"\s*$/gm);
  } else if (path.endsWith('.dart')) {
    patterns.push(/^\s*(?:import|export)\s+['"]([^'"]+)['"]/gm);
  } else if (path.endsWith('.swift')) {
    patterns.push(/^\s*import\s+([\w.]+)/gm);
  }
  const found: Array<{spec: string; line: number}> = [];
  for (const re of patterns) {
    for (const m of text.matchAll(re)) {
      found.push({spec: m[1], line: text.slice(0, m.index).split('\n').length});
    }
  }
  return found;
}

/** A repository-relative path for relative and aliased imports; dotted names become a/b/c. */
export function resolveImport(spec: string, from: string) {
  if (spec.startsWith('./') || spec.startsWith('../')) {
    return posix.normalize(posix.join(posix.dirname(from), spec)).replace(EXT, '');
  }
  if (/^[@~]\//.test(spec)) {
    return 'src/' + spec.slice(2).replace(EXT, '');
  }
  if (spec.startsWith('package:')) {
    return 'lib/' + spec.replace(/^package:[^/]+\//, '').replace(EXT, '');
  }
  if (from.endsWith('.py') && spec.startsWith('.')) {
    const up = spec.match(/^\.+/)![0].length;
    const dir = posix
      .dirname(from)
      .split('/')
      .slice(0, up > 1 ? -(up - 1) : undefined)
      .join('/');
    return posix.join(dir, spec.slice(up).replace(/\./g, '/'));
  }
  if (/^[\w]+(\.[\w]+)+$/.test(spec) && /\.(py|cs|java|kt|kts|scala|swift)$/.test(from)) {
    return spec.replace(/\./g, '/');
  }
  return spec;
}

function sliceOf(glob: string, file: string) {
  const depth = glob.split('/').length;
  const prefix = file.split('/').slice(0, depth).join('/');
  return globMatch(glob, prefix) ? prefix : null;
}

function fileViolations(rule: EffectiveRule, file: string, text: string): Violation[] {
  const v = (detail: string, line?: number): Violation => ({
    rule: rule.id,
    severity: rule.severity,
    tell: rule.tell,
    file,
    line,
    detail,
  });
  const c = rule.check;
  if ('path' in c) {
    const out: Violation[] = [];
    if (c.path.allow && !c.path.allow.some((g) => globMatch(g, file))) {
      out.push(v(`not in an allowed place (${c.path.allow.join(', ')})`));
    }
    if (c.path.deny?.some((g) => globMatch(g, file))) {
      out.push(v('in a place this rule does not allow'));
    }
    if (c.path.name && !new RegExp(c.path.name).test(basename(file))) {
      out.push(v(`name does not match ${c.path.name}`));
    }
    return out;
  }
  if ('imports' in c) {
    const slice = c.imports.sameSlice ? sliceOf(c.imports.sameSlice, file) : null;
    return importsOf(file, text).flatMap(({spec, line}) => {
      const target = resolveImport(spec, file);
      const forbidden =
        c.imports.forbid.some((g) => globMatch(g, target)) &&
        !c.imports.allow?.some((g) => globMatch(g, target)) &&
        !(slice && (target === slice || target.startsWith(slice + '/')));
      return forbidden ? [v(`imports "${spec}"`, line)] : [];
    });
  }
  return [];
}

let semgrepPresent: boolean | undefined;
const semgrepAvailable = () =>
  (semgrepPresent ??=
    spawnSync('semgrep', ['--version'], {encoding: 'utf8', timeout: 20000}).status === 0);

function semgrep(rule: EffectiveRule, yaml: string, root: string, files: string[]): Violation[] {
  const dir = mkdtempSync(join(tmpdir(), 'pb-semgrep-'));
  try {
    writeFileSync(join(dir, 'rule.yaml'), yaml);
    const r = spawnSync(
      'semgrep',
      ['scan', '--config', join(dir, 'rule.yaml'), '--json', '--quiet', '--metrics=off', ...files],
      {cwd: root, encoding: 'utf8', timeout: 120000, maxBuffer: 32 * 1024 * 1024},
    );
    const results = (JSON.parse(r.stdout || '{}').results || []) as Array<{
      path: string;
      start: {line: number};
      extra?: {message?: string};
    }>;
    if (r.status !== 0 && r.status !== 1 && !results.length) {
      throw new Error(`semgrep failed (exit ${r.status})`);
    }
    return results.map((x) => ({
      rule: rule.id,
      severity: rule.severity,
      tell: rule.tell,
      file: x.path,
      line: x.start.line,
      detail: (x.extra?.message || 'matched').slice(0, 200),
    }));
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}

/**
 * Runs the rule set. changed limits fast checks (path, imports, semgrep) to those files; without
 * it every check except review runs on the whole project (the done gate).
 */
export function runRules(
  set: RuleSet,
  root: string,
  changed?: string[],
  runCommand?: (command: string) => {ok: boolean; note: string},
): RuleRun {
  const result: RuleRun = {violations: [], unavailable: [], questions: []};
  const listed = changed ? {files: changed, truncated: false} : listFiles(root);
  const files = listed.files;
  // null: the file could not be read or is too large, so its rule is not verified.
  const texts = new Map<string, string | null>();
  const text = (f: string) => {
    if (!texts.has(f)) {
      try {
        texts.set(
          f,
          statSync(join(root, f)).size > MAX_TEXT ? null : readFileSync(join(root, f), 'utf8'),
        );
      } catch {
        texts.set(f, null);
      }
    }
    return texts.get(f)!;
  };
  for (const rule of set.rules) {
    const c = rule.check;
    if ('review' in c) {
      result.questions.push(...c.review.questions.map((q) => `[${rule.id}] ${q}`));
      continue;
    }
    if ('command' in c) {
      if (changed || !runCommand) {
        continue;
      }
      if (c.command.script) {
        let sha: string;
        try {
          sha = createHash('sha256')
            .update(readFileSync(join(root, c.command.script)))
            .digest('hex');
        } catch {
          sha = 'missing';
        }
        if (sha !== c.command.sha256) {
          result.violations.push({
            rule: rule.id,
            severity: rule.severity,
            tell: rule.tell,
            file: c.command.script,
            detail: 'check script changed since pinned',
          });
          continue;
        }
      }
      const r = runCommand(c.command.run);
      if (!r.ok) {
        result.violations.push({
          rule: rule.id,
          severity: rule.severity,
          tell: rule.tell,
          detail: r.note,
        });
      }
      continue;
    }
    if (listed.truncated) {
      result.unavailable.push({
        rule: rule.id,
        severity: rule.severity,
        reason: `the project has more than ${MAX_FILES} files; only the first ${MAX_FILES} were checked`,
      });
      continue;
    }
    // Path rules cover every file in scope; import and semgrep rules only source files.
    const scoped = files.filter((f) => appliesTo(rule, f) && ('path' in c || SOURCE.test(f)));
    if ('semgrep' in c) {
      if (!scoped.length) {
        continue;
      }
      if (!semgrepAvailable()) {
        result.unavailable.push({
          rule: rule.id,
          severity: rule.severity,
          reason: 'checker unavailable: semgrep is not installed',
        });
        continue;
      }
      try {
        result.violations.push(...semgrep(rule, c.semgrep.rule, root, scoped));
      } catch (e) {
        result.unavailable.push({
          rule: rule.id,
          severity: rule.severity,
          reason: (e as Error).message,
        });
      }
      continue;
    }
    const unread: string[] = [];
    for (const f of scoped) {
      const body = 'imports' in c ? text(f) : '';
      if (body === null) {
        unread.push(f);
        continue;
      }
      result.violations.push(...fileViolations(rule, f, body));
    }
    if (unread.length) {
      result.unavailable.push({
        rule: rule.id,
        severity: rule.severity,
        reason: `could not read ${unread.slice(0, 3).join(', ')}${unread.length > 3 ? ` and ${unread.length - 3} more` : ''} (unreadable or over 8 MB)`,
      });
    }
  }
  return result;
}

/** The rules whose scope covers a file: what an agent is told before editing it. */
export function rulesFor(set: RuleSet, file: string) {
  return set.rules.filter((r) => !('review' in r.check) && appliesTo(r, file));
}

export const isSemgrepRule = (r: EffectiveRule) => 'semgrep' in r.check;
export {semgrepAvailable};
