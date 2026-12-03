import {configureDesktop} from './agents/desktop-install.ts';
import {spawnSync} from 'node:child_process';
import {chmodSync} from 'node:fs';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {BrainDB, defaultHome, dbPath} from './core/database.ts';
import {seedGlobalStyles, installCatalogAdditions} from './styles/global-style-seed.ts';
import {createBrainHttpServer} from './server/http.ts';
import {autoLearnFromProjects, LEARNING_CHECK_MINUTES} from './instructions/project-learning.ts';
import {syncExports} from './projects/handoff.ts';
import {mcpMain, MCP_PROTOCOL_VERSION} from './agents/mcp.ts';
import {executeHook, simulateHook} from './agents/hooks.ts';
import {manageHookConfig} from './agents/hook-install.ts';
import {connectAgent, mcpAddArgs, shellJoin} from './agents/launcher.ts';
import {normalizeClaudeDir} from './agents/claude-dirs.ts';
import {hardenCommand, patternCommand} from './hardening/cli.ts';
import {installHardeningCatalog} from './hardening/catalog.ts';
import {installCatalogLinks, installScaffoldCatalog} from './scaffold/catalog.ts';
import {scaffoldCommand, startCommand} from './scaffold/cli.ts';
import {unreachableHook} from './hardening/hook.ts';

