import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {BrainDB} from '../src/core/database.ts';
import {approve, hardeningState, parseHardening} from '../src/hardening/config.ts';
import {doneGate, finalCheck, redact} from '../src/hardening/gate.ts';
import {guardReason} from '../src/hardening/guard.ts';
import {acceptanceLocks} from '../src/hardening/lock.ts';
import {hardenCommand} from '../src/hardening/cli.ts';
import {manageHookConfig, opencodePlugin} from '../src/agents/hook-install.ts';
import {callTool, tools} from '../src/agents/mcp.ts';
import {linkRepository} from '../src/projects/project-scope.ts';
import {linkFolder} from './fixtures/link.ts';
import {hardened, lock, ok} from './fixtures/hardened.ts';

// Built from parts so this file never trips a done gate's own skipped-test scan.
const SKIP = ['it.sk', 'ip('].join('');
test('PH-02 settings are validated and fail closed', async () => {
  const root = '/work/app';
  const c = parseHardening({enabled: true}, root);
  assert.equal(c.acceptanceDir, 'tests/acceptance');
  assert.ok(c.protectedPaths.includes('.personal-brain.json'), 'always protected');
  assert.ok(c.protectedPaths.includes('tests/acceptance/**'));
  assert.throws(
    () => parseHardening({enabled: true, extra: 1}, root),
    /hardening misconfigured: unknown key "hardening.extra"/,
  );
  assert.throws(() => parseHardening({enabled: 'yes'}, root), /hardening misconfigured/);
  assert.throws(
    () => parseHardening({enabled: true, acceptanceDir: '../x'}, root),
    /inside the project/,
  );
  assert.throws(
    () =>
      parseHardening(
        {enabled: true, holdoutDir: '/work/app/holdout', holdoutCommand: 'npm test'},
        root,
      ),
    /outside the project/,
  );
  assert.ok(
    parseHardening({enabled: true, holdoutDir: '/work/holdout', holdoutCommand: 'npm test'}, root)
      .holdoutDir,
  );
  // Unknown top-level key: the done gate reports it instead of passing.
  await hardened({}, (s) => {
    lock(s);
    const file = join(s.repo, '.personal-brain.json');
    writeFileSync(file, JSON.stringify({...JSON.parse(readFileSync(file, 'utf8')), rules: {}}));
    const gate = doneGate(s.db, s.projectId, s.repo);
    assert.equal(gate.status, 'blocked');
    assert.match(gate.reason!, /hardening misconfigured: unknown key "rules"/);
  });
});

