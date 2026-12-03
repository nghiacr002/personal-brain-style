import {existsSync, readFileSync, readdirSync, statSync} from 'node:fs';
import {homedir} from 'node:os';
import {isAbsolute, join, resolve} from 'node:path';
import type {BrainDB} from '../core/database.ts';
import {BrainError} from '../core/models.ts';
import {manageHookConfig} from './hook-install.ts';

/**
 * Claude Code keeps one configuration folder per account (CLAUDE_CONFIG_DIR). Hooks live in
 * <folder>/settings.json; user MCP servers live in ~/.claude.json for the default folder and in
 * <folder>/.claude.json for any other one. Each account is connected separately.
 */
export type ClaudeDir = {
  dir: string;
  label: string;
  source: 'default' | 'shell' | 'found' | 'added';
  exists: boolean;
  hooks: boolean;
  mcp: boolean;
};

const ADDED_KEY = 'claude-config-dirs';
const SHELL_FILES = ['.zshrc', '.zprofile', '.bashrc', '.bash_profile', '.profile'];
// alias name='... CLAUDE_CONFIG_DIR="$HOME/.claude-x" claude' and export CLAUDE_CONFIG_DIR=...
const CONFIG_DIR = /CLAUDE_CONFIG_DIR=(["']?)([^"'\s;]+)\1/;
const ALIAS = /^\s*alias\s+([\w.-]+)=/;

export const defaultClaudeDir = (home = homedir()) => join(home, '.claude');

export function isDefaultClaudeDir(dir: string, home = homedir()) {
  return resolve(dir) === resolve(defaultClaudeDir(home));
}

function expandHome(path: string, home: string) {
  return path.replace(/^(~|\$HOME|\$\{HOME\})(?=\/|$)/, home);
}

/** Folders named in uncommented shell aliases or exports, labelled with the alias name. */
export function shellClaudeDirs(home = homedir()): Array<{dir: string; label: string}> {
  const found: Array<{dir: string; label: string}> = [];
  for (const name of SHELL_FILES) {
    const file = join(home, name);
    if (!existsSync(file)) {
      continue;
    }
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const match = CONFIG_DIR.exec(line);
      if (!match || line.trimStart().startsWith('#')) {
        continue;
      }
      const dir = expandHome(match[2], home);
      if (isAbsolute(dir)) {
        found.push({dir: resolve(dir), label: ALIAS.exec(line)?.[1] || ''});
      }
    }
  }
  return found;
}

/** ~/.claude-* folders that Claude Code has used (it writes .claude.json there). */
function foundClaudeDirs(home: string) {
  try {
    return readdirSync(home)
      .filter((name) => name.startsWith('.claude-'))
      .map((name) => join(home, name))
      .filter((dir) => existsSync(join(dir, '.claude.json')));
  } catch {
    return [];
  }
}

export function addedClaudeDirs(db: BrainDB): string[] {
  const row = db.db.prepare('SELECT value FROM meta WHERE key=?').get(ADDED_KEY) as
    {value: string} | undefined;
  try {
    const list = row ? JSON.parse(row.value) : [];
    return Array.isArray(list) ? list.filter((d) => typeof d === 'string') : [];
  } catch {
    return [];
  }
}

function saveAdded(db: BrainDB, list: string[]) {
  db.db
    .prepare('INSERT OR REPLACE INTO meta(key,value) VALUES(?,?)')
    .run(ADDED_KEY, JSON.stringify(list));
}

/** Validates a folder typed by the user: an absolute path (~ allowed), not the home folder. */
export function normalizeClaudeDir(raw: unknown, home = homedir()): string {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 500 || raw.includes('\0')) {
    throw new BrainError('Enter the full path of a Claude config folder');
  }
  const dir = expandHome(raw.trim(), home);
  if (!isAbsolute(dir)) {
    throw new BrainError('Use a full path, for example ~/.claude-work');
  }
  const resolved = resolve(dir);
  if (resolved === resolve(home) || resolved === resolve('/')) {
    throw new BrainError('Choose the Claude config folder itself, not your home folder');
  }
  if (existsSync(resolved) && !statSync(resolved).isDirectory()) {
    throw new BrainError('That path is a file, not a folder');
  }
  return resolved;
}

export function addClaudeDir(db: BrainDB, raw: unknown, home = homedir()) {
  const dir = normalizeClaudeDir(raw, home);
  const list = addedClaudeDirs(db);
  if (!list.includes(dir)) {
    saveAdded(db, [...list, dir]);
  }
  return dir;
}

export function removeClaudeDir(db: BrainDB, raw: unknown, home = homedir()) {
  const dir = normalizeClaudeDir(raw, home);
  saveAdded(
    db,
    addedClaudeDirs(db).filter((d) => d !== dir),
  );
}

function hasMcp(file: string) {
  try {
    const config = JSON.parse(readFileSync(file, 'utf8')) as {mcpServers?: Record<string, unknown>};
    return !!config.mcpServers?.['personal-brain'];
  } catch {
    return false;
  }
}

export function claudeDirStatus(
  dir: string,
  label: string,
  source: ClaudeDir['source'],
  home = homedir(),
): ClaudeDir {
  const mcpFile = isDefaultClaudeDir(dir, home)
    ? join(home, '.claude.json')
    : join(dir, '.claude.json');
  let hooks = false;
  try {
    hooks = manageHookConfig('status', 'claude', {
      claudeFile: join(dir, 'settings.json'),
    }).installed;
  } catch {
    // An unreadable settings.json shows as not connected; connecting reports the parse error.
  }
  return {dir, label, source, exists: existsSync(dir), hooks, mcp: hasMcp(mcpFile)};
}

/** Every known Claude account: the default folder, shell aliases, used ~/.claude-* folders, added. */
export function claudeDirs(db: BrainDB, home = homedir()): ClaudeDir[] {
  const seen = new Map<string, {label: string; source: ClaudeDir['source']}>();
  const put = (dir: string, label: string, source: ClaudeDir['source']) => {
    const key = resolve(dir);
    const current = seen.get(key);
    if (!current) {
      seen.set(key, {label, source});
    } else if (!current.label && label) {
      current.label = label;
    }
  };
  put(defaultClaudeDir(home), 'Default', 'default');
  for (const {dir, label} of shellClaudeDirs(home)) {
    put(dir, label, 'shell');
  }
  for (const dir of foundClaudeDirs(home)) {
    put(dir, '', 'found');
  }
  for (const dir of addedClaudeDirs(db)) {
    put(dir, '', 'added');
  }
  return [...seen].map(([dir, {label, source}]) => claudeDirStatus(dir, label, source, home));
}
