import {createHash} from 'node:crypto';
import {BrainDB, checkInput} from '../core/database.ts';
import {BrainError, type BrainRecord} from '../core/models.ts';
import {
  catalogBaseline,
  catalogBaselineLinks,
  catalogSupportBaseline,
  catalogSurfaceBaseline,
} from './catalog-baseline.ts';
import {globalStyleCatalog} from './global-style-catalog.ts';
import {validateRequirements} from '../core/requirements.ts';
import {validateApplicability} from '../core/preference-contract.ts';

export const fingerprint = (r: Partial<BrainRecord>) =>
  createHash('sha256')
    .update(
      JSON.stringify({
        content: r.content,
        principles: r.principles || [],
        reviewCriteria: r.reviewCriteria || [],
        externalSkills: r.externalSkills || [],
        // Saving normalizes requirements (for example their conditions), so compare that form.
        requirements: validateRequirements(r.requirements || []),
        checks: r.checks || [],
      }),
    )
    .digest('hex');
/** Title, summary, Use when and tags: how agents find a style. Kept apart from fingerprint so
 * the released content fingerprints in catalogBaseline stay valid. */
export const surfaceFingerprint = (r: Partial<BrainRecord>) =>
  createHash('sha256')
    .update(JSON.stringify([r.title, r.summary, r.useWhen || '', [...(r.tags || [])].sort()]))
    .digest('hex');
/** Supporting links by style key, with normalized conditions; recorded per release like content. */
export const supportFingerprint = (
  links: BrainRecord['supportingLinks'],
  keyOf = (id: string) => id,
) =>
  createHash('sha256')
    .update(
      JSON.stringify(
        (links || []).map((l) => ({
          recordId: keyOf(l.recordId),
          when: validateApplicability(l.when),
        })),
      ),
    )
    .digest('hex');
export function catalogUpgradePreview(db: BrainDB) {
  const rows = db.list({limit: 300}).filter((r) => !r.projectId);
  return rows.flatMap((current) => {
    const proposed = globalStyleCatalog.find((r) => r.keyId === current.keyId);
    // A release can change only requirements, criteria, title, tags or Use when text; those count too.
    const surface = (r: Partial<BrainRecord>) =>
      JSON.stringify([fingerprint(r), surfaceFingerprint(r)]);
    const keyOf = (id: string) => db.get(id)?.keyId || id;
    // A release that changes only links (required or supporting) is an update too.
    const linkShape = (r: Partial<BrainRecord>, key: (id: string) => string) =>
      JSON.stringify([
        (r.requiredIds || []).map(key).sort(),
        supportFingerprint(r.supportingLinks, key),
      ]);
    if (
      !proposed ||
      (surface(current) === surface(proposed) &&
        linkShape(current, keyOf) === linkShape(proposed, (id) => id))
    ) {
      return [];
    }
    // Summary, tags, title and Use when are released when they match a recorded release or the
    // copy as first installed; otherwise they are personal edits (an approved lesson can add tags).
    // shortcut: releases before the surface baseline count only through the first installed copy.
    const surfaceNow = surfaceFingerprint(current);
    const releasedSurface =
      surfaceNow === surfaceFingerprint(proposed) ||
      (catalogSurfaceBaseline[current.keyId!] || []).includes(surfaceNow) ||
      surfaceNow === surfaceFingerprint(db.history(current.id).at(-1)?.snapshot ?? {});
    const originalLinks = catalogBaselineLinks[current.keyId!] || [];
    const links = JSON.stringify((current.requiredIds || []).map((id) => db.get(id)?.keyId).sort());
    // Links of the first release, or of the current release (later releases added links).
    const releasedLinks = [originalLinks, proposed.requiredIds || []].map((l) =>
      JSON.stringify([...l].sort()),
    );
    const unchanged =
      releasedSurface &&
      (catalogBaseline[current.keyId!] || []).includes(fingerprint(current)) &&
      releasedLinks.includes(links) &&
      // Supporting links count as released when they match this or a recorded release, by style key.
      (!current.supportingLinks?.length ||
        supportFingerprint(current.supportingLinks, keyOf) ===
          supportFingerprint(proposed.supportingLinks) ||
        (catalogSupportBaseline[current.keyId!] || []).includes(
          supportFingerprint(current.supportingLinks, keyOf),
        )) &&
      // Catalog skill bindings are release content, not personal edits.
      (!current.skillBindings?.length ||
        JSON.stringify(current.skillBindings) === JSON.stringify(proposed.skillBindings || [])) &&
      (!current.preferences?.length ||
        JSON.stringify(current.preferences) === JSON.stringify(proposed.preferences || []));
    return [
      {
        id: current.id,
        version: current.version,
        title: current.title,
        eligible: unchanged,
        reason: unchanged
          ? 'Known release content; review before applying'
          : 'Personal or unknown content: preserve and compare manually',
        before: JSON.stringify(
          {
            title: current.title,
            summary: current.summary,
            useWhen: current.useWhen,
            tags: current.tags,
            content: current.content,
            requiredIds: current.requiredIds,
            externalSkills: current.externalSkills,
            supportingLinks: current.supportingLinks,
            skillBindings: current.skillBindings,
            preferences: current.preferences,
          },
          null,
          2,
        ),
        after: JSON.stringify(
          {
            title: proposed.title,
            summary: proposed.summary,
            useWhen: proposed.useWhen,
            tags: proposed.tags,
            content: proposed.content,
            requiredKeys: proposed.requiredIds,
            externalSkills: proposed.externalSkills,
            supportingLinks: proposed.supportingLinks,
            skillBindings: proposed.skillBindings,
            preferences: proposed.preferences,
          },
          null,
          2,
        ),
      },
    ];
  });
}
/**
 * Applies the catalog version of a shared style. A style with personal edits is replaced only when
 * replaceEdits is set; the replaced version stays in history and can be restored.
 */
