import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import type {BrainDB} from '../core/database.ts';
import {hardenedProjectFor, hardeningState, type HardeningState} from './config.ts';
import {doneGate, lastGate} from './gate.ts';
import {linkedWorktree} from '../projects/worktree.ts';
import {editedPaths, guardReason, insideRoot} from './guard.ts';
import {resolve} from 'node:path';
import {HARDENING_STYLE_KEY} from './catalog.ts';
import {resolvePatterns, type RuleSet} from './patterns.ts';
import {rulesFor, runRules, semgrepAvailable} from './rules.ts';

type Agent = 'claude' | 'codex' | 'opencode';

/** The project whose hardening applies: the linked one, or one whose link file went missing. */
export function hardenedScope(
  db: BrainDB,
  projectId: string | undefined,
  root: string | undefined,
  cwd: string,
) {
  const id = projectId || hardenedProjectFor(db, cwd);
  if (!id) {
    return null;
  }
  const state = hardeningState(db, id, root);
  return state.status === 'off' ? null : {projectId: id, state};
}

/** Pre-tool: deny reason or null. Any error denies (fail closed). */
export function hardeningDenial(
  db: BrainDB,
  projectId: string | undefined,
  root: string | undefined,
  cwd: string,
  tool: string,
  input: Record<string, unknown>,
): string | null {
  try {
    const scope = hardenedScope(db, projectId, root, cwd);
    if (!scope) {
      return null;
    }
    // A worktree's own copies of the protected files are protected too.
    const roots = [scope.state.root, linkedWorktree(scope.state.root, cwd)].filter(
      (r): r is string => !!r,
    );
    for (const r of roots) {
      const reason = guardReason(tool, input, {
        root: r,
        cwd,
        protectedPaths: scope.state.config.protectedPaths,
      });
      if (reason) {
        return reason;
      }
    }
    return null;
  } catch (e) {
    return `Project hardening could not check this action (${(e as Error).message.slice(0, 200)}), so it is blocked. Report BLOCKED with the reason.`;
  }
}

/**
 * Stop hook. block: the reason to keep the agent working. warn: shown to the user when the
 * agent stops with the gate still failing (the host let it stop so it cannot loop).
 */
export function hardeningStop(
  db: BrainDB,
  agent: Agent,
  projectId: string | undefined,
  root: string | undefined,
  cwd: string,
  input: Record<string, unknown>,
): {block?: string; warn?: string} {
  let id: string | null = null;
  try {
    const scope = hardenedScope(db, projectId, root, cwd);
    if (!scope) {
      return {};
    }
    id = scope.projectId;
    // The host already continued once because of this hook: let it stop, but keep the failure visible.
    if (input.stop_hook_active === true) {
      const last = lastGate(db, scope.projectId);
      return last?.status === 'blocked'
        ? {
            warn: `Project hardening: the agent stopped with the done gate still failing (${last.at}). ${last.reason} — the work is not accepted; run "personal-brain harden verify".`,
          }
        : {};
    }
    const result = doneGate(db, scope.projectId, root, cwd);
    db.trace({
      agent,
      channel: 'hook',
      eventType: 'hardening.done_gate',
      outcome: result.status === 'blocked' ? 'blocked' : 'success',
      metadata: {
        projectId: scope.projectId,
        note: result.steps.map((s) => `${s.id}:${s.status}`).join(','),
      },
    });
    return result.reason
      ? {
          block: `${result.reason}\n\nProject hardening: fix this, then finish again. Never edit acceptance tests, the lock or hook settings; if the gate blocks valid work, report BLOCKED with the reason.`,
        }
      : {};
  } catch (e) {
    const reason = `NOT DONE: project hardening could not run the done gate${id ? ` for ${id}` : ''} (${(e as Error).message.slice(0, 200)}). Report BLOCKED with the reason.`;
    return input.stop_hook_active === true ? {warn: reason} : {block: reason};
  }
}

