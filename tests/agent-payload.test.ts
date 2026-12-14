import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {BrainDB} from '../src/core/database.ts';
import {seedGlobalStyles} from '../src/styles/global-style-seed.ts';
import {callTool} from '../src/agents/mcp.ts';
import {complianceInstructions} from '../src/instructions/compliance.ts';

// Claude Code refuses an MCP result over 25,000 tokens (about 100,000 characters) and hands the
// agent a file path instead. A typical development task must stay well under that.
const BUDGET = 80_000;

test('a prepared development task fits the agent budget, grouped and without bookkeeping', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-payload-'));
  const db = new BrainDB(join(dir, 'brain.sqlite'));
  try {
    seedGlobalStyles(db);
    const keys = ['software-design', 'development', 'coding-typescript', 'quality-control'];
    const ids = keys.map((k) => db.list({limit: 1000}).find((r) => r.keyId === k)!.id);
    const project = db.saveProject({
      name: 'Payload',
      description: '',
      assignments: ids.map((recordId) => ({recordId, override: null})),
    });
    const prepare = (threadId?: string) =>
      callTool(db, 'brain_prepare', {
        projectId: project.id,
        task: 'Implement a CLI flag',
        recordIds: ids,
        ...(threadId ? {threadId} : {}),
        context: {
          activity: 'implement',
          languages: ['typescript'],
          frameworks: [],
          targets: ['cli'],
        },
      }).then((r) => r.content[0].text);
    const text = await prepare('thread-a');
    assert.ok(text.length < BUDGET, `${text.length} characters`);
    assert.doesNotMatch(text, /\n {2}"/, 'compact JSON');
    const set = JSON.parse(text);
    for (const record of set.records) {
      for (const key of [
        'tags',
        'createdAt',
        'requirements',
        'reviewCriteria',
        'supportingLinks',
      ]) {
        assert.equal(key in record, false, `${record.title}: ${key}`);
      }
    }
    // brain_review evidence needs recordId, recordVersion and the item id: all still present.
    for (const group of set.requirementChecklist) {
      assert.ok(group.recordId && group.recordVersion && group.style && group.items.length);
      assert.ok(group.items.every((i: {id: string; recordId?: string}) => i.id && !i.recordId));
    }
    assert.equal(set.complianceInstructions, complianceInstructions, 'full rules first');
    const again = JSON.parse(await prepare('thread-a'));
    assert.match(again.complianceInstructions, /returned earlier in this thread/);
    assert.ok(again.complianceInstructions.length < 1000);
    assert.equal(
      JSON.parse(await prepare('thread-b')).complianceInstructions,
      complianceInstructions,
    );
    assert.equal(JSON.parse(await prepare()).complianceInstructions, complianceInstructions);
  } finally {
    db.close();
    rmSync(dir, {recursive: true, force: true});
  }
});
