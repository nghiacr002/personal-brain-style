import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {BrainDB} from '../src/core/database.ts';
import {resolveInstructions} from '../src/instructions/resolve.ts';
import {prepareInstructions, checkInstructionSet} from '../src/instructions/instruction-set.ts';
import {commonStandard} from '../src/styles/development-standards.ts';
import {seedGlobalStyles, installCatalogAdditions} from '../src/styles/global-style-seed.ts';
import {matchSkill} from '../src/projects/skill-discovery.ts';
import {callTool} from '../src/agents/mcp.ts';
import {
  catalogUpgradePreview,
  applyCatalogUpgrade,
  fingerprint,
  surfaceFingerprint,
} from '../src/styles/catalog-upgrade.ts';
import {catalogBaseline, catalogSurfaceBaseline} from '../src/styles/catalog-baseline.ts';
import {globalStyleCatalog} from '../src/styles/global-style-catalog.ts';

function fixture() {
  const folder = mkdtempSync(join(tmpdir(), 'pb-boundary-')),
    db = new BrainDB(join(folder, 'db'));
  const record = (title: string, extra: object = {}) =>
    db.create({
      kind: 'preference',
      domain: 'coding',
      title,
      summary: title,
      content: title,
      tags: [],
      priority: 90,
      status: 'active',
      checks: [],
      backend: null,
      ...extra,
    });
  const project = (ids: string[]) =>
    db.saveProject({
      name: 'Test',
      description: '',
      assignments: ids.map((recordId) => ({recordId, override: null})),
    });
  return {
    db,
    record,
    project,
    close() {
      db.close();
      rmSync(folder, {recursive: true, force: true});
    },
  };
}

