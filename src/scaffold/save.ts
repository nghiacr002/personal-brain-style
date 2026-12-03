import {readFileSync, statSync} from 'node:fs';
import {basename, isAbsolute, join, posix, relative, resolve, sep} from 'node:path';
import type {BrainDB} from '../core/database.ts';
import {BrainError, PATTERN_DOMAIN} from '../core/models.ts';
import {globMatch} from '../hardening/guard.ts';
import {detectLanguages} from '../hardening/patterns.ts';
import {projectFiles} from '../hardening/rules.ts';
import {placeholders, rename, words} from './names.ts';
import {patternsInForce} from './plan.ts';

const MAX_FILES = 40;
const MAX_SIZE = 64000;

/**
 * User only: turns an existing feature folder into a feature template. Every case of the folder's
 * name becomes a placeholder; the folder's parent becomes the pattern setting it matches.
 * Saving an existing key makes a new version.
 */
export function extractFeatureTemplate(
  db: BrainDB,
  projectId: string,
  root: string,
  args: {folder: unknown; key: unknown; title?: unknown},
) {
  if (typeof args.folder !== 'string' || !args.folder.trim()) {
    throw new BrainError('Choose the feature folder to save, for example src/features/orders');
  }
  const rel = relative(root, resolve(root, args.folder.trim())).split(sep).join('/');
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    throw new BrainError('The feature folder must be inside the project');
  }
  if (typeof args.key !== 'string' || !/^[a-z][a-z0-9-]{1,59}$/.test(args.key)) {
    throw new BrainError(
      'Template key: lowercase letters, digits and dashes, for example orders-feature',
    );
  }
  const files = projectFiles(root).filter((f) => f.startsWith(rel + '/'));
  if (!files.length) {
    throw new BrainError(`No files in ${rel}`);
  }
  if (files.length > MAX_FILES) {
    throw new BrainError(`${rel} has ${files.length} files; a template holds at most ${MAX_FILES}`);
  }
  const name = basename(rel);
  if (!words(name).length) {
    throw new BrainError('The folder name must contain letters or digits');
  }
  const set = patternsInForce(db, projectId, root);
  const parent = posix.dirname(rel);
  const setting = Object.entries(set?.settings || {}).find(
    ([, v]) => typeof v === 'string' && (v === parent || globMatch(v, parent)),
  )?.[0];
  const generic = placeholders();
  const scaffoldFiles = files.map((f) => {
    if (statSync(join(root, f)).size > MAX_SIZE) {
      throw new BrainError(`${f} is larger than 64 KB; templates hold source files only`);
    }
    const text = readFileSync(join(root, f), 'utf8');
    if (text.includes('\0')) {
      throw new BrainError(`${f} is not a text file`);
    }
    return {
      path: rename(f.slice(rel.length + 1), name, generic),
      content: rename(text, name, generic),
    };
  });
  // The architecture names the template's shape; add-ons do not.
  const packs = set?.packs[0] ? [set.packs[0].key] : [];
  const scaffold = {
    mode: 'feature' as const,
    appliesTo: {patterns: packs, languages: detectLanguages(root)},
    root: `${setting ? `{${setting}}` : parent}/${rename(name, name, generic)}`,
    files: scaffoldFiles,
    next: [`Saved from ${rel}: replace its business logic; keep the structure.`],
  };
  const title =
    typeof args.title === 'string' && args.title.trim()
      ? args.title.trim()
      : `Code template — ${words(name)
          .map((w) => w[0].toUpperCase() + w.slice(1))
          .join(' ')} feature`;
  const fields = {
    title,
    summary: `Feature template saved from ${rel} (${files.length} files).`,
    useWhen: `Use when adding a feature shaped like ${name}${packs.length ? ` in a ${packs.join(', ')} project` : ''}.`,
    content: `${title.toUpperCase()}\nSaved from ${rel}.\n\nFiles:\n${scaffoldFiles.map((f) => '- ' + f.path).join('\n')}`,
    scaffold,
  };
  return {key: args.key, packs, fields};
}

/** User only: extracts and saves (or makes a new version of) the template. */
export function saveFeatureTemplate(
  db: BrainDB,
  projectId: string,
  root: string,
  args: {folder: unknown; key: unknown; title?: unknown},
) {
  const {key, packs, fields} = extractFeatureTemplate(db, projectId, root, args);
  const existing = db
    .list({limit: 300})
    .find((r) => r.keyId === key && !r.projectId && r.kind === 'example');
  if (existing && !existing.scaffold) {
    throw new BrainError(`${key} is already used by a template without code; choose another key`);
  }
  return existing
    ? db.update(existing.id, fields, existing.version)
    : db.create({
        kind: 'example',
        domain: PATTERN_DOMAIN,
        keyId: key,
        tags: ['code-template', 'feature', ...packs],
        priority: 80,
        status: 'active',
        checks: [],
        backend: null,
        ...fields,
      });
}