const ENFORCEMENT: Record<Agent, string> = {
  claude: 'Claude Code: protected files are guarded and the done gate runs when you finish.',
  codex: 'Codex: protected files are guarded and the done gate runs when you finish.',
  opencode:
    'opencode: protected files are guarded; the done gate is NOT enforced here, so run "personal-brain harden check" yourself and report its result before saying done.',
};

/** The effective rule set when hardening is on, else null (misconfigured: the gate reports it). */
function ruleSet(db: BrainDB, state: HardeningState): RuleSet | null {
  if (state.status !== 'on') {
    return null;
  }
  try {
    return resolvePatterns(db, state.patterns, state.root);
  } catch {
    return null;
  }
}

/** Repository-relative paths of the files an edit touches, inside the project only. */
function editedFiles(root: string, cwd: string, tool: string, input: Record<string, unknown>) {
  return editedPaths(tool, input)
    .map((p) => insideRoot(root, resolve(cwd, p)))
    .filter((p): p is string => !!p);
}

/** Pre-tool: the code pattern rules covering the files about to be edited, or null. */
export function hardeningTell(
  db: BrainDB,
  projectId: string | undefined,
  root: string | undefined,
  cwd: string,
  tool: string,
  input: Record<string, unknown>,
): string | null {
  try {
    const scope = hardenedScope(db, projectId, root, cwd);
    const set = scope && ruleSet(db, scope.state);
    if (!scope || !set) {
      return null;
    }
    const dir = linkedWorktree(scope.state.root, cwd) || scope.state.root;
    const lines = editedFiles(dir, cwd, tool, input).flatMap((file) => {
      const rules = rulesFor(set, file);
      return rules.length
        ? [
            `${file}:`,
            ...rules.map(
              (r) =>
                `- [${r.id}] ${r.tell}${'semgrep' in r.check && !semgrepAvailable() ? ' (rule exists but is not enforced: semgrep is not installed)' : ''}`,
            ),
          ]
        : [];
    });
    return lines.length
      ? `PROJECT CODE PATTERN (${set.label}) for this edit:\n${lines.join('\n')}`
      : null;
  } catch {
    return null;
  }
}

/** Post-tool: rule violations in the files just edited. block: the host returns it as an error. */
export function hardeningAfterEdit(
  db: BrainDB,
  projectId: string | undefined,
  root: string | undefined,
  cwd: string,
  tool: string,
  input: Record<string, unknown>,
): {text: string; block: boolean} | null {
  try {
    const scope = hardenedScope(db, projectId, root, cwd);
    const set = scope && ruleSet(db, scope.state);
    if (!scope || !set) {
      return null;
    }
    const dir = linkedWorktree(scope.state.root, cwd) || scope.state.root;
    const files = editedFiles(dir, cwd, tool, input);
    if (!files.length) {
      return null;
    }
    const run = runRules(set, dir, files);
    if (!run.violations.length) {
      return null;
    }
    const text = run.violations
      .slice(0, 10)
      .map(
        (v) =>
          `- [${v.rule}] ${v.severity === 'block' ? 'BLOCKS DONE' : 'warning'}: ${v.tell} — ${v.file}${v.line ? ':' + v.line : ''}: ${v.detail}`,
      )
      .join('\n');
    return {
      text: `Project code pattern rules broken by this edit (${set.label}). Fix them now; the done gate checks them again:\n${text}`,
      block: run.violations.some((v) => v.severity === 'block'),
    };
  } catch {
    return null;
  }
}

