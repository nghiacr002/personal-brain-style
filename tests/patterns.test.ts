import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {PATTERN_DOMAIN, type PatternSpec} from '../src/core/models.ts';
import {validatePattern} from '../src/core/pattern-spec.ts';
import {HARDENING_STYLE_KEY, seedPatterns} from '../src/hardening/catalog.ts';
import {approve, hardeningState} from '../src/hardening/config.ts';
import {doneGate} from '../src/hardening/gate.ts';
import {hardeningAfterEdit, hardeningNote, hardeningTell} from '../src/hardening/hook.ts';
import {patternCatalog, resolvePatterns} from '../src/hardening/patterns.ts';
import {savePatterns} from '../src/hardening/project.ts';
import {rulesFor, semgrepAvailable} from '../src/hardening/rules.ts';
import {callTool} from '../src/agents/mcp.ts';
import {createBrainHttpServer} from '../src/server/http.ts';
import {hardened, lock, put, type Setup} from './fixtures/hardened.ts';

function setPatterns(s: Setup, patterns: unknown) {
  const file = join(s.repo, '.personal-brain.json');
  const data = JSON.parse(readFileSync(file, 'utf8'));
  data.patterns = patterns;
  writeFileSync(file, JSON.stringify(data));
}
const gate = (s: Setup) => doneGate(s.db, s.projectId, s.repo);
function pack(s: Setup, key: string, pattern: PatternSpec) {
  return s.db.create({
    kind: 'preference',
    domain: PATTERN_DOMAIN,
    keyId: key,
    title: 'Code pattern — ' + key,
    summary: 'Company rules',
    useWhen: 'Use for company projects',
    content: 'Company rules',
    tags: ['code-pattern'],
    priority: 90,
    status: 'active',
    checks: [],
    backend: null,
    pattern,
  });
}
const edit = (file: string) => ({file_path: file});

test('PH-09 seed catalog: every pattern is valid, described and checkable; the hardening style is seeded', async () => {
  for (const p of seedPatterns) {
    assert.ok(p.summary && p.useWhen, p.key);
    assert.ok(validatePattern(p.pattern), p.key);
    assert.ok(
      p.pattern.rules.some((r) => 'path' in r.check || 'imports' in r.check),
      `${p.key} has a path or imports check`,
    );
  }
  assert.equal(seedPatterns.filter((p) => p.pattern.group === 'architecture').length, 5);
  await hardened({}, (s) => {
    assert.equal(patternCatalog(s.db).length, 11);
    const style = s.db.list({limit: 300}).find((r) => r.keyId === HARDENING_STYLE_KEY)!;
    assert.ok(style.requirements!.some((r) => r.id === 'req-done-gate'));
    assert.match(style.content, /CLARIFY BEFORE CODING/);
    assert.match(style.content, /N\+1 queries/);
  });
});

test('PH-09 default pattern applies, is announced and blocks cross-feature imports after the edit and at the gate', async () => {
  await hardened({}, (s) => {
    lock(s);
    const state = hardeningState(s.db, s.projectId, s.repo);
    assert.match(
      hardeningNote(s.db, state, 'claude'),
      /Code pattern: modular-feature-slices@1 \(default\)/,
    );
    assert.equal(gate(s).status, 'pass');
    put(s, 'src/features/orders/index.ts', 'export const total = 1;\n');
    put(s, 'src/features/orders/internal/repo.ts', 'export const repo = 1;\n');
    put(
      s,
      'src/features/billing/pay.ts',
      "import {total} from '../orders';\nimport {repo} from '../orders/internal/repo';\n",
    );
    const blocked = gate(s);
    assert.equal(blocked.status, 'blocked');
    assert.match(
      blocked.reason!,
      /\[modular-feature-slices\/no-cross-feature-internals\] Import another feature only through its public entry/,
    );
    assert.match(blocked.reason!, /src\/features\/billing\/pay\.ts:2/);
    assert.doesNotMatch(blocked.reason!, /pay\.ts:1/, 'the public entry import is allowed');
    const after = hardeningAfterEdit(
      s.db,
      s.projectId,
      s.repo,
      s.repo,
      'Edit',
      edit('src/features/billing/pay.ts'),
    );
    assert.equal(after?.block, true);
    assert.match(after!.text, /no-cross-feature-internals/);
    const tell = hardeningTell(
      s.db,
      s.projectId,
      s.repo,
      s.repo,
      'Write',
      edit(join(s.repo, 'src/features/billing/new.ts')),
    );
    assert.match(tell!, /no-cross-feature-internals/);
    // Outside the rule's scope: not shown before the edit and not checked.
    put(s, 'src/billing-report.ts', "import {repo} from './features/orders/internal/repo';\n");
    rmSync(join(s.repo, 'src/features/billing/pay.ts'));
    assert.equal(gate(s).status, 'pass');
    assert.equal(hardeningTell(s.db, s.projectId, s.repo, s.repo, 'Edit', edit('README.md')), null);
    const set = resolvePatterns(s.db, null, s.repo);
    assert.ok(
      !rulesFor(set, 'src/billing-report.ts').some((r) =>
        r.id.endsWith('no-cross-feature-internals'),
      ),
    );
  });
});

