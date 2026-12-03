import type {BrainDB} from '../core/database.ts';
import {detectLanguages} from '../hardening/patterns.ts';
import {matchingTemplates, patternsInForce, projectRoot, scaffoldTemplates} from './plan.ts';

/** The project's code templates for the app: which fit, and which do not. */
export function scaffoldOverview(db: BrainDB, projectId: string) {
  const root = projectRoot(db, projectId);
  const set = patternsInForce(db, projectId, root);
  const languages = detectLanguages(root);
  const all = scaffoldTemplates(db, projectId).filter((r) => r.scaffold!.mode !== 'starter');
  const fits = new Set(
    ['feature', 'operation'].flatMap((m) =>
      matchingTemplates(all, m, set, languages).map((r) => r.id),
    ),
  );
  return {
    root,
    pattern: set?.label || null,
    languages,
    templates: all.map((r) => ({
      key: r.keyId,
      version: r.version,
      title: r.title,
      summary: r.summary,
      mode: r.scaffold!.mode,
      files: (r.scaffold!.files || []).map((f) => f.path),
      fits: fits.has(r.id),
      projectOnly: !!r.projectId,
    })),
  };
}
