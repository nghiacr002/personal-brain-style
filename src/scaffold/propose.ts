import type {BrainDB} from '../core/database.ts';
import {BrainError, PATTERN_DOMAIN} from '../core/models.ts';
import {validatePattern} from '../core/pattern-spec.ts';
import {ruleSetForSpec} from '../hardening/patterns.ts';
import {projectFiles, runRules} from '../hardening/rules.ts';
import {extractFeatureTemplate} from './save.ts';

const MAX_PROPOSAL = 100000;

function reason(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 2000) {
    throw new BrainError(
      'Give the reason: what in this repository the proposal is based on (max 2000)',
    );
  }
  return value.trim();
}

function record(
  db: BrainDB,
  projectId: string,
  kind: 'template' | 'pattern',
  key: string,
  title: string,
  note: string,
  content: object,
) {
  const text = JSON.stringify(content, null, 2);
  if (text.length > MAX_PROPOSAL) {
    throw new BrainError(
      `This ${kind} is larger than 100 KB; propose a smaller feature or fewer rules`,
    );
  }
  const result = db.capture({
    rating: 'correction',
    note,
    projectId,
    action: 'remember',
    proposal: {title, domain: PATTERN_DOMAIN, code: {kind, key}},
    proposedContent: text,
  });
  return {
    recorded: result.recorded,
    ...(result.reason ? {reason: result.reason} : {}),
    proposalId: result.feedback?.id || null,
    status: result.feedback?.status || null,
    next: result.recorded
      ? 'Saved for the user to review on the Learning page; nothing changes until they accept it.'
      : 'Not saved.',
  };
}

/** Agent: proposes an existing feature folder as a code template; the user reviews it. */
export function proposeTemplate(
  db: BrainDB,
  projectId: string,
  root: string,
  args: {folder: unknown; key: unknown; title?: unknown; reason: unknown},
) {
  const note = reason(args.reason);
  const {key, fields} = extractFeatureTemplate(db, projectId, root, args);
  return {
    ...record(db, projectId, 'template', String(key), fields.title, note, {
      summary: fields.summary,
      useWhen: fields.useWhen,
      scaffold: fields.scaffold,
      evidence: {source: args.folder, files: fields.scaffold.files.length},
    }),
    files: fields.scaffold.files.map((f) => f.path),
  };
}

/** How well a proposed pattern describes this repository: violations per rule, now. */
export function patternFit(key: string, raw: unknown, root: string) {
  const pattern = validatePattern(raw);
  if (!pattern) {
    throw new BrainError('pattern is required');
  }
  const set = ruleSetForSpec(key, pattern, root);
  const run = runRules(set, root);
  return {
    pattern,
    evidence: {
      checkedAt: new Date().toISOString(),
      files: projectFiles(root).length,
      languages: set.languages,
      rules: set.rules.map((r) => {
        const hits = run.violations.filter((v) => v.rule === r.id);
        return {
          id: r.id.replace(/^[^/]+\//, ''),
          severity: r.severity,
          check: Object.keys(r.check)[0],
          violations: hits.length,
          examples: hits.slice(0, 3).map((v) => `${v.file}${v.line ? ':' + v.line : ''}`),
        };
      }),
      notVerified: run.unavailable.map((u) => `${u.rule.replace(/^[^/]+\//, '')}: ${u.reason}`),
    },
  };
}

/**
 * Agent: proposes a code pattern (rule pack) learned from this repository. dryRun returns only
 * the fit, so the agent can refine the rules before proposing them.
 */
export function proposePattern(
  db: BrainDB,
  projectId: string,
  root: string,
  args: {
    key: unknown;
    title: unknown;
    summary: unknown;
    useWhen: unknown;
    pattern: unknown;
    reason: unknown;
    dryRun?: unknown;
  },
) {
  if (typeof args.key !== 'string' || !/^[a-z][a-z0-9-]{1,59}$/.test(args.key)) {
    throw new BrainError(
      'key: lowercase letters, digits and dashes, for example orders-service-layers',
    );
  }
  const fit = patternFit(args.key, args.pattern, root);
  if (args.dryRun === true) {
    return {dryRun: true, evidence: fit.evidence};
  }
  const title =
    typeof args.title === 'string' && args.title.trim() ? args.title.trim().slice(0, 200) : '';
  if (!title) {
    throw new BrainError('title is required');
  }
  return {
    ...record(db, projectId, 'pattern', args.key, title, reason(args.reason), {
      summary: args.summary,
      useWhen: args.useWhen,
      pattern: fit.pattern,
      evidence: fit.evidence,
    }),
    evidence: fit.evidence,
  };
}