/** Session-start note for hardened projects. */
export function hardeningNote(
  db: BrainDB,
  state: HardeningState,
  agent: Agent,
  projectId?: string,
) {
  if (state.status === 'off') {
    return '';
  }
  const {config} = state;
  const lines = [
    'PROJECT HARDENING: ' +
      (state.status === 'on'
        ? 'on'
        : `MISCONFIGURED — ${state.reason}. The done gate blocks until the user fixes it`),
    `Protected (do not create, edit, rename or delete): ${config.protectedPaths.join(', ')}.`,
    `Done means the done gate passed: acceptance lock unchanged, no skipped or focused tests` +
      (config.checkCommands.length
        ? `, then ${config.checkCommands.map((c) => `"${c}"`).join(', ')} exit 0`
        : '') +
      '. "personal-brain harden check" runs it on demand.',
    "Never run the lock, approve or verify commands; they are the user's.",
    ENFORCEMENT[agent],
  ];
  const last = projectId ? lastGate(db, projectId) : null;
  if (last?.status === 'blocked') {
    lines.push(`Last done gate (${last.at}) FAILED: ${last.reason}`);
  }
  const style = db.db
    .prepare(
      "SELECT id FROM records WHERE json_extract(snapshot,'$.keyId')=? AND json_extract(snapshot,'$.projectId') IS NULL AND status='active'",
    )
    .get(HARDENING_STYLE_KEY) as {id: string} | undefined;
  if (style) {
    lines.push(`Rules: load the Project hardening style with brain_get id ${style.id}.`);
  }
  const set = ruleSet(db, state);
  if (set) {
    const blocking = set.rules.filter((r) => r.severity === 'block').length;
    lines.push(
      `Code pattern: ${set.label}${set.isDefault ? ' (default)' : ''} — ${set.rules.length} rules, ${blocking} block "done". Matching rules are shown before each edit and checked after it.`,
    );
    for (const p of set.packs.filter((x) => x.style)) {
      lines.push(`Paths follow the "${p.style}" style for ${p.key}.`);
    }
    if (set.referenceSlice) {
      lines.push(`Reference feature to copy: ${set.referenceSlice}`);
    }
    if (set.disabled.length) {
      lines.push(
        `Disabled by the user: ${set.disabled.map((d) => `${d.id} (${d.reason})`).join('; ')}.`,
      );
    }
    const questions = set.rules.flatMap((r) =>
      'review' in r.check ? r.check.review.questions.map((q) => `[${r.id}] ${q}`) : [],
    );
    if (questions.length) {
      lines.push(`Answer in your review hand-off:\n${questions.map((q) => '- ' + q).join('\n')}`);
    }
  }
  return lines.join('\n');
}

/**
 * Personal Brain's database cannot open. For the pre-tool and stop hooks of a folder whose
 * .personal-brain.json enables hardening, block instead of failing open. Returns true if handled.
 */
export function unreachableHook(phase: string | undefined, error: unknown) {
  if (phase !== 'gate' && phase !== 'done') {
    return false;
  }
  let input: Record<string, unknown> = {};
  try {
    input = JSON.parse(readFileSync(0, 'utf8') || '{}');
  } catch {
    // No usable input: decide from the process folder.
  }
  if (phase === 'done' && input.stop_hook_active === true) {
    return true;
  }
  let folder = typeof input.cwd === 'string' ? input.cwd : process.cwd();
  for (;;) {
    let raw: string;
    try {
      raw = readFileSync(join(folder, '.personal-brain.json'), 'utf8');
    } catch {
      const parent = dirname(folder);
      if (parent === folder) {
        return true;
      }
      folder = parent;
      continue;
    }
    let hardened = true;
    try {
      hardened = JSON.parse(raw)?.hardening?.enabled === true;
    } catch {
      // Unreadable settings: assume hardening, so this fails closed.
    }
    if (!hardened) {
      return true;
    }
    const reason = `Personal Brain is unreachable (${String((error as Error)?.message || error).slice(0, 200)}), so project hardening blocks this. Ask the user to fix Personal Brain; report BLOCKED.`;
    const decision =
      phase === 'gate'
        ? {
            hookSpecificOutput: {
              hookEventName: 'PreToolUse',
              permissionDecision: 'deny',
              permissionDecisionReason: reason,
            },
          }
        : {decision: 'block', reason};
    process.stdout.write(JSON.stringify(decision) + '\n');
    return true;
  }
}
