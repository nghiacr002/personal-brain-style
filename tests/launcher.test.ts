import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {
  commandLine,
  connectAgent,
  launcher,
  mcpAddArgs,
  forwardCodexEnv,
} from '../src/agents/launcher.ts';

const npx = '/Users/a/.npm/_npx/1a2b/node_modules/personal-brain-style/dist/src/agents';
const global = '/usr/local/lib/node_modules/personal-brain-style/dist/src/agents';

test('commands match how Personal Brain was installed', () => {
  assert.deepEqual(launcher(npx).argv, ['npx', '--yes', 'personal-brain-style']);
  assert.equal(commandLine(npx, false).cli, 'personal-brain');
  assert.equal(commandLine(npx, false).onPath, false);
  assert.ok(
    launcher(global)
      .argv[1].replaceAll('\\', '/')
      .endsWith('/usr/local/lib/node_modules/personal-brain-style/dist/scripts/run.mjs'),
  );
  const source = commandLine(undefined, true);
  assert.equal(source.mode, 'source');
  assert.match(source.npx, /^npx --yes personal-brain-style@\d/);
  assert.match(source.raw, /scripts[\\/]run\.mjs'? .*src[\\/]cli\.ts'?$/);
  // An npx copy registers MCP through npx, so clearing the npx cache cannot break it.
  assert.deepEqual(mcpAddArgs('codex', npx), [
    'mcp',
    'add',
    'personal-brain',
    '--',
    'npx',
    '--yes',
    'personal-brain-style',
    'mcp',
    'codex',
  ]);
});

test('connect installs hooks and registers MCP through the agent CLI; disconnect removes both', () => {
  const home = mkdtempSync(join(tmpdir(), 'pb-connect-'));
  const calls: string[][] = [];
  const run = (cmd: string, args: string[]) => {
    calls.push([cmd, ...args]);
    return {status: 0};
  };
  try {
    const steps = connectAgent('connect', 'claude', run, {home}, () => true);
    assert.ok(
      steps.every((s) => s.ok),
      JSON.stringify(steps),
    );
    assert.match(
      readFileSync(join(home, '.claude', 'settings.json'), 'utf8'),
      /personal-brain-style/,
    );
    assert.deepEqual(
      calls.map((c) => c.slice(0, 3)),
      [
        ['claude', 'mcp', 'remove'],
        ['claude', 'mcp', 'add'],
      ],
    );
    const missing = connectAgent('connect', 'codex', run, {home}, () => false);
    assert.equal(missing[1].ok, false);
    assert.match(missing[1].detail, /codex CLI not found.*Run: codex mcp add personal-brain/);
    assert.ok(connectAgent('disconnect', 'claude', run, {home}, () => true).every((s) => s.ok));
    assert.doesNotMatch(
      readFileSync(join(home, '.claude', 'settings.json'), 'utf8'),
      /personal-brain-style/,
    );
    assert.ok(connectAgent('connect', 'opencode', run, {home}).every((s) => s.ok));
    const config = join(home, '.codex', 'config.toml');
    writeFileSync(
      config,
      '[mcp_servers.personal-brain.tools.brain_get]\napproval_mode = "prompt"\n',
    );
    assert.ok(connectAgent('connect', 'codex', run, {home}, () => true).every((s) => s.ok));
    connectAgent('connect', 'codex', run, {home}, () => true);
    const toml = readFileSync(config, 'utf8');
    // The user's own setting is kept, the rest are added once, and write tools are not approved.
    assert.match(toml, /tools\.brain_get\]\napproval_mode = "prompt"/);
    assert.equal(toml.match(/approval_mode = "approve"/g)?.length, 4);
    assert.doesNotMatch(toml, /brain_remember|brain_feedback|brain_forget/);
  } finally {
    rmSync(home, {recursive: true, force: true});
  }
});

test('Codex passes PB_HOME and PB_PROJECT_ID to the MCP server, once, keeping a user value', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-codex-env-'));
  try {
    const file = join(dir, 'config.toml');
    // As written by "codex mcp add": the server table, followed by another table.
    writeFileSync(
      file,
      '[mcp_servers.personal-brain]\ncommand = "node"\nargs = ["cli.ts", "mcp", "codex"]\n\n[mcp_servers.personal-brain.tools.brain_get]\napproval_mode = "approve"\n',
    );
    assert.equal(forwardCodexEnv(file), true);
    assert.equal(forwardCodexEnv(file), false, 'added once');
    const toml = readFileSync(file, 'utf8');
    assert.match(
      toml,
      /^\[mcp_servers\.personal-brain\]\nenv_vars = \["PB_HOME","PB_PROJECT_ID"\]\ncommand/m,
    );
    assert.equal(toml.match(/env_vars/g)?.length, 1);
    writeFileSync(file, '[mcp_servers.personal-brain]\ncommand = "node"\nenv_vars = ["X"]\n');
    assert.equal(forwardCodexEnv(file), false, 'a value the user set is kept');
    writeFileSync(file, '[mcp_servers.other]\ncommand = "x"\n');
    assert.equal(forwardCodexEnv(file), false, 'no server table: nothing to change');
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});
