import test from 'node:test';
import assert from 'node:assert/strict';
import {PATTERN_DOMAIN} from '../src/core/models.ts';
import {patternCatalog, resolvePatterns} from '../src/hardening/patterns.ts';
import {installScaffoldCatalog} from '../src/scaffold/catalog.ts';
import {featurePlan} from '../src/scaffold/plan.ts';
import {proposePattern, proposeTemplate} from '../src/scaffold/propose.ts';
import {callTool} from '../src/agents/mcp.ts';
import {hardened, put, type Setup} from './fixtures/hardened.ts';

async function repo(cb: (s: Setup) => void | Promise<void>) {
  await hardened({}, async (s) => {
    installScaffoldCatalog(s.db);
    put(s, 'tsconfig.json', '{}');
    put(s, 'src/features/orders/index.ts', "export { createOrder } from './create-order';\n");
    put(
      s,
      'src/features/orders/create-order.ts',
      "import { db } from '../../db/client';\nexport const createOrder = () => db;\n",
    );
    put(
      s,
      'src/features/orders/orders.repository.ts',
      "import { db } from '../../db/client';\nexport const ordersRepository = db;\n",
    );
    put(
      s,
      'src/features/billing/pay.ts',
      "import { ordersRepository } from '../orders/orders.repository';\nexport const pay = ordersRepository;\n",
    );
    put(s, 'src/db/client.ts', 'export const db = {};\n');
    await cb(s);
  });
}

const layers = {
  group: 'add-on',
  settings: {features: 'src/features'},
  rules: [
    {
      id: 'db-only-in-repositories',
      tell: 'Only *.repository.ts files import the database client.',
      applies_to: ['{features}/**'],
      severity: 'block',
      check: {imports: {forbid: ['src/db/**'], allow: []}},
    },
    {
      id: 'repositories-named',
      tell: 'Data access files end in .repository.ts.',
      applies_to: ['{features}/**/*repository*'],
      severity: 'warn',
      check: {path: {name: '\\.repository\\.ts$'}},
    },
  ],
};

test('an agent proposes a feature as a template; it waits for review even in save-right-away mode', async () => {
  await repo(async (s) => {
    s.db.saveLearningSettings({mode: 'explicit', retentionDays: 90, pausedProjects: []});
    const result = proposeTemplate(s.db, s.projectId, s.repo, {
      folder: 'src/features/orders',
      key: 'orders-feature',
      reason: 'Orders is the most complete feature',
    });
    assert.equal(result.recorded, true);
    assert.equal(result.status, 'pending', 'never auto-accepted');
    assert.ok(result.files.includes('{{pb:name}}.repository.ts'));
    const item = s.db.listFeedback().find((f) => f.id === result.proposalId)!;
    assert.deepEqual(item.proposal, {
      title: 'Code template — Orders feature',
      domain: PATTERN_DOMAIN,
      code: {kind: 'template', key: 'orders-feature'},
    });
    assert.equal(
      s.db.list({limit: 300}).some((r) => r.keyId === 'orders-feature'),
      false,
      'nothing saved yet',
    );
    const decided = s.db.decideFeedback(result.proposalId!, 'accept');
    assert.equal(decided.status, 'accepted');
    const plan = featurePlan(s.db, s.projectId, s.repo, {
      name: 'invoices',
      template: 'orders-feature',
    });
    assert.ok(plan.files.some((f) => f.path === 'src/features/invoices/invoices.repository.ts'));
  });
});