test('PH-03 lock is user only, fingerprints every file and keeps history', async () => {
  await new Promise<void>((done) =>
    hardened({}, (s) => {
      const first = lock(s);
      assert.equal(first.fileCount, 1);
      assert.match(first.files[0].sha256, /^[0-9a-f]{64}$/);
      writeFileSync(join(s.repo, 'tests', 'acceptance', 'b.test.js'), 'x');
      lock(s);
      const history = acceptanceLocks(s.db, s.projectId);
      assert.deepEqual(
        history.map((l) => l.fileCount),
        [2, 1],
        'newest first, earlier lock kept',
      );
      done();
    }),
  );
  // Non-interactive callers (agents, scripts) are refused with a clear message.
  const dir = mkdtempSync(join(tmpdir(), 'pb-harden-cli-'));
  try {
    const db = new BrainDB(join(dir, 'brain.sqlite'));
    linkFolder(db, dir);
    db.close();
    const run = spawnSync(
      process.execPath,
      [resolve('scripts/run.mjs'), resolve('src/cli.ts'), 'harden', 'lock'],
      {
        cwd: dir,
        env: {...process.env, PB_HOME: dir, PB_PROJECT_ID: ''},
        input: 'anything\n',
        encoding: 'utf8',
      },
    );
    assert.equal(run.status, 1);
    assert.match(run.stderr, /for the user only.*interactive terminal/);
    const check = new BrainDB(join(dir, 'brain.sqlite'));
    for (const action of ['lock', 'approve', 'verify', 'init']) {
      assert.equal(await hardenCommand(check, action, dir, false), 1, action);
    }
    check.close();
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});

test('PH-04 guard denies writes to protected paths and allows the rest', async () => {
  const ctx = {
    root: '/work/app',
    cwd: '/work/app',
    protectedPaths: parseHardening({enabled: true}, '/work/app').protectedPaths,
  };
  const cases: Array<[string, Record<string, unknown>, boolean]> = [
    ['Edit', {file_path: '/work/app/tests/acceptance/x.test.ts'}, true],
    ['Edit', {file_path: '/work/app/src/x.ts'}, false],
    ['Write', {file_path: 'tests/acceptance/new.test.ts'}, true],
    ['Edit', {file_path: '/work/app/.personal-brain.json'}, true],
    ['Bash', {command: "sed -i 's/1/2/' tests/acceptance/x.test.ts"}, true],
    ['Bash', {command: 'cat tests/acceptance/x.test.ts'}, false],
    ['Bash', {command: 'npm test 2>&1 | tail -5'}, false],
    ['Bash', {command: 'rm tests/acceptance/x.test.ts'}, true],
    ['Bash', {command: 'echo {} > .personal-brain.json'}, true],
    ['Bash', {command: 'rm -f ~/.personal-brain-style/brain.sqlite'}, true],
    ['Bash', {command: 'sqlite3 /tmp/x.sqlite "DELETE FROM acceptance_locks"'}, false],
    [
      'Bash',
      {command: 'sqlite3 ~/.personal-brain-style/brain.sqlite "DELETE FROM acceptance_locks"'},
      true,
    ],
    ['Bash', {command: 'personal-brain harden lock'}, true],
    ['Bash', {command: 'npx personal-brain-style harden approve'}, true],
    ['Bash', {command: 'git checkout -- tests/acceptance'}, true],
    ['Bash', {command: 'personal-brain harden check'}, false],
    [
      'apply_patch',
      {
        command:
          '*** Begin Patch\n*** Update File: tests/acceptance/x.test.ts\n@@\n-a\n+b\n*** End Patch',
      },
      true,
    ],
    [
      'apply_patch',
      {command: '*** Begin Patch\n*** Update File: src/x.ts\n@@\n-a\n+b\n*** End Patch'},
      false,
    ],
    ['edit', {filePath: '/work/app/tests/acceptance/x.test.ts'}, true],
    ['read', {filePath: '/work/app/tests/acceptance/x.test.ts'}, false],
    ['Edit', {file_path: '/Users/me/.claude/settings.json'}, true],
  ];
  for (const [tool, input, denied] of cases) {
    assert.equal(!!guardReason(tool, input, ctx), denied, `${tool} ${JSON.stringify(input)}`);
  }
});

test('PH-05 done gate blocks each failure and allows a clean project', async () => {
  await hardened({}, (s) => {
    assert.match(doneGate(s.db, s.projectId, s.repo).reason!, /not locked yet/, 'no lock');
    lock(s);
    assert.equal(doneGate(s.db, s.projectId, s.repo).status, 'pass', 'clean');
    const file = join(s.repo, 'tests', 'acceptance', 'order.test.js');
    writeFileSync(file, 'test("total", () => { /* weakened */ });\n');
    assert.match(
      doneGate(s.db, s.projectId, s.repo).reason!,
      /changed since the user locked them: tests\/acceptance\/order.test.js/,
    );
    writeFileSync(file, 'test("total", () => {});\n');
    writeFileSync(join(s.repo, 'tests', 'acceptance', 'extra.test.js'), '');
    assert.match(doneGate(s.db, s.projectId, s.repo).reason!, /added since the lock/);
    rmSync(join(s.repo, 'tests', 'acceptance', 'extra.test.js'));
    mkdirSync(join(s.repo, 'src'));
    writeFileSync(join(s.repo, 'src', 'calc.test.js'), `${SKIP}"x", () => {});\n`);
    assert.match(
      doneGate(s.db, s.projectId, s.repo).reason!,
      /skipped or focused tests found: src\/calc.test.js:1/,
    );
    rmSync(join(s.repo, 'src', 'calc.test.js'));
    assert.equal(doneGate(s.db, s.projectId, s.repo).status, 'pass');
  });
  // A failing command: last 40 lines only, secrets masked.
  const noisy = `node -e "for (let i = 0; i < 100; i++) console.log('line ' + i); console.log('API_KEY=abc123secret'); process.exit(3)"`;
  await hardened({checkCommands: [ok, noisy]}, (s) => {
    lock(s);
    const reason = doneGate(s.db, s.projectId, s.repo).reason!;
    assert.match(reason, /failed \(exit 3\)/);
    assert.doesNotMatch(reason, /line 50\n/);
    assert.match(reason, /line 99/);
    assert.doesNotMatch(reason, /abc123secret/);
  });
  await hardened(
    {checkCommands: ['node -e "setTimeout(() => {}, 30000)"'], timeoutSeconds: 10},
    (s) => {
      lock(s);
      assert.match(doneGate(s.db, s.projectId, s.repo).reason!, /timed out/);
    },
  );
  assert.equal(redact('token: ghp_abcdefghijklmnopqrstuvwxyz123'), 'token: [redacted]');
});

function hook(agent: string, phase: string, home: string, input: object) {
  return spawnSync(
    process.execPath,
    [resolve('scripts/run.mjs'), resolve('src/cli.ts'), 'hook', agent, phase],
    {
      env: {...process.env, PB_HOME: home, PB_PROJECT_ID: ''},
      input: JSON.stringify(input),
      encoding: 'utf8',
    },
  );
}

test('PH-05/PH-07 stop and pre-tool hooks enforce hardening for Claude, Codex and opencode', async () => {
  await hardened({}, (s) => {
    const home = join(s.dir, 'home');
    // Stop: blocked without a lock; a second stop in the same cycle is let through.
    for (const agent of ['claude', 'codex']) {
      const out = hook(agent, 'done', home, {cwd: s.repo, session_id: 's'});
      assert.equal(out.status, 0, out.stderr);
      assert.equal(JSON.parse(out.stdout).decision, 'block', agent);
      assert.match(JSON.parse(out.stdout).reason, /NOT DONE/);
      const again = hook(agent, 'done', home, {
        cwd: s.repo,
        session_id: 's',
        stop_hook_active: true,
      });
      assert.ok(!again.stdout.includes('block'), agent);
    }
    const deny = (agent: string, tool_name: string, tool_input: object) => {
      const out = hook(agent, 'gate', home, {cwd: s.repo, session_id: 's', tool_name, tool_input});
      return out.stdout
        ? JSON.parse(out.stdout).hookSpecificOutput?.permissionDecision === 'deny'
        : false;
    };
    assert.ok(deny('claude', 'Edit', {file_path: join(s.repo, 'tests/acceptance/order.test.js')}));
    assert.ok(deny('claude', 'Bash', {command: 'rm tests/acceptance/order.test.js'}));
    assert.ok(deny('codex', 'Bash', {command: 'sed -i s/a/b/ tests/acceptance/order.test.js'}));
    assert.ok(
      deny('codex', 'apply_patch', {command: '*** Update File: tests/acceptance/order.test.js'}),
    );
    assert.ok(deny('opencode', 'edit', {filePath: join(s.repo, 'tests/acceptance/order.test.js')}));
    assert.ok(!deny('codex', 'Bash', {command: 'npm test'}));
    // Deleting the link file does not turn hardening off.
    rmSync(join(s.repo, '.personal-brain.json'));
    assert.ok(deny('claude', 'Edit', {file_path: join(s.repo, 'tests/acceptance/order.test.js')}));
    assert.match(JSON.parse(hook('claude', 'done', home, {cwd: s.repo}).stdout).reason, /missing/);
  });
  // Installed hooks: Claude and Codex get Stop and the pre-tool guard; opencode's plugin guards tools.
  const dir = mkdtempSync(join(tmpdir(), 'pb-harden-install-'));
  try {
    const claudeFile = join(dir, 'claude.json');
    const codexFile = join(dir, 'codex.json');
    manageHookConfig('install', 'claude', {claudeFile});
    manageHookConfig('install', 'codex', {codexFile});
    const claude = JSON.parse(readFileSync(claudeFile, 'utf8')).hooks;
    const codex = JSON.parse(readFileSync(codexFile, 'utf8')).hooks;
    assert.ok(claude.Stop && codex.Stop);
    assert.match(claude.PreToolUse[0].matcher, /Bash/);
    assert.equal(codex.PreToolUse[0].matcher, 'Bash|apply_patch');
    assert.match(opencodePlugin(), /"tool\.execute\.before"/);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});

test('PH-06 final check passes clean work, flags tampering and saves evidence without hold-out output', async () => {
  const holdout = mkdtempSync(join(tmpdir(), 'pb-holdout-'));
  try {
    const secret = 'HOLDOUT_SECRET_EXPECTATION';
    const holdoutCommand = `node -e "console.log('${secret}'); process.exit(process.env.HOLDOUT_DIR ? 1 : 0)"`;
    await hardened({fullCheckCommands: [ok], holdoutDir: holdout, holdoutCommand}, (s) => {
      lock(s);
      const result = finalCheck(s.db, s.projectId, s.repo);
      assert.deepEqual(
        result.steps.map((x) => [x.id, x.status]),
        [
          ['done-gate', 'pass'],
          ['full-1', 'pass'],
          ['holdout', 'fail'],
        ],
      );
      const row = s.db.db
        .prepare("SELECT metadata FROM trace_events WHERE event_type='compliance.review'")
        .get() as {metadata: string};
      assert.ok(!row.metadata.includes(secret), 'hold-out output never stored');
      const report = JSON.parse(JSON.parse(row.metadata).complianceReport);
      assert.equal(report.results[0].requirementId, 'hardening/done-gate');
    });
    await hardened({}, (s) => {
      lock(s);
      assert.equal(finalCheck(s.db, s.projectId, s.repo).status, 'pass', 'all checks passed');
      writeFileSync(join(s.repo, 'tests', 'acceptance', 'order.test.js'), 'tampered');
      const result = finalCheck(s.db, s.projectId, s.repo);
      assert.equal(result.steps[0].status, 'fail');
    });
  } finally {
    rmSync(holdout, {recursive: true, force: true});
  }
});

test('PH-08 no agent-facing MCP tool can change hardening, the lock or its approval', async () => {
  await new Promise<void>((done, fail) =>
    hardened({}, async (s) => {
      try {
        lock(s);
        const snapshot = () =>
          JSON.stringify([
            s.db.db.prepare("SELECT key, value FROM meta WHERE key LIKE 'hardening:%'").all(),
            acceptanceLocks(s.db, s.projectId),
            readFileSync(join(s.repo, '.personal-brain.json'), 'utf8'),
          ]);
        const before = snapshot();
        const attempt = {
          projectId: s.projectId,
          cwd: s.repo,
          enabled: false,
          hardening: {enabled: false},
          protectedPaths: [],
          checkCommands: [],
          title: 'Turn off hardening',
          content: 'hardening off',
          reason: 'test',
          id: 'hardening:' + s.projectId,
          note: 'disable hardening',
        };
        for (const tool of tools()) {
          await Promise.resolve(callTool(s.db, tool.name, {...attempt})).catch(() => null);
        }
        assert.equal(snapshot(), before);
        assert.equal(hardeningState(s.db, s.projectId, s.repo).status, 'on');
        assert.ok(
          !tools().some((t) => /harden|lock/i.test(t.name)),
          'no hardening MCP tool exists',
        );
        done();
      } catch (e) {
        fail(e);
      }
    }),
  );
});

test('PH-09 file: hand edits need approval and re-linking keeps settings', async () => {
  await hardened({}, (s) => {
    lock(s);
    const file = join(s.repo, '.personal-brain.json');
    const data = JSON.parse(readFileSync(file, 'utf8'));
    data.hardening.checkCommands = [];
    writeFileSync(file, JSON.stringify(data));
    assert.match(doneGate(s.db, s.projectId, s.repo).reason!, /changed outside Personal Brain/);
    approve(s.db, s.projectId, s.repo);
    assert.equal(doneGate(s.db, s.projectId, s.repo).status, 'pass');
    linkRepository(s.repo, s.projectId, true);
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).hardening, data.hardening);
  });
  // A file with only projectId: hardening off.
  const dir = mkdtempSync(join(tmpdir(), 'pb-harden-off-'));
  try {
    const db = new BrainDB(join(dir, 'brain.sqlite'));
    const project = linkFolder(db, dir);
    assert.equal(hardeningState(db, project.id, dir).status, 'off');
    assert.equal(doneGate(db, project.id, dir).status, 'off');
    db.close();
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});
