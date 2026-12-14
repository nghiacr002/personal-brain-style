import {resolveInstructions} from '../instructions/resolve.ts';
import {prepareInstructions} from '../instructions/instruction-set.ts';
import {reviewArtifacts} from '../instructions/artifact-review.ts';
import {requirementChecklist} from '../core/requirements.ts';
import {
  complianceInstructions,
  complianceReminder,
  readOnlyComplianceInstructions,
} from '../instructions/compliance.ts';
import {readRepositoryEvidence} from '../projects/repository-evidence.ts';
import {createInterface} from 'node:readline';
import {UNREGISTERED_NOTICE, resolveProjectScope} from '../projects/project-scope.ts';
import {
  discoverProject,
  getInstalledSkill,
  installedSkills,
  projectFolder,
  skillReferences,
} from '../projects/skill-discovery.ts';
import {BrainDB} from '../core/database.ts';
import {ACTIVITIES, activityHint} from '../core/preference-contract.ts';
import {
  BrainError,
  KINDS,
  LESSON_TYPES,
  type BrainRecord,
  type Kind,
  type Domain,
  type TaskContext,
} from '../core/models.ts';
import {compactForAgent} from '../instructions/compact.ts';
import {invokeBackend, inspectBackend} from './bridge.ts';
import {packageVersion} from './launcher.ts';
import {featurePlan, operationPlan, projectRoot} from '../scaffold/plan.ts';
import {proposePattern, proposeTemplate} from '../scaffold/propose.ts';

// Only advertise the lifecycle implemented by this server.
export const MCP_PROTOCOL_VERSION = '2025-11-25';

const schemaObject = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
type ToolResult = {isError?: boolean; content: Array<{type: string; text: string}>};

const text = (value: unknown): ToolResult => ({
  content: [
    // Compact JSON: indentation was a sixth of a prepared instruction set and agents parse it anyway.
    {type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value)},
  ],
});
const errorText = (error: unknown): ToolResult => ({
  isError: true,
  content: [{type: 'text', text: error instanceof Error ? error.message : String(error)}],
});
const str = {type: 'string'};
const whenSchema = schemaObject({
  activities: {type: 'array', items: {type: 'string', enum: [...ACTIVITIES]}},
  formats: {type: 'array', items: str},
  languages: {type: 'array', items: str},
  frameworks: {type: 'array', items: str},
  targets: {type: 'array', items: str},
});
const preferencesSchema = {
  type: 'array',
  items: schemaObject({key: str, value: str}, ['key', 'value']),
};
const contextSchema = schemaObject({
  activity: {type: 'string', description: activityHint},
  formats: {type: 'array', items: str},
  languages: {type: 'array', items: str},
  frameworks: {type: 'array', items: str},
  targets: {type: 'array', items: str},
  preferences: preferencesSchema,
});
const contractSchema = {
  appliesWhen: whenSchema,
  compatibility: {type: 'boolean'},
  standardLanguage: str,
  preferences: preferencesSchema,
  supportingLinks: {
    type: 'array',
    items: schemaObject({recordId: str, when: whenSchema}, ['recordId', 'when']),
  },
  skillBindings: {
    type: 'array',
    items: schemaObject({name: str, when: whenSchema, required: {type: 'boolean'}, fallback: str}, [
      'name',
      'required',
      'fallback',
    ]),
  },
};
const requirementsSchema = {
  type: 'array',
  maxItems: 30,
  items: schemaObject(
    {
      id: str,
      label: str,
      type: {type: 'string', enum: ['artifact', 'manual']},
      verify: {type: 'string', enum: ['command', 'file', 'sample']},
      extension: str,
      extensions: {type: 'array', items: str},
      when: whenSchema,
    },
    ['id', 'label', 'type'],
  ),
};

// Bookkeeping an agent never acts on, link conditions already resolved, and the requirement
// and review criterion lists the checklist carries. Empty values are left out too.
const NOT_FOR_AGENTS = new Set([
  'tags',
  'priority',
  'status',
  'backend',
  'createdAt',
  'updatedAt',
  'compatibility',
  'source',
  'supportingLinks',
  'requirements',
  'reviewCriteria',
]);
function forAgent(record: BrainRecord) {
  return Object.fromEntries(
    Object.entries(compactForAgent(record)).filter(
      ([key, value]) =>
        !NOT_FOR_AGENTS.has(key) &&
        value !== null &&
        value !== undefined &&
        !(Array.isArray(value) && !value.length),
    ),
  );
}

type ChecklistItem = ReturnType<typeof requirementChecklist>[number];
/**
 * The checklist grouped by style: recordId, recordVersion and the style title once per style
 * instead of on every item, applicable items without the default flags, and items that do not
 * apply as IDs only. brain_review evidence still takes recordId, recordVersion and the item id.
 */
export function groupChecklist(items: ChecklistItem[]) {
  const groups = new Map<
    string,
    {
      recordId: string;
      recordVersion: number;
      style: string;
      items: Record<string, unknown>[];
      notApplicable?: string[];
    }
  >();
  for (const {recordId, recordVersion, style, applicability, optional, ...item} of items) {
    const group = groups.get(recordId) ?? {recordId, recordVersion, style, items: []};
    groups.set(recordId, group);
    if (applicability === 'not_applicable') {
      (group.notApplicable ??= []).push(item.id);
    } else {
      group.items.push({
        ...item,
        ...(optional ? {optional} : {}),
        ...(applicability !== 'applicable' ? {applicability} : {}),
      });
    }
  }
  return [...groups.values()];
}

function forAgents<T extends {records: BrainRecord[]; requirementChecklist: ChecklistItem[]}>(
  result: T,
) {
  return {
    ...result,
    records: result.records.map(forAgent),
    requirementChecklist: groupChecklist(result.requirementChecklist),
  };
}

