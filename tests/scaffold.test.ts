import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {validateScaffold} from '../src/core/scaffold-spec.ts';
import {approve, hardeningState} from '../src/hardening/config.ts';
import {resolvePatterns} from '../src/hardening/patterns.ts';
import {runRules} from '../src/hardening/rules.ts';
import {
  installCatalogLinks,
  installScaffoldCatalog,
  seedScaffolds,
} from '../src/scaffold/catalog.ts';
import {BrainDB} from '../src/core/database.ts';
import {seedGlobalStyles} from '../src/styles/global-style-seed.ts';
import {installHardeningCatalog} from '../src/hardening/catalog.ts';
import {scaffoldCommand, startCommand} from '../src/scaffold/cli.ts';
import {scaffoldHint, scaffoldNote} from '../src/scaffold/hint.ts';
import {featurePlan, operationPlan, type ScaffoldPlan} from '../src/scaffold/plan.ts';
import {saveFeatureTemplate} from '../src/scaffold/save.ts';
import {runStarter} from '../src/scaffold/starter.ts';
import {callTool} from '../src/agents/mcp.ts';
import {createBrainHttpServer} from '../src/server/http.ts';
import {hardened, put, type Setup} from './fixtures/hardened.ts';

async function project(
  patterns: unknown,
  cb: (s: Setup) => void | Promise<void>,
  files: Record<string, string> = {},
) {
  await hardened(
    {},
    async (s) => {
      installScaffoldCatalog(s.db);
      put(s, 'tsconfig.json', '{}');
      for (const [path, text] of Object.entries(files)) {
        put(s, path, text);
      }
      approve(s.db, s.projectId, s.repo);
      await cb(s);
    },
    patterns ? {patterns} : {},
  );
}
function write(s: Setup, plan: ScaffoldPlan) {
  for (const f of plan.files) {
    mkdirSync(dirname(join(s.repo, f.path)), {recursive: true});
    writeFileSync(join(s.repo, f.path), f.content);
  }
}
function blockingViolations(s: Setup, patterns: unknown) {
  const set = resolvePatterns(s.db, patterns, s.repo);
  return runRules(set, s.repo).violations.filter((v) => v.severity === 'block');
}

test('seed templates are valid and their generated code passes their own pattern rules', async () => {
  for (const seed of seedScaffolds) {
    assert.ok(validateScaffold(seed.scaffold), seed.key);
  }
  assert.throws(
    () => validateScaffold({mode: 'feature', files: [{path: '../x', content: ''}]}),
    /inside the project/,
  );
  await project(null, (s) => {
    const plan = featurePlan(s.db, s.projectId, s.repo, {name: 'Shipping Labels'});
    assert.equal(plan.template!.key, 'ts-feature-slice');
    assert.equal(plan.root, 'src/features/shipping-labels');
    assert.ok(
      plan.files.some((f) => f.path === 'src/features/shipping-labels/shipping-labels.service.ts'),
    );
    assert.match(
      plan.files.find((f) => f.path.endsWith('index.ts'))!.content,
      /export \{ shippingLabelsService \}/,
    );
    assert.ok(plan.rules.some((r) => r.id === 'modular-feature-slices/no-cross-feature-internals'));
    write(s, plan);
    assert.deepEqual(blockingViolations(s, null), []);
  });
  const mm = {architecture: 'modular-monolith@1'};
  await project(mm, (s) => {
    const plan = featurePlan(s.db, s.projectId, s.repo, {name: 'billing'});
    assert.equal(plan.template!.key, 'modular-monolith-module-ts');
    assert.ok(plan.files.some((f) => f.path === 'src/modules/billing/domain/billing.ts'));
    write(s, plan);
    assert.deepEqual(blockingViolations(s, mm), []);
  });
  const cqrs = {architecture: 'modular-feature-slices@1', addons: ['cqrs@1']};
  await project(cqrs, (s) => {
    put(s, 'src/features/orders/index.ts', 'export {};\n');
    const plan = operationPlan(s.db, s.projectId, s.repo, {
      feature: 'src/features/orders',
      name: 'cancel-order',
    });
    assert.equal(plan.template!.key, 'cqrs-command-ts');
    assert.ok(
      plan.files.some((f) => f.path === 'src/features/orders/commands/cancel-order.handler.ts'),
    );
    write(s, plan);
    assert.deepEqual(blockingViolations(s, cqrs), []);
  });
});

