import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {mkdtempSync, rmSync, utimesSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {BrainDB} from '../src/core/database.ts';
import {doneGate, finalCheck, gateObserved, lastGate} from '../src/hardening/gate.ts';
import {hardenCommand} from '../src/hardening/cli.ts';
import {hardeningDenial} from '../src/hardening/hook.ts';
import {resolvePatterns} from '../src/hardening/patterns.ts';
import {runRules} from '../src/hardening/rules.ts';
import {reviewArtifacts} from '../src/instructions/artifact-review.ts';
import {operationPlan} from '../src/scaffold/plan.ts';
import {installScaffoldCatalog} from '../src/scaffold/catalog.ts';
import {linkFolder} from './fixtures/link.ts';
import {hardened, lock, put} from './fixtures/hardened.ts';

const broken = "node -e \"process.exit(require('fs').existsSync('BROKEN') ? 1 : 0)\"";
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], {
    cwd,
    stdio: 'ignore',
  });

test('a worktree is checked in its own folder, and its protected files are guarded', async () => {
  await hardened({checkCommands: [broken]}, (s) => {
    lock(s);
    git(s.repo, 'init', '-q');
    git(s.repo, 'add', '-A');
    git(s.repo, 'commit', '-qm', 'base');
    const wt = join(s.dir, 'wt');
    git(s.repo, 'worktree', 'add', '-q', wt, '-b', 'task');
    writeFileSync(join(wt, 'BROKEN'), 'x');
    assert.equal(doneGate(s.db, s.projectId, s.repo).status, 'pass', 'main checkout is clean');
    const inWorktree = doneGate(s.db, s.projectId, s.repo, wt);
    assert.equal(inWorktree.status, 'blocked', 'the worker’s own changes fail');
    assert.match(inWorktree.steps[0].note, /checking the worktree .*wt/);
    assert.match(lastGate(s.db, s.projectId)!.checkout, /wt$/);
    assert.ok(
      hardeningDenial(s.db, s.projectId, s.repo, wt, 'Edit', {
        file_path: join(wt, 'tests/acceptance/order.test.js'),
      }),
      'the worktree’s acceptance tests are protected',
    );
  });
});

test('hardening off is never a passing final check', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-off-'));
  const db = new BrainDB(join(dir, 'brain.sqlite'));
  try {
    const project = linkFolder(db, dir);
    const result = finalCheck(db, project.id, dir);
    assert.equal(result.status, 'not_verified');
    assert.equal(result.steps[0].status, 'not_verified');
    const row = db.db
      .prepare("SELECT outcome FROM trace_events WHERE event_type='compliance.review'")
      .get() as {outcome: string};
    assert.equal(row.outcome, 'not_verified');
  } finally {
    db.close();
    rmSync(dir, {recursive: true, force: true});
  }
});

test('an agent let stop with a failing gate leaves a visible warning', async () => {
  await hardened({}, (s) => {
    const run = (input: object) =>
      spawnSync(
        process.execPath,
        [resolve('scripts/run.mjs'), resolve('src/cli.ts'), 'hook', 'claude', 'done'],
        {
          env: {...process.env, PB_HOME: join(s.dir, 'home'), PB_PROJECT_ID: ''},
          input: JSON.stringify({cwd: s.repo, session_id: 's', ...input}),
          encoding: 'utf8',
        },
      ).stdout;
    assert.equal(JSON.parse(run({})).decision, 'block', 'no lock yet');
    const again = JSON.parse(run({stop_hook_active: true}));
    assert.equal(again.decision, undefined, 'the host may stop');
    assert.match(again.systemMessage, /done gate still failing[\s\S]*NOT DONE/);
    lock(s);
    assert.equal(run({}).trim(), '', 'passes once locked');
    assert.equal(run({stop_hook_active: true}).trim(), '', 'no warning after a pass');
  });
});

test('files the rules cannot read block a clean verdict instead of passing silently', async () => {
  await hardened({}, (s) => {
    put(s, 'src/features/orders/huge.ts', '// x\n'.repeat(1_800_000));
    const set = resolvePatterns(s.db, null, s.repo);
    const run = runRules(set, s.repo);
    const imports = set.rules.filter(
      (r) => 'imports' in r.check && r.applies_to?.some((g) => g.includes('features')),
    );
    assert.ok(imports.length, 'the default pattern has import rules for features');
    assert.ok(
      run.unavailable.some((u) => /huge\.ts .*over 8 MB/.test(u.reason)),
      JSON.stringify(run.unavailable),
    );
  });
});