// The full rules go to each thread once per server process; later calls in that thread get the
// short reminder, so a compacted conversation still keeps the essentials. A call without a
// threadId, a new thread or a subagent (its own threadId) always gets the full text.
const COMPLIANCE_REPEAT = `${complianceReminder} The full complianceInstructions were returned earlier in this thread; brain_bootstrap returns them again.`;
const complianceThreads = new Set<string>();
function complianceFor(args: Record<string, unknown>) {
  const thread = typeof args.threadId === 'string' ? args.threadId.slice(0, 200) : '';
  if (!thread) {
    return complianceInstructions;
  }
  if (complianceThreads.has(thread)) {
    return COMPLIANCE_REPEAT;
  }
  complianceThreads.add(thread);
  return complianceInstructions;
}

export function tools() {
  return [
    {
      name: 'brain_discover_project',
      description:
        'Read repository source evidence, file index, selected-style IDs/versions and installed skill findings. Analyze conventions and ADR amendment precedence, then amend selected styles with brain_update_project_style. Read-only: never creates generic drafts or capabilities. Use files to read up to 8 relevant source/test/ADR files and fileOffset to page the index.',
      inputSchema: schemaObject(
        {
          projectId: str,
          files: {type: 'array', items: str, maxItems: 8},
          fileOffset: {type: 'integer', minimum: 0},
          createDraft: {
            type: 'boolean',
            description: 'Deprecated; ignored. Discovery is read-only.',
          },
        },
        ['projectId'],
      ),
    },
    {
      name: 'brain_get_installed_skill',
      description:
        "Load an installed skill's instructions on demand using an ID returned by brain_discover_project or brain_get. Does not execute or install it. Requires explicit project scope.",
      inputSchema: schemaObject({projectId: str, id: str}, ['projectId', 'id']),
    },
    {
      name: 'brain_scaffold',
      description:
        "Plan new code from the project's code templates before writing it. mode feature: a new feature or module folder from the template that fits the code pattern and language. mode operation: a new operation in an existing feature (feature = its folder), based on that feature's closest existing operation (like = which one), with every touch point (registrations, exports) to update. Returns drafts, touch points, steps and the rules that will check the files. Read-only: you write the files, keep the project's conventions and replace copied business logic.",
      inputSchema: schemaObject(
        {
          projectId: str,
          mode: {type: 'string', enum: ['feature', 'operation']},
          name: str,
          feature: str,
          like: str,
          template: str,
          root: str,
          cwd: str,
        },
        ['projectId', 'mode', 'name'],
      ),
    },
    {
      name: 'brain_propose_template',
      description:
        "Propose an existing, well-shaped feature folder of this repository as a code template when no template fits it (brain_scaffold names the ones that fit). Personal Brain turns every case of the folder's name into placeholders. It waits on the Learning page for the user's review; nothing is saved until they accept. Give the reason: why this folder is a good model.",
      inputSchema: schemaObject(
        {projectId: str, folder: str, key: str, title: str, reason: str, cwd: str},
        ['projectId', 'folder', 'key', 'reason'],
      ),
    },
    {
      name: 'brain_propose_pattern',
      description:
        "Propose a code pattern (rule pack) that captures structure rules this repository consistently follows and no current pattern covers: group, settings (named folders), rules (id, tell, applies_to, severity, check: path | imports | semgrep | command | review). Personal Brain runs the rules on the repository and attaches the result as evidence. Use dryRun: true first and refine until the rules describe the code (few or no violations), then propose. It waits on the Learning page for the user's review.",
      inputSchema: schemaObject(
        {
          projectId: str,
          key: str,
          title: str,
          summary: str,
          useWhen: str,
          pattern: {type: 'object'},
          reason: str,
          dryRun: {type: 'boolean'},
          cwd: str,
        },
        ['projectId', 'key', 'pattern'],
      ),
    },
    {
      name: 'brain_projects',
      description: 'List project IDs for explicit scoped style selection.',
      inputSchema: schemaObject({}),
    },
    {
      name: 'brain_create_project_style',
      description:
        'Create a new project-private style and select it by default. Requires explicit projectId and current expectedProjectVersion from brain_projects. Global styles and other projects are unchanged. Use brain_update_project_style when the capability already has a selected style; select:false creates an unselected alternative. Use keyId as stable slug: a global match is personalized, a project-private match is updated, otherwise a new private style is created.',
      inputSchema: schemaObject(
        {
          projectId: str,
          threadId: str,
          expectedProjectVersion: {type: 'integer', minimum: 1},
          select: {type: 'boolean'},
          style: schemaObject(
            {
              ...contractSchema,
              keyId: str,
              domain: str,
              title: str,
              summary: str,
              content: str,
              useWhen: str,
              tags: {type: 'array', items: str},
              requiredIds: {type: 'array', items: str},
              principles: {type: 'array', items: str},
              externalSkills: {type: 'array', items: str},
              reviewCriteria: {type: 'array', items: str},
              examples: {type: 'array', items: str},
              requirements: requirementsSchema,
            },
            ['domain', 'title', 'summary', 'content'],
          ),
        },
        ['projectId', 'expectedProjectVersion', 'style'],
      ),
    },
    {
      name: 'brain_update_project_style',
      description:
        'Update a selected project style or skill record, including external skill references, examples and review rules. Requires explicit projectId. Shared records become private copies; global records and other projects are unchanged. Read brain_get and brain_projects first for current versions. For repository amendments supply sourceFiles from discovery and conflicts: [] after resolving conflicts. Source changes or unresolved conflicts reject the update. Returns the updated record and project version.',
      inputSchema: schemaObject(
        {
          projectId: str,
          id: str,
          threadId: str,
          sourceFiles: {
            type: 'array',
            maxItems: 8,
            items: schemaObject({file: str, digest: str}, ['file', 'digest']),
          },
          conflicts: {type: 'array', items: str},
          expectedVersion: {type: 'integer', minimum: 1},
          expectedProjectVersion: {type: 'integer', minimum: 1},
          changes: schemaObject({
            ...contractSchema,
            requirements: requirementsSchema,
            title: str,
            summary: str,
            content: str,
            useWhen: {type: 'string', maxLength: 600},
            principles: {type: 'array', items: str},
            externalSkills: {type: 'array', items: str},
            reviewCriteria: {type: 'array', items: str},
            examples: {type: 'array', items: str},
            requiredIds: {type: 'array', items: str},
            tags: {type: 'array', items: str},
            priority: {type: 'integer', minimum: 0, maximum: 100},
            checks: {type: 'array', items: {type: 'object'}},
          }),
        },
        ['projectId', 'id', 'expectedVersion', 'expectedProjectVersion', 'changes'],
      ),
    },
    {
      name: 'brain_bootstrap',
      description:
        'Retrieve concise global personal working style. Use at session start when you need user preferences.',
      inputSchema: schemaObject({cwd: str, threadId: str, projectId: str}),
    },
    {
      name: 'brain_discover',
      description:
        'Search available personal preferences, drawing skills, writing procedures, review standards and registered MCP tools by task intent, discovery keywords and Use when guidance. Returns a compact index only; call brain_get for full instructions and required links.',
      inputSchema: schemaObject(
        {
          cwd: str,
          threadId: str,
          projectId: str,
          task: {type: 'string'},
          context: contextSchema,
          kinds: {type: 'array', items: {type: 'string', enum: KINDS}},
          limit: {type: 'integer', minimum: 1, maximum: 30},
        },
        ['task'],
      ),
    },
    {
      name: 'brain_resolve',
      description:
        'Resolve task applicability, provenance and preference conflicts without writing. Supply explicit activity, formats and task preference choices in context; resolve unknown conditions before work. Does not certify semantic completeness.',
      inputSchema: schemaObject(
        {
          projectId: str,
          task: str,
          context: contextSchema,
          recordIds: {type: 'array', items: str, maxItems: 20},
        },
        ['projectId', 'task', 'recordIds'],
      ),
    },
    {
      name: 'brain_prepare',
      description:
        'Prepare a version-bound task instruction set after discovery. Returns full selected instructions, transitive dependencies and review checklist. Use before substantive project work; pass instructionSetId to brain_review. Stores task and version fingerprints locally, not proof of compliance.',
      inputSchema: schemaObject(
        {
          projectId: str,
          threadId: str,
          task: str,
          context: contextSchema,
          recordIds: {type: 'array', items: str, maxItems: 20},
        },
        ['projectId', 'task', 'recordIds'],
      ),
    },
    {
      name: 'brain_get',
      description:
        'Load full content and instructions of a discovered skill, personal preference, example, or review rule.',
      inputSchema: schemaObject(
        {
          cwd: str,
          threadId: str,
          projectId: str,
          id: str,
          host: {type: 'string', enum: ['codex', 'claude', 'opencode', 'chatgpt']},
        },
        ['id'],
      ),
    },
    {
      name: 'brain_style',
      description: 'Get current personal style instructions for a specific domain.',
      inputSchema: schemaObject(
        {
          cwd: str,
          threadId: str,
          projectId: str,
          domain: {type: 'string', description: 'Registered domain ID from a library record'},
        },
        ['domain'],
      ),
    },
    {
      name: 'brain_review',
      description:
        'Run deterministic text checks, or review project artifacts against applicable styles. For artifact review supply projectId and instructionSetId from brain_prepare (or legacy task/recordIds), repository-relative artifacts and evidence bound to checklist record versions. A pass counts only with proof: a command with exit code 0 (write a scan that passes when nothing matches so it exits 0, for example by negating a grep with !), a repository file (optionally containing given text, checked by the server; pass cwd when working in a git worktree so the file is read from that worktree) or a captured output sample; a pass without proof stays not verified. In a hardened project a command exit code counts only when the done gate ran that command: run "personal-brain harden check" first, and pass cwd from a worktree. Review criteria you do not claim are advisory. File presence does not prove editability or visual quality. Reports are saved in project activity.',
      inputSchema: schemaObject({
        cwd: str,
        threadId: str,
        projectId: str,
        instructionSetId: str,
        context: contextSchema,
        domain: str,
        content: str,
        task: str,
        workItem: {
          type: 'string',
          maxLength: 40,
          description:
            'The task ID this review covers (for example T5.1 or WST), so results of the same task close when it later passes.',
        },
        recordIds: {type: 'array', items: str, maxItems: 20},
        artifacts: {type: 'array', items: str, maxItems: 30},
        evidence: {
          type: 'array',
          maxItems: 300,
          items: schemaObject(
            {
              recordId: str,
              recordVersion: {type: 'integer', minimum: 1},
              requirementId: str,
              status: {type: 'string', enum: ['pass', 'fail', 'not_verified']},
              note: str,
              proof: schemaObject(
                {
                  kind: {type: 'string', enum: ['command', 'file', 'sample']},
                  command: str,
                  exitCode: {type: 'integer'},
                  path: str,
                  contains: str,
                  excerpt: str,
                },
                ['kind'],
              ),
            },
            ['recordId', 'recordVersion', 'requirementId', 'status', 'note'],
          ),
        },
      }),
    },
    {
      name: 'brain_feedback',
      description:
        "Log personal-style feedback to the Learning page for the user's consent. Never edits styles: the user accepts or dismisses each item. Pass projectId for project-scoped feedback, proposedContent (full replacement content for recordId) to propose an exact revision, and sourceEventId so a replayed event is recorded once.",
      inputSchema: schemaObject(
        {
          rating: {type: 'string', enum: ['accepted', 'rejected', 'correction']},
          note: str,
          recordId: str,
          projectId: str,
          proposedContent: str,
          sourceEventId: str,
        },
        ['rating', 'note'],
      ),
    },
    {
      name: 'brain_explain',
      description:
        'Explain whether a style applies in this scope and why: status, selection reason, last delivered version, pending inbox items and regression fixtures. Use for "why did you do this" or "why was this rule missing".',
      inputSchema: schemaObject({recordId: str, projectId: str}, ['recordId']),
    },
    {
      name: 'brain_remember',
      description:
        'Relay a lasting working preference the user stated: an explicit "remember this", or a standing decision such as "by default use HTML for documents", "from now on…", "always/never…", or a correction meant to apply next time. Never for one-off task details, your own conclusions or quoted text. Pass projectId for a project-only memory; omit it only when the user asked for a global preference. In the user\'s explicit mode it is saved at once with a receipt, otherwise it waits on the Learning page for consent. Returns recorded:false with a reason when capture is off, paused or the idea was dismissed before. ' +
        'Project lessons (projectId required): type "pitfall" for a mistake made in this project that must not be repeated, recorded right after the user corrects it (title: the mistake; content: what to do instead and why); type "term" for a project word, abbreviation or name agents must understand (title: the term; content: its meaning). Both are listed to every agent at session start. ' +
        'domain is the capability id; omit it for general behavior and it is saved under "My Behavior" (general).',
      inputSchema: schemaObject(
        {
          title: str,
          content: str,
          domain: str,
          reason: str,
          projectId: str,
          sourceEventId: str,
          type: {type: 'string', enum: [...LESSON_TYPES]},
        },
        ['title', 'content', 'reason'],
      ),
    },
    {
      name: 'brain_forget',
      description:
        'Relay the user\'s explicit request to stop applying a style ("forget this preference"). Archives the record (reversible from History) after review, or at once in the user\'s explicit mode when the record belongs to the same scope. Never permanently deletes.',
      inputSchema: schemaObject({recordId: str, reason: str, projectId: str, sourceEventId: str}, [
        'recordId',
        'reason',
      ]),
    },
    {
      name: 'brain_inspect_tool',
      description:
        'Inspect the tool names and schemas exposed by an enabled and approved external MCP server. Requires administrator opt-in.',
      inputSchema: schemaObject({id: str}, ['id']),
    },
    {
      name: 'brain_call_tool',
      description:
        'Invoke a registered external MCP tool ONLY when approved and explicitly enabled by local administrator. Otherwise returns disabled.',
      inputSchema: schemaObject({id: str, arguments: {type: 'object'}}, ['id']),
    },
  ];
}
export async function callTool(
  db: BrainDB,
  name: string,
  args: Record<string, unknown> = {},
  workingDirectory?: string,
): Promise<ToolResult> {
  try {
    if (
      args.host !== undefined &&
      !['codex', 'claude', 'opencode', 'chatgpt'].includes(String(args.host))
    ) {
      throw new BrainError('Invalid host');
    }
    if (args.projectId !== undefined && typeof args.projectId !== 'string') {
      throw new BrainError('Invalid project ID');
    }
    if (
      args.threadId !== undefined &&
      (typeof args.threadId !== 'string' || !args.threadId.trim() || args.threadId.length > 100)
    ) {
      throw new BrainError('Thread ID must have 1-100 characters');
    }
    if (args.cwd !== undefined && typeof args.cwd !== 'string') {
      throw new BrainError('Invalid working directory');
    }
    const scoped = [
      'brain_bootstrap',
      'brain_discover',
      'brain_get',
      'brain_style',
      'brain_prepare',
      'brain_resolve',
      'brain_review',
    ].includes(name);
    const projectId =
      scoped &&
      (args.projectId !== undefined || args.cwd !== undefined || workingDirectory !== undefined)
        ? resolveProjectScope(
            args.projectId as string | undefined,
            (args.cwd as string | undefined) || workingDirectory,
          ).projectId
        : (args.projectId as string | undefined);
    switch (name) {
      case 'brain_discover_project':
        if (typeof projectId !== 'string' || !projectId.trim()) {
          throw new BrainError('Explicit projectId required');
        }
        if (args.createDraft !== undefined && typeof args.createDraft !== 'boolean') {
          throw new BrainError('createDraft must be boolean');
        }
        return text(
          discoverProject(
            db,
            projectId,
            args.createDraft === true,
            undefined,
            args.files as string[] | undefined,
            args.fileOffset === undefined ? 0 : (args.fileOffset as number),
          ),
        );
      case 'brain_get_installed_skill':
        if (typeof projectId !== 'string' || !projectId.trim() || typeof args.id !== 'string') {
          throw new BrainError('Explicit projectId and skill ID required');
        }
        return text(getInstalledSkill(db, projectId, args.id));
      case 'brain_scaffold': {
        if (typeof projectId !== 'string' || !projectId.trim()) {
          throw new BrainError('Explicit projectId required');
        }
        const root = projectRoot(
          db,
          projectId,
          typeof args.cwd === 'string' ? args.cwd : workingDirectory || process.cwd(),
        );
        if (args.mode === 'feature') {
          return text(
            featurePlan(db, projectId, root, {
              name: args.name,
              template: args.template,
              root: args.root,
            }),
          );
        }
        if (args.mode === 'operation') {
          return text(
            operationPlan(db, projectId, root, {
              feature: args.feature,
              name: args.name,
              like: args.like,
              template: args.template,
            }),
          );
        }
        throw new BrainError('mode must be feature or operation');
      }
      case 'brain_propose_template':
      case 'brain_propose_pattern': {
        if (typeof projectId !== 'string' || !projectId.trim()) {
          throw new BrainError('Explicit projectId required');
        }
        const root = projectRoot(
          db,
          projectId,
          typeof args.cwd === 'string' ? args.cwd : workingDirectory || process.cwd(),
        );
        return text(
          name === 'brain_propose_template'
            ? proposeTemplate(db, projectId, root, {
                folder: args.folder,
                key: args.key,
                title: args.title,
                reason: args.reason,
              })
            : proposePattern(db, projectId, root, {
                key: args.key,
                title: args.title,
                summary: args.summary,
                useWhen: args.useWhen,
                pattern: args.pattern,
                reason: args.reason,
                dryRun: args.dryRun,
              }),
        );
      }
      case 'brain_projects':
        return text(db.projects());
      case 'brain_create_project_style': {
        if (
          typeof projectId !== 'string' ||
          !projectId.trim() ||
          !Number.isInteger(args.expectedProjectVersion)
        ) {
          throw new BrainError('Explicit projectId and expectedProjectVersion required');
        }
        if (args.select !== undefined && typeof args.select !== 'boolean') {
          throw new BrainError('select must be boolean');
        }
        return text(
          db.createProjectStyle(
            projectId,
            args.style,
            args.expectedProjectVersion as number,
            args.select !== false,
          ),
        );
      }
      case 'brain_update_project_style': {
        if (typeof args.projectId !== 'string' || !args.projectId.trim()) {
          throw new BrainError('Explicit projectId is required for updates');
        }
        if (
          typeof args.id !== 'string' ||
          !Number.isInteger(args.expectedVersion) ||
          !Number.isInteger(args.expectedProjectVersion)
        ) {
          throw new BrainError('Record ID and expected record/project versions are required');
        }
        if (
          !args.changes ||
          typeof args.changes !== 'object' ||
          Array.isArray(args.changes) ||
          !Object.keys(args.changes).length
        ) {
          throw new BrainError('Non-empty changes object required');
        }
        const allowed = [
          'appliesWhen',
          'compatibility',
          'standardLanguage',
          'preferences',
          'supportingLinks',
          'skillBindings',
          'requirements',
          'title',
          'summary',
          'content',
          'principles',
          'externalSkills',
          'reviewCriteria',
          'examples',
          'requiredIds',
          'tags',
          'useWhen',
          'priority',
          'checks',
        ];
        if (Object.keys(args.changes).some((key) => !allowed.includes(key))) {
          throw new BrainError('Unsupported update field');
        }
        if (
          args.conflicts !== undefined &&
          (!Array.isArray(args.conflicts) || !args.conflicts.every((v) => typeof v === 'string'))
        ) {
          throw new BrainError('Invalid conflicts');
        }
        if (Array.isArray(args.conflicts) && args.conflicts.length) {
          throw new BrainError(
            'Resolve repository/style conflicts before applying amendments',
            'CONFLICT',
            409,
          );
        }
        let changes = args.changes as Record<string, unknown>;
        if (args.sourceFiles !== undefined) {
          if (
            !Array.isArray(args.sourceFiles) ||
            !args.sourceFiles.length ||
            args.sourceFiles.length > 8
          ) {
            throw new BrainError('Supply 1-8 source evidence files');
          }
          if (!Array.isArray(args.conflicts)) {
            throw new BrainError('Provide conflicts: [] after reviewing evidence and precedence');
          }
          const folder = projectFolder(db, args.projectId);
          const citations = args.sourceFiles.map((value) => {
            if (
              !value ||
              typeof value !== 'object' ||
              typeof value.file !== 'string' ||
              typeof value.digest !== 'string'
            ) {
              throw new BrainError('Invalid source evidence');
            }
            const evidence = readRepositoryEvidence(folder, value.file);
            if (evidence.digest !== value.digest) {
              throw new BrainError(
                'Repository evidence changed: ' + value.file + '. Read it again before updating.',
                'CONFLICT',
                409,
              );
            }
            return 'Source: ' + evidence.file + ' (SHA-256 ' + evidence.digest + ')';
          });
          const current = db.scopedRecords(args.projectId).find((r) => r.id === args.id);
          if (!current) {
            throw new BrainError('Record is not selected in this project', 'NOT_FOUND', 404);
          }
          const content = changes.content === undefined ? current.content : changes.content;
          if (typeof content !== 'string') {
            throw new BrainError('Invalid content');
          }
          const missing = citations.filter((line) => !content.includes(line));
          changes = {
            ...changes,
            content:
              content + (missing.length ? '\n\nRepository evidence:\n' + missing.join('\n') : ''),
          };
        }
        const record = db.personalizeRecord(
          args.projectId,
          args.id,
          changes,
          args.expectedVersion as number,
          args.expectedProjectVersion as number,
        );
        return text({record, projectVersion: db.project(args.projectId).version, scope: 'project'});
      }
      case 'brain_resolve':
        if (!projectId) {
          throw new BrainError('Explicit projectId required');
        }
        return text(
          forAgents({
            ...resolveInstructions(db, projectId, args),
            complianceInstructions: complianceFor(args),
          }),
        );
      case 'brain_prepare':
        if (!projectId) {
          throw new BrainError('Explicit projectId required');
        }
        return text(
          forAgents({
            ...prepareInstructions(db, projectId, args),
            complianceInstructions: complianceFor(args),
          }),
        );
      case 'brain_bootstrap':
        return text(db.bootstrap(3500, projectId) + '\n\n' + complianceInstructions);
      case 'brain_discover': {
        const task = String(args.task || '');
        if (!task || task.length > 4000) {
          throw new BrainError('Task must have 1-4000 characters');
        }
        const kinds = Array.isArray(args.kinds)
          ? args.kinds.filter((k) => KINDS.includes(k))
          : undefined;
        return text(
          db.discover(
            task,
            kinds as Kind[] | undefined,
            Number(args.limit) || 12,
            projectId,
            args.context as TaskContext | undefined,
          ),
        );
      }
      case 'brain_get': {
        const r = db.scopedRecords(projectId).find((r) => r.id === String(args.id || ''));
        if (!r || r.status !== 'active') {
          throw new BrainError('Record not found or not active', 'NOT_FOUND', 404);
        }
        const linked = db.requiredRecords([r], projectId).filter((link) => link.id !== r.id);
        let folder: string | undefined;
        if (projectId) {
          try {
            folder = projectFolder(db, projectId);
          } catch {
            /* Availability can still be checked for agent/global skills. */
          }
        }
        const inventory = installedSkills(folder);
        return text({
          ...forAgent(r),
          complianceInstructions: complianceFor(args),
          requirementChecklist: groupChecklist(requirementChecklist([r, ...linked])),
          requiredLinked: linked.map(forAgent),
          skillAvailability: skillReferences(
            [r, ...linked],
            inventory.skills,
            args.host as string | undefined,
          ),
          skillScanIssues: inventory.issues,
          skillLoading:
            'Use brain_get_installed_skill with projectId and an available skill ID to load relevant instructions on demand. Missing or ambiguous references need attention.',
        });
      }
      case 'brain_style': {
        if (!db.hasDomain(args.domain)) {
          throw new BrainError('Invalid domain');
        }
        const domain = args.domain as Domain;
        return text(
          db
            .requiredRecords(
              db
                .scopedRecords(projectId)
                .filter((r) => r.kind === 'preference')
                .filter((r) => r.domain === domain || r.domain === 'general'),
              projectId,
            )
            .map((r) => ({
              id: r.id,
              keyId: r.keyId,
              title: r.title,
              content: r.content,
              examples: r.examples || [],
              principles: r.principles || [],
              externalSkills: r.externalSkills || [],
              reviewCriteria: r.reviewCriteria || [],
              priority: r.priority,
              version: r.version,
            })),
        );
      }
      case 'brain_review': {
        if (
          args.instructionSetId !== undefined ||
          args.artifacts !== undefined ||
          args.evidence !== undefined ||
          args.recordIds !== undefined ||
          args.task !== undefined
        ) {
          if (!projectId) {
            throw new BrainError('Artifact review requires project scope');
          }
          if (
            args.content !== undefined &&
            (typeof args.content !== 'string' || args.content.length > 150000)
          ) {
            throw new BrainError('Invalid artifact text');
          }
          return text({
            ...reviewArtifacts(db, projectId, args),
            complianceInstructions: complianceFor(args),
          });
        }
        if (typeof args.content !== 'string') {
          throw new BrainError('Text review requires content');
        }
        const content = String(args.content || '');
        if (content.length > 150000) {
          throw new BrainError('Artifact text exceeds 150000 characters');
        }
        return text({
          ...db.evaluate(
            content,
            db.hasDomain(args.domain) ? (args.domain as Domain) : 'general',
            projectId,
          ),
          complianceInstructions,
        });
      }
      case 'brain_feedback':
        return text(
          db.capture({
            rating: String(args.rating || ''),
            note: String(args.note || ''),
            recordId: args.recordId ? String(args.recordId) : null,
            projectId: projectId || null,
            sourceEventId: args.sourceEventId ? String(args.sourceEventId) : null,
            proposedContent:
              args.proposedContent === undefined ? null : String(args.proposedContent),
          }),
        );
      case 'brain_explain':
        return text(db.explainRecord(String(args.recordId || ''), projectId || undefined));
      case 'brain_remember':
        return text(
          db.capture({
            action: 'remember',
            rating: 'correction',
            note: String(args.reason || args.title || ''),
            projectId: projectId || null,
            sourceEventId: args.sourceEventId ? String(args.sourceEventId) : null,
            proposedContent: String(args.content || ''),
            proposal: {title: args.title, domain: args.domain, type: args.type},
          }),
        );
      case 'brain_forget':
        return text(
          db.capture({
            action: 'forget',
            rating: 'rejected',
            note: String(args.reason || ''),
            recordId: String(args.recordId || ''),
            projectId: projectId || null,
            sourceEventId: args.sourceEventId ? String(args.sourceEventId) : null,
          }),
        );
      case 'brain_inspect_tool': {
        const record = db.get(String(args.id || ''));
        if (!record || record.kind !== 'tool' || record.status !== 'active' || !record.backend) {
          throw new BrainError('Registered tool not found', 'NOT_FOUND', 404);
        }
        return text(await inspectBackend(record.backend));
      }
      case 'brain_call_tool': {
        const record = db.get(String(args.id || ''));
        if (!record || record.kind !== 'tool' || record.status !== 'active' || !record.backend) {
          throw new BrainError('Registered tool not found', 'NOT_FOUND', 404);
        }
        if (
          args.arguments &&
          (typeof args.arguments !== 'object' || Array.isArray(args.arguments))
        ) {
          throw new BrainError('arguments must be object');
        }
        return text(
          await invokeBackend(record.backend, (args.arguments as Record<string, unknown>) || {}),
        );
      }
      default:
        throw new BrainError('Unknown tool', 'NOT_FOUND', 404);
    }
  } catch (e) {
    return errorText(e);
  }
}