test('.NET feature slices use an existing Features folder, else the template default', async () => {
  await project(null, (s) => {
    rmSync(join(s.repo, 'tsconfig.json'));
    put(s, 'Shop.sln', '');
    assert.equal(featurePlan(s.db, s.projectId, s.repo, {name: 'orders'}).root, 'Features/Orders');
    put(s, 'src/Shop.Api/Features/Health/HealthEndpoints.cs', 'namespace Shop;\n');
    const plan = featurePlan(s.db, s.projectId, s.repo, {name: 'orders'});
    assert.equal(plan.template!.key, 'dotnet-feature-slice');
    assert.ok(plan.files.some((f) => f.path === 'src/Shop.Api/Features/Orders/OrdersEndpoints.cs'));
  });
});

const ordersFeature = {
  'src/features/orders/index.ts':
    "export { createOrder } from './create-order';\nexport { getOrders } from './get-orders';\n",
  'src/features/orders/create-order.ts':
    "import { CreateOrderSchema } from './create-order.schema';\nexport async function createOrder(input: unknown) {\n  const order = CreateOrderSchema.parse(input);\n  return { id: 'new', border: 1, order };\n}\n",
  'src/features/orders/create-order.schema.ts':
    'export const CreateOrderSchema = { parse: (x: unknown) => x };\n',
  'src/features/orders/create-order.test.ts':
    "import { createOrder } from './create-order';\ntest('create order', () => createOrder({}));\n",
  'src/features/orders/get-orders.ts': 'export async function getOrders() {\n  return [];\n}\n',
  'src/features/orders/routes.ts':
    "import { createOrder } from './create-order';\nexport const routes = [['POST /orders', createOrder]];\n",
  'src/app.ts':
    "import { routes } from './features/orders/routes';\nexport const all = [...routes];\n",
};

test('a new operation copies the closest sibling and lists every touch point', async () => {
  await project(
    null,
    (s) => {
      const plan = operationPlan(s.db, s.projectId, s.repo, {
        feature: 'src/features/orders',
        name: 'cancel-order',
      });
      assert.equal(plan.sibling!.name, 'create-order', 'the operation with the most files');
      assert.deepEqual(plan.files.map((f) => [f.path, f.basedOn]).sort(), [
        [
          'src/features/orders/cancel-order.schema.ts',
          'src/features/orders/create-order.schema.ts',
        ],
        ['src/features/orders/cancel-order.test.ts', 'src/features/orders/create-order.test.ts'],
        ['src/features/orders/cancel-order.ts', 'src/features/orders/create-order.ts'],
      ]);
      const main = plan.files.find((f) => f.path.endsWith('cancel-order.ts'))!.content;
      assert.match(main, /export async function cancelOrder/);
      assert.match(main, /CancelOrderSchema/);
      assert.match(main, /border: 1/, 'unrelated words are untouched');
      assert.deepEqual(plan.touchPoints.map((t) => `${t.file}:${t.line}`).sort(), [
        'src/features/orders/index.ts:1',
        'src/features/orders/routes.ts:1',
        'src/features/orders/routes.ts:2',
      ]);
      assert.match(
        plan.steps[0],
        /rewrite the business logic for cancel-order; never keep create-order's logic/,
      );
      assert.equal(
        operationPlan(s.db, s.projectId, s.repo, {
          feature: 'src/features/orders',
          name: 'list-archived',
          like: 'getOrders',
        }).sibling!.name,
        'get-orders',
      );
      assert.throws(
        () =>
          operationPlan(s.db, s.projectId, s.repo, {
            feature: 'src/features/orders',
            name: 'x',
            like: 'nope',
          }),
        /No operation nope.*found: create-order, get-orders/,
      );
      assert.throws(
        () => operationPlan(s.db, s.projectId, s.repo, {feature: '../elsewhere', name: 'x'}),
        /No feature folder/,
      );
      // A feature without operations falls back to the operation template.
      put(s, 'src/features/billing/index.ts', 'export {};\n');
      const first = operationPlan(s.db, s.projectId, s.repo, {
        feature: 'src/features/billing',
        name: 'pay-invoice',
      });
      assert.equal(first.template!.key, 'ts-operation');
      assert.match(first.warnings.join(), /no operation yet/);
      // Templates never write protected files.
      assert.throws(
        () => featurePlan(s.db, s.projectId, s.repo, {name: 'x', root: 'tests/acceptance/x'}),
        /may not write protected files/,
      );
    },
    ordersFeature,
  );
});