test('PB-01/PB-11 planning excludes conditional templates; unknown applicability stays unresolved', () => {
  const f = fixture();
  try {
    const template = f.record('Formal test plan', {domain: 'writing'}),
      style = f.record('Develop', {
        supportingLinks: [{recordId: template.id, when: {activities: ['test']}}],
      });
    const project = f.project([style.id]),
      args = {
        task: 'Plan changes',
        recordIds: [style.id],
        context: {activity: 'plan', formats: []},
      };
    assert.deepEqual(
      resolveInstructions(f.db, project.id, args).records.map((r) => r.id),
      [style.id],
    );
    assert.equal(
      resolveInstructions(f.db, project.id, {...args, context: {}}).unresolved.length,
      1,
    );
    assert.throws(
      () => prepareInstructions(f.db, project.id, {...args, context: {}}),
      /applicability/,
    );
    assert.equal(
      resolveInstructions(f.db, project.id, {...args, context: {activity: 'test'}}).records.length,
      2,
    );
  } finally {
    f.close();
  }
});
test('PB-02/PB-03 explicit format resolves conflicting defaults without ranking authority', () => {
  const f = fixture();
  try {
    f.db.saveDomain('Coding', 'coding', f.db.domains().find((d) => d.id === 'coding')!.name, true);
    const a = f.record('Draw', {
        preferences: [{key: 'diagram.format', value: 'drawio'}],
        requirements: [
          {id: 'req-source', type: 'artifact', extension: '.drawio', label: 'Editable source'},
        ],
      }),
      b = f.record('Mermaid', {preferences: [{key: 'diagram.format', value: 'mermaid'}]});
    const project = f.project([a.id, b.id]),
      args = {task: 'Draw diagram', recordIds: [a.id, b.id]};
    assert.equal(resolveInstructions(f.db, project.id, args).decisions[0].status, 'conflict');
    const resolved = resolveInstructions(f.db, project.id, {
      ...args,
      context: {formats: ['mermaid'], preferences: [{key: 'diagram.format', value: 'mermaid'}]},
    });
    assert.equal(resolved.decisions[0].source, 'task');
    assert.deepEqual(
      resolved.records.map((r) => r.id),
      [b.id],
    );
    assert.equal(resolved.requirementChecklist.length, 0);
  } finally {
    f.close();
  }
});
test('PB-04/PB-12 optional skills do not block preparation; unconditional requirements cannot be skipped', async () => {
  const f = fixture();
  try {
    const r = f.record('Work', {
        requirements: [{id: 'req-proof', label: 'Evidence', type: 'manual'}],
        skillBindings: [
          {
            name: 'renderer',
            when: {formats: ['drawio']},
            required: false,
            fallback: 'Author source and report rendering not verified',
          },
        ],
      }),
      p = f.project([r.id]);
    const set = prepareInstructions(f.db, p.id, {
      task: 'Work',
      recordIds: [r.id],
      context: {formats: []},
    });
    assert.equal(
      set.requirementChecklist.find((r) => r.id === 'binding-1')?.applicability,
      'not_applicable',
    );
    const report = await callTool(f.db, 'brain_review', {
      projectId: p.id,
      instructionSetId: set.instructionSetId,
      evidence: [
        {
          recordId: r.id,
          recordVersion: r.version,
          requirementId: 'req-proof',
          status: 'not_applicable',
          note: 'Skip',
        },
      ],
    });
    assert.ok('isError' in report);
    const honest = JSON.parse(
      (
        await callTool(f.db, 'brain_review', {
          projectId: p.id,
          instructionSetId: set.instructionSetId,
        })
      ).content[0].text,
    );
    assert.equal(honest.status, 'not_verified');
  } finally {
    f.close();
  }
});
test('PB-05 requesting host avoids unrelated agent skill copies', () => {
  const skills = [
    {
      id: 'a',
      name: 'renderer',
      description: '',
      scope: 'agent' as const,
      agent: 'codex',
      file: '/a',
      digest: 'a',
    },
    {
      id: 'b',
      name: 'renderer',
      description: '',
      scope: 'agent' as const,
      agent: 'claude',
      file: '/b',
      digest: 'b',
    },
  ];
  // Codex and Claude each load their own copy, so differing copies are not ambiguous.
  assert.equal(matchSkill('renderer', skills).status, 'available');
  assert.equal(matchSkill('renderer', skills, 'codex').skills[0].id, 'a');
  // A shared copy that differs from Claude's plugin copy: Claude uses its own, Codex the shared one.
  const shared = [
    {...skills[1], file: '/x/plugins/cache/b'},
    {...skills[0], agent: 'shared', file: '/c', digest: 'c'},
  ];
  assert.equal(matchSkill('renderer', shared).status, 'available');
  assert.equal(matchSkill('renderer', shared, 'claude').skills[0].id, 'b');
  assert.equal(matchSkill('renderer', shared, 'codex').skills[0].file, '/c');
  // Two different copies one agent loads stay ambiguous.
  assert.equal(
    matchSkill('renderer', [...shared, {...skills[0], file: '/d', digest: 'd'}]).status,
    'ambiguous',
  );
  assert.equal(matchSkill('renderer', skills, 'chatgpt').status, 'missing');
});
test('PB-06/PB-07 read-only resolution matches preparation and rejects changed context', async () => {
  const f = fixture();
  try {
    const r = f.record('Work'),
      p = f.project([r.id]),
      args = {task: 'Work', recordIds: [r.id], context: {activity: 'implement', formats: []}};
    const before = f.db.db.prepare('SELECT count(*) n FROM meta').get()!.n;
    const remote = JSON.parse(
      (await callTool(f.db, 'brain_resolve', {...args, projectId: p.id})).content[0].text,
    );
    assert.equal(f.db.db.prepare('SELECT count(*) n FROM meta').get()!.n, before);
    const set = prepareInstructions(f.db, p.id, args);
    // The MCP view is slimmed for agents; the same records at the same versions.
    const versions = (records: {id: string; version: number}[]) =>
      records.map((x) => [x.id, x.version]);
    assert.deepEqual(versions(remote.records), versions(set.records));
    assert.throws(
      () =>
        checkInstructionSet(f.db, p.id, {
          instructionSetId: set.instructionSetId,
          context: {activity: 'plan'},
        }),
      /context differs .*\(activity: "plan", prepared "implement"\)\. Omit context/,
    );
    // Case, order and a reworded task are not differences (they failed most Codex reviews).
    const ok = checkInstructionSet(f.db, p.id, {
      instructionSetId: set.instructionSetId,
      task: 'Review the work',
      context: {activity: 'Implement', formats: []},
    });
    assert.equal(ok.task, 'Work');
    const typed = prepareInstructions(f.db, p.id, {
      ...args,
      context: {activity: 'review', languages: ['typescript', 'sql']},
    });
    assert.doesNotThrow(() =>
      checkInstructionSet(f.db, p.id, {
        instructionSetId: typed.instructionSetId,
        context: {languages: ['SQL', 'TypeScript']},
      }),
    );
  } finally {
    f.close();
  }
});
test('PB-08 legacy references persist; contracts reject unknown conditions and cross-project links', () => {
  const f = fixture();
  try {
    const legacy = f.record('Legacy', {externalSkills: ['old-skill (when needed)']}),
      p = f.project([legacy.id]);
    const copy = f.db.personalizeRecord(
      p.id,
      legacy.id,
      {content: 'Private'},
      legacy.version,
      p.version,
    );
    assert.equal(copy.sourceVersion, legacy.version);
    assert.deepEqual(copy.externalSkills, legacy.externalSkills);
    assert.throws(
      () =>
        f.record('Invalid', {supportingLinks: [{recordId: copy.id, when: {activity: ['test']}}]}),
      /Unknown/,
    );
    assert.throws(
      () =>
        f.record('Leak', {supportingLinks: [{recordId: copy.id, when: {activities: ['test']}}]}),
      /another project/,
    );
  } finally {
    f.close();
  }
});
test('PB-09 catalog upgrades preserve personal edits and private copies', () => {
  const f = fixture();
  try {
    seedGlobalStyles(f.db);
    const r = f.db.list({limit: 300}).find((r) => r.keyId === 'development')!;
    f.db.update(r.id, {content: 'My own workflow'}, r.version);
    const proposal = catalogUpgradePreview(f.db).find((p) => p.id === r.id)!;
    assert.equal(proposal.eligible, false);
    assert.throws(() => applyCatalogUpgrade(f.db, r.id, proposal.version), /personal edits/);
    assert.equal(f.db.get(r.id)!.content, 'My own workflow');
    // Replacing is explicit; the edited version stays in history.
    const replaced = applyCatalogUpgrade(f.db, r.id, proposal.version, true);
    assert.notEqual(replaced.content, 'My own workflow');
    assert.equal(replaced.version, proposal.version + 1);
    assert.ok(
      f.db
        .history(r.id)
        .some((h: {snapshot: {content: string}}) => h.snapshot.content === 'My own workflow'),
    );
  } finally {
    f.close();
  }
});
test('an unedited copy of any released version can upgrade; every catalog style is fingerprinted', () => {
  // Regression: the baseline held one old release, so unedited beta installs never upgraded.
  for (const r of globalStyleCatalog) {
    assert.ok(
      catalogBaseline[r.keyId!]?.includes(fingerprint(r)),
      `${r.keyId}: run node scripts/run.mjs scripts/catalog-baseline.mjs`,
    );
  }
  const f = fixture();
  try {
    seedGlobalStyles(f.db);
    const r = f.db.list({limit: 300}).find((r) => r.keyId === 'performance-scaling')!;
    // Simulate an install that still holds an earlier released version of this style.
    const earlier = f.db.update(r.id, {content: 'Earlier released wording'}, r.version);
    catalogBaseline[r.keyId!].push(fingerprint(earlier));
    try {
      const proposal = catalogUpgradePreview(f.db).find((p) => p.id === r.id)!;
      assert.equal(proposal.eligible, true);
      applyCatalogUpgrade(f.db, r.id, proposal.version);
      assert.match(f.db.get(r.id)!.content, /CONNECTIONS AND POOLS/);
    } finally {
      catalogBaseline[r.keyId!].pop();
    }
  } finally {
    f.close();
  }
});
test('PB-01 catalog development no longer requires formal test documents during planning', () => {
  const f = fixture();
  try {
    seedGlobalStyles(f.db);
    const r = f.db.list({limit: 300}).find((r) => r.keyId === 'development')!,
      p = f.project([r.id]);
    const resolved = resolveInstructions(f.db, p.id, {
      task: 'Plan change',
      recordIds: [r.id],
      context: {activity: 'plan', formats: []},
    });
    assert.ok(
      !resolved.records.some((r) => r.keyId === 'doc-test' || r.keyId === 'quality-assurance'),
    );
    assert.ok(!r.content.includes('METHOD\n'));
  } finally {
    f.close();
  }
});