export function applyCatalogUpgrade(
  db: BrainDB,
  id: string,
  expectedVersion: number,
  replaceEdits = false,
) {
  return db.transaction(() => {
    const preview = catalogUpgradePreview(db).find((r) => r.id === id);
    if (!preview || (!preview.eligible && !replaceEdits) || preview.version !== expectedVersion) {
      throw new BrainError(
        'Catalog candidate changed or contains personal edits; refresh the preview',
        'CONFLICT',
        409,
      );
    }
    const current = db.get(id)!,
      source = globalStyleCatalog.find((r) => r.keyId === current.keyId)!;
    const lookup = (key: string) => {
      const row = db
        .list({limit: 300})
        .find((r) => !r.projectId && r.keyId === key && r.status === 'active');
      if (!row) {
        throw new BrainError('Required catalog style missing: ' + key);
      }
      return row.id;
    };
    // A release can reverse a link (writing now requires doc-html, which no longer requires writing).
    // Drop the old back-link first when the catalog dropped it, so the update forms no cycle.
    for (const key of source.requiredIds || []) {
      const linked = db.get(lookup(key))!;
      const released = globalStyleCatalog.find((r) => r.keyId === key);
      if (linked.requiredIds?.includes(id) && !released?.requiredIds?.includes(current.keyId!)) {
        db.update(
          linked.id,
          {...linked, requiredIds: linked.requiredIds.filter((x) => x !== id)},
          linked.version,
        );
      }
    }
    // Explicit update only: private copies, assignments and deleted records are never replaced.
    return db.update(
      id,
      {
        ...checkInput(source),
        sourceStyleId: current.sourceStyleId,
        sourceVersion: current.sourceVersion,
        projectId: current.projectId,
        supportingLinks: source.supportingLinks?.map((l) => ({...l, recordId: lookup(l.recordId)})),
        requiredIds: source.requiredIds?.map(lookup),
      },
      expectedVersion,
    );
  });
}