test('a command proof counts as observed only when the done gate ran it', async () => {
  await hardened({}, (s) => {
    lock(s);
    const style = s.db.create({
      kind: 'preference',
      domain: 'coding',
      title: 'Tested',
      summary: 'S',
      content: 'C',
      tags: [],
      priority: 90,
      status: 'active',
      checks: [],
      backend: null,
      requirements: [{id: 'req-tests', label: 'Tests pass', type: 'manual', verify: 'command'}],
    });
    const project = s.db.project(s.projectId);
    s.db.saveProject(
      {...project, assignments: [{recordId: style.id, override: null}]},
      s.projectId,
      project.version,
    );
    s.db.db
      .prepare('INSERT OR REPLACE INTO meta(key,value) VALUES(?,?)')
      .run('repository:' + s.projectId, s.repo);
    const review = () =>
      reviewArtifacts(s.db, s.projectId, {
        task: 'Ship it',
        recordIds: [style.id],
        evidence: [
          {
            recordId: style.id,
            recordVersion: style.version,
            requirementId: 'req-tests',
            status: 'pass',
            note: 'ran',
            proof: {kind: 'command', command: 'node -e "process.exit(0)"', exitCode: 0},
          },
        ],
      });
    const reported = review();
    const row = reported.results.find((r) => r.id === 'req-tests')!;
    assert.equal(row.status, 'not_verified', 'agent-reported exit code in a hardened project');
    assert.match(row.proofNote!, /harden check/);
    assert.equal(doneGate(s.db, s.projectId, s.repo).status, 'pass');
    const seen = review();
    const observed = seen.results.find((r) => r.id === 'req-tests')!;
    assert.equal(observed.status, 'pass');
    assert.equal(observed.verification, 'gate-observed');
    assert.equal(seen.observed, true);
  });
});

test('operation scaffolding picks the same sibling whatever the file times, and says why', async () => {
  await hardened({}, (s) => {
    installScaffoldCatalog(s.db);
    put(s, 'tsconfig.json', '{}');
    put(s, 'src/features/orders/index.ts', '');
    put(s, 'src/features/orders/create-order.ts', 'export const createOrder = 1;\n');
    put(s, 'src/features/orders/cancel-order.ts', 'export const cancelOrder = 1;\n');
    const plan = () =>
      operationPlan(s.db, s.projectId, s.repo, {feature: 'src/features/orders', name: 'ship'});
    const touch = (f: string, t: number) =>
      utimesSync(join(s.repo, 'src/features/orders', f), t, t);
    touch('create-order.ts', 1000);
    touch('cancel-order.ts', 2000);
    const first = plan().sibling!;
    touch('create-order.ts', 3000);
    assert.equal(plan().sibling!.name, first.name);
    assert.equal(first.name, 'cancel-order', 'ties go by name');
    assert.match(first.why, /most files/);
  });
});

test('harden check exits 3 when hardening is off, so a pipeline cannot read it as a pass', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-off-check-'));
  const db = new BrainDB(join(dir, 'brain.sqlite'));
  try {
    linkFolder(db, dir);
    assert.equal(await hardenCommand(db, 'check', dir, false), 3);
  } finally {
    db.close();
    rmSync(dir, {recursive: true, force: true});
  }
});

test('gate evidence holds only for the same checkout and unchanged content', async () => {
  await hardened({}, async (s) => {
    lock(s);
    git(s.repo, 'init', '-q');
    git(s.repo, 'add', '-A');
    git(s.repo, 'commit', '-qm', 'base');
    const wt = join(s.dir, 'wt');
    git(s.repo, 'worktree', 'add', '-q', wt, '-b', 'task');
    const seen = (dir: string) => gateObserved(s.db, s.projectId, dir, 'node -e "process.exit(0)"');

    assert.equal(doneGate(s.db, s.projectId, s.repo, wt).status, 'pass');
    assert.equal(doneGate(s.db, s.projectId, s.repo).status, 'pass');
    assert.ok(seen(wt), 'a later run in the main checkout keeps the worktree evidence');
    assert.ok(seen(s.repo));

    writeFileSync(join(wt, 'new.txt'), 'x');
    assert.equal(seen(wt), null, 'an untracked file voids the worktree evidence');
    assert.ok(seen(s.repo), 'and leaves the main checkout alone');
    rmSync(join(wt, 'new.txt'));
    assert.ok(seen(wt), 'the same content again matches');

    writeFileSync(join(s.repo, 'tests/acceptance/order.test.js'), 'changed');
    assert.equal(seen(s.repo), null, 'an edit to a tracked file voids it');
  });
});