test('PB-09 reviewed catalog update is versioned, preserves private copies, and rolls back on conflicts', () => {
  const f = fixture();
  try {
    const legacy = JSON.parse(
      readFileSync(new URL('./fixtures/legacy-coding-preference.json', import.meta.url), 'utf8'),
    );
    f.db.saveDomain('Engineering standards');
    f.db.create(commonStandard);
    const original = f.db.create(legacy),
      p = f.project([original.id]);
    const privateCopy = f.db.personalizeRecord(
      p.id,
      original.id,
      {content: 'Personal project choice'},
      original.version,
      p.version,
    );
    const preview = catalogUpgradePreview(f.db).find((p) => p.id === original.id)!;
    assert.equal(preview.eligible, true);
    const upgraded = applyCatalogUpgrade(f.db, original.id, preview.version);
    assert.equal(upgraded.version, original.version + 1);
    assert.equal(upgraded.compatibility, true);
    assert.deepEqual(upgraded.requiredIds, [f.db.styleByKey('development')!.id]);
    assert.equal(f.db.get(privateCopy.id)!.content, 'Personal project choice');
    assert.equal(f.db.get(privateCopy.id)!.sourceVersion, original.version);
    assert.throws(() => applyCatalogUpgrade(f.db, original.id, preview.version), /changed/);
    f.db.restore(original.id, original.version, upgraded.version);
    assert.equal(f.db.get(original.id)!.content, original.content);
    const blocker = f.record('Additional required rule');
    const restored = f.db.get(original.id)!;
    f.db.update(restored.id, {requiredIds: [blocker.id]}, restored.version);
    assert.equal(catalogUpgradePreview(f.db).find((p) => p.id === original.id)!.eligible, false);
  } finally {
    f.close();
  }
});

