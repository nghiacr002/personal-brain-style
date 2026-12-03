import {existsSync} from 'node:fs';
import {join, posix, relative, resolve, sep} from 'node:path';
import type {BrainDB} from '../core/database.ts';
import {editedPaths} from '../hardening/guard.ts';
import {detectLanguages} from '../hardening/patterns.ts';
import {matchingTemplates, patternsInForce, projectRoot, scaffoldTemplates} from './plan.ts';

function rootOf(db: BrainDB, projectId: string, root?: string) {
  try {
    return root || projectRoot(db, projectId);
  } catch {
    return null;
  }
}

/** One session-start line naming the templates that fit, or ''. */
export function scaffoldNote(db: BrainDB, projectId: string | undefined, root?: string) {
  const base = projectId && rootOf(db, projectId, root);
  if (!projectId || !base) {
    return '';
  }
  const set = patternsInForce(db, projectId, base);
  const languages = detectLanguages(base);
  const all = scaffoldTemplates(db, projectId);
  const feature = matchingTemplates(all, 'feature', set, languages)[0];
  const operation = matchingTemplates(all, 'operation', set, languages)[0];
  return (
    'CODE TEMPLATES: before creating a new feature or adding an operation to one, call brain_scaffold. ' +
    `New feature: mode "feature"${feature ? ` (template ${feature.keyId})` : ' (no template fits; follow the pattern rules)'}. ` +
    `New operation in an existing feature: mode "operation" with the feature folder; it copies the feature's closest operation and lists its touch points${operation ? ` (fallback template ${operation.keyId})` : ''}.` +
    ' When this repository has a well-shaped feature no template fits, or structure rules it follows consistently that no code pattern captures, propose them with brain_propose_template or brain_propose_pattern (check the fit with dryRun first); the user reviews them on the Learning page.'
  );
}

/** Folders that hold features in the pattern in force (glob settings are skipped). */
function featureRoots(db: BrainDB, projectId: string, root: string) {
  const set = patternsInForce(db, projectId, root);
  const out: string[] = [];
  for (const v of Object.values(set?.settings || {})) {
    for (const x of typeof v === 'string' ? [v] : Object.values(v)) {
      if (!/[*?{]/.test(x)) {
        out.push(x.replace(/\/+$/, ''));
      }
    }
  }
  return out;
}

/** Pre-edit: a one-time pointer to brain_scaffold when a new file starts or extends a feature. */
export function scaffoldHint(
  db: BrainDB,
  projectId: string | undefined,
  root: string | undefined,
  cwd: string,
  tool: string,
  input: Record<string, unknown>,
  sessionId: string | null,
): string | null {
  try {
    const base = projectId && rootOf(db, projectId, root);
    if (!projectId || !base || !sessionId) {
      return null;
    }
    const created = editedPaths(tool, input)
      .map((p) => resolve(cwd, p))
      .filter((p) => !existsSync(p))
      .map((p) => relative(base, p).split(sep).join('/'))
      .filter((p) => p && !p.startsWith('..'));
    if (!created.length) {
      return null;
    }
    const roots = featureRoots(db, projectId, base);
    for (const file of created) {
      const top = roots.find(
        (r) => file.startsWith(r + '/') && file.split('/').length > r.split('/').length + 1,
      );
      if (!top) {
        continue;
      }
      const folder = posix.join(top, file.slice(top.length + 1).split('/')[0]);
      const key = 'scaffold-hint:' + db.fingerprint(JSON.stringify([sessionId, folder]));
      if (db.db.prepare('SELECT 1 FROM meta WHERE key=?').get(key)) {
        return null;
      }
      db.db
        .prepare('INSERT OR REPLACE INTO meta(key,value) VALUES(?,?)')
        .run(key, new Date().toISOString());
      return existsSync(join(base, folder))
        ? `Adding to the existing feature ${folder}: brain_scaffold {mode: "operation", feature: "${folder}", name: "<operation>"} returns its closest operation as drafts plus every touch point to update.`
        : `New feature folder ${folder}: call brain_scaffold {mode: "feature", name: "${folder.split('/').pop()}"} first for the project's template and the rules that will check it.`;
    }
    return null;
  } catch {
    return null;
  }
}
