import {spawnSync} from 'node:child_process';
import {readFileSync, realpathSync, statSync} from 'node:fs';
import {join} from 'node:path';
import type {BrainDB} from '../core/database.ts';
import {type Hardening, hardeningState} from './config.ts';
import {acceptanceLocks, compareLock, fingerprintFiles} from './lock.ts';
import {resolvePatterns, type RuleSet} from './patterns.ts';
import {MAX_TEXT, projectFiles, runRules} from './rules.ts';
import {linkedWorktree} from '../projects/worktree.ts';

export type GateStep = {
  id: string;
  label: string;
  status: 'pass' | 'fail' | 'not_verified';
  note: string;
};
export type GateResult = {
  status: 'off' | 'pass' | 'blocked';
  reason: string | null;
  steps: GateStep[];
};

const TAIL_LINES = 40;

/** Masks common secret shapes before output reaches an agent, a log or project activity. */
export function redact(text: string) {
  return text
    .replace(
      /\b(sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|AKIA[0-9A-Z]{16}|xox[abprs]-[\w-]{10,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,})/g,
      '[redacted]',
    )
    .replace(/(bearer\s+)\S+/gi, '$1[redacted]')
    .replace(
      /\b((?:api[_-]?key|token|secret|password|passwd|authorization)["']?\s*[:=]\s*["']?)[^\s"',;]+/gi,
      '$1[redacted]',
    );
}

const tail = (text: string) => redact(text.trimEnd().split('\n').slice(-TAIL_LINES).join('\n'));

const SKIPPED = /\.(skip|only)\(|\bxit\(|\bxdescribe\(|@pytest\.mark\.skip|\[Fact\(Skip|\[Ignore/;
const TEST_FILE =
  /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.\w+$|_test\.\w+$|(^|\/)test_[^/]*\.py$|Tests?\.cs$/;

/** Skipped or focused tests in test files, as "path:line" (at most 5). */
export function skippedTests(root: string, limit = 5) {
  const found: string[] = [];
  for (const path of projectFiles(root).filter((f) => TEST_FILE.test(f))) {
    if (found.length >= limit) {
      continue;
    }
    if (statSync(join(root, path)).size > MAX_TEXT) {
      found.push(`${path} (too large to check)`);
      continue;
    }
    readFileSync(join(root, path), 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (found.length < limit && SKIPPED.test(line)) {
          found.push(`${path}:${i + 1}`);
        }
      });
  }
  return found;
}

/** Runs one shell command in the project folder. Output is kept only as a redacted tail. */
export function runCommand(command: string, root: string, timeoutMs: number, env = process.env) {
  if (timeoutMs <= 0) {
    return {ok: false, note: `"${command}" not run: the gate's time limit was reached`};
  }
  const r = spawnSync(command, {
    cwd: root,
    shell: true,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 16 * 1024 * 1024,
    env,
  });
  if (r.error && (r.error as NodeJS.ErrnoException).code === 'ETIMEDOUT') {
    return {ok: false, note: `"${command}" timed out after ${Math.round(timeoutMs / 1000)}s`};
  }
  if (r.status === 0) {
    return {ok: true, note: `"${command}" exited 0`};
  }
  return {
    ok: false,
    note: redact(
      `"${command}" failed (exit ${r.status ?? r.signal})\n${tail(`${r.stdout || ''}\n${r.stderr || ''}`)}`,
    ),
  };
}

function checks(
  db: BrainDB,
  projectId: string,
  config: Hardening,
  rules: RuleSet,
  root: string,
  steps: GateStep[],
) {
  const step = (id: string, label: string, ok: boolean, note: string) => {
    steps.push({id, label, status: ok ? 'pass' : 'fail', note});
    return ok;
  };
  const lock = acceptanceLocks(db, projectId, 1)[0];
  if (
    !step(
      'lock',
      'Acceptance tests are locked',
      !!lock,
      lock
        ? `${lock.fileCount} files locked ${lock.createdAt}`
        : 'acceptance tests are not locked yet; ask the user to run "personal-brain harden lock"',
    )
  ) {
    return;
  }
  let diff;
  try {
    diff = compareLock(lock, fingerprintFiles(root, lock.acceptanceDir));
  } catch (e) {
    step(
      'unchanged',
      'Locked acceptance tests unchanged',
      false,
      'cannot read the acceptance tests: ' + (e as Error).message,
    );
    return;
  }
  const list = (files: string[]) =>
    files.slice(0, 5).join(', ') + (files.length > 5 ? ` and ${files.length - 5} more` : '');
  const problems = [
    diff.changed.length && `changed since the user locked them: ${list(diff.changed)}`,
    diff.added.length && `added since the lock: ${list(diff.added)}`,
    diff.removed.length && `removed since the lock: ${list(diff.removed)}`,
  ].filter(Boolean);
  if (
    !step(
      'unchanged',
      'Locked acceptance tests unchanged',
      !problems.length,
      problems.length ? 'acceptance tests ' + problems.join('; ') : 'all locked files match',
    )
  ) {
    return;
  }
  const skipped = skippedTests(root);
  if (
    !step(
      'no-skips',
      'No skipped or focused tests',
      !skipped.length,
      skipped.length ? 'skipped or focused tests found: ' + skipped.join(', ') : 'none found',
    )
  ) {
    return;
  }
  const deadline = Date.now() + config.timeoutSeconds * 1000;
  const run = runRules(rules, root, undefined, (command) =>
    runCommand(command, root, deadline - Date.now()),
  );
  const blocking = run.violations.filter((v) => v.severity === 'block');
  const unverified = run.unavailable.filter((u) => u.severity === 'block');
  const shown = blocking
    .slice(0, 5)
    .map(
      (v) =>
        `[${v.rule}] ${v.tell}${v.file ? ` — ${v.file}${v.line ? ':' + v.line : ''}` : ''}: ${v.detail}`,
    );
  const warnings =
    run.violations.length - blocking.length + run.unavailable.length - unverified.length;
  let note = `${rules.rules.length} rules checked${warnings ? `, ${warnings} warnings` : ''}`;
  if (blocking.length) {
    note = `code pattern rules broken:\n${shown.join('\n')}${blocking.length > 5 ? `\n…and ${blocking.length - 5} more` : ''}`;
  } else if (unverified.length) {
    note = `rules not verified: ${unverified.map((u) => `[${u.rule}] ${u.reason}`).join('; ')}`;
  }
  if (
    !step(
      'patterns',
      `Code pattern rules (${rules.label})`,
      !blocking.length && !unverified.length,
      note,
    )
  ) {
    return;
  }
  for (const [i, command] of config.checkCommands.entries()) {
    const r = runCommand(command, root, deadline - Date.now());
    if (!step(`check-${i + 1}`, `Check: ${command}`, r.ok, r.note)) {
      return;
    }
  }
}

export type LastGate = {
  status: 'pass' | 'blocked';
  reason: string | null;
  at: string;
  checkout: string;
  /** Check commands this run saw exit 0. */
  passed: string[];
};
const lastKey = (projectId: string) => 'hardening-last:' + projectId;

/** The latest done gate verdict for the project, kept until a later run replaces it. */
export function lastGate(db: BrainDB, projectId: string): LastGate | null {
  const row = db.db.prepare('SELECT value FROM meta WHERE key=?').get(lastKey(projectId)) as
    {value: string} | undefined;
  try {
    return row ? (JSON.parse(row.value) as LastGate) : null;
  } catch {
    return null;
  }
}

/**
 * The done gate (stop hook and "harden check"). Fails closed on any error. Settings come from
 * the approved project folder; checks run in cwd's checkout when it is a git worktree of it.
 */
export function doneGate(db: BrainDB, projectId: string, root?: string, cwd?: string): GateResult {
  const result = runGate(db, projectId, root, cwd);
  if (result.status !== 'off') {
    const last: LastGate = {
      status: result.status,
      reason: result.reason,
      at: new Date().toISOString(),
      checkout: result.checkout || '',
      passed: result.steps
        .filter((x) => x.id.startsWith('check-') && x.status === 'pass')
        .map((x) => x.label.replace(/^Check: /, '')),
    };
    db.db
      .prepare('INSERT OR REPLACE INTO meta(key,value) VALUES(?,?)')
      .run(lastKey(projectId), JSON.stringify(last));
  }
  return result;
}

function runGate(
  db: BrainDB,
  projectId: string,
  root?: string,
  cwd?: string,
): GateResult & {checkout?: string} {
  const steps: GateStep[] = [];
  let state;
  try {
    state = hardeningState(db, projectId, root);
  } catch (e) {
    state = null;
    steps.push({
      id: 'config',
      label: 'Hardening settings are valid',
      status: 'fail',
      note: 'hardening misconfigured: ' + (e as Error).message,
    });
  }
  if (state?.status === 'off') {
    return {status: 'off', reason: null, steps};
  }
  if (state?.status === 'misconfigured') {
    steps.push({
      id: 'config',
      label: 'Hardening settings are valid',
      status: 'fail',
      note: state.reason,
    });
  }
  let checkout: string | undefined;
  if (state?.status === 'on') {
    checkout = linkedWorktree(state.root, cwd) || state.root;
    steps.push({
      id: 'config',
      label: 'Hardening settings are valid',
      status: 'pass',
      note:
        'approved settings match ' +
        state.root +
        (checkout !== state.root ? `; checking the worktree ${checkout}` : ''),
    });
    let rules: RuleSet | null = null;
    try {
      rules = resolvePatterns(db, state.patterns, checkout);
    } catch (e) {
      steps[steps.length - 1] = {
        id: 'config',
        label: 'Hardening settings are valid',
        status: 'fail',
        note: (e as Error).message,
      };
    }
    try {
      if (rules) {
        checks(db, projectId, state.config, rules, checkout, steps);
      }
    } catch (e) {
      steps.push({
        id: 'error',
        label: 'Done gate ran',
        status: 'fail',
        note: 'done gate error: ' + redact((e as Error).message),
      });
    }
  }
  const failed = steps.find((s) => s.status === 'fail');
  return {
    status: failed ? 'blocked' : 'pass',
    reason: failed ? 'NOT DONE: ' + failed.note : null,
    steps,
    checkout,
  };
}

/**
 * The user's final check: the done gate, fullCheckCommands and hold-out tests. Hold-out output
 * is never kept or shown: only pass or fail. Saved to project activity like brain_review.
 */
export function finalCheck(db: BrainDB, projectId: string, root?: string, cwd?: string) {
  const gate = doneGate(db, projectId, root, cwd);
  // Hardening off checks nothing, so it is never a pass.
  const steps: GateStep[] = [
    {
      id: 'done-gate',
      label: 'Done gate',
      status: ({blocked: 'fail', off: 'not_verified', pass: 'pass'} as const)[gate.status],
      note:
        gate.status === 'off'
          ? 'not verified: hardening is off for this project'
          : gate.reason || 'passed',
    },
  ];
  const state = hardeningState(db, projectId, root);
  const dir = state.status === 'on' ? linkedWorktree(state.root, cwd) || state.root : undefined;
  if (state.status === 'on' && dir) {
    const deadline = Date.now() + Math.max(state.config.timeoutSeconds, 3600) * 1000;
    for (const [i, command] of state.config.fullCheckCommands.entries()) {
      const r = runCommand(command, dir, deadline - Date.now());
      steps.push({
        id: `full-${i + 1}`,
        label: `Full check: ${command}`,
        status: r.ok ? 'pass' : 'fail',
        note: r.note,
      });
    }
    if (state.config.holdoutDir && state.config.holdoutCommand) {
      const r = runCommand(state.config.holdoutCommand, dir, deadline - Date.now(), {
        ...process.env,
        HOLDOUT_DIR: state.config.holdoutDir,
      });
      steps.push({
        id: 'holdout',
        label: 'Hold-out tests',
        status: r.ok ? 'pass' : 'fail',
        note: r.ok ? 'passed' : 'failed (output withheld: hold-out tests stay private)',
      });
    }
  }
  const status: 'fail' | 'not_verified' | 'pass' =
    (['fail', 'not_verified'] as const).find((x) => steps.some((s) => s.status === x)) || 'pass';
  db.trace({
    agent: 'web',
    channel: 'review',
    eventType: 'compliance.review',
    outcome: status,
    metadata: {
      projectId,
      decidedBy: 'user',
      complianceReport: JSON.stringify({
        task: 'Project hardening final check',
        status,
        results: steps.map((s) => ({
          requirementId: 'hardening/' + s.id,
          label: s.label,
          status: s.status,
          note: s.note.slice(0, 2000),
        })),
      }),
    },
  });
  return {status, steps};
}

const norm = (command: string) => command.trim().replace(/\s+/g, ' ');

/**
 * When the done gate itself ran command with exit 0 in checkout within maxAgeMs, the time it
 * did; else null. Lets a review tell observed results from ones an agent only reported.
 */
export function gateObserved(
  db: BrainDB,
  projectId: string,
  checkout: string,
  command: string,
  maxAgeMs = 2 * 60 * 60 * 1000,
): string | null {
  const last = lastGate(db, projectId);
  const same = (a: string, b: string) => {
    try {
      return realpathSync(a) === realpathSync(b);
    } catch {
      return false;
    }
  };
  return last &&
    last.passed?.some((c) => norm(c) === norm(command)) &&
    Date.now() - Date.parse(last.at) <= maxAgeMs &&
    same(last.checkout, checkout)
    ? last.at
    : null;
}