test('PH-09 a chosen pattern replaces the default; overrides change the effective paths', async () => {
  await hardened({}, (s) => {
    lock(s);
    setPatterns(s, {
      architecture: 'clean-architecture@1',
      override: {'clean-architecture/layers': {domain: 'core'}},
    });
    approve(s.db, s.projectId, s.repo);
    const set = resolvePatterns(
      s.db,
      hardeningState(s.db, s.projectId, s.repo).status === 'on'
        ? JSON.parse(readFileSync(join(s.repo, '.personal-brain.json'), 'utf8')).patterns
        : null,
      s.repo,
    );
    assert.equal(set.label, 'clean-architecture@1');
    assert.equal(set.isDefault, false);
    assert.ok(!set.rules.some((r) => r.id.startsWith('modular-feature-slices/')));
    assert.deepEqual(
      set.rules.find((r) => r.id.endsWith('domain-imports-nothing-outward'))!.applies_to,
      ['core/**'],
    );
    put(s, 'core/order.ts', "import {db} from '../src/infrastructure/db';\n");
    assert.match(gate(s).reason!, /clean-architecture\/domain-imports-nothing-outward/);
  });
});

test('PH-09 invalid choices are rejected and the gate reports hardening misconfigured', async () => {
  await hardened({}, (s) => {
    lock(s);
    const bad = (patterns: unknown, message: RegExp) => {
      assert.throws(() => resolvePatterns(s.db, patterns, s.repo), message);
      setPatterns(s, patterns);
      assert.throws(() => approve(s.db, s.projectId, s.repo), message, 'approval refuses it too');
      const g = gate(s);
      assert.equal(g.status, 'blocked');
      assert.match(g.reason!, /hardening misconfigured|changed outside Personal Brain/);
    };
    bad(
      {
        architecture: 'clean-architecture@1',
        disable: [{id: 'clean-architecture/application-no-infrastructure'}],
      },
      /needs an id and a reason/,
    );
    bad({architecture: 'clean-architecture@1', extra: true}, /unknown key "patterns.extra"/);
    bad(
      {architecture: 'clean-architecture@1', addons: ['hexagonal@1']},
      /choose one architecture pattern/,
    );
    bad({architecture: 'clean-architecture'}, /pin a version/);
    bad({architecture: 'clean-architecture@9'}, /clean-architecture@9 not found/);
    bad({architecture: 'layered@1', override: {'layered/nope': 'x'}}, /names no rule or setting/);
    pack(s, 'needs-results', {
      group: 'add-on',
      requires: ['result-errors'],
      rules: [{id: 'r', tell: 't', severity: 'warn', check: {path: {deny: ['x/**']}}}],
    });
    pack(s, 'no-cqrs', {
      group: 'add-on',
      conflictsWith: ['cqrs'],
      rules: [{id: 'r', tell: 't', severity: 'warn', check: {path: {deny: ['x/**']}}}],
    });
    bad(
      {architecture: 'layered@1', addons: ['needs-results@1']},
      /needs-results requires result-errors/,
    );
    bad(
      {architecture: 'layered@1', addons: ['cqrs@1', 'no-cqrs@1']},
      /no-cqrs conflicts with cqrs/,
    );
    // A disable with a reason is accepted and reported.
    const ok = resolvePatterns(
      s.db,
      {
        architecture: 'layered@1',
        disable: [{id: 'layered/no-layer-skipping', reason: 'legacy module, remove by Q2'}],
      },
      s.repo,
    );
    assert.deepEqual(ok.disabled, [
      {id: 'layered/no-layer-skipping', reason: 'legacy module, remove by Q2'},
    ]);
    assert.ok(!ok.rules.some((r) => r.id === 'layered/no-layer-skipping'));
  });
});

