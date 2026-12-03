import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {isAbsolute, join, relative, resolve} from 'node:path';
import type {BrainDB} from '../core/database.ts';
import {BrainError} from '../core/models.ts';
import {resolvePatterns} from './patterns.ts';

/**
 * Project hardening settings live in the repository's .personal-brain.json under "hardening".
 * The file is agent-writable, so only the copy the user approved (stored in Personal Brain)
 * is enforced, and any difference between the file and that copy fails the done gate.
 */
export type Hardening = {
  enabled: boolean;
  acceptanceDir: string;
  checkCommands: string[];
  fullCheckCommands: string[];
  protectedPaths: string[];
  holdoutDir: string | null;
  holdoutCommand: string | null;
  timeoutSeconds: number;
};

export const CONFIG_FILE = '.personal-brain.json';
/** Always protected; the user cannot remove these. */
export const ALWAYS_PROTECTED = [CONFIG_FILE, '.claude/**', '.codex/**', '.opencode/**'];
const FILE_KEYS = ['projectId', 'patterns', 'hardening'];
const HARDENING_KEYS = [
  'enabled',
  'acceptanceDir',
  'checkCommands',
  'fullCheckCommands',
  'protectedPaths',
  'holdoutDir',
  'holdoutCommand',
  'timeoutSeconds',
];

const misconfigured = (why: string) => new BrainError('hardening misconfigured: ' + why);

function relativePath(value: unknown, name: string) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > 300 ||
    isAbsolute(value) ||
    value.includes('\0') ||
    value.split(/[\\/]/).includes('..')
  ) {
    throw misconfigured(`${name} must be a path inside the project, without ".."`);
  }
  return value.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
}

function commands(value: unknown, name: string) {
  if (value === undefined) {
    return [];
  }
  if (
    !Array.isArray(value) ||
    value.length > 20 ||
    !value.every((c) => typeof c === 'string' && c.trim() && c.length <= 500)
  ) {
    throw misconfigured(`${name} must be a list of up to 20 commands`);
  }
  return value.map((c: string) => c.trim());
}

/** Validates the "hardening" section. root is the repository folder. */
export function parseHardening(raw: unknown, root: string): Hardening {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw misconfigured('"hardening" must be an object');
  }
  const x = raw as Record<string, unknown>;
  const unknown = Object.keys(x).find((k) => !HARDENING_KEYS.includes(k));
  if (unknown) {
    throw misconfigured(`unknown key "hardening.${unknown}"`);
  }
  if (typeof x.enabled !== 'boolean') {
    throw misconfigured('"enabled" must be true or false');
  }
  const acceptanceDir =
    x.acceptanceDir === undefined
      ? 'tests/acceptance'
      : relativePath(x.acceptanceDir, 'acceptanceDir');
  if (
    x.protectedPaths !== undefined &&
    (!Array.isArray(x.protectedPaths) || x.protectedPaths.length > 50)
  ) {
    throw misconfigured('protectedPaths must be a list of up to 50 paths');
  }
  const extra = ((x.protectedPaths as unknown[]) || []).map((p) =>
    relativePath(p, 'protectedPaths'),
  );
  let holdoutDir: string | null = null;
  if (x.holdoutDir !== undefined && x.holdoutDir !== null) {
    if (typeof x.holdoutDir !== 'string' || !x.holdoutDir.trim()) {
      throw misconfigured('holdoutDir must be a folder path or null');
    }
    holdoutDir = resolve(x.holdoutDir.replace(/^~(?=\/|$)/, homedir()));
    if (!isAbsolute(x.holdoutDir.replace(/^~/, '/'))) {
      throw misconfigured('holdoutDir must be a full path outside the project');
    }
    const inside = relative(resolve(root), holdoutDir);
    if (!inside || (!inside.startsWith('..') && !isAbsolute(inside))) {
      throw misconfigured('holdoutDir must be outside the project folder');
    }
  }
  const holdoutCommand =
    x.holdoutCommand === undefined || x.holdoutCommand === null
      ? null
      : commands([x.holdoutCommand], 'holdoutCommand')[0];
  if (holdoutDir && !holdoutCommand) {
    throw misconfigured(
      'holdoutCommand is required when holdoutDir is set (HOLDOUT_DIR is passed to it)',
    );
  }
  const timeoutSeconds = x.timeoutSeconds === undefined ? 600 : x.timeoutSeconds;
  if (
    !Number.isInteger(timeoutSeconds) ||
    (timeoutSeconds as number) < 10 ||
    (timeoutSeconds as number) > 3600
  ) {
    throw misconfigured('timeoutSeconds must be a whole number from 10 to 3600');
  }
  return {
    enabled: x.enabled,
    acceptanceDir,
    checkCommands: commands(x.checkCommands, 'checkCommands'),
    fullCheckCommands: commands(x.fullCheckCommands, 'fullCheckCommands'),
    protectedPaths: [...new Set([acceptanceDir + '/**', ...ALWAYS_PROTECTED, ...extra])],
    holdoutDir,
    holdoutCommand,
    timeoutSeconds: timeoutSeconds as number,
  };
}

type Sections = {patterns: unknown; hardening: unknown};

/** Reads the repository file; unknown top-level keys are rejected. */
export function readSections(root: string): Sections | null {
  let raw: string;
  try {
    raw = readFileSync(join(root, CONFIG_FILE), 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw misconfigured('cannot read ' + CONFIG_FILE);
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw misconfigured(CONFIG_FILE + ' is not valid JSON');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw misconfigured(CONFIG_FILE + ' must be a JSON object');
  }
  const unknown = Object.keys(data).find((k) => !FILE_KEYS.includes(k));
  if (unknown) {
    throw misconfigured(`unknown key "${unknown}" in ${CONFIG_FILE}`);
  }
  const d = data as Record<string, unknown>;
  return {patterns: d.patterns ?? null, hardening: d.hardening ?? null};
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonical);
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, canonical((value as Record<string, unknown>)[k])]),
    );
  }
  return value;
}

