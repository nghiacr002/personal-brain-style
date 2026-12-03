import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {BrainDB} from '../../src/core/database.ts';
import {installHardeningCatalog} from '../../src/hardening/catalog.ts';
import {approve} from '../../src/hardening/config.ts';
import {lockAcceptance} from '../../src/hardening/lock.ts';
import {linkFolder} from './link.ts';

export const ok = 'node -e "process.exit(0)"';
export type Setup = {dir: string; repo: string; db: BrainDB; projectId: string};

/** A linked repository with approved hardening (plus extra file sections) and one acceptance test. */
export async function hardened(
  hardening: Record<string, unknown>,
  cb: (s: Setup) => void | Promise<void>,
  sections: Record<string, unknown> = {},
) {
  const dir = mkdtempSync(join(tmpdir(), 'pb-harden-'));
  const repo = join(dir, 'repo');
  mkdirSync(join(repo, 'tests', 'acceptance'), {recursive: true});
  mkdirSync(join(dir, 'home'));
  const db = new BrainDB(join(dir, 'home', 'brain.sqlite'));
  installHardeningCatalog(db);
  try {
    const project = linkFolder(db, repo);
    const file = join(repo, '.personal-brain.json');
    const data = JSON.parse(readFileSync(file, 'utf8'));
    Object.assign(data, sections, {hardening: {enabled: true, checkCommands: [ok], ...hardening}});
    writeFileSync(file, JSON.stringify(data));
    writeFileSync(join(repo, 'tests', 'acceptance', 'order.test.js'), 'test("total", () => {});\n');
    approve(db, project.id, repo);
    await cb({dir, repo, db, projectId: project.id});
  } finally {
    db.close();
    rmSync(dir, {recursive: true, force: true});
  }
}

export const lock = (s: Setup) => lockAcceptance(s.db, s.projectId, s.repo, 'tests/acceptance');

/** Writes a repository file, creating folders. */
export function put(s: Setup, path: string, text: string) {
  mkdirSync(join(s.repo, path, '..'), {recursive: true});
  writeFileSync(join(s.repo, path), text);
}