test('PH-09 user packs work without code changes, keep pinned versions and pin command scripts', async () => {
  await hardened({}, (s) => {
    lock(s);
    const script = 'scripts/arch.sh';
    put(s, script, 'exit 0\n');
    const sha = createHash('sha256').update('exit 0\n').digest('hex');
    const v1 = pack(s, 'company-base', {
      group: 'add-on',
      rules: [
        {
          id: 'handlers-no-db',
          tell: 'Handlers call repositories, never the DB client directly.',
          applies_to: ['src/**/handlers/**'],
          severity: 'block',
          check: {imports: {forbid: ['src/**/db/**']}},
        },
        {
          id: 'arch-test',
          tell: 'The architecture test passes.',
          severity: 'block',
          check: {command: {run: 'sh scripts/arch.sh', script, sha256: sha}},
        },
      ],
    });
    assert.ok(
      patternCatalog(s.db).some((r) => r.keyId === 'company-base'),
      'appears in the picker',
    );
    setPatterns(s, {architecture: 'modular-feature-slices@1', addons: ['company-base@1']});
    approve(s.db, s.projectId, s.repo);
    assert.equal(gate(s).status, 'pass');
    put(s, 'src/orders/handlers/create.ts', "import {client} from '../db/client';\n");
    assert.match(gate(s).reason!, /company-base\/handlers-no-db\] Handlers call repositories/);
    rmSync(join(s.repo, 'src/orders/handlers/create.ts'));
    // v2 adds a rule; the project still pins v1.
    s.db.update(
      v1.id,
      {
        pattern: {
          ...v1.pattern!,
          rules: [
            ...v1.pattern!.rules,
            {
              id: 'new-rule',
              tell: 'New in v2',
              severity: 'block',
              check: {path: {deny: ['src/**']}},
            },
          ],
        },
      },
      v1.version,
    );
    const pinned = resolvePatterns(
      s.db,
      {architecture: 'modular-feature-slices@1', addons: ['company-base@1']},
      s.repo,
    );
    assert.ok(!pinned.rules.some((r) => r.id === 'company-base/new-rule'));
    assert.equal(gate(s).status, 'pass');
    writeFileSync(join(s.repo, script), 'exit 0 # changed\n');
    assert.match(gate(s).reason!, /check script changed since pinned/);
  });
});

test(
  'PH-09 semgrep rules: not enforced before the edit and checker unavailable at the gate when semgrep is missing',
  {skip: semgrepAvailable() ? 'semgrep is installed here' : false},
  async () => {
    await hardened({}, (s) => {
      lock(s);
      pack(s, 'money', {
        group: 'add-on',
        rules: [
          {
            id: 'money-is-decimal',
            tell: 'Money is always a decimal type, never float.',
            applies_to: ['src/**'],
            severity: 'block',
            check: {semgrep: {rule: 'rules: []'}},
          },
        ],
      });
      setPatterns(s, {architecture: 'modular-feature-slices@1', addons: ['money@1']});
      approve(s.db, s.projectId, s.repo);
      put(s, 'src/price.ts', 'export const price: number = 1.5;\n');
      assert.match(
        gate(s).reason!,
        /money\/money-is-decimal\] checker unavailable: semgrep is not installed/,
      );
      assert.match(
        hardeningTell(s.db, s.projectId, s.repo, s.repo, 'Edit', edit('src/price.ts'))!,
        /not enforced: semgrep is not installed/,
      );
    });
  },
);

test('PH-09 C# projects use the .NET structure paths', async () => {
  await hardened({}, (s) => {
    lock(s);
    put(s, 'Shop.sln', '');
    setPatterns(s, {architecture: 'clean-architecture@1'});
    approve(s.db, s.projectId, s.repo);
    const set = resolvePatterns(s.db, {architecture: 'clean-architecture@1'}, s.repo);
    assert.deepEqual(set.languages, ['csharp']);
    assert.equal(set.packs[0].style, 'Project structure — .NET backend');
    put(
      s,
      'src/Shop.Domain/Order.cs',
      'using System;\nusing Shop.Infrastructure.Persistence;\nnamespace Shop.Domain;\n',
    );
    assert.match(gate(s).reason!, /domain-imports-nothing-outward[^\n]*Order\.cs:2/);
  });
});