export async function mcpMain(db: BrainDB, chatProjectId?: string) {
  if (chatProjectId) {
    db.project(chatProjectId);
  }
  const deliveryInstructions = chatProjectId
    ? readOnlyComplianceInstructions
    : complianceInstructions;
  const exposedTools = chatProjectId
    ? tools()
        .filter((t) =>
          [
            'brain_bootstrap',
            'brain_discover',
            'brain_get',
            'brain_style',
            'brain_resolve',
          ].includes(t.name),
        )
        .map((t) => ({
          ...t,
          annotations: {readOnlyHint: true, destructiveHint: false, openWorldHint: false},
        }))
    : tools();
  // stdout is exclusively used for MCP JSON-RPC; never write log text here.
  const readline = createInterface({input: process.stdin, crlfDelay: Infinity});
  // Parsed JSON: only the top-level envelope is validated below; nested fields are read defensively.
  type JsonRpcRequest = {
    jsonrpc?: unknown;
    id?: unknown;
    method?: unknown;
    params?: {
      protocolVersion?: unknown;
      clientInfo?: {name?: unknown};
      name?: unknown;
      uri?: unknown;
      arguments?: {task?: unknown};
    };
  };
  const knownAgents = ['claude', 'codex', 'opencode'] as const;
  let agent: (typeof knownAgents)[number] | 'chatgpt' | 'unknown' = chatProjectId
    ? 'chatgpt'
    : (knownAgents.find((name) => name === process.env.PB_AGENT) ?? 'unknown');
  const mcpRunId = () => `${agent}:mcp:${process.pid}`;
  for await (const line of readline) {
    if (!line.trim()) {
      continue;
    }
    let request: JsonRpcRequest;
    try {
      request = JSON.parse(line);
    } catch {
      process.stdout.write(
        JSON.stringify({jsonrpc: '2.0', id: null, error: {code: -32700, message: 'Parse error'}}) +
          '\n',
      );
      continue;
    }
    if (
      !request ||
      typeof request !== 'object' ||
      Array.isArray(request) ||
      request.jsonrpc !== '2.0' ||
      typeof request.method !== 'string'
    ) {
      process.stdout.write(
        JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: {code: -32600, message: 'Invalid Request'},
        }) + '\n',
      );
      continue;
    }
    if (request.id === undefined || request.id === null) {
      continue;
    } // notifications
    let response: Record<string, unknown>;
    try {
      let result: unknown;
      switch (request.method) {
        case 'initialize': {
          if (
            typeof request.params?.protocolVersion !== 'string' ||
            !request.params.protocolVersion.trim()
          ) {
            throw new BrainError('initialize requires a protocolVersion string');
          }
          const clientName = String(request.params?.clientInfo?.name || 'unknown').slice(0, 80);
          if (agent === 'unknown') {
            const n = clientName.toLowerCase();
            agent = knownAgents.find((name) => n.includes(name)) ?? 'unknown';
          }
          result = {
            protocolVersion: MCP_PROTOCOL_VERSION,
            capabilities: {
              tools: {listChanged: false},
              resources: {listChanged: false},
              prompts: {listChanged: false},
            },
            serverInfo: {name: 'personal-brain-style', version: packageVersion() || 'unknown'},
            instructions:
              (chatProjectId
                ? `Read-only ChatGPT connection pinned to project ${chatProjectId}. Call brain_bootstrap, then brain_discover and brain_get for relevant styles. Local CLI skills cannot execute in ChatGPT; report unavailable skills honestly. `
                : '') +
              'This server stores personal working style, not project data.\n\n' +
              (chatProjectId ? readOnlyComplianceInstructions : complianceInstructions),
          };
          db.trace({
            agent,
            channel: 'mcp',
            runId: mcpRunId(),
            eventType: 'mcp.initialize',
            outcome: 'success',
            metadata: {client: clientName, projectId: chatProjectId || null},
          });
          break;
        }
        case 'ping':
          result = {};
          break;
        case 'tools/list': {
          result = {tools: exposedTools};
          db.trace({
            agent,
            channel: 'mcp',
            runId: mcpRunId(),
            eventType: 'mcp.tools.list',
            outcome: 'success',
            metadata: {count: exposedTools.length, projectId: chatProjectId || null},
          });
          break;
        }
        case 'tools/call': {
          const name = String(request.params?.name || '').slice(0, 80);
          const args =
            request.params?.arguments && typeof request.params.arguments === 'object'
              ? (request.params.arguments as Record<string, unknown>)
              : {};
          if (chatProjectId) {
            if (!exposedTools.some((t) => t.name === name)) {
              throw new BrainError('Tool unavailable in ChatGPT mode');
            }
            if (
              args.cwd !== undefined ||
              (args.projectId !== undefined && args.projectId !== chatProjectId)
            ) {
              throw new BrainError('This connection is pinned to one project');
            }
            args.projectId = chatProjectId;
          }
          let unregistered = false;
          if (
            [
              'brain_bootstrap',
              'brain_discover',
              'brain_get',
              'brain_style',
              'brain_prepare',
              'brain_resolve',
              'brain_review',
            ].includes(name)
          ) {
            if (args.projectId !== undefined && typeof args.projectId !== 'string') {
              throw new BrainError('Invalid project ID');
            }
            if (args.cwd !== undefined && typeof args.cwd !== 'string') {
              throw new BrainError('Invalid working directory');
            }
            const scope = resolveProjectScope(
              args.projectId as string | undefined,
              (args.cwd as string | undefined) || process.cwd(),
            );
            unregistered = !scope.projectId;
            args.projectId = scope.projectId;
          }
          if (unregistered) {
            result = errorText(new BrainError(UNREGISTERED_NOTICE, 'NOT_REGISTERED', 403));
          } else if (chatProjectId && name === 'brain_get') {
            const record = db
              .scopedRecords(chatProjectId)
              .find((r) => r.id === args.id && r.status === 'active');
            if (!record) {
              result = errorText(
                new BrainError('Record not found or not active', 'NOT_FOUND', 404),
              );
            } else {
              const linked = db
                .requiredRecords([record], chatProjectId)
                .filter((r) => r.id !== record.id);
              result = text({
                ...forAgent(record),
                requiredLinked: linked.map(forAgent),
                requirementChecklist: groupChecklist(requirementChecklist([record, ...linked])),
                complianceInstructions,
                skillLoading:
                  'External skills are references only. This connection does not read local skill files or execute CLI skills.',
              });
            }
          } else {
            result = await callTool(db, name, {
              ...args,
              ...(['brain_get', 'brain_review'].includes(name) && agent !== 'unknown'
                ? {host: agent}
                : {}),
            });
          }
          if (chatProjectId && result && typeof result === 'object') {
            const payload = result as {content?: Array<{text?: string}>};
            if (payload.content?.[0]?.text) {
              try {
                const info = JSON.parse(payload.content[0].text);
                if (info.complianceInstructions) {
                  info.complianceInstructions = readOnlyComplianceInstructions;
                }
                payload.content[0].text = JSON.stringify(info);
              } catch {
                payload.content[0].text = payload.content[0].text.replaceAll(
                  complianceInstructions,
                  readOnlyComplianceInstructions,
                );
              }
            }
          }
          const response = result as {isError?: boolean; content?: Array<{text?: string}>};
          const recordIds: string[] = [];
          if (typeof args.id === 'string' && /^[a-f0-9-]{36}$/i.test(args.id)) {
            recordIds.push(args.id);
          }
          let resultCount = 0,
            checkCount = 0,
            passed = false;
          let reviewStatus: string | undefined;
          const recordVersions: Record<string, number> = {};
          if (!response.isError && name === 'brain_bootstrap') {
            for (const item of db.bootstrapWithRecords(
              3500,
              typeof args.projectId === 'string' ? args.projectId : undefined,
            ).records) {
              recordIds.push(item.id);
              recordVersions[item.id] = item.version;
            }
          }
          if (
            !response.isError &&
            response.content?.[0]?.text &&
            [
              'brain_discover',
              'brain_style',
              'brain_review',
              'brain_get',
              'brain_prepare',
            ].includes(name)
          ) {
            try {
              const info = JSON.parse(response.content[0].text);
              if (name === 'brain_get' || name === 'brain_prepare') {
                for (const row of info.requiredLinked || info.records || []) {
                  recordIds.push(row.id);
                  recordVersions[row.id] = row.version;
                }
              }
              if (['brain_discover', 'brain_style'].includes(name) && Array.isArray(info)) {
                resultCount = info.length;
                for (const row of info) {
                  if (typeof row?.id === 'string') {
                    recordIds.push(row.id);
                    if (Number.isInteger(row.version)) {
                      recordVersions[row.id] = row.version;
                    }
                  }
                }
              }
              if (name === 'brain_review') {
                reviewStatus = typeof info.status === 'string' ? info.status : undefined;
                for (const row of info.results || []) {
                  if (typeof row?.recordId === 'string' && !recordIds.includes(row.recordId)) {
                    recordIds.push(row.recordId);
                    recordVersions[row.recordId] = row.recordVersion;
                  }
                }
                checkCount = Number(
                  info.automated ??
                    info.results?.filter(
                      (r: {verification?: unknown}) => r.verification === 'file-presence-only',
                    ).length ??
                    0,
                );
                passed = info.reviewId ? info.status === 'pass' : info.passed === true;
              }
            } catch {
              /* Never store tool payloads. */
            }
          }
          for (const id of recordIds) {
            if (recordVersions[id] === undefined) {
              const r = db.get(id);
              if (r) {
                recordVersions[id] = r.version;
              }
            }
          }
          let tracedProjectId: string | null = null;
          if (
            [
              'brain_discover_project',
              'brain_get_installed_skill',
              'brain_create_project_style',
              'brain_update_project_style',
              'brain_bootstrap',
              'brain_discover',
              'brain_get',
              'brain_style',
              'brain_prepare',
              'brain_resolve',
              'brain_review',
              'brain_remember',
              'brain_forget',
              'brain_feedback',
            ].includes(name)
          ) {
            tracedProjectId =
              typeof args.projectId === 'string'
                ? args.projectId
                : process.env.PB_PROJECT_ID || null;
          }
          // Learning tools answer {recorded:false, reason} when capture is off, paused or suppressed.
          let declined: string | undefined;
          if (!response.isError && /^brain_(remember|forget|feedback)$/.test(name)) {
            try {
              const r = JSON.parse(response.content?.[0]?.text || '{}');
              declined = r.recorded === false ? String(r.reason || 'Not recorded') : undefined;
            } catch {
              /* Not JSON: leave the outcome as success. */
            }
          }
          let outcome = response.isError ? 'error' : 'success';
          if (declined) {
            outcome = 'skipped';
          }
          db.trace({
            agent,
            channel: 'mcp',
            runId: typeof args.threadId === 'string' ? `${agent}:${args.threadId}` : mcpRunId(),
            eventType: `mcp.${name}`,
            outcome,
            recordIds,
            recordVersions,
            metadata: {
              projectId: tracedProjectId,
              sessionLinked: typeof args.threadId === 'string',
              tool: name,
              // Each count only where it means something, so other tools don't show a false 0.
              resultCount: ['brain_discover', 'brain_style'].includes(name)
                ? resultCount
                : undefined,
              checkCount: name === 'brain_review' ? checkCount : undefined,
              passed: name === 'brain_review' ? passed : undefined,
              reviewStatus,
              evidenceCount:
                name === 'brain_review' && Array.isArray(args.evidence)
                  ? args.evidence.length
                  : undefined,
              domain: String(args.domain || '').slice(0, 40),
              promptChars: typeof args.task === 'string' ? args.task.length : 0,
              // The agent's own activity wording, so skipped conditional guidance can be audited.
              activity:
                typeof (args.context as {activity?: unknown})?.activity === 'string'
                  ? String((args.context as {activity: string}).activity).slice(0, 80)
                  : undefined,
              // Error text only (our own messages); payloads are never stored.
              error: response.isError ? response.content?.[0]?.text : undefined,
              note: declined,
            },
          });
          break;
        }
        case 'resources/list':
          result = {
            resources: [
              {
                uri: 'brain://style/baseline',
                name: 'Personal working style',
                description: 'Concise user preferences',
                mimeType: 'text/plain',
              },
            ],
          };
          break;
        case 'resources/read': {
          if (request.params?.uri !== 'brain://style/baseline') {
            throw new BrainError('Unknown resource', 'NOT_FOUND', 404);
          }
          const baselineProject = chatProjectId || resolveProjectScope().projectId;
          result = {
            contents: [
              {
                uri: 'brain://style/baseline',
                mimeType: 'text/plain',
                text: baselineProject ? db.bootstrap(3500, baselineProject) : UNREGISTERED_NOTICE,
              },
            ],
          };
          break;
        }
        case 'prompts/list':
          result = {
            prompts: [
              {
                name: 'personalized_task',
                description: 'Plan a task using personal style and skill discovery',
                arguments: [{name: 'task', required: true}],
              },
            ],
          };
          break;
        case 'prompts/get': {
          if (request.params?.name !== 'personalized_task') {
            throw new BrainError('Unknown prompt');
          }
          const task = String(request.params?.arguments?.task || '');
          result = {
            description: 'Use Personal Brain to personalize a task',
            messages: [
              {
                role: 'user',
                content: {
                  type: 'text',
                  text: `Follow my personal working style. First call brain_discover for: ${task}. Load relevant skills through brain_get, then complete the task.\n\n${deliveryInstructions}`,
                },
              },
            ],
          };
          break;
        }
        default:
          throw new BrainError('Method not found', 'METHOD_NOT_FOUND', 404);
      }
      response = {jsonrpc: '2.0', id: request.id, result};
    } catch (e) {
      response = {
        jsonrpc: '2.0',
        id: request.id,
        error: {
          code: e instanceof BrainError && e.code === 'METHOD_NOT_FOUND' ? -32601 : -32602,
          message: e instanceof Error ? e.message : String(e),
        },
      };
    }
    process.stdout.write(JSON.stringify(response) + '\n');
  }
}
