import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  chmodSync,
  renameSync,
  unlinkSync,
} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {homedir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {launcher} from './launcher.ts';

export type Agent = 'claude' | 'codex' | 'opencode';
export type InstallOptions = {
  home?: string;
  claudeFile?: string;
  /** One Claude account's CLAUDE_CONFIG_DIR; hooks go to its settings.json. */
  claudeConfigDir?: string;
  codexFile?: string;
  opencodeFile?: string;
  node?: string;
  entry?: string;
  platform?: NodeJS.Platform;
};
const HOOK_ID = 'personal-brain-style';

function shellQuote(value: string) {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}
// Explicit paths (tests, custom installs) win; otherwise agents start Personal Brain the way this copy was installed.
function baseArgv(opts: InstallOptions) {
  if (opts.node || opts.entry) {
    return [
      opts.node || process.execPath,
      resolve(dirname(fileURLToPath(import.meta.url)), '../../scripts/run.mjs'),
      opts.entry || resolve(dirname(fileURLToPath(import.meta.url)), '../cli.ts'),
    ];
  }
  return launcher().argv;
}
export function hookCommand(
  agent: Agent,
  phase: 'session' | 'prompt' | 'tool' | 'gate' | 'done' | 'subagent',
  opts: InstallOptions = {},
) {
  const base = baseArgv(opts);
  if ((opts.platform || process.platform) === 'win32') {
    const quote = (value: string) => "'" + value.replaceAll("'", "''") + "'";
    const script =
      '& ' + [...base, 'hook', agent, phase].map(quote).join(' ') + '; exit $LASTEXITCODE';
    return (
      'powershell.exe -NoProfile -NonInteractive -EncodedCommand ' +
      Buffer.from(script, 'utf16le').toString('base64')
    );
  }
  return `${base.map(shellQuote).join(' ')} hook ${agent} ${phase}`;
}
type JsonObject = Record<string, unknown>;
type HookConfig = JsonObject & {hooks?: Record<string, unknown>};

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null;
}
function load(file: string): HookConfig {
  if (!existsSync(file)) {
    return {};
  }
  const content = JSON.parse(readFileSync(file, 'utf8'));
  if (!content || typeof content !== 'object' || Array.isArray(content)) {
    throw new Error(`Invalid configuration ${file}`);
  }
  return content;
}
function ensureHooks(config: HookConfig): Record<string, unknown> {
  if (!config.hooks) {
    config.hooks = {};
  }
  if (typeof config.hooks !== 'object' || Array.isArray(config.hooks)) {
    throw new Error('Invalid hooks structure');
  }
  return config.hooks;
}
function own(entry: unknown): boolean {
  return isObject(entry) && entry.statusMessage === HOOK_ID;
}
// Own commands are tagged with a benign statusMessage to make safe removal deterministic.
function stripOwn(config: HookConfig) {
  const hooks = ensureHooks(config);
  for (const event of [
    'SessionStart',
    'UserPromptSubmit',
    'PostToolUse',
    'PreToolUse',
    'Stop',
    'SubagentStart',
  ]) {
    const list = hooks[event];
    if (!Array.isArray(list)) {
      continue;
    }
    const remaining = list
      .map((group: unknown) => {
        if (!isObject(group) || !Array.isArray(group.hooks)) {
          return group;
        }
        return {...group, hooks: group.hooks.filter((h: unknown) => !own(h))};
      })
      .filter(
        (group: unknown) => !isObject(group) || !Array.isArray(group.hooks) || group.hooks.length,
      );
    if (remaining.length) {
      hooks[event] = remaining;
    } else {
      delete hooks[event];
    }
  }
  if (!Object.keys(hooks).length) {
    delete config.hooks;
  }
}
function add(config: HookConfig, agent: Agent, opts: InstallOptions) {
  const hooks = ensureHooks(config);
  for (const [event, phase] of [
    ['SessionStart', 'session'],
    ['UserPromptSubmit', 'prompt'],
    ['PostToolUse', 'tool'],
    ['PreToolUse', 'gate'],
    ['Stop', 'done'],
    ['SubagentStart', 'subagent'],
  ] as const) {
    const handler: JsonObject = {
      type: 'command',
      command: hookCommand(agent, phase, opts),
      statusMessage: HOOK_ID,
      timeout: 10,
    };
    if (agent === 'claude') {
      const base = baseArgv(opts);
      handler.command = base[0];
      handler.args = [...base.slice(1), 'hook', agent, phase];
    }
    if (agent === 'codex') {
      handler.additionalContextLimit = 2500;
    }
    const groups = hooks[event] || [];
    // Only edits and Personal Brain loads start the hook; other tool calls stay free.
    const group: JsonObject = {hooks: [handler]};
    // Pre-tool: Claude's style gate plus project hardening's guard; Codex only needs the guard.
    if (phase === 'gate') {
      handler.timeout = 5;
      group.matcher =
        agent === 'claude' ? 'Edit|Write|MultiEdit|NotebookEdit|Bash' : 'Bash|apply_patch';
      delete handler.additionalContextLimit;
    }
    // Project hardening's done gate; it returns at once in projects without hardening.
    if (phase === 'done') {
      handler.timeout = 3660;
      delete handler.additionalContextLimit;
    }
    if (phase === 'tool') {
      handler.timeout = 5;
      delete handler.additionalContextLimit;
      group.matcher = 'Edit|Write|MultiEdit|NotebookEdit|apply_patch|mcp__personal-brain__.*';
    }
    if (!Array.isArray(groups)) {
      throw new Error('Invalid hooks structure');
    }
    groups.push(group);
    hooks[event] = groups;
  }
}
function save(file: string, data: JsonObject) {
  mkdirSync(dirname(file), {recursive: true, mode: 0o700});
  if (existsSync(file)) {
    copyFileSync(file, `${file}.personal-brain-backup-${Date.now()}`);
  }
  const tmp = `${file}.personal-brain-tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', {mode: 0o600});
  chmodSync(tmp, 0o600);
  renameSync(tmp, file);
}

// OpenCode has no shell hooks: one managed plugin registers the MCP server (config hook)
// and injects the same session/prompt context the other agents receive from their hooks.
const OPENCODE_MARKER = '// personal-brain-style managed plugin';
export function opencodePlugin(opts: InstallOptions = {}) {
  const command = baseArgv(opts);
  return `${OPENCODE_MARKER}
// Reinstalling Personal Brain hooks overwrites this file; remove it with: personal-brain hooks remove opencode
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
const COMMAND = ${JSON.stringify(command)};
function hook(phase, input) {
  return new Promise(done => {
    let out = "";
    const child = spawn(COMMAND[0], [...COMMAND.slice(1), "hook", "opencode", phase], { stdio: ["pipe", "pipe", "ignore"] });
    const timer = setTimeout(() => child.kill(), 10000);
    child.stdout.on("data", chunk => { out += chunk; });
    child.on("error", () => { clearTimeout(timer); done(""); });
    child.on("close", () => { clearTimeout(timer); try { done(JSON.parse(out).hookSpecificOutput.additionalContext || ""); } catch { done(""); } });
    child.stdin.end(JSON.stringify(input));
  });
}
// Whether a .personal-brain.json above dir turns hardening on; unreadable settings count as on.
function hardenedHere(dir) {
  for (let d = dir; ; d = dirname(d)) {
    try { return JSON.parse(readFileSync(join(d, ".personal-brain.json"), "utf8"))?.hardening?.enabled === true; }
    catch (e) { if (e.code !== "ENOENT") return true; }
    if (dirname(d) === d) return false;
  }
}
function decide(input) {
  return new Promise(done => {
    let out = "";
    const child = spawn(COMMAND[0], [...COMMAND.slice(1), "hook", "opencode", "gate"], { stdio: ["pipe", "pipe", "ignore"] });
    const timer = setTimeout(() => { child.kill(); done("Project hardening could not check this action in time; report BLOCKED."); }, 10000);
    child.stdout.on("data", chunk => { out += chunk; });
    child.on("error", () => { clearTimeout(timer); done(hardenedHere(input.cwd) ? "Personal Brain could not start its project hardening guard, so this action is blocked; report BLOCKED." : ""); });
    child.on("close", () => { clearTimeout(timer); try { const r = out.trim() ? JSON.parse(out).hookSpecificOutput : null; done(r && r.permissionDecision === "deny" ? r.permissionDecisionReason : ""); } catch { done("Project hardening could not read its guard result; report BLOCKED."); } });
    child.stdin.end(JSON.stringify(input));
  });
}
function afterTool(input) {
  return new Promise(done => {
    let out = "";
    const child = spawn(COMMAND[0], [...COMMAND.slice(1), "hook", "opencode", "tool"], { stdio: ["pipe", "pipe", "ignore"] });
    const timer = setTimeout(() => { child.kill(); done(""); }, 10000);
    child.stdout.on("data", chunk => { out += chunk; });
    child.on("error", () => { clearTimeout(timer); done(""); });
    child.on("close", () => { clearTimeout(timer); try { const r = out.trim() ? JSON.parse(out) : {}; done(r.reason || (r.hookSpecificOutput && r.hookSpecificOutput.additionalContext) || ""); } catch { done(""); } });
    child.stdin.end(JSON.stringify(input));
  });
}
const PersonalBrain = async ({ directory }) => {
  const sessions = new Map();
  const calls = new Map();
  return {
    config: async config => {
      config.mcp ??= {};
      config.mcp["personal-brain"] ??= { type: "local", command: [...COMMAND, "mcp", "opencode"], enabled: true };
    },
    "chat.message": async (input, output) => {
      const prompt = output.parts.filter(part => part.type === "text" && !part.synthetic).map(part => part.text).join("\\n");
      const state = sessions.get(input.sessionID) || {};
      if (state.startup === undefined) state.startup = await hook("session", { cwd: directory, session_id: input.sessionID });
      state.prompt = prompt ? await hook("prompt", { cwd: directory, session_id: input.sessionID, prompt }) : "";
      sessions.set(input.sessionID, state);
    },
    // Project hardening's guard: a denied tool call throws, with the reason, before it runs.
    "tool.execute.before": async (input, output) => {
      const reason = await decide({ cwd: directory, session_id: input.sessionID, tool_name: input.tool, tool_input: output.args || {} });
      if (reason) throw new Error(reason);
      if (input.callID) calls.set(input.callID, output.args || {});
    },
    // Code pattern rules broken by an edit are appended to the tool result the model reads.
    "tool.execute.after": async (input, output) => {
      const args = calls.get(input.callID) || {};
      calls.delete(input.callID);
      if (!/brain_(get|prepare)$|^(edit|write|patch)$/.test(input.tool || "")) return;
      const text = await afterTool({ cwd: directory, session_id: input.sessionID, tool_name: input.tool, tool_input: args });
      if (text && output && typeof output.output === "string") output.output += "\\n\\n" + text;
    },
    "experimental.chat.system.transform": async (input, output) => {
      const state = input.sessionID && sessions.get(input.sessionID);
      if (!state) return;
      for (const text of [state.startup, state.prompt]) if (text) output.system.push(text);
    },
  };
};
// V1 uses server(); V2 uses setup() and ignores the legacy hooks.
export default {
  id: "personal-brain",
  server: PersonalBrain,
  async setup(ctx) {
    const hooks = await PersonalBrain({ directory: ctx.location.directory });
    await ctx.mcp.transform(editor => {
      if (!editor.get("personal-brain")) editor.set("personal-brain", {
        type: "local", command: [...COMMAND, "mcp", "opencode"],
        cwd: ctx.location.directory, disabled: false, protocol: "legacy",
      });
    });
    await ctx.session.hook("prompt", async event => {
      await hooks["chat.message"]({ sessionID: event.sessionID }, {
        parts: [{ type: "text", text: event.prompt.text || "" }],
      });
    });
    await ctx.session.hook("context", async event => {
      const output = { system: [] };
      await hooks["experimental.chat.system.transform"]({ sessionID: event.sessionID }, output);
      event.system.push(...output.system.map(text => ({ type: "text", text })));
    });
  },
};
`;
}
function manageOpencode(action: 'install' | 'remove' | 'status', opts: InstallOptions) {
  const file =
    opts.opencodeFile ||
    join(opts.home || homedir(), '.config', 'opencode', 'plugins', 'personal-brain.js');
  const current = existsSync(file) ? readFileSync(file, 'utf8') : null;
  if (current !== null && !current.startsWith(OPENCODE_MARKER)) {
    throw new Error(`Refusing to modify ${file}: it is not managed by Personal Brain`);
  }
  const installed = current !== null;
  if (action === 'status') {
    return {agent: 'opencode' as const, file, installed, changed: false};
  }
  if (action === 'remove') {
    if (installed) {
      unlinkSync(file);
    }
    return {agent: 'opencode' as const, file, installed: false, changed: installed};
  }
  const next = opencodePlugin(opts);
  if (current !== next) {
    mkdirSync(dirname(file), {recursive: true, mode: 0o700});
    writeFileSync(file, next, {mode: 0o600});
  }
  return {agent: 'opencode' as const, file, installed: true, changed: current !== next};
}

export function manageHookConfig(
  action: 'install' | 'remove' | 'status',
  agent: Agent,
  opts: InstallOptions = {},
) {
  if (agent === 'opencode') {
    return manageOpencode(action, opts);
  }
  const home = opts.home || homedir();
  const file =
    agent === 'claude'
      ? opts.claudeFile || join(opts.claudeConfigDir || join(home, '.claude'), 'settings.json')
      : opts.codexFile || join(home, '.codex', 'hooks.json');
  const config = load(file);
  const previous = JSON.stringify(config);
  const installed = ['SessionStart', 'UserPromptSubmit'].some(
    (event) =>
      Array.isArray(config.hooks?.[event]) &&
      config.hooks[event].some(
        (group: unknown) => isObject(group) && Array.isArray(group.hooks) && group.hooks.some(own),
      ),
  );
  if (action === 'status') {
    return {agent, file, installed, changed: false};
  }
  stripOwn(config);
  if (action === 'install') {
    add(config, agent, opts);
  }
  const changed = previous !== JSON.stringify(config);
  if (changed) {
    save(file, config);
  }
  return {agent, file, installed: action === 'install', changed};
}
