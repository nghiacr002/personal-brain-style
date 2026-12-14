import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {BrainDB} from '../src/core/database.ts';

const app = resolve('src/cli.ts');
const runner = resolve('scripts/run.mjs');
const style = (title: string) => ({
  kind: 'preference',
  domain: 'coding',
  title,
  summary: 'S',
  content: 'C',
  tags: [],
  priority: 50,
  status: 'active',
  checks: [],
  backend: null,
});

test('CLI exports are complete: no silent caps, project records included', {timeout: 60000}, () => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-export-'));
  try {
    const db = new BrainDB(join(dir, 'brain.sqlite'));
    for (let i = 0; i < 305; i++) {
      db.create(style(`Shared ${i}`));
    }
    const project = db.saveProject({name: 'P', description: '', assignments: []});
    db.createProjectStyle(
      project.id,
      {domain: 'coding', title: 'Project only', summary: 'S', content: 'C'},
      project.version,
    );
    for (let i = 0; i < 205; i++) {
      db.addFeedback({rating: 'accepted', note: `note ${i}`});
    }
    for (let i = 0; i < 510; i++) {
      db.trace({agent: 'test', channel: 'mcp', eventType: 'mcp.brain_get', outcome: 'success'});
    }
    db.close();
    const run = (...args: string[]) => {
      const out = spawnSync(process.execPath, [runner, app, ...args], {
        cwd: dir,
        env: {...process.env, PB_HOME: dir},
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      });
      assert.equal(out.status, 0, out.stderr);
      return JSON.parse(out.stdout);
    };
    const library = run('export');
    const titles = library.records.map((r: {title: string}) => r.title);
    // The CLI also seeds its built-in records on start; count only ours.
    assert.equal(titles.filter((t: string) => t.startsWith('Shared ')).length, 305);
    assert.ok(titles.includes('Project only'));
    assert.equal(library.feedback.length, 205);
    assert.equal(run('trace', 'export').length, 510);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});
