import {BrainDB} from '../core/database.ts';
import type {RecordInput} from '../core/models.ts';

// Starter selections apply only to the new-project form, never to existing projects.
export function installProjectDefaults(db: BrainDB) {
  const key = 'new_project_style_defaults_v1';
  if (db.db.prepare('SELECT value FROM meta WHERE key=?').get(key)) {
    return;
  }
  const definitions: Array<{
    tag: string;
    input: Pick<
      RecordInput,
      | 'domain'
      | 'title'
      | 'summary'
      | 'content'
      | 'principles'
      | 'externalSkills'
      | 'reviewCriteria'
      | 'examples'
    >;
  }> = [
    {
      tag: 'starter-implementation',
      input: {
        domain: 'coding',
        title: 'Development — maintainable, verified changes',
        summary:
          "Complete changes in the project's existing stack, with continuous review and evidence.",
        content:
          'Before implementation, read the affected code and callers, project requirements and selected styles. Use the existing stack and helpers. Identify input boundaries, failure paths and acceptance checks. Read relevant implementation and review skills before applying them. During development, review meaningful changes for correctness, data preservation, security boundaries and maintainability. Before completion, perform a final skill-guided review, run the relevant build and focused tests, resolve material findings and rerun affected checks. Report evidence and pending checks honestly. Do not assume TypeScript, a particular framework or a cloud provider.',
        principles: [
          'Reuse the existing project stack and keep changes small but complete.',
          'Preserve data and validate inputs at trust boundaries.',
          'Review during development and before completion.',
        ],
        externalSkills: [
          'codebase-memory (for structural code exploration)',
          'ponytail:ponytail-review (for final code review)',
        ],
        reviewCriteria: [
          'Check affected callers, validation, failure paths and compatibility.',
          'Verify persistence, migrations and isolation where affected.',
          'Run relevant builds and focused behavior tests; resolve findings and repeat affected checks.',
          'State review evidence, remaining risks and unavailable checks.',
        ],
        examples: [
          'For a new API field, update validation, storage, callers and UI together. Test valid and invalid values plus persistence. Review the final change and report the exact checks performed.',
        ],
      },
    },
    {
      tag: 'starter-ux',
      input: {
        domain: 'design',
        title: 'UI/UX — task-centered interaction',
        summary: 'Design complete workflows with progressive disclosure and accessible controls.',
        content:
          'Apply when a task affects an interface. Identify the primary user task and one primary action before implementation. Group related actions by workflow and frequency. Design the complete screen before components. Keep frequent controls contextual; place infrequent creation/configuration actions in dialogs or menus. Use immediate local search without a redundant submit button. Avoid disconnected forms, competing primary actions, duplicated headings and excessive whitespace. Use accessible labels, visible focus, keyboard navigation and clear empty/error states. Preserve drafts. Review the rendered workflow on narrow and wide screens when possible; report unavailable visual checks. Select a separate visual design-system style when a color scheme is needed.',
        principles: [
          'Design around tasks, not individual features.',
          'Use progressive disclosure and one primary action per screen.',
          'Require accessible, complete interactions and honest review evidence.',
        ],
        externalSkills: ['ui-ux-pro-max'],
        reviewCriteria: [
          'Reject disconnected controls, competing primary actions or permanent infrequent forms.',
          'Verify immediate search, pagination, empty states and draft preservation.',
          'Check keyboard/focus behavior, labels, contrast and narrow/wide layouts.',
          'Review the complete workflow; functional tests alone do not prove usability.',
        ],
        examples: [
          'A capability list uses immediate search and row-level Rename. Add opens a dialog from the header. Saving reports success; errors preserve input. Inspect the full workflow before marking visual review complete.',
        ],
      },
    },
  ];
  definitions.push({
    tag: 'personal-document-writing',
    input: {
      domain: 'writing',
      title: 'Document writing — clear, structured and evidence-based',
      summary: 'Readable project documents with traceable claims and testable requirements.',
      content:
        'Identify the audience, purpose and scope. Lead with the conclusion; use plain technical English, consistent terms and a logical heading hierarchy. Separate facts, assumptions and decisions. Make requirements observable and trace claims to sources. Write a new document as self-contained HTML unless the user asks for Markdown or the file already exists as .md. Review clarity, accuracy and completeness; inspect rendered office documents when possible and report unperformed checks.',
      principles: ["Write for the reader's task.", 'Separate evidence from assumptions.'],
      externalSkills: ['documents:documents (for office documents)'],
      reviewCriteria: [
        'Check purpose, scope, terminology and structure.',
        'Verify claims and testable acceptance criteria.',
        'Inspect links, tables and rendered layout; report pending checks.',
      ],
      examples: [
        'Decision: filter capability names locally. Rationale: reuse the existing stack. Acceptance: matching names appear immediately and clearing the query restores the list. Verification: list tests actually run; leave browser inspection pending if unavailable.',
      ],
    },
  });
  const ids: string[] = [];
  for (const {tag, input} of definitions) {
    let r = db.list({limit: 300}).find((r) => r.tags.includes(tag));
    if (!r) {
      r = db.create({
        ...input,
        kind: 'preference',
        status: 'active',
        priority: 90,
        tags: [tag, 'project-starter'],
        requiredIds: [],
        checks: [],
        backend: null,
      });
    }
    ids.push(r.id);
  }
  for (const tag of [
    'personal-business-analysis',
    'personal-business-analysis-ba',
    'personal-document-writing',
    'personal-quality-control',
    'personal-quality-control-qc',
    'personal-git',
  ]) {
    const r = db
      .list({kind: 'preference', status: 'active', limit: 300})
      .find((r) => r.tags.includes(tag));
    if (r && !ids.includes(r.id)) {
      ids.push(r.id);
    }
  }
  db.db.prepare('INSERT INTO meta(key,value) VALUES(?,?)').run(key, JSON.stringify(ids));
}
