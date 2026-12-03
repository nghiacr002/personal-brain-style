import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {BrainDB} from '../src/core/database.ts';
import {
  addClaudeDir,
  claudeDirs,
  normalizeClaudeDir,
  removeClaudeDir,
  shellClaudeDirs,
} from '../src/agents/claude-dirs.ts';
import {connectAgent} from '../src/agents/launcher.ts';

function withHome(cb: (home: string, db: BrainDB) => void) {
  const home = mkdtempSync(join(tmpdir(), 'pb-claude-dirs-'));
  const db = new BrainDB(join(home, 'brain.sqlite'));
  try {
    cb(home, db);
  } finally {
    db.close();
    rmSync(home, {recursive: true, force: true});
  }
}

test('Claude accounts come from shell aliases, used ~/.claude-* folders and added folders', () =>
  withHome((home, db) => {
    writeFileSync(
      join(home, '.zshrc'),
      [
        '#alias old=\'CLAUDE_CONFIG_DIR="$HOME/.claude-old" claude\'',
        "alias claude-default='env -u CLAUDE_CONFIG_DIR claude'",
        'alias claude-catalyst=\'CLAUDE_CONFIG_DIR="$HOME/.claude-catalyst" claude\'',
        "alias claude3='CLAUDE_CONFIG_DIR=~/.claude-3 claude'",
      ].join('\n'),
    );
    // Used by Claude (has .claude.json), not in any alias.
    mkdirSync(join(home, '.claude-work'));
    writeFileSync(join(home, '.claude-work', '.claude.json'), '{}');
    // Another tool's folder: no .claude.json, so it is not an account.
    mkdirSync(join(home, '.claude-flow'));
    assert.deepEqual(shellClaudeDirs(home), [
      {dir: join(home, '.claude-catalyst'), label: 'claude-catalyst'},
      {dir: join(home, '.claude-3'), label: 'claude3'},
    ]);
    addClaudeDir(db, '~/.claude-extra', home);
    addClaudeDir(db, '~/.claude-extra', home);
    const accounts = claudeDirs(db, home);
    assert.deepEqual(
      accounts.map((a) => [a.dir.slice(home.length), a.label, a.source, a.exists]),
      [
        ['/.claude', 'Default', 'default', false],
        ['/.claude-catalyst', 'claude-catalyst', 'shell', false],
        ['/.claude-3', 'claude3', 'shell', false],
        ['/.claude-work', '', 'found', true],
        ['/.claude-extra', '', 'added', false],
      ],
    );
    removeClaudeDir(db, join(home, '.claude-extra'), home);
    assert.equal(claudeDirs(db, home).length, 4);
    assert.throws(() => normalizeClaudeDir('relative/dir', home), /full path/);
    assert.throws(() => normalizeClaudeDir('~', home), /not your home folder/);
    assert.throws(() => normalizeClaudeDir('', home), /full path/);
  }));

test('each account reports its own hooks and MCP registration', () =>
  withHome((home, db) => {
    const work = join(home, '.claude-work');
    mkdirSync(work);
    // The default account keeps user MCP servers in ~/.claude.json; others inside their folder.
    writeFileSync(join(home, '.claude.json'), JSON.stringify({mcpServers: {'personal-brain': {}}}));
    writeFileSync(join(work, '.claude.json'), JSON.stringify({mcpServers: {}}));
    const calls: Array<{args: string[]; env?: NodeJS.ProcessEnv}> = [];
    const run = (_cmd: string, args: string[], o: object) => {
      calls.push({args, env: (o as {env?: NodeJS.ProcessEnv}).env});
      return {status: 0};
    };
    const steps = connectAgent('connect', 'claude', run, {home, claudeConfigDir: work}, () => true);
    assert.ok(
      steps.every((s) => s.ok),
      JSON.stringify(steps),
    );
    assert.match(readFileSync(join(work, 'settings.json'), 'utf8'), /personal-brain-style/);
    // Both the remove and the add run against this account only.
    assert.deepEqual(
      calls.map((c) => c.env?.CLAUDE_CONFIG_DIR),
      [work, work],
    );
    // The default folder means no CLAUDE_CONFIG_DIR, even when the shell has one set.
    calls.length = 0;
    process.env.CLAUDE_CONFIG_DIR = work;
    try {
      connectAgent(
        'connect',
        'claude',
        run,
        {home, claudeConfigDir: join(home, '.claude')},
        () => true,
      );
    } finally {
      delete process.env.CLAUDE_CONFIG_DIR;
    }
    assert.deepEqual(
      calls.map((c) => c.env?.CLAUDE_CONFIG_DIR),
      [undefined, undefined],
    );
    const status = Object.fromEntries(
      claudeDirs(db, home).map((a) => [a.dir.slice(home.length), [a.hooks, a.mcp]]),
    );
    assert.deepEqual(status, {'/.claude': [true, true], '/.claude-work': [true, false]});
  }));
