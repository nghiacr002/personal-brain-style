import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import type {BrainDB} from '../core/database.ts';
import {BrainError} from '../core/models.ts';
import {
  approval,
  approve,
  CONFIG_FILE,
  hardeningState,
  parseHardening,
  readSections,
  sectionsFingerprint,
} from './config.ts';
import {finalCheck, lastGate} from './gate.ts';
import {acceptanceLocks, lockAcceptance} from './lock.ts';
import {patternCatalog, resolvePatterns} from './patterns.ts';

/** User actions from the app. The HTTP layer only allows them from the app's own page. */

function projectRoot(db: BrainDB, projectId: string) {
  db.project(projectId);
  const stored = db.db
    .prepare('SELECT value FROM meta WHERE key=?')
    .get('repository:' + projectId) as {value: string} | undefined;
  const root = approval(db, projectId)?.root || stored?.value;
  if (!root) {
    throw new BrainError('Link this project to its repository folder first (Repository setup).');
  }
  return root;
}

export function hardeningOverview(db: BrainDB, projectId: string) {
  const root = projectRoot(db, projectId);
  const state = hardeningState(db, projectId, root);
  let sections = null;
  let fileError = '';
  try {
    sections = readSections(root);
  } catch (e) {
    fileError = (e as Error).message;
  }
  const approved = approval(db, projectId);
  let rules = null;
  let rulesError = '';
  try {
    const set = resolvePatterns(db, sections?.patterns ?? approved?.sections.patterns, root);
    rules = {
      label: set.label,
      isDefault: set.isDefault,
      languages: set.languages,
      count: set.rules.length,
      blocking: set.rules.filter((r) => r.severity === 'block').length,
      disabled: set.disabled,
    };
  } catch (e) {
    rulesError = (e as Error).message;
  }
  const locks = acceptanceLocks(db, projectId, 5);
  return {
    root,
    status: state.status,
    reason: state.status === 'misconfigured' ? state.reason : '',
    approvedAt: approved?.approvedAt || null,
    approved: approved?.sections || null,
    file: sections,
    fileError,
    fileFingerprint: sections ? sectionsFingerprint(sections) : null,
    needsApproval: !!sections && sectionsFingerprint(sections) !== approved?.fingerprint,
    hardening: state.status === 'off' ? null : state.config,
    lastGate: lastGate(db, projectId),
    rules,
    rulesError,
    catalog: patternCatalog(db).map((r) => ({
      key: r.keyId!,
      version: r.version,
      title: r.title,
      summary: r.summary,
      useWhen: r.useWhen || '',
      group: r.pattern!.group,
      requires: r.pattern!.requires || [],
      conflictsWith: r.pattern!.conflictsWith || [],
      rules: r.pattern!.rules.map((x) => ({id: x.id, tell: x.tell, severity: x.severity})),
    })),
    locks: locks.map((l) => ({
      createdAt: l.createdAt,
      fileCount: l.fileCount,
      acceptanceDir: l.acceptanceDir,
    })),
  };
}

/** Writes one section of .personal-brain.json, keeping every other key, then approves it. */
function writeSection(
  db: BrainDB,
  projectId: string,
  key: 'patterns' | 'hardening',
  value: unknown,
) {
  const root = projectRoot(db, projectId);
  const file = join(root, CONFIG_FILE);
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new BrainError(`Cannot read ${file}. Link the repository again.`);
  }
  if (data.projectId !== projectId) {
    throw new BrainError(`${file} belongs to another project.`, 'CONFLICT', 409);
  }
  const approved = approval(db, projectId);
  const current = readSections(root);
  if (approved && current && sectionsFingerprint(current) !== approved.fingerprint) {
    throw new BrainError(
      'The file was changed outside Personal Brain. Review and approve it first, then save.',
      'CONFLICT',
      409,
    );
  }
  if (value === null) {
    delete data[key];
  } else {
    data[key] = value;
  }
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n', {mode: 0o600});
  return approve(db, projectId, root);
}

export function saveHardeningSettings(db: BrainDB, projectId: string, raw: unknown) {
  const root = projectRoot(db, projectId);
  parseHardening(raw, root);
  writeSection(db, projectId, 'hardening', raw);
  return hardeningOverview(db, projectId);
}

/** null removes the choice, so the default pattern applies. */
export function savePatterns(db: BrainDB, projectId: string, raw: unknown) {
  const root = projectRoot(db, projectId);
  if (raw !== null) {
    resolvePatterns(db, raw, root);
  }
  writeSection(db, projectId, 'patterns', raw);
  return hardeningOverview(db, projectId);
}

/** Approves a hand edit; fingerprint must match the file the user reviewed. */
export function approveFile(db: BrainDB, projectId: string, fingerprint: unknown) {
  const root = projectRoot(db, projectId);
  const sections = readSections(root);
  if (!sections || sectionsFingerprint(sections) !== fingerprint) {
    throw new BrainError(
      'The file changed again since you reviewed it. Review it again.',
      'CONFLICT',
      409,
    );
  }
  approve(db, projectId, root);
  return hardeningOverview(db, projectId);
}

export function lockFromApp(db: BrainDB, projectId: string) {
  const root = projectRoot(db, projectId);
  const state = hardeningState(db, projectId, root);
  if (state.status !== 'on') {
    throw new BrainError(state.status === 'off' ? 'Turn hardening on first.' : state.reason);
  }
  lockAcceptance(db, projectId, root, state.config.acceptanceDir);
  return hardeningOverview(db, projectId);
}

export function verifyFromApp(db: BrainDB, projectId: string) {
  return finalCheck(db, projectId, projectRoot(db, projectId));
}