test('a pattern proposal carries its fit on the repository; accepting makes a selectable pack', async () => {
  await repo(async (s) => {
    const dry = proposePattern(s.db, s.projectId, s.repo, {
      key: 'repo-layers',
      pattern: layers,
      dryRun: true,
      title: '',
      summary: '',
      useWhen: '',
      reason: '',
    }) as {
      dryRun: boolean;
      evidence: {rules: Array<{id: string; violations: number; examples: string[]}>};
    };
    assert.equal(dry.dryRun, true);
    const dbRule = dry.evidence.rules.find((r) => r.id === 'db-only-in-repositories')!;
    assert.equal(
      dbRule.violations,
      2,
      'create-order.ts and orders.repository.ts import the client',
    );
    assert.ok(dbRule.examples.includes('src/features/orders/create-order.ts:1'));
    assert.equal(s.db.listFeedback().length, 0, 'a dry run records nothing');
    // Refined: repositories may import the client.
    const refined = structuredClone(layers);
    refined.rules[0].check = {imports: {forbid: ['src/db/**'], allow: []}};
    // Operation files (create-order.ts) but not repositories: still broken once in the code.
    refined.rules[0].applies_to = ['{features}/**/*-*.ts'];
    const proposed = proposePattern(s.db, s.projectId, s.repo, {
      key: 'repo-layers',
      title: 'Code pattern — Repository layers',
      summary: 'Database access only through repositories.',
      useWhen: 'Use for services shaped like this repository.',
      pattern: refined,
      reason: 'Every feature reads the database through its repository file',
    }) as {recorded: boolean; proposalId: string; evidence: {rules: Array<{violations: number}>}};
    assert.equal(proposed.recorded, true);
    assert.equal(
      proposed.evidence.rules[0].violations,
      1,
      'create-order.ts still breaks it, shown to the reviewer',
    );
    s.db.decideFeedback(proposed.proposalId, 'accept');
    const pack = patternCatalog(s.db).find((r) => r.keyId === 'repo-layers')!;
    assert.equal(pack.pattern!.rules.length, 2);
    const set = resolvePatterns(
      s.db,
      {architecture: 'modular-feature-slices@1', addons: ['repo-layers@1']},
      s.repo,
    );
    assert.ok(set.rules.some((r) => r.id === 'repo-layers/db-only-in-repositories'));
  });
});

test('invalid proposals are refused and an edited proposal is validated again on apply', async () => {
  await repo(async (s) => {
    assert.throws(
      () =>
        proposePattern(s.db, s.projectId, s.repo, {
          key: 'x1',
          pattern: {group: 'add-on', rules: []},
          title: 't',
          summary: 's',
          useWhen: 'u',
          reason: 'r',
        }),
      /rules must list 1 to 100 rules/,
    );
    assert.throws(
      () =>
        proposePattern(s.db, s.projectId, s.repo, {
          key: 'x2',
          pattern: {
            group: 'add-on',
            rules: [{id: 'a', tell: 't', severity: 'block', check: {path: {deny: ['{nope}/**']}}}],
          },
          title: 't',
          summary: 's',
          useWhen: 'u',
          reason: 'r',
        }),
      /uses \{nope\}, which is not a setting/,
    );
    assert.throws(
      () =>
        proposeTemplate(s.db, s.projectId, s.repo, {
          folder: 'src/features/orders',
          key: 'k3',
          reason: '',
        }),
      /Give the reason/,
    );
    const p = proposeTemplate(s.db, s.projectId, s.repo, {
      folder: 'src/features/orders',
      key: 'development',
      reason: 'r',
    });
    assert.throws(
      () => s.db.decideFeedback(p.proposalId!, 'accept', {content: '{not json'}),
      /must be JSON/,
    );
    // A key already used by another kind of style is refused on apply.
    s.db.create({
      kind: 'preference',
      domain: PATTERN_DOMAIN,
      keyId: 'taken-key',
      title: 'Taken',
      summary: 's',
      content: 'c',
      tags: [],
      priority: 1,
      status: 'active',
      checks: [],
      backend: null,
    });
    const clash = proposeTemplate(s.db, s.projectId, s.repo, {
      folder: 'src/features/orders',
      key: 'taken-key',
      reason: 'r',
    });
    assert.throws(
      () => s.db.decideFeedback(clash.proposalId!, 'accept'),
      /already used by another style/,
    );
  });
});

test('agents reach both through MCP; learning off records nothing', async () => {
  await repo(async (s) => {
    const t = await callTool(s.db, 'brain_propose_template', {
      projectId: s.projectId,
      folder: 'src/features/orders',
      key: 'mcp-orders',
      reason: 'model feature',
      cwd: s.repo,
    });
    assert.ok(!t.isError, JSON.stringify(t));
    const p = await callTool(s.db, 'brain_propose_pattern', {
      projectId: s.projectId,
      key: 'mcp-layers',
      pattern: layers,
      dryRun: true,
      cwd: s.repo,
    });
    assert.ok(!p.isError, JSON.stringify(p));
    assert.match(p.content[0].text, /db-only-in-repositories/);
    s.db.saveLearningSettings({mode: 'off', retentionDays: 90, pausedProjects: []});
    const off = proposeTemplate(s.db, s.projectId, s.repo, {
      folder: 'src/features/orders',
      key: 'off-orders',
      reason: 'r',
    });
    assert.equal(off.recorded, false);
  });
});