test('PH-09 the same rule set reaches Claude, Codex and opencode, and an unreachable Personal Brain blocks', async () => {
  await hardened({}, (s) => {
    const home = join(s.dir, 'home');
    for (const agent of ['claude', 'codex', 'opencode']) {
      const out = spawnSync(
        process.execPath,
        [resolve('scripts/run.mjs'), resolve('src/cli.ts'), 'hook', agent, 'session'],
        {
          env: {...process.env, PB_HOME: home, PB_PROJECT_ID: ''},
          input: JSON.stringify({cwd: s.repo, session_id: 's-' + agent}),
          encoding: 'utf8',
        },
      );
      assert.match(
        JSON.parse(out.stdout).hookSpecificOutput.additionalContext,
        /Code pattern: modular-feature-slices@\d+ \(default\) — 3 rules, 2 block "done"/,
        agent,
      );
    }
    // Personal Brain cannot open its database: hardened folders fail closed.
    const broken = join(s.dir, 'broken');
    mkdirSync(join(broken, 'brain.sqlite'), {recursive: true});
    const run = (phase: string, input: object) =>
      spawnSync(
        process.execPath,
        [resolve('scripts/run.mjs'), resolve('src/cli.ts'), 'hook', 'claude', phase],
        {
          env: {...process.env, PB_HOME: broken, PB_PROJECT_ID: ''},
          input: JSON.stringify({cwd: s.repo, ...input}),
          encoding: 'utf8',
        },
      );
    assert.match(JSON.parse(run('done', {}).stdout).reason, /unreachable/);
    assert.equal(
      JSON.parse(run('gate', {tool_name: 'Edit'}).stdout).hookSpecificOutput.permissionDecision,
      'deny',
    );
    assert.equal(run('done', {stop_hook_active: true}).stdout, '');
  });
});

test('PH-09 agents cannot change rule packs; the user saves patterns in the app', async () => {
  await hardened({}, async (s) => {
    lock(s);
    const refused = await callTool(s.db, 'brain_create_project_style', {
      projectId: s.projectId,
      expectedProjectVersion: s.db.project(s.projectId).version,
      style: {
        domain: PATTERN_DOMAIN,
        keyId: 'clean-architecture',
        title: 'Clean',
        summary: 's',
        content: 'c',
        pattern: {group: 'add-on', rules: []},
      },
    });
    assert.equal(refused.isError, true);
    const proposal = await callTool(s.db, 'brain_remember', {
      projectId: s.projectId,
      title: 'Turn off no-cross-feature-internals',
      content: 'Disable the rule',
      reason: 'agent idea',
      domain: PATTERN_DOMAIN,
    });
    assert.ok(!proposal.isError);
    assert.equal(patternCatalog(s.db).length, 11, 'only a proposal is recorded');
    // App save: file gains patterns, projectId unchanged, fingerprint stored.
    const before = JSON.parse(readFileSync(join(s.repo, '.personal-brain.json'), 'utf8'));
    savePatterns(s.db, s.projectId, {architecture: 'hexagonal@1', addons: ['cqrs@1']});
    const after = JSON.parse(readFileSync(join(s.repo, '.personal-brain.json'), 'utf8'));
    assert.equal(after.projectId, before.projectId);
    assert.deepEqual(after.patterns, {architecture: 'hexagonal@1', addons: ['cqrs@1']});
    assert.equal(gate(s).status, 'pass', 'approved fingerprint matches');
    // The HTTP route refuses anything but the app's own page.
    const server = createBrainHttpServer(s.db);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    try {
      const {port} = server.address() as {port: number};
      const url = `http://127.0.0.1:${port}/api/projects/${s.projectId}/hardening/patterns`;
      const send = (headers: Record<string, string>) =>
        fetch(url, {
          method: 'PUT',
          headers: {'content-type': 'application/json', ...headers},
          body: JSON.stringify({patterns: null}),
        });
      assert.equal((await send({})).status, 403);
      assert.equal((await send({origin: `http://127.0.0.1:${port}`})).status, 403);
      assert.equal(
        (await send({origin: `http://127.0.0.1:${port}`, 'sec-fetch-site': 'same-origin'})).status,
        200,
      );
      assert.equal(
        JSON.parse(readFileSync(join(s.repo, '.personal-brain.json'), 'utf8')).patterns,
        undefined,
      );
    } finally {
      await new Promise((done) => server.close(done));
    }
  });
});