test('conditional alternatives do not conflict before applicability is evaluated', () => {
  const f = fixture();
  try {
    const a = f.record('First format', {domain: 'writing'}),
      b = f.record('Second format', {domain: 'writing'});
    const root = f.record('Work', {
      supportingLinks: [
        {recordId: a.id, when: {formats: ['markdown']}},
        {recordId: b.id, when: {formats: ['html']}},
      ],
    });
    const p = f.project([root.id]);
    const resolved = resolveInstructions(f.db, p.id, {
      task: 'Write',
      recordIds: [root.id],
      context: {formats: ['html']},
    });
    assert.deepEqual(
      resolved.records.map((r) => r.id),
      [b.id, root.id],
    );
  } finally {
    f.close();
  }
});

test('project-private structured choices precede global defaults', () => {
  const f = fixture();
  try {
    f.db.saveDomain('Coding', 'coding', f.db.domains().find((d) => d.id === 'coding')!.name, true);
    const a = f.record('Global', {preferences: [{key: 'verbosity', value: 'brief'}]}),
      b = f.record('Other', {preferences: [{key: 'verbosity', value: 'detailed'}]});
    const p = f.project([a.id, b.id]);
    const local = f.db.personalizeRecord(
      p.id,
      b.id,
      {content: 'Project preference'},
      b.version,
      p.version,
    );
    const resolved = resolveInstructions(f.db, p.id, {task: 'Work', recordIds: [a.id, local.id]});
    assert.equal(resolved.decisions[0].value, 'detailed');
    assert.equal(resolved.decisions[0].source, 'project');
  } finally {
    f.close();
  }
});

test('discovery reports selection evidence and excludes unrelated literal queries', () => {
  const f = fixture();
  try {
    seedGlobalStyles(f.db);
    const irrelevant = ['hello there', 'what is 2 plus 2', 'zzqxv'];
    const falsePositives = irrelevant.flatMap((task) => f.db.discover(task));
    assert.equal(falsePositives.length, 0);
    const named = f.db.discover('doc-hld')[0];
    assert.equal(named.keyId, 'doc-hld');
    assert.ok(named.matches.some((m) => m.field === 'key'));
    assert.ok(named.matchReason);
  } finally {
    f.close();
  }
});