test('saving a feature as a template generalises its name and reproduces it for a new name', async () => {
  await project(
    null,
    (s) => {
      assert.throws(
        () => saveFeatureTemplate(s.db, s.projectId, s.repo, {folder: '../x', key: 'k1'}),
        /inside the project/,
      );
      const saved = saveFeatureTemplate(s.db, s.projectId, s.repo, {
        folder: 'src/features/orders',
        key: 'orders-shape',
      });
      assert.equal(saved.scaffold!.root, '{features}/{{pb:name}}');
      assert.ok(
        saved.scaffold!.files!.some((f) => f.path === 'create-order.ts'),
        'other names stay',
      );
      assert.ok(saved.scaffold!.appliesTo!.patterns!.includes('modular-feature-slices'));
      const plan = featurePlan(s.db, s.projectId, s.repo, {
        name: 'invoices',
        template: 'orders-shape',
      });
      assert.ok(plan.files.some((f) => f.path === 'src/features/invoices/routes.ts'));
      assert.match(
        plan.files.find((f) => f.path.endsWith('routes.ts'))!.content,
        /POST \/invoices/,
      );
      // Saving again makes a new version.
      assert.equal(
        saveFeatureTemplate(s.db, s.projectId, s.repo, {
          folder: 'src/features/orders',
          key: 'orders-shape',
        }).version,
        2,
      );
    },
    ordersFeature,
  );
});

test('a service starter runs the stack generator, then creates, links and hardens the project', async () => {
  await project(null, async (s) => {
    const parent = mkdtempSync(join(tmpdir(), 'pb-starter-'));
    try {
      const commands: string[] = [];
      const result = runStarter(
        s.db,
        {starter: 'node-fastify-service', name: 'Payments API', parent, feature: 'payments'},
        (command, cwd) => {
          commands.push(command);
          mkdirSync(join(cwd, 'payments-api'));
          writeFileSync(join(cwd, 'payments-api', 'package.json'), '{}');
          return {status: 0};
        },
      );
      assert.match(commands[0], /^mkdir payments-api && cd payments-api && npm init -y/);
      assert.equal(result.dir, join(parent, 'payments-api'));
      for (const f of [
        'tsconfig.json',
        'src/server.ts',
        'src/features/payments/payments.service.ts',
        'tests/acceptance',
      ]) {
        assert.ok(existsSync(join(result.dir, f)), f);
      }
      const file = JSON.parse(readFileSync(join(result.dir, '.personal-brain.json'), 'utf8'));
      assert.equal(file.projectId, result.projectId);
      assert.deepEqual(file.patterns, {architecture: 'modular-feature-slices@1'});
      assert.equal(hardeningState(s.db, result.projectId, result.dir).status, 'on');
      assert.throws(
        () =>
          runStarter(s.db, {starter: 'node-fastify-service', name: 'Payments API', parent}, () => ({
            status: 0,
          })),
        /already exists/,
      );
      assert.throws(
        () =>
          runStarter(s.db, {starter: 'node-fastify-service', name: 'Other', parent}, () => ({
            status: 1,
          })),
        /failed \(exit 1\); nothing else was changed/,
      );
      assert.ok(!existsSync(join(parent, 'other')));
    } finally {
      rmSync(parent, {recursive: true, force: true});
    }
  });
});

