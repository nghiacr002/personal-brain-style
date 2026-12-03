import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {BrainDB} from '../src/core/database.ts';
import {projectLessons, startupContext} from '../src/agents/hooks.ts';

function withDb(cb: (db: BrainDB) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'pb-lessons-'));
  const db = new BrainDB(join(dir, 'brain.sqlite'));
  try {
    cb(db);
  } finally {
    db.close();
    rmSync(dir, {recursive: true, force: true});
  }
}
const remember = (db: BrainDB, projectId: string | null, title: string, type?: unknown) =>
  db.capture({
    action: 'remember',
    rating: 'correction',
    note: 'User corrected it',
    projectId,
    proposedContent: `Content for ${title}`,
    proposal: {title, type},
  });

test('per-project save-at-once applies only to that project while the global mode asks', () =>
  withDb((db) => {
    const p = db.saveProject({name: 'P', description: '', assignments: []});
    const q = db.saveProject({name: 'Q', description: '', assignments: []});
    db.saveLearningSettings({
      mode: 'suggest',
      retentionDays: 90,
      pausedProjects: [],
      explicitProjects: [p.id],
    });
    assert.deepEqual(db.learningSettings().explicitProjects, [p.id]);
    assert.equal(remember(db, p.id, 'In P').feedback!.status, 'accepted');
    assert.equal(remember(db, q.id, 'In Q').feedback!.status, 'pending');
    assert.equal(remember(db, null, 'Global').feedback!.status, 'pending');
    // Older callers omit the list; it must survive their save.
    db.saveLearningSettings({mode: 'suggest', retentionDays: 90, pausedProjects: []});
    assert.deepEqual(db.learningSettings().explicitProjects, [p.id]);
    db.saveLearningSettings({mode: 'off', retentionDays: 90, pausedProjects: []});
    assert.equal(remember(db, p.id, 'Off').recorded, false);
    assert.throws(
      () =>
        db.saveLearningSettings({
          mode: 'suggest',
          retentionDays: 90,
          pausedProjects: [],
          explicitProjects: ['missing'],
        }),
      /not found|Project/i,
    );
    db.deleteWithPreview('project', p.id, db.deletionPreview('project', p.id).fingerprint);
    assert.deepEqual(db.learningSettings().explicitProjects, []);
  }));

test('pitfalls and terms are project-only tagged styles', () =>
  withDb((db) => {
    const p = db.saveProject({name: 'P', description: '', assignments: []});
    db.saveLearningSettings({mode: 'explicit', retentionDays: 90, pausedProjects: []});
    assert.throws(() => remember(db, null, 'No project', 'pitfall'), /project-only/);
    assert.throws(() => remember(db, p.id, 'Bad', 'note'), /pitfall or term/);
    const f = remember(db, p.id, 'Ran prettier on index.html', 'pitfall').feedback!;
    assert.equal(f.status, 'accepted');
    const record = db.get(f.recordId!)!;
    assert.equal(record.projectId, p.id);
    assert.deepEqual(record.tags, ['remembered', 'pitfall']);
    const plain = remember(db, p.id, 'Plain preference').feedback!;
    assert.deepEqual(db.get(plain.recordId!)!.tags, ['remembered']);
  }));

test('session start lists active project lessons within budget, never for other projects', () =>
  withDb((db) => {
    const p = db.saveProject({name: 'P', description: '', assignments: []});
    const q = db.saveProject({name: 'Q', description: '', assignments: []});
    db.saveLearningSettings({mode: 'explicit', retentionDays: 90, pausedProjects: []});
    assert.equal(projectLessons(db, p.id), '');
    const pit = remember(db, p.id, 'Ran prettier on index.html', 'pitfall').feedback!;
    remember(db, p.id, 'AEC', 'term');
    const block = projectLessons(db, p.id);
    assert.match(block, /MISTAKES TO AVOID[\s\S]*- Ran prettier on index.html: Content for/);
    assert.match(block, /GLOSSARY[\s\S]*- AEC: Content for AEC/);
    assert.ok(startupContext(db, p.id).includes('Ran prettier on index.html'));
    assert.equal(projectLessons(db, q.id), '');
    assert.equal(projectLessons(db), '');
    // The agent relays "forget this"; the project must keep resolving afterwards.
    const forgot = db.capture({
      action: 'forget',
      rating: 'rejected',
      note: 'User asked',
      recordId: pit.recordId,
      projectId: p.id,
    }).feedback!;
    assert.equal(forgot.status, 'accepted');
    assert.doesNotMatch(projectLessons(db, p.id), /prettier/);
    for (let i = 0; i < 40; i++) {
      remember(db, p.id, `Term number ${i} with a fairly long name`, 'term');
    }
    const full = projectLessons(db, p.id);
    assert.ok(full.length < 2000, `block is ${full.length} chars`);
    assert.match(full, /more: brain_discover/);
  }));

test('"My Behavior" is the default capability, and a user deletion survives reopening', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-general-'));
  const path = join(dir, 'brain.sqlite');
  try {
    const db = new BrainDB(path);
    // Simulate a library seeded by an older release, which deleted "general".
    db.db.prepare("DELETE FROM domains WHERE id='general'").run();
    db.db.prepare("INSERT INTO meta(key,value) VALUES('deleted-domain:general','1')").run();
    db.db.prepare("DELETE FROM meta WHERE key='my_behavior_capability_v1'").run();
    db.close();
    const upgraded = new BrainDB(path);
    const general = upgraded.domains().find((d) => d.id === 'general');
    assert.deepEqual(general, {id: 'general', name: 'My Behavior', combinable: true});
    const p = upgraded.saveProject({name: 'P', description: '', assignments: []});
    upgraded.saveLearningSettings({mode: 'explicit', retentionDays: 90, pausedProjects: []});
    const f = remember(upgraded, p.id, 'Answer briefly').feedback!;
    assert.equal(upgraded.get(f.recordId!)!.domain, 'general');
    assert.equal(
      upgraded.create({
        kind: 'preference',
        title: 'No capability given',
        summary: 's',
        content: 'c',
        tags: [],
        priority: 50,
        status: 'active',
        checks: [],
        backend: null,
      } as never).domain,
      'general',
    );
    upgraded.deleteWithPreview(
      'domain',
      'general',
      upgraded.deletionPreview('domain', 'general').fingerprint,
    );
    upgraded.close();
    const reopened = new BrainDB(path);
    assert.equal(reopened.hasDomain('general'), false);
    reopened.close();
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});