test('reviews are recorded under the reviewing agent so styles can be compared per agent', async () => {
  const f = fixture();
  try {
    const r = f.record('Agent split'),
      p = f.project([r.id]);
    for (const host of ['codex', undefined]) {
      await callTool(f.db, 'brain_review', {
        projectId: p.id,
        task: 'Work',
        recordIds: [r.id],
        ...(host ? {host} : {}),
      });
    }
    const agents = f.db.db
      .prepare("SELECT agent FROM trace_events WHERE event_type='compliance.review' ORDER BY rowid")
      .all()
      .map((row) => (row as {agent: string}).agent);
    assert.deepEqual(agents, ['codex', 'unknown']);
    assert.ok('isError' in (await callTool(f.db, 'brain_review', {projectId: p.id, host: 'x'})));
  } finally {
    f.close();
  }
});

test('an existing library gets the delivery plan template, agent roles links it, and later upgrades still apply', () => {
  const f = fixture();
  const all = () => f.db.list({limit: 300});
  const key = 'agent-roles-claude-lead-codex-worker';
  try {
    seedGlobalStyles(f.db);
    // Simulate a library from before this release: no template, agent roles without the link.
    const template = all().find((r) => r.keyId === 'doc-delivery-plan')!;
    let roles = all().find((r) => r.keyId === key)!;
    roles = f.db.update(
      roles.id,
      {content: 'Earlier released wording', supportingLinks: []},
      roles.version,
    );
    f.db.db.prepare('DELETE FROM records WHERE id=?').run(template.id);
    f.db.db.prepare("DELETE FROM meta WHERE key='global_style_catalog_delivery_plan_v1'").run();
    assert.equal(installCatalogAdditions(f.db), 1);
    const added = all().find((r) => r.keyId === 'doc-delivery-plan')!;
    assert.deepEqual(added.requiredIds, [all().find((r) => r.keyId === 'writing')!.id]);
    assert.match(added.content, /WORK ITEMS AND IDS/);
    assert.match(added.content, /Where we are/);
    catalogBaseline[key].push(fingerprint(roles));
    try {
      const first = catalogUpgradePreview(f.db).find((p) => p.id === roles.id)!;
      assert.equal(first.eligible, true);
      const upgraded = applyCatalogUpgrade(f.db, roles.id, first.version);
      // Every released supporting link is restored, mapped from style keys to this library's ids.
      const byKey = (k: string) => all().find((r) => !r.projectId && r.keyId === k)!.id;
      assert.deepEqual(
        upgraded.supportingLinks,
        globalStyleCatalog
          .find((r) => r.keyId === key)!
          .supportingLinks!.map((l) => ({...l, recordId: byKey(l.recordId)})),
      );
      assert.ok(upgraded.supportingLinks!.some((l) => l.recordId === added.id));
      assert.match(
        upgraded.content,
        /Tracking status\. The delivery plan is where people see progress/,
      );
      // Regression: a style holding its released supporting links stayed blocked as "personal".
      const again = f.db.update(roles.id, {content: 'Earlier released wording'}, upgraded.version);
      const second = catalogUpgradePreview(f.db).find((p) => p.id === roles.id)!;
      assert.equal(second.eligible, true, 'released supporting links do not block an upgrade');
      assert.equal(second.version, again.version);
    } finally {
      catalogBaseline[key].pop();
    }
  } finally {
    f.close();
  }
});

