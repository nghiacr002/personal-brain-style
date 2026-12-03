import {createHash, randomUUID} from 'node:crypto';
import {lstatSync, readFileSync, readdirSync, readlinkSync} from 'node:fs';
import {join} from 'node:path';
import type {BrainDB} from '../core/database.ts';
import {BrainError} from '../core/models.ts';

export type LockedFile = {path: string; sha256: string};
export type AcceptanceLock = {
  id: string;
  createdAt: string;
  acceptanceDir: string;
  fileCount: number;
  files: LockedFile[];
};

const MAX_FILES = 5000;

/** SHA-256 of every file under root/dir, sorted by path (byte order, like LC_ALL=C sort). */
export function fingerprintFiles(root: string, dir: string): LockedFile[] {
  const out: LockedFile[] = [];
  const walk = (rel: string) => {
    let entries;
    try {
      entries = readdirSync(join(root, rel), {withFileTypes: true});
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT' && rel === dir) {
        return;
      }
      throw e;
    }
    for (const entry of entries) {
      const path = rel + '/' + entry.name;
      if (entry.isDirectory()) {
        walk(path);
        continue;
      }
      if (out.length >= MAX_FILES) {
        throw new BrainError(`More than ${MAX_FILES} files under ${dir}`);
      }
      // A symlink is fingerprinted by its target, so retargeting it counts as a change.
      const body = lstatSync(join(root, path)).isSymbolicLink()
        ? 'symlink:' + readlinkSync(join(root, path))
        : readFileSync(join(root, path));
      out.push({path, sha256: createHash('sha256').update(body).digest('hex')});
    }
  };
  walk(dir);
  // Byte order, unlike localeCompare.
  return out.sort((a, b) => Number(a.path > b.path) - Number(a.path < b.path));
}

function table(db: BrainDB) {
  db.db.exec(
    `CREATE TABLE IF NOT EXISTS acceptance_locks (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, created_at TEXT NOT NULL, snapshot TEXT NOT NULL)`,
  );
}

/** User only: records the current acceptance tests. Earlier locks stay as history. */
export function lockAcceptance(
  db: BrainDB,
  projectId: string,
  root: string,
  acceptanceDir: string,
) {
  const files = fingerprintFiles(root, acceptanceDir);
  if (!files.length) {
    throw new BrainError(`No acceptance tests in ${acceptanceDir}; write them first`);
  }
  table(db);
  const lock: AcceptanceLock = {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    acceptanceDir,
    fileCount: files.length,
    files,
  };
  db.db
    .prepare('INSERT INTO acceptance_locks(id,project_id,created_at,snapshot) VALUES(?,?,?,?)')
    .run(lock.id, projectId, lock.createdAt, JSON.stringify(lock));
  db.audit('hardening.lock', projectId, `${files.length} files`);
  return lock;
}

/** Newest first. */
export function acceptanceLocks(db: BrainDB, projectId: string, limit = 20): AcceptanceLock[] {
  table(db);
  return (
    db.db
      .prepare(
        'SELECT snapshot FROM acceptance_locks WHERE project_id=? ORDER BY created_at DESC, rowid DESC LIMIT ?',
      )
      .all(projectId, limit) as Array<{snapshot: string}>
  ).map((r) => JSON.parse(r.snapshot) as AcceptanceLock);
}

/** Differences between the lock and the files now. */
export function compareLock(lock: AcceptanceLock, now: LockedFile[]) {
  const before = new Map(lock.files.map((f) => [f.path, f.sha256]));
  const after = new Map(now.map((f) => [f.path, f.sha256]));
  return {
    changed: now
      .filter((f) => before.has(f.path) && before.get(f.path) !== f.sha256)
      .map((f) => f.path),
    added: now.filter((f) => !before.has(f.path)).map((f) => f.path),
    removed: lock.files.filter((f) => !after.has(f.path)).map((f) => f.path),
  };
}
