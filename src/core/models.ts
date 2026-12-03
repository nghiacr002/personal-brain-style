export const KINDS = ['preference', 'skill', 'example', 'review', 'tool'] as const;
export type Kind = (typeof KINDS)[number];
/** Project lessons are project-only styles tagged with their type and listed at session start. */
export const LESSON_TYPES = ['pitfall', 'term'] as const;
export type LessonType = (typeof LESSON_TYPES)[number];
export type Status = 'active' | 'draft' | 'archived';
export const DOMAINS = [
  'general',
  'thinking',
  'architecture',
  'diagrams',
  'writing',
  'coding',
  'technology',
  'reviews',
  'communication',
  'design',
  'tools',
] as const;
export type Domain = string;
/** "My Behavior": where anything saved without a capability goes. */
export const DEFAULT_DOMAIN = 'general';
export type TestRule = {
  type: 'contains' | 'not_contains' | 'max_length' | 'min_length';
  value: string | number;
  label?: string;
};
export type Requirement = {
  id: string;
  label: string;
  type: 'artifact' | 'manual';
  /** The proof a manual requirement expects in brain_review evidence. */
  verify?: 'command' | 'file' | 'sample';
  extension?: string;
  extensions?: string[];
  when?: Applicability;
};
export type ToolBackend = {
  command: string;
  args: string[];
  toolName: string;
  enabled: boolean;
  timeoutMs?: number;
};
export type Applicability = {
  activities?: string[];
  formats?: string[];
  languages?: string[];
  frameworks?: string[];
  targets?: string[];
};
export type SkillBinding = {
  name: string;
  when?: Applicability;
  required: boolean;
  fallback: string;
};
export type PreferenceValue = {key: string; value: string};
export type TaskContext = {
  activity?: string;
  formats?: string[];
  languages?: string[];
  frameworks?: string[];
  targets?: string[];
  preferences?: PreferenceValue[];
};
/** A code pattern's checks. Exactly one kind per rule; see docs/HARDENING.md. */
export type PatternCheck =
  | {path: {allow?: string[]; deny?: string[]; name?: string}}
  | {imports: {forbid: string[]; allow?: string[]; sameSlice?: string}}
  | {semgrep: {rule: string}}
  | {command: {run: string; script?: string; sha256?: string}}
  | {review: {questions: string[]}};
export type PatternRule = {
  id: string;
  tell: string;
  applies_to?: string[];
  severity: 'block' | 'warn';
  check: PatternCheck;
};
/** Rule pack carried by a record in the Code patterns capability; keyId is the pattern id. */
export type PatternSpec = {
  group: 'architecture' | 'add-on';
  /** Named paths used as {name} or {name.key} in globs; projects and structure links override them. */
  settings?: Record<string, string | Record<string, string>>;
  rules: PatternRule[];
  requires?: string[];
  conflictsWith?: string[];
  structureLinks?: Array<{
    languages: string[];
    style?: string;
    settings: Record<string, string | Record<string, string>>;
  }>;
  referenceSlice?: string;
};
export const PATTERN_DOMAIN = 'code-patterns';
/**
 * A code template's scaffold (on a Template record). feature: a new feature or module folder;
 * operation: a new operation inside an existing feature (the feature's closest sibling wins over
 * these files); starter: a new service repository. Placeholders: {{pb:name}} kebab-case,
 * {{pb:Name}} PascalCase, {{pb:nameCamel}}, {{pb:name_snake}}, {{pb:NAME_SNAKE}}; paths may also
 * use the code pattern's settings such as {features}.
 */
export type ScaffoldSpec = {
  mode: 'feature' | 'operation' | 'starter';
  appliesTo?: {patterns?: string[]; languages?: string[]};
  /** Where files go: e.g. {features}/{{pb:name}} (feature) or the feature folder (operation). */
  root?: string;
  /** Used when a pattern setting is a glob with no matching folder yet. */
  defaults?: Record<string, string>;
  files?: Array<{path: string; content: string}>;
  /** Places that usually change too (operation), as instructions. */
  touch?: string[];
  next?: string[];
  /** starter only */
  create?: string;
  pattern?: string;
  styles?: string[];
  hardening?: Record<string, unknown>;
  firstFeature?: string;
};
export type BrainRecord = {
  pattern?: PatternSpec;
  scaffold?: ScaffoldSpec;
  compatibility?: boolean;
  standardLanguage?: string;
  appliesWhen?: Applicability;
  supportingLinks?: Array<{recordId: string; when: Applicability}>;
  skillBindings?: SkillBinding[];
  preferences?: PreferenceValue[];
  sourceVersion?: number;
  id: string;
  keyId?: string;
  sourceStyleId?: string;
  kind: Kind;
  domain: Domain;
  projectId?: string;
  title: string;
  summary: string;
  content: string;
  tags: string[];
  useWhen?: string;
  /** Sent to agents at session start and enforced before edits, without a prompt match. */
  alwaysApply?: boolean;
  requiredIds?: string[];
  examples?: string[];
  principles?: string[];
  externalSkills?: string[];
  reviewCriteria?: string[];
  requirements?: Requirement[];
  priority: number;
  status: Status;
  version: number;
  createdAt: string;
  updatedAt: string;
  checks: TestRule[];
  backend: ToolBackend | null;
};
export type RecordInput = Omit<BrainRecord, 'id' | 'version' | 'createdAt' | 'updatedAt'>;
export type Revision = {
  id: string;
  recordId: string;
  version: number;
  action: 'create' | 'update' | 'restore';
  snapshot: BrainRecord;
  at: string;
};
export type Feedback = {
  id: string;
  recordId: string | null;
  rating: 'accepted' | 'rejected' | 'correction';
  note: string;
  createdAt: string;
  projectId: string | null;
  /** Agent and project-analysis items are proposals only; approval happens in the user interface. */
  source: 'user' | 'agent' | 'projects';
  sourceEventId: string | null;
  proposedContent: string | null;
  baseVersion: number | null;
  /** revision: content change proposed; execution: rule exists but was not followed; missing: no rule targeted. */
  diagnosis: 'revision' | 'execution' | 'missing';
  status: 'pending' | 'accepted' | 'dismissed' | 'superseded';
  decidedAt: string | null;
  appliedVersion: number | null;
  /** revise edits recordId; remember creates a record from proposal; forget archives recordId. */
  action: 'revise' | 'remember' | 'forget';
  /** type marks a project lesson: pitfall = mistake to avoid, term = glossary entry. */
  /**
   * code: an agent-extracted code template or code pattern (rule pack) from a repository; the
   * proposed content is its JSON. Never saved without the user's review.
   */
  proposal: {
    title: string;
    domain: string;
    type?: LessonType;
    code?: {kind: 'template' | 'pattern'; key: string};
  } | null;
  /** Source items folded into this candidate by consolidation. */
  evidenceIds: string[];
};
export class BrainError extends Error {
  code: string;
  status: number;
  constructor(message: string, code: string = 'INVALID_REQUEST', status: number = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}
export const validKind = (v: unknown): v is Kind => KINDS.includes(v as Kind);
export const validDomain = (v: unknown): v is Domain =>
  typeof v === 'string' && /^[a-z][a-z0-9-]{0,59}$/.test(v);
export const slug = (value: string) =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);

export type ProjectAssignment = {recordId: string; override: string | null};
export type Project = {
  id: string;
  name: string;
  description: string;
  assignments: ProjectAssignment[];
  version: number;
  updatedAt: string;
};