test('an upgrade that reverses a link drops the old back-link instead of failing on a cycle', () => {
  const f = fixture();
  const style = (key: string) => f.db.list({limit: 300}).find((r) => r.keyId === key)!;
  try {
    seedGlobalStyles(f.db);
    // A library from before the release: doc-html requires writing, writing does not require doc-html.
    let writing = style('writing');
    writing = f.db.update(
      writing.id,
      {content: 'Earlier wording', requiredIds: [style('quality-control').id]},
      writing.version,
    );
    const html = style('doc-html');
    f.db.update(html.id, {requiredIds: [writing.id]}, html.version);
    const upgraded = applyCatalogUpgrade(f.db, writing.id, writing.version, true);
    assert.ok(upgraded.requiredIds!.includes(html.id));
    assert.deepEqual(style('doc-html').requiredIds, []);
  } finally {
    f.close();
  }
});
test('an edited summary or tags count as personal edits, not release content', () => {
  // Regression: an approved lesson rewrote a summary and added tags; the update dialog called the
  // copy "unedited release content" and applying it would have removed them silently.
  for (const r of globalStyleCatalog) {
    assert.ok(
      catalogSurfaceBaseline[r.keyId!]?.includes(surfaceFingerprint(r)),
      `${r.keyId}: run node scripts/run.mjs scripts/catalog-baseline.mjs`,
    );
  }
  const f = fixture();
  try {
    seedGlobalStyles(f.db);
    const r = f.db.list({limit: 300}).find((r) => r.keyId === 'performance-scaling')!;
    const edited = f.db.update(
      r.id,
      {summary: 'Learned summary', tags: [...r.tags, 'post-deploy verification']},
      r.version,
    );
    const proposal = catalogUpgradePreview(f.db).find((p) => p.id === r.id)!;
    assert.equal(proposal.eligible, false);
    assert.match(proposal.before, /post-deploy verification/);
    assert.match(proposal.before, /Learned summary/);
    assert.throws(() => applyCatalogUpgrade(f.db, r.id, edited.version), /personal edits/);
    // The user can still choose to replace their edits; the old version stays in history.
    applyCatalogUpgrade(f.db, r.id, edited.version, true);
    assert.equal(f.db.get(r.id)!.summary, r.summary);
  } finally {
    f.close();
  }
});
test('a copy still holding the summary and tags it was installed with stays upgradable', () => {
  const f = fixture();
  try {
    seedGlobalStyles(f.db);
    const r = f.db.list({limit: 300}).find((r) => r.keyId === 'performance-scaling')!;
    // Simulate a release that changed only the tags after this copy was installed.
    const release = globalStyleCatalog.find((x) => x.keyId === r.keyId)!;
    const saved = release.tags;
    release.tags = [...saved, 'new-release-tag'];
    try {
      const proposal = catalogUpgradePreview(f.db).find((p) => p.id === r.id)!;
      assert.equal(proposal.eligible, true);
    } finally {
      release.tags = saved;
    }
  } finally {
    f.close();
  }
});

test('a release that changes only supporting links reaches unedited copies, not personal ones', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-links-upgrade-'));
  const db = new BrainDB(join(dir, 'brain.sqlite'));
  try {
    seedGlobalStyles(db);
    assert.deepEqual(catalogUpgradePreview(db), []);
    const dev = db.list({limit: 300}).find((r) => r.keyId === 'development')!;
    const id = (key: string) => db.list({limit: 300}).find((r) => r.keyId === key)!.id;
    // An earlier catalog version linked logging and performance for api and worker targets only.
    const older = ['logging-tracing', 'performance-scaling'].map((key) => ({
      recordId: id(key),
      when: {targets: ['api', 'worker']},
    }));
    const old = db.update(dev.id, {supportingLinks: older}, dev.version);
    const row = catalogUpgradePreview(db).find((r) => r.id === dev.id);
    assert.equal(row?.eligible, true, 'links-only release change is offered as an update');
    applyCatalogUpgrade(db, dev.id, old.version);
    assert.deepEqual(
      db.get(dev.id)!.supportingLinks!.find((l) => l.recordId === id('logging-tracing'))!.when
        .targets,
      [
        'api',
        'worker',
        'service',
        'backend',
        'server',
        'daemon',
        'function',
        'desktop',
        'mobile',
        'web',
      ],
    );
    // A link set no release had is a personal edit.
    const now = db.get(dev.id)!;
    db.update(
      dev.id,
      {supportingLinks: [{recordId: id('git'), when: {activities: ['review']}}]},
      now.version,
    );
    assert.equal(catalogUpgradePreview(db).find((r) => r.id === dev.id)?.eligible, false);
  } finally {
    db.close();
    rmSync(dir, {recursive: true, force: true});
  }
});