test('agents get plans, hints and a session line but cannot save templates or start services', async () => {
  await project(
    null,
    async (s) => {
      const plan = await callTool(s.db, 'brain_scaffold', {
        projectId: s.projectId,
        mode: 'operation',
        feature: 'src/features/orders',
        name: 'cancel-order',
        cwd: s.repo,
      });
      assert.ok(!plan.isError, JSON.stringify(plan));
      assert.match(plan.content[0].text, /create-order/);
      assert.match(
        scaffoldNote(s.db, s.projectId, s.repo),
        /New feature: mode "feature" \(template ts-feature-slice\)/,
      );
      const write = (file: string, session = 's1') =>
        scaffoldHint(
          s.db,
          s.projectId,
          s.repo,
          s.repo,
          'Write',
          {file_path: join(s.repo, file)},
          session,
        );
      assert.match(
        write('src/features/shipping/index.ts')!,
        /New feature folder src\/features\/shipping: call brain_scaffold/,
      );
      assert.equal(write('src/features/shipping/other.ts'), null, 'once per session');
      assert.match(
        write('src/features/orders/cancel-order.ts')!,
        /existing feature src\/features\/orders: brain_scaffold \{mode: "operation"/,
      );
      assert.equal(write('src/app2.ts'), null, 'only feature folders');
      assert.equal(
        await scaffoldCommand(s.db, ['save', 'src/features/orders', 'k'], s.repo, false),
        1,
      );
      assert.equal(
        await startCommand(s.db, ['node-fastify-service', 'x', '--in', '/tmp'], false),
        1,
      );
      const server = createBrainHttpServer(s.db);
      await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
      try {
        const {port} = server.address() as {port: number};
        const post = (path: string, headers: Record<string, string> = {}) =>
          fetch(`http://127.0.0.1:${port}${path}`, {
            method: 'POST',
            headers: {'content-type': 'application/json', ...headers},
            body: JSON.stringify({starter: 'x', folder: 'src/features/orders', key: 'k2'}),
          });
        assert.equal((await post('/api/starters/run')).status, 403);
        assert.equal((await post(`/api/projects/${s.projectId}/scaffolds/save`)).status, 403);
        const ok = await post(`/api/projects/${s.projectId}/scaffolds/save`, {
          origin: `http://127.0.0.1:${port}`,
          'sec-fetch-site': 'same-origin',
        });
        assert.equal(ok.status, 201);
      } finally {
        await new Promise((done) => server.close(done));
      }
    },
    ordersFeature,
  );
});

test('catalog links: hardening requires Quality control; patterns link structure styles and templates by language', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-links-'));
  const db = new BrainDB(join(dir, 'brain.sqlite'));
  try {
    seedGlobalStyles(db);
    installHardeningCatalog(db);
    installScaffoldCatalog(db);
    const rulesBefore = resolvePatterns(
      db,
      {architecture: 'modular-feature-slices@1'},
      dir,
    ).rules.map((r) => r.id);
    assert.ok(installCatalogLinks(db) > 0);
    assert.equal(installCatalogLinks(db), 0, 'runs once');
    const all = db.list({limit: 300});
    const byKey = (k: string) => all.find((r) => r.keyId === k)!;
    assert.deepEqual(byKey('project-hardening').requiredIds, [byKey('quality-control').id]);
    const mfs = byKey('modular-feature-slices');
    const link = (key: string) =>
      mfs.supportingLinks!.find((l) => l.recordId === byKey(key).id)?.when;
    assert.deepEqual(link('structure-backend-dotnet'), {languages: ['csharp']});
    assert.deepEqual(link('ts-feature-slice'), {
      activities: ['implement'],
      languages: ['typescript', 'javascript'],
    });
    assert.ok(
      byKey('mvvm').supportingLinks!.some(
        (l) => l.recordId === byKey('structure-frontend-mobile').id,
      ),
    );
    assert.deepEqual(
      resolvePatterns(db, {architecture: 'modular-feature-slices@1'}, dir).rules.map((r) => r.id),
      rulesBefore,
      'a pinned version enforces the same rules',
    );
  } finally {
    db.close();
    rmSync(dir, {recursive: true, force: true});
  }
});
