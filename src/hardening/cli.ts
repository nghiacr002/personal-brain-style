import {existsSync, readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {createInterface} from 'node:readline/promises';
import type {BrainDB} from '../core/database.ts';
import {resolveProjectScope} from '../projects/project-scope.ts';
import {
  approval,
  approve,
  CONFIG_FILE,
  hardeningState,
  readSections,
  writeDefaultHardening,
} from './config.ts';
import {doneGate, finalCheck} from './gate.ts';
import {acceptanceLocks, lockAcceptance} from './lock.ts';
import {patternCatalog} from './patterns.ts';
import {validatePattern} from '../core/pattern-spec.ts';
import {PATTERN_DOMAIN, type PatternSpec} from '../core/models.ts';

const USER_ONLY = ['init', 'approve', 'lock', 'verify'];
export const HARDEN_USAGE =
  'Usage: personal-brain harden status|check|init|approve|lock|verify   (run in the project folder; init, approve, lock and verify are for the user, in an interactive terminal; check exits 0 pass, 1 blocked, 3 hardening off)';

/** Check commands suggested from package.json scripts, in the done gate's order. */
function suggestedChecks(root: string) {
  try {
    const scripts = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts || {};
    return ['format:check', 'lint', 'typecheck', 'test']
      .filter((name) => typeof scripts[name] === 'string')
      .map((name) => (name === 'test' ? 'npm test' : `npm run ${name}`));
  } catch {
    return [];
  }
}

/** Returns the exit code. interactive is injectable for tests. */
export async function hardenCommand(
  db: BrainDB,
  action: string,
  cwd = process.cwd(),
  interactive = !!(process.stdin.isTTY && process.stdout.isTTY),
): Promise<number> {
  const say = (line: string) => process.stdout.write(line + '\n');
  if (!['status', 'check', ...USER_ONLY].includes(action)) {
    console.error(HARDEN_USAGE);
    return 2;
  }
  if (USER_ONLY.includes(action) && !interactive) {
    console.error(
      `"personal-brain harden ${action}" is for the user only. Run it yourself in an interactive terminal; agents and scripts cannot run it.`,
    );
    return 1;
  }
  const scope = resolveProjectScope(undefined, cwd);
  if (!scope.projectId) {
    console.error(
      'This folder is not registered with a Personal Brain project. Link it first (Projects → Link repository).',
    );
    return 1;
  }
  const project = db.project(scope.projectId);
  const root = scope.file ? dirname(scope.file) : approval(db, project.id)?.root;
  if (!root) {
    console.error(`Run this in the project folder (the one holding ${CONFIG_FILE}).`);
    return 1;
  }
  const confirm = async (question: string) => {
    const rl = createInterface({input: process.stdin, output: process.stdout});
    try {
      return (
        (
          await rl.question(`${question}\nType the project name (${project.name}) to confirm: `)
        ).trim() === project.name
      );
    } finally {
      rl.close();
    }
  };
  if (action === 'status') {
    const state = hardeningState(db, project.id, root);
    const lock = acceptanceLocks(db, project.id, 1)[0];
    say(`Project: ${project.name} (${project.id})`);
    say(
      `Hardening: ${state.status}${state.status === 'misconfigured' ? ' — ' + state.reason : ''}`,
    );
    if (state.status !== 'off') {
      say(`Protected: ${state.config.protectedPaths.join(', ')}`);
      say(`Done gate checks: ${state.config.checkCommands.join(' → ') || '(none)'}`);
    }
    say(
      lock
        ? `Acceptance lock: ${lock.fileCount} files, ${lock.createdAt}`
        : 'Acceptance lock: none',
    );
    return 0;
  }
  if (action === 'check') {
    const result = doneGate(db, project.id, root, process.cwd());
    for (const s of result.steps) {
      say(
        `${s.status === 'pass' ? 'PASS' : 'FAIL'}  ${s.label}${s.status === 'fail' ? '\n' + s.note : ''}`,
      );
    }
    // Off checks nothing, so a pipeline must not read it as a pass: 0 pass, 1 blocked, 3 off.
    const summary = {
      off: 'Hardening is off for this project: nothing was checked (exit 3).',
      pass: 'Done gate passed.',
    };
    say(result.status === 'blocked' ? result.reason! : summary[result.status]);
    return {pass: 0, blocked: 1, off: 3}[result.status];
  }
  if (action === 'init') {
    if (readSections(root)?.hardening) {
      console.error(
        `Hardening settings already exist in ${CONFIG_FILE}. Edit them, then run "personal-brain harden approve".`,
      );
      return 1;
    }
    const added = writeDefaultHardening(root, suggestedChecks(root));
    say(`Added to ${join(root, CONFIG_FILE)}:\n${JSON.stringify(added, null, 2)}`);
    if (
      !(await confirm(
        'Approve these settings now? (You can edit the file and run "harden approve" later.)',
      ))
    ) {
      say('Not approved. The done gate blocks until you approve.');
      return 1;
    }
    approve(db, project.id, root);
    say('Approved. Next: write the acceptance tests, then run "personal-brain harden lock".');
    return 0;
  }
  if (action === 'approve') {
    const sections = readSections(root);
    say(`Settings in ${join(root, CONFIG_FILE)}:\n${JSON.stringify(sections, null, 2)}`);
    if (!(await confirm('Approve these settings as the ones Personal Brain enforces?'))) {
      say('Not approved.');
      return 1;
    }
    approve(db, project.id, root);
    say('Approved.');
    return 0;
  }
  const state = hardeningState(db, project.id, root);
  if (action === 'lock') {
    if (state.status !== 'on') {
      console.error(
        state.status === 'off'
          ? 'Hardening is off: run "personal-brain harden init" first.'
          : `Fix the settings first: ${state.reason}`,
      );
      return 1;
    }
    const dir = join(root, state.config.acceptanceDir);
    if (!existsSync(dir)) {
      console.error(`No acceptance tests: ${dir} does not exist.`);
      return 1;
    }
    if (
      !(await confirm(
        `Lock every file under ${state.config.acceptanceDir} as the reviewed acceptance tests?`,
      ))
    ) {
      say('Not locked.');
      return 1;
    }
    const lock = lockAcceptance(db, project.id, root, state.config.acceptanceDir);
    say(
      `Locked ${lock.fileCount} acceptance files (${lock.createdAt}). Earlier locks are kept as history.`,
    );
    return 0;
  }
  // verify: the user's final check.
  const result = finalCheck(db, project.id, root, process.cwd());
  const word = {pass: 'passed', fail: 'FAILED', not_verified: 'NOT VERIFIED'};
  for (const s of result.steps) {
    say(`== ${s.label}: ${word[s.status]}${s.status !== 'pass' ? '\n' + s.note : ''}`);
  }
  const failed = result.steps.filter((s) => s.status === 'fail');
  const summary = {
    pass: 'All checks passed.',
    not_verified: 'Nothing was verified: hardening is off for this project.',
    fail: failed.map((s) => `FAILED: ${s.label.toLowerCase()}`).join('\n'),
  };
  say(summary[result.status]);
  say('Saved to project activity.');
  return result.status === 'pass' ? 0 : 1;
}

export const PATTERN_USAGE =
  'Usage: personal-brain pattern list | show <pattern> | save <pack.json>   (save is for the user, in an interactive terminal; the JSON holds key, title, summary, useWhen and pattern)';

/** Lists, shows and saves code pattern rule packs. Saving an existing pack makes a new version. */
export async function patternCommand(
  db: BrainDB,
  action: string,
  arg: string | undefined,
  interactive = !!(process.stdin.isTTY && process.stdout.isTTY),
): Promise<number> {
  const say = (line: string) => process.stdout.write(line + '\n');
  if (action === 'list') {
    for (const r of patternCatalog(db)) {
      say(`${r.keyId}@${r.version}  ${r.pattern!.group.padEnd(12)} ${r.title} — ${r.summary}`);
    }
    return 0;
  }
  if (action === 'show' && arg) {
    const r = patternCatalog(db).find((x) => x.keyId === arg);
    if (!r) {
      console.error(`No code pattern named ${arg}.`);
      return 1;
    }
    say(
      JSON.stringify(
        {
          key: r.keyId,
          version: r.version,
          title: r.title,
          summary: r.summary,
          useWhen: r.useWhen,
          pattern: r.pattern,
        },
        null,
        2,
      ),
    );
    return 0;
  }
  if (action !== 'save' || !arg) {
    console.error(PATTERN_USAGE);
    return 2;
  }
  if (!interactive) {
    console.error(
      '"personal-brain pattern save" is for the user only. Run it yourself in an interactive terminal.',
    );
    return 1;
  }
  const pack = JSON.parse(readFileSync(arg, 'utf8')) as Record<string, unknown>;
  if (typeof pack.key !== 'string' || !/^[a-z][a-z0-9-]{0,59}$/.test(pack.key)) {
    console.error('The pack needs "key": lowercase letters, digits and dashes.');
    return 1;
  }
  const fields = {
    title: String(pack.title || `Code pattern — ${pack.key}`),
    summary: String(pack.summary || ''),
    useWhen: String(pack.useWhen || ''),
    pattern: validatePattern(pack.pattern),
  };
  if (!fields.summary || !fields.useWhen || !fields.pattern) {
    console.error('The pack needs "summary", "useWhen" and "pattern".');
    return 1;
  }
  const current = db
    .list({limit: 300})
    .find((r) => r.keyId === pack.key && !r.projectId && r.domain === PATTERN_DOMAIN);
  const rl = createInterface({input: process.stdin, output: process.stdout});
  const answer = await rl.question(
    `${current ? `Update ${pack.key} (now v${current.version}) to a new version` : `Create ${pack.key}`}? Type yes: `,
  );
  rl.close();
  if (answer.trim() !== 'yes') {
    say('Not saved.');
    return 1;
  }
  const saved = current
    ? db.update(
        current.id,
        {...fields, content: packContent(fields.title, fields.summary, fields.pattern)},
        current.version,
      )
    : db.create({
        kind: 'preference',
        domain: PATTERN_DOMAIN,
        keyId: pack.key,
        priority: 90,
        status: 'active',
        checks: [],
        backend: null,
        tags: ['code-pattern', pack.key, fields.pattern.group],
        ...fields,
        content: packContent(fields.title, fields.summary, fields.pattern),
      });
  say(
    `Saved ${pack.key}@${saved.version}. Projects keep their pinned version until you change the pin.`,
  );
  return 0;
}

const packContent = (title: string, summary: string, p: PatternSpec) =>
  `CODE PATTERN: ${title.toUpperCase()}\n${summary}\n\nRULES\n${p.rules.map((r) => `- ${r.tell}`).join('\n')}`;