const scriptPath = resolve(fileURLToPath(import.meta.url));
const runnerPath = resolve(dirname(scriptPath), '../scripts/run.mjs');
const arg = process.argv[2] || 'serve';
// The benchmark's "without" condition: the same agent with Personal Brain's hooks silent.
if (arg === 'hook' && process.env.PB_BENCH_BASELINE === '1') {
  if (process.argv[3] === 'codex' && process.argv[4] === 'done') {
    process.stdout.write('{}\n');
  }
  process.exit(0);
}
let db: BrainDB;
let seeded: number;
try {
  db = new BrainDB();
  seeded = seedGlobalStyles(db);
  installCatalogAdditions(db);
  installHardeningCatalog(db);
  installScaffoldCatalog(db);
  installCatalogLinks(db);
} catch (e) {
  // Project hardening fails closed when Personal Brain itself cannot open.
  if (arg === 'hook' && unreachableHook(process.argv[4], e)) {
    process.exit(0);
  }
  throw e;
}
if (arg === 'desktop') {
  const action = process.argv[3] || 'preview';
  const options: {file?: string; projectId?: string; dataDir: string} = {dataDir: defaultHome()};
  try {
    for (let i = 4; i < process.argv.length; i += 2) {
      const flag = process.argv[i],
        value = process.argv[i + 1];
      if (!value || value.startsWith('--') || !['--config', '--project'].includes(flag)) {
        throw new Error('Use --project ID or --config PATH');
      }
      if (flag === '--project') {
        db.project(value);
        options.projectId = value;
      } else {
        options.file = value;
      }
    }
    console.log(JSON.stringify(configureDesktop(action, options), null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  } finally {
    db.close();
  }
} else if (arg === 'mcp') {
  if (['claude', 'codex', 'opencode'].includes(process.argv[3] || '')) {
    process.env.PB_AGENT = process.argv[3];
  }
  if (process.argv[3] === 'chatgpt' && !process.argv[4]) {
    throw new Error('ChatGPT requires an explicit project ID: mcp chatgpt <projectId>');
  }
  await mcpMain(db, process.argv[3] === 'chatgpt' ? process.argv[4] : undefined);
  db.close();
} else if (arg === 'chatgpt-connect') {
  const project = db.project(process.argv[3] || '');
  db.close();
  const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
  const command = [process.execPath, runnerPath, scriptPath, 'mcp', 'chatgpt', project.id]
    .map(quote)
    .join(' ');
  console.log('Connecting ChatGPT to ' + project.name + ' (read-only).');
  const child = spawnSync(
    'bash',
    [resolve(dirname(scriptPath), '../scripts/connect-chatgpt.sh'), command],
    {stdio: 'inherit', env: process.env},
  );
  if (child.error) {
    console.error(child.error.message);
  }
  process.exitCode = child.status ?? 1;
} else if (arg === 'serve' || arg === 'setup') {
  const port = Number(process.env.PB_PORT || 4177);
  const server = createBrainHttpServer(db);
  // Learning runs by itself while the app is open: compare projects whenever their styles change.
  const learn = () => {
    try {
      autoLearnFromProjects(db);
    } catch (e) {
      console.error('Automatic learning check failed:', e instanceof Error ? e.message : e);
    }
  };
  setTimeout(learn, 30_000).unref();
  setInterval(learn, LEARNING_CHECK_MINUTES * 60_000).unref();
  // Opted-in rule files follow style changes within a minute.
  setInterval(() => {
    for (const r of syncExports(db)) {
      console.log(r.error ? `Could not update ${r.path}: ${r.error}` : `Updated ${r.path}`);
    }
  }, 60_000).unref();
  server.listen(port, '127.0.0.1', () => {
    console.log(
      `\n  Personal Brain — Personal Style Studio\n  http://127.0.0.1:${port}\n  Data: ${dbPath()}\n`,
    );
  });
  process.once('SIGINT', () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
  });
} else if (arg === 'hook') {
  const agent = process.argv[3];
  const phase = process.argv[4];
  if (
    !['claude', 'codex', 'opencode'].includes(agent) ||
    !['session', 'prompt', 'tool', 'gate', 'done'].includes(phase)
  ) {
    console.error('Usage: hook claude|codex|opencode session|prompt|tool|gate|done');
    process.exitCode = 2;
  } else {
    executeHook(
      db,
      agent as 'claude' | 'codex' | 'opencode',
      phase as 'session' | 'prompt' | 'tool' | 'gate' | 'done',
    );
  }
  db.close();
} else if (arg === 'connect' || arg === 'disconnect') {
  // One step per agent: hooks or plugin, plus MCP registration through the agent's own CLI.
  const target = process.argv[3] || '';
  // A Claude account other than the default: --config-dir, else the shell's CLAUDE_CONFIG_DIR.
  const flag = process.argv.indexOf('--config-dir');
  const configDir = flag > 0 ? process.argv[flag + 1] : process.env.CLAUDE_CONFIG_DIR;
  if (!['claude', 'codex', 'opencode', 'all'].includes(target) || (flag > 0 && !configDir)) {
    console.error(`Usage: ${arg} claude|codex|opencode|all [--config-dir <Claude config folder>]`);
    process.exitCode = 2;
  } else {
    const claudeConfigDir = configDir ? normalizeClaudeDir(configDir) : undefined;
    for (const agent of target === 'all'
      ? (['claude', 'codex', 'opencode'] as const)
      : [target as 'claude' | 'codex' | 'opencode']) {
      for (const step of connectAgent(arg, agent, undefined, {claudeConfigDir})) {
        console.log(`${step.ok ? '✓' : '✗'} ${agent} ${step.step}: ${step.detail}`);
        if (!step.ok) {
          process.exitCode = 1;
        }
      }
    }
  }
  if (arg === 'connect' && !process.exitCode) {
    console.log(
      'Restart ' +
        (target === 'all' ? 'each agent' : target) +
        ' to load Personal Brain.' +
        (['codex', 'all'].includes(target)
          ? ' In Codex, open /hooks and trust the Personal Brain hooks.'
          : ''),
    );
  }
  db.close();
} else if (arg === 'hooks') {
  const action = process.argv[3] || 'status';
  const agents = process.argv[4] || 'both';
  if (
    !['install', 'remove', 'status'].includes(action) ||
    !['claude', 'codex', 'opencode', 'both', 'all'].includes(agents)
  ) {
    console.error('Usage: hooks install|remove|status [claude|codex|opencode|both|all]');
    process.exitCode = 2;
  } else {
    const agentGroups: Record<string, string[]> = {
      both: ['claude', 'codex'],
      all: ['claude', 'codex', 'opencode'],
    };
    for (const agent of agentGroups[agents] ?? [agents]) {
      const result = manageHookConfig(
        action as 'install' | 'remove' | 'status',
        agent as 'claude' | 'codex' | 'opencode',
      );
      console.log(JSON.stringify(result));
    }
  }
  db.close();
} else if (arg === 'preview') {
  const agent = process.argv[3] || 'claude';
  const phase = process.argv[4] || 'session';
  const task = process.argv.slice(5).join(' ');
  if (!['claude', 'codex', 'opencode'].includes(agent) || !['session', 'prompt'].includes(phase)) {
    console.error('Usage: preview claude|codex|opencode session|prompt [task]');
    process.exitCode = 2;
  } else {
    console.log(
      simulateHook(db, agent as 'claude' | 'codex' | 'opencode', phase as 'session' | 'prompt', {
        prompt: task,
      }),
    );
  }
  db.close();
} else if (arg === 'seed') {
  console.log(`Added ${seeded} global library records. Existing changes preserved.`);
  db.close();
} else if (arg === 'trace') {
  const action = process.argv[3] || 'stats';
  if (action === 'stats') {
    console.log(JSON.stringify(db.traceStats(), null, 2));
  } else if (action === 'demo') {
    console.log(`Added ${db.seedTraceDemo()} marked demonstration events`);
  } else if (action === 'clear-demo') {
    console.log(`Deleted ${db.clearTraceDemo()} demonstration events`);
  } else if (action === 'export') {
    console.log(
      JSON.stringify(
        db.listTrace({includeDemo: process.argv.includes('--demo'), limit: 500}),
        null,
        2,
      ),
    );
  } else {
    console.error('Usage: trace stats|demo|clear-demo|export [--demo]');
    process.exitCode = 2;
  }
  db.close();
} else if (arg === 'doctor') {
  console.log(
    JSON.stringify(
      {
        node: process.version,
        nodeSupported: Number(process.versions.node.split('.')[0]) >= 22,
        db: dbPath(),
        dataDir: defaultHome(),
        summary: db.summary(),
        supportedMcpVersions: [MCP_PROTOCOL_VERSION],
        delivery: db.deliveryHealth(),
        toolProxyEnabled: process.env.PB_ENABLE_TOOL_PROXY === '1',
        mcpRegistration: {
          claude: shellJoin(['claude', ...mcpAddArgs('claude')]),
          codex: shellJoin(['codex', ...mcpAddArgs('codex')]),
          opencode: 'personal-brain connect opencode (the plugin registers the MCP server)',
        },
        connect: 'personal-brain connect claude|codex|opencode|all [--config-dir <folder>]',
      },
      null,
      2,
    ),
  );
  db.close();
} else if (arg === 'scaffold' || arg === 'start') {
  try {
    process.exitCode =
      arg === 'start'
        ? await startCommand(db, process.argv.slice(3))
        : await scaffoldCommand(db, process.argv.slice(3));
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  }
  db.close();
} else if (arg === 'pattern') {
  try {
    process.exitCode = await patternCommand(db, process.argv[3] || 'list', process.argv[4]);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  }
  db.close();
} else if (arg === 'harden') {
  try {
    process.exitCode = await hardenCommand(db, process.argv[3] || 'status');
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  }
  db.close();
} else if (arg === 'bootstrap') {
  console.log(db.bootstrap());
  db.close();
} else if (arg === 'export') {
  console.log(
    JSON.stringify(
      {
        schema: 'personal-brain-style/1',
        exportedAt: new Date().toISOString(),
        records: db.list({limit: 300}),
        projects: db.projects(),
        feedback: db.listFeedback(),
      },
      null,
      2,
    ),
  );
  db.close();
} else if (arg === 'backup') {
  const file = process.argv[3];
  if (!file) {
    console.error('Usage: npm run cli -- backup /absolute/path/brain-backup.sqlite');
    process.exitCode = 2;
  } else {
    const location = resolve(file);
    db.db.prepare('VACUUM INTO ?').run(location);
    chmodSync(location, 0o600);
    console.log(`Consistent SQLite backup saved to ${location}`);
  }
  db.close();
} else {
  console.error(
    'Usage: npm start | npm run mcp | npm run seed | npm run cli -- doctor|bootstrap|export|backup|trace|hooks|hook|preview|harden|pattern|scaffold|start',
  );
  db.close();
  process.exitCode = 2;
}