export const sectionsFingerprint = (s: Sections) =>
  createHash('sha256')
    .update(
      JSON.stringify(canonical({patterns: s.patterns ?? null, hardening: s.hardening ?? null})),
    )
    .digest('hex');

type Approval = {root: string; fingerprint: string; sections: Sections; approvedAt: string};
const approvalKey = (projectId: string) => 'hardening:' + projectId;

export function approval(db: BrainDB, projectId: string): Approval | null {
  const row = db.db.prepare('SELECT value FROM meta WHERE key=?').get(approvalKey(projectId)) as
    {value: string} | undefined;
  try {
    return row ? (JSON.parse(row.value) as Approval) : null;
  } catch {
    return null;
  }
}

/** User only (interactive CLI): stores the file's current sections as the enforced copy. */
export function approve(db: BrainDB, projectId: string, root: string) {
  const sections = readSections(root);
  if (!sections) {
    throw new BrainError(`No ${CONFIG_FILE} in ${root}`);
  }
  if (sections.hardening !== null) {
    parseHardening(sections.hardening, root);
  }
  if (sections.patterns !== null) {
    resolvePatterns(db, sections.patterns, root);
  }
  const value: Approval = {
    root: resolve(root),
    fingerprint: sectionsFingerprint(sections),
    sections,
    approvedAt: new Date().toISOString(),
  };
  db.db
    .prepare('INSERT OR REPLACE INTO meta(key,value) VALUES(?,?)')
    .run(approvalKey(projectId), JSON.stringify(value));
  db.audit('hardening.approve', projectId, value.fingerprint.slice(0, 16));
  return value;
}

/** Adds a default "hardening" section to the file (user only), keeping every other key. */
export function writeDefaultHardening(root: string, checkCommands: string[]) {
  const file = join(root, CONFIG_FILE);
  const data = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  if (data.hardening) {
    throw new BrainError('This project already has hardening settings in ' + CONFIG_FILE);
  }
  data.hardening = {
    enabled: true,
    acceptanceDir: 'tests/acceptance',
    checkCommands,
    fullCheckCommands: [],
    protectedPaths: [],
    holdoutDir: null,
  };
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n', {mode: 0o600});
  return data.hardening;
}

export type HardeningState =
  | {status: 'off'}
  /** patterns is the approved "patterns" choice (null: the default pattern). */
  | {status: 'on'; root: string; config: Hardening; patterns: unknown}
  /** config is what the guard still enforces: the approved copy, or the defaults. */
  | {status: 'misconfigured'; root: string; reason: string; config: Hardening};

const fallback = (root: string) => parseHardening({enabled: true}, root);

/** The enforced state for a project. root is where its .personal-brain.json was found, if any. */
export function hardeningState(db: BrainDB, projectId: string, root?: string): HardeningState {
  const approved = approval(db, projectId);
  const base = approved?.root || root;
  if (!base) {
    return {status: 'off'};
  }
  let enforced: Hardening | null = null;
  try {
    enforced = approved?.sections.hardening
      ? parseHardening(approved.sections.hardening, base)
      : null;
  } catch {
    enforced = null;
  }
  const bad = (reason: string): HardeningState => ({
    status: 'misconfigured',
    root: base,
    reason,
    config: enforced?.enabled ? enforced : fallback(base),
  });
  let sections: Sections | null;
  try {
    sections = readSections(base);
    if (sections?.hardening !== null && sections?.hardening !== undefined) {
      parseHardening(sections.hardening, base);
    }
  } catch (e) {
    return bad((e as Error).message);
  }
  if (!sections) {
    return enforced?.enabled
      ? bad(
          `${CONFIG_FILE} is missing from ${base}; restore it, then approve it with "personal-brain harden approve"`,
        )
      : {status: 'off'};
  }
  if (!approved) {
    return sections.hardening === null && sections.patterns === null
      ? {status: 'off'}
      : bad(
          'project configuration changed outside Personal Brain: review and approve it with "personal-brain harden approve"',
        );
  }
  if (sectionsFingerprint(sections) !== approved.fingerprint) {
    return bad(
      'project configuration changed outside Personal Brain: review and approve it with "personal-brain harden approve"',
    );
  }
  if (!enforced) {
    return approved.sections.hardening === null
      ? {status: 'off'}
      : bad('approved settings are invalid');
  }
  return enforced.enabled
    ? {status: 'on', root: base, config: enforced, patterns: approved.sections.patterns}
    : {status: 'off'};
}

/** Projects whose approved hardening covers folder: used when the link file has disappeared. */
export function hardenedProjectFor(db: BrainDB, folder: string): string | null {
  const rows = db.db
    .prepare("SELECT key, value FROM meta WHERE key LIKE 'hardening:%'")
    .all() as Array<{
    key: string;
    value: string;
  }>;
  for (const row of rows) {
    try {
      const a = JSON.parse(row.value) as Approval;
      const inside = relative(a.root, resolve(folder));
      const hardening = a.sections.hardening as {enabled?: unknown} | null;
      if (hardening?.enabled === true && !inside.startsWith('..') && !isAbsolute(inside)) {
        return row.key.slice('hardening:'.length);
      }
    } catch {
      // A damaged row protects nothing; approve again to repair it.
    }
  }
  return null;
}
