type Kind = 'preference' | 'skill' | 'example' | 'review' | 'tool';
type View =
  | Kind
  | 'skills'
  | 'domains'
  | 'projects'
  | 'overview'
  | 'discover'
  | 'feedback'
  | 'effectiveness'
  | 'history'
  | 'activation'
  | 'trace'
  | 'baseline'
  | 'review_simulator';
type RecordItem = {
  scaffold?: {
    mode: 'feature' | 'operation' | 'starter';
    appliesTo?: {patterns?: string[]; languages?: string[]};
    root?: string;
    files?: Array<{path: string}>;
    create?: string;
  };
  compatibility?: boolean;
  standardLanguage?: string;
  appliesWhen?: unknown;
  sourceStyleId?: string;
  sourceVersion?: number;
  supportingLinks?: Array<{recordId: string; when: unknown}>;
  skillBindings?: Array<{name: string; required: boolean; fallback: string; when?: unknown}>;
  preferences?: Array<{key: string; value: string}>;
  keyId?: string;
  requirements?: Array<{
    id: string;
    label: string;
    type: string;
    extension?: string;
    extensions?: string[];
    when?: unknown;
  }>;
  useWhen?: string;
  alwaysApply?: boolean;
  skillWarnings?: string[];
  projectId?: string;
  id: string;
  kind: Kind;
  domain: string;
  title: string;
  summary: string;
  content: string;
  tags: string[];
  requiredIds?: string[];
  examples?: string[];
  principles?: string[];
  externalSkills?: string[];
  reviewCriteria?: string[];
  priority: number;
  status: string;
  version: number;
  updatedAt: string;
  createdAt: string;
  checks: unknown[];
  backend: unknown;
};
type ProjectTemplate = {id: string; name: string; styleIds: string[]; builtIn?: boolean};
type Summary = {
  projectDefaultStyleIds?: string[];
  projectTemplates?: ProjectTemplate[];
  domainRegistry?: Array<{
    id: string;
    name: string;
    combinable?: boolean;
    styles?: number;
    skills?: number;
    examples?: number;
    rules?: number;
    projects?: number;
  }>;
  total: number;
  revisions: number;
  feedback: number;
  counts: Record<Kind, number>;
};
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const main = $('main'),
  editor = $('editor') as HTMLDialogElement,
  revisions = $('revisions') as HTMLDialogElement;
const labels: Record<string, string> = {
  skills: 'Skill discovery',
  domains: 'Capabilities',
  projects: 'Projects',
  baseline: 'Startup index',
  review_simulator: 'Text Review',
  overview: 'Overview',
  preference: 'My Preferences',
  skill: 'Skills',
  example: 'Templates',
  review: 'Review Standards',
  tool: 'MCP Tool Catalog',
  discover: 'Style discovery',
  feedback: 'Learning',
  effectiveness: 'Effectiveness',
  history: 'Activity',
  activation: 'Agent setup',
  trace: 'Trace Explorer',
};
let active: View = 'overview',
  items: RecordItem[] = [],
  editing: RecordItem | null = null,
  search = '',
  domain = 'all',
  summary: Summary | null = null;

const esc = (v: unknown) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (ch) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[ch] || ch,
  );
function domainRegistry(): NonNullable<Summary['domainRegistry']> {
  return (
    summary?.domainRegistry ||
    [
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
    ].map((id) => ({id, name: id}))
  );
}
function domainName(id: string) {
  return domainRegistry().find((d) => d.id === id)?.name || id;
}
function domainOptions(selected: string) {
  return domainRegistry()
    .map(
      (d) =>
        `<option value="${esc(d.id)}" ${d.id === selected ? 'selected' : ''}>${esc(d.name)}</option>`,
    )
    .join('');
}
const formatTime = (s: string) =>
  new Date(s).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
const kindLabel = (kind: string) =>
  (
    ({
      preference: 'Preference',
      skill: 'Skill',
      example: 'Template',
      review: 'Review rule',
      tool: 'MCP tool',
    }) as Record<string, string>
  )[kind] || kind;
const ch = (kind: string) => `<span class="chip ${esc(kind)}">${esc(kindLabel(kind))}</span>`;
const empty = (title: string, desc: string) =>
  `<div class="empty"><span>◌</span><b>${esc(title)}</b><p>${esc(desc)}</p></div>`;

// Every major feature includes an accessible info button with concrete How / Why guidance.
type Help = {
  title?: string;
  group?: string;
  what: string;
  how: string;
  why: string;
  limitations: string;
  example: string;
};
const HELP: Record<string, Help> = {
  effectiveness: {
    what: 'Whether your styles make AI output better, measured two ways.',
    how: 'Daily work: how often your prompts still have to correct the agent, and how often a captured lesson repeats one you already approved. Controlled comparison: the same task runs with and without the project styles in Codex or Claude, and both outputs are scored by the same checks.',
    why: 'Usage shows styles are delivered; only a with/without comparison shows they help.',
    limitations:
      'Corrections are detected by phrasing ("always", "next time", "don\'t"…), so they are an estimate. The comparison checks text in the final answer and passes the styles directly in the prompt; it does not test MCP discovery or files the agent writes.',
    example:
      'Task "Write a release note" with checks contains: <html, contains: flowchart, absent: TODO.',
  },
  skills: {
    what: 'Installed skills and the styles that require them.',
    how: 'Choose global or project scope, search the inventory, and filter to Needs attention. Expand installations to compare file locations; Rescan skills rereads installed files.',
    why: 'Find missing requirements and conflicting copies before using them with an agent.',
    limitations: 'Scanning does not install skills or select a conflicting copy.',
    example: 'Two styles requiring the same skill appear together in one row.',
  },
  projects: {
    what: 'Project-specific working preferences.',
    how: 'Assign active shared records and optional instruction overrides. Only selections and their required dependencies apply.',
    why: 'Use different working styles across projects without copying the library.',
    limitations:
      'Agents need an explicit project ID. Selecting a project here does not switch agent sessions.',
    example: 'Use a sky blue design style for one project and a minimal design style for another.',
  },
  overview: {
    what: 'An inventory of personal working methods shared across agent runtimes.',
    how: 'Shows active preferences, skills, examples, checks and recorded revisions. Edit from the library; agents read the latest approved versions.',
    why: 'Keep your personal work style consistent without copying the same instructions into each conversation.',
    limitations: 'The dashboard is not a project-memory manager or an agent-runtime monitor.',
    example: 'Add a global writing rule; both Claude and Codex receive it in subsequent tasks.',
  },
  preference: {
    what: 'Global personal design, thinking and writing preferences.',
    how: 'Store each rule as a versioned record with a domain, tags and priority. Startup and task hooks select relevant rules.',
    why: 'Your work standards become portable between Claude Code and Codex.',
    limitations: 'These rules influence generated output; they cannot force an agent to obey them.',
    example: 'Require compact rounded diagrams with orthogonal connectors.',
  },
  skill: {
    what: 'Step-by-step procedures an agent can discover for a task.',
    how: 'The prompt hook selects matching skills; an MCP agent can search with brain_discover and retrieve full text using brain_get.',
    why: 'Reusable procedures are more reliable and easier to improve than a monolithic prompt.',
    limitations: 'A discovered skill is not evidence of executed steps.',
    example: 'For a diagram, choose a layout, generate draw.io XML and validate it.',
  },
  example: {
    what: 'Reusable templates: document outlines, code scaffolds or prompt starters you define once and reuse.',
    how: 'Store a template under a capability with searchable tags. Copy it from the Library, or let agents find it through MCP discovery.',
    why: 'Starting from an agreed template keeps outputs consistent and saves rewriting the same structure.',
    limitations:
      'Examples are general templates, never private project facts or automatically rendered artifacts.',
    example: 'An acceptance-criteria template with actors, triggers and results.',
  },
  review: {
    what: 'Your quality criteria, including deterministic text checks and manual rubrics.',
    how: 'Define checks for forbidden/required terms and length. Call brain_review to evaluate provided text. Visual inspections require external rendering.',
    why: 'Detect recurring issues before accepting an output.',
    limitations: 'A text check does not prove diagrams render or architectures are correct.',
    example:
      'Reject document placeholders such as TBD; separately inspect visual connector crossings.',
  },
  tool: {
    what: 'A catalog of external MCP capabilities available to your agents.',
    how: 'Store a tool description. An administrator can configure and enable its command and tool name after review. Agents discover, inspect and invoke using MCP.',
    why: "Agents find the right drawing or document tool without loading every tool's definition.",
    limitations:
      'Catalog entries do not install servers. External invocation remains disabled until configured and approved.',
    example: 'Register an approved draw.io MCP for editable diagrams.',
  },
  discover: {
    what: 'A simulator to inspect which styles and skills match a proposed task.',
    how: 'Searches active records and ranks matches. Use the review simulator to test deterministic checks. This runs from the UI, not an agent.',
    why: 'Find missing tags and improve discovery without spending model tokens.',
    limitations: 'UI searches do not prove Claude or Codex called the MCP server.',
    example: "Search 'draw an architecture diagram' and verify a drawing skill appears.",
  },
  activation: {
    what: 'Automatically supplies personal style to Claude Code and Codex.',
    how: 'SessionStart sends a compact index. UserPromptSubmit suggests matching record IDs and versions. MCP remains available for deeper retrieval.',
    why: "You do not need to type 'load my style' at every new session.",
    limitations:
      'Hook installation does not prove a live agent executed the hook. Confirm this in Trace Explorer.',
    example:
      'Start Claude, ask to draw a diagram and inspect its recorded hook.prompt.context event.',
  },
  feedback: {
    what: 'The learning loop: learn from your work and projects, give feedback, consent to changes, and let agents reuse them.',
    how: 'Agents relay corrections and your remember/forget requests; Learn from your projects compares selected projects and proposes shared-style updates. Review each proposal with its evidence, apply it globally or to one project, consolidate related items, or dismiss it so it is not suggested again. Applying writes a new style version (undo from History).',
    why: 'Prevent the same mistake from repeating across agents.',
    limitations:
      'Feedback is not model fine-tuning and does not change active preferences automatically.',
    example:
      'Record that a diagram had unnecessary crossing lines; edit the approved diagram rule.',
  },
  history: {
    what: 'An audit trail of style edits, restores and feedback.',
    how: "Every record edit creates a new immutable revision. Open a record's History to restore an earlier snapshot as a new version.",
    why: 'Make style changes reversible and explainable.',
    limitations:
      'The activity log is not agent trace telemetry; use Trace Explorer for live agent events.',
    example: 'Restore version 2 of your writing rules without deleting later history.',
  },
  trace: {
    what: 'Reverse trace of Personal Brain calls made by Claude Code and Codex.',
    how: 'Collects SessionStart and prompt hook deliveries plus MCP initialization, search, get, review and feedback calls. Filter by agent, channel or knowledge record, then inspect which records and versions were delivered.',
    why: 'Understand whether the Brain was contacted, which instructions were emitted and where the process stopped.',
    limitations:
      'A delivered instruction is not proof it affected the final answer. MCP processes and hook sessions may not share a correlation ID. Prompts and tool payloads are not stored.',
    example:
      'For a draw.io request, confirm hook.prompt.context listed your drawing style; then look for mcp.brain_get or mcp.brain_review.',
  },
  trace_filters: {
    title: 'Filter activity',
    group: 'Trace Explorer',
    what: 'Narrows the timeline below to the events you care about.',
    how: 'Project limits events and the metric counts to one project. Agent and Channel narrow the timeline by Claude/Codex and hook/MCP. Reverse by rule shows only events that mention one style or skill. Refresh reloads, and Export saves the visible events as JSON.',
    why: "Answers questions like 'did Codex ever load my review checklist in this project?'",
    limitations:
      'Metric counts follow the Project filter only. Demo traces stay hidden unless you include them.',
    example:
      "Project Personal Brain + Reverse by rule 'UI/UX preferences' lists every event that delivered that style.",
  },
  trace_samples: {
    title: 'Sample traces',
    group: 'Trace Explorer',
    what: 'Creates or clears clearly marked synthetic events so you can see how a full trace looks.',
    how: 'Generate adds demo events tagged DEMO ONLY; Clear removes them. They appear in the timeline only when Include demo traces is ticked.',
    why: 'Lets you learn the timeline without waiting for real agent activity.',
    limitations:
      'Demo events never count in the metrics and are not evidence of real agent behavior.',
    example: 'Generate, tick Include demo traces, and follow one demo run from hook to review.',
  },
  trace_styles: {
    title: 'Style usage',
    group: 'Trace Explorer',
    what: 'How often agents used each style in the selected project scope.',
    how: 'Loaded counts successful brain_get and brain_prepare calls that returned the style, split by agent; Sessions counts the distinct sessions that loaded it. Offered counts hook messages that suggested it, and Reviewed counts compliance reviews that checked work against it. The loaded percentage next to Offered compares loads with offers: a low figure means hooks offer the style for tasks it does not fit, so its tags or Use when text need tightening. Select a style name to filter the timeline to it.',
    why: 'Shows which styles agents actually rely on, which are only offered, and which are never used.',
    limitations:
      'A load shows that an agent read the style, not that it followed it. Errors, blocked calls and demo events are not counted.',
    example: 'Agent roles loaded 40 times by Claude and 12 by Codex across 18 sessions.',
  },
  trace_timeline: {
    title: 'Observed event timeline',
    group: 'Trace Explorer',
    what: 'Every recorded hook and MCP call that matches your filters, newest first.',
    how: 'Each row shows the event, project, agent, outcome and session, plus the style records it delivered and their versions. Inspect recorded evidence shows the raw metadata.',
    why: 'Lets you trace a specific agent session back to the exact style versions it received.',
    limitations:
      'Hook sessions and MCP sessions can have different IDs, so one conversation may appear as unlinked rows.',
    example:
      "A brain_get row listing 'Warm terracotta\u2026 v2' shows the agent loaded that version.",
  },
  revisions_metric: {
    title: 'Revisions',
    group: 'Overview \u00b7 metric',
    what: 'The total number of saved versions across all records in your library.',
    how: 'Every save, restore or project update creates a new version. Old versions are kept until the record itself is deleted. Open Change history to browse them.',
    why: 'Shows how actively your styles are evolving, and that edits add versions instead of overwriting.',
    limitations: 'A high count is not a quality signal. It includes small wording fixes.',
    example: 'Editing one style three times adds 3.',
  },
  knowledge_library: {
    title: 'Knowledge library',
    group: 'Overview',
    what: 'The six library records changed most recently.',
    how: 'Sorted by last update. Selecting a title opens it in the record editor.',
    why: 'A quick way back to what you were working on.',
    limitations:
      'Shows shared library records only; project-private copies appear in their project.',
    example: 'After updating the palette, its record appears at the top.',
  },
  trace_startup: {
    title: 'Startup injections',
    group: 'Trace Explorer \u00b7 metric',
    what: "How many times a session-start hook sent Personal Brain's compact style index into a new Claude Code or Codex session.",
    how: 'Counts real hook.session.context events, excluding demo data, for the project selected in Filter activity. Agent and channel filters do not change this number.',
    why: 'Shows whether new sessions are actually receiving your style index.',
    limitations:
      'One injection per session is expected. It proves the index was sent, not that the agent read it.',
    example: '3 new Claude sessions today add 3.',
  },
  trace_prompt: {
    title: 'Task matches',
    group: 'Trace Explorer \u00b7 metric',
    what: 'How many prompts triggered the task hook to suggest matching style records (IDs and versions).',
    how: 'Counts real hook.prompt.context events for the selected project. Each one is a prompt where the hook found relevant records.',
    why: "Tells you whether your styles' keywords and Use-when text actually match the work you ask for.",
    limitations:
      'A match only suggests records. The agent still decides whether to load them with brain_get.',
    example: "Asking 'draw a network diagram' adds 1 if a diagram style matched.",
  },
  trace_tokens: {
    title: 'Estimated context tokens',
    group: 'Trace Explorer \u00b7 metric',
    what: 'A rough size of all the text the hooks added to agent context.',
    how: 'Sums the characters of emitted hook events for the selected project and divides by 4.',
    why: 'Helps you spot styles or indexes that make every prompt expensive.',
    limitations:
      'It is an estimate, not model input/output usage, cached tokens or billing. MCP responses are not included.',
    example: 'A 2,000-character index sent 10 times is about 5,000 tokens.',
  },
  trace_discovery: {
    title: 'Discovery calls',
    group: 'Trace Explorer \u00b7 metric',
    what: 'How many times an agent searched your library through the brain_discover MCP tool.',
    how: 'Counts real mcp.brain_discover calls for the selected project.',
    why: 'Shows agents looking for styles beyond what the hook suggested.',
    limitations:
      'A search returns a shortlist only. It does not mean any record was loaded or used.',
    example: "An agent searching for 'review checklist' before a code review adds 1.",
  },
  trace_loads: {
    title: 'Instruction loads',
    group: 'Trace Explorer \u00b7 metric',
    what: "How many times an agent loaded a record's full instructions with the brain_get MCP tool.",
    how: 'Counts real mcp.brain_get calls for the selected project. Loading one style counts once, even when it pulls in required linked records.',
    why: 'The best available signal that agents read your full instructions instead of only the index.',
    limitations:
      'Loading is not following. Check outputs or review calls for evidence of compliance.',
    example: 'Opening the UI/UX style before a design task adds 1.',
  },
  trace_reviews: {
    title: 'Review calls',
    group: 'Trace Explorer \u00b7 metric',
    what: 'How many compliance reports agents submitted with the brain_review MCP tool.',
    how: 'Counts real mcp.brain_review calls for the selected project. Each report lists checks with pass, fail or not-verified evidence.',
    why: 'The only metric where agents report checking their work against your styles.',
    limitations:
      'Agent-reported passes stay Not verified, and a review call does not prove the artifact is correct.',
    example: 'An agent finishing a UI change and submitting its checklist adds 1.',
  },
  external_skills: {
    title: 'Procedure references',
    group: 'Overview · metric',
    what: 'External procedure references in your preferences, including legacy required skills and structured bindings.',
    how: 'Counts each reference, including optional bindings. Applicability is resolved per task.',
    why: 'Preferences describe desired behavior; external skills supply procedures when relevant.',
    limitations:
      'A reference does not install a skill or prove it was read. Optional missing procedures do not block work.',
    example: 'A renderer used only for Draw.io counts as one reference.',
  },
  review_criteria: {
    title: 'Style review criteria',
    group: 'Overview \u00b7 metric',
    what: 'The total number of review criteria written into your styles in the library.',
    how: "Adds up every line in each style's Review criteria field. Agents see them as a checklist when they load a style.",
    why: 'Shows how much of your library can actually be checked, not just followed.',
    limitations:
      'Most criteria are manual checks that need evidence. Retrieval does not prove they were checked.',
    example: 'A design style with 6 criteria contributes 6.',
  },
  activation_hooks: {
    title: 'Hook status',
    group: 'Agent setup',
    what: 'Whether the Personal Brain hooks are installed in your Claude Code and Codex configuration files.',
    how: "Reads each agent's settings file and checks for the Personal Brain hook entries. 'Changed' means the file differs from what activation wrote.",
    why: 'Without the hooks, new sessions get no style index and prompts get no task matches.',
    limitations:
      'Installed is not running. Codex also requires you to trust the hooks in /hooks. Confirm real events in Trace Explorer.',
    example: 'Claude Code: Installed \u00b7 Codex: Not installed \u2192 run the activation script.',
  },
  activation_auto: {
    title: 'Automatic behavior',
    group: 'Agent setup',
    what: 'What the hooks do on their own once installed.',
    how: 'SessionStart sends a compact style index. UserPromptSubmit matches each prompt and suggests record IDs and versions. Agents then load full instructions with brain_get.',
    why: "You do not need to say 'load my style' in every session.",
    limitations:
      'Hooks only supply context. They do not send prompts, run a second agent or store project memory.',
    example: "You type 'review this PR'; the hook suggests your review checklist record.",
  },
  field_kind: {
    title: 'Type',
    group: 'Record editor · field',
    what: 'Preference, Template, Review rule or MCP Tool.',
    how: 'Preferences describe desired behavior, templates provide starting points, review rules define checks and tools describe MCP capabilities. Technical procedures belong in external skills.',
    why: 'The type determines where the record appears and how agents discover it.',
    limitations: 'Changing a type preserves history but changes its classification.',
    example:
      "Use a Preference for 'prefer square boxes' and reference a drawing skill for technical steps.",
  },
  field_domain: {
    title: 'Capability type',
    group: 'Record editor \u00b7 field',
    what: 'The capability group this record belongs to, such as Design, Coding or Diagrams.',
    how: 'Used to group and filter records in the Library and Capabilities screens, and as a discovery signal.',
    why: 'Consistent grouping makes records easy to find and keeps the capability counts accurate.',
    limitations: 'Grouping does not limit which projects can select the record.',
    example: 'A color palette record belongs under Design system.',
  },
  field_priority: {
    title: 'Priority (0\u2013100)',
    group: 'Record editor \u00b7 field',
    what: 'How strongly this record is ranked when several records match.',
    how: 'With no search query, records are ordered by priority. With a query, it breaks ties between equal matches.',
    why: 'Puts your most important rules first in the index and task suggestions.',
    limitations: 'Priority changes ordering only. It cannot force an agent to obey a rule.',
    example: 'Set a core review standard to 95 and a niche example to 60.',
  },
  field_status: {
    title: 'Status',
    group: 'Record editor \u00b7 field',
    what: 'Whether agents can receive this record: Active, Draft or Archived.',
    how: 'Only Active records are sent in the startup index and returned by discovery. Draft and Archived records stay in the library and history.',
    why: 'Lets you work on a rule without agents seeing it yet, or retire one without deleting it.',
    limitations:
      'Projects that already selected a now-archived record keep the selection until you change it.',
    example: 'Save a new palette as Draft, review it, then switch it to Active.',
  },
  library: {
    what: 'Examples for all personal working style domains.',
    how: 'Use the sample library loader to add missing example records. It never replaces titles already present.',
    why: 'Provide concrete starting material for drawing, writing, architecture and review.',
    limitations: 'These are editable examples, not universal rules or project knowledge.',
    example:
      'Seed Mermaid syntax guidance, editable draw.io procedures, review rubrics and UI standards.',
  },
  trace_reverse: {
    what: 'Find all observed events that mention one selected knowledge record.',
    how: 'Choose a preference or skill. Trace Explorer filters by its record ID and shows the recorded version used in each event.',
    why: 'Check whether a specific rule was actually delivered or requested over time.',
    limitations: 'An event referencing a rule is not proof the agent complied with it.',
    example:
      "Select 'Editable draw.io architecture style' and find relevant Claude and Codex hook deliveries.",
  },
  trace_demo: {
    what: 'Clearly marked synthetic trace walkthroughs.',
    how: 'Create example Claude and Codex timelines, then enable Show demos. Demo events are stored separately from live statistics and may be removed.',
    why: 'Understand trace data before connecting real agents.',
    limitations: 'Demonstrations are not real Claude or Codex activity.',
    example: 'A sample diagram flow shows session hook, task hook, discover, get and review.',
  },
  fields: {
    what: 'The schema for a personal style record.',
    how: 'Type selects skill, preference, example, review or tool. Domain and tags drive retrieval. Priority affects ordering. Status controls agent visibility; saving creates a revision.',
    why: 'Well-structured records improve discovery and allow safe rollback.',
    limitations: 'Do not store passwords or project secrets in personal style records.',
    example: 'Type Skill; domain Diagrams; tags drawio, architecture; priority 95.',
  },
  revision: {
    what: 'Immutable history for a single style record.',
    how: 'Updating or restoring always creates a new version while preserving old snapshots.',
    why: 'You can test improvements and recover a previous style rule.',
    limitations: 'Restoring rules does not undo output already generated by an agent.',
    example: 'Restore a compact layout rule from v2 while keeping v3 and v4 in history.',
  },
  baseline: {
    what: 'Compact record index loaded at agent startup.',
    how: 'Bootstrap lists active style titles, IDs and versions within a character budget. brain_get retrieves full instructions and required links on demand.',
    why: 'Keep routine context small while preserving essential working standards.',
    limitations: 'The index may omit records when its budget is reached; discovery can find them.',
    example:
      'Startup identifies writing and architecture styles; the agent retrieves only styles relevant to its task.',
  },
  review_simulator: {
    what: 'Test text validation locally before using the rule with an agent.',
    how: 'Paste content, choose a domain and run stored deterministic checks.',
    why: 'See what automated checks can detect and what still needs a human inspection.',
    limitations: 'It is not a full document or diagram renderer.',
    example: 'Paste a BRD containing TBD and inspect the failure.',
  },
};
const helpTitle = (key: string) =>
  HELP[key]?.title ||
  labels[key] ||
  key.replace(/_/g, ' ').replace(/\b\w/g, (s) => s.toUpperCase());
const infoButton = (key: string) =>
  `<button type="button" class="info-button" data-info="${esc(key)}" aria-label="About ${esc(helpTitle(key))}" title="About ${esc(helpTitle(key))}">i</button>`;
function showHelp(key: string) {
  const entry = HELP[key] || HELP.overview;
  $('helpTitle').textContent = helpTitle(key);
  $('helpGroup').textContent = entry.group || 'How Personal Brain works';
  $('helpContent').innerHTML = [
    ['What it does', entry.what],
    ['How it works', entry.how],
    ['Why it matters', entry.why],
    ['Example', entry.example],
    ['Limits and evidence', entry.limitations],
  ]
    .map(
      ([title, text]) =>
        `<section class="help-part"><h3>${esc(title)}</h3><p>${esc(text)}</p></section>`,
    )
    .join('');
  ($('helpDialog') as HTMLDialogElement).showModal();
}

let page = 1;
let showCompatibility = false;
let standardsPreviewFingerprint = '';
let libraryMode: 'table' | 'map' = 'table';
const pageSize = 8;
function pageItems<T>(rows: T[]): T[] {
  page = Math.max(1, Math.min(page, Math.ceil(rows.length / pageSize) || 1));
  return rows.slice((page - 1) * pageSize, page * pageSize);
}
function pagination(total: number) {
  const pages = Math.ceil(total / pageSize);
  return pages > 1
    ? `<nav class="pagination" aria-label="Results pages"><span>Page ${page} of ${pages} · ${total} records</span><button class="button ghost small" data-page="${page - 1}" ${page === 1 ? 'disabled' : ''}>Previous</button><button class="button ghost small" data-page="${page + 1}" ${page === pages ? 'disabled' : ''}>Next</button></nav>`
    : '';
}
let toastTimer: ReturnType<typeof setTimeout>;
/**
 * Library styles added after this project was last saved (a release, an upgrade or your own new
 * style) are invisible to the project until selected, so say so where the project's styles are.
 */
function newStylesNotice(project: ProjectConfig) {
  let seen = project.updatedAt;
  try {
    const dismissed = localStorage.getItem(`pb-new-styles-seen:${project.id}`);
    if (dismissed && dismissed > seen) {
      seen = dismissed;
    }
  } catch {
    /* Storage unavailable: compare with the project's last save only. */
  }
  const fresh = items.filter(
    (r) =>
      !r.projectId &&
      r.status === 'active' &&
      r.kind === 'preference' &&
      !r.compatibility &&
      r.createdAt > seen &&
      !project.assignments.some((a) => a.recordId === r.id),
  );
  if (!fresh.length) {
    return '';
  }
  return `<div class="notice new-styles" role="status"><b>New in your library since this project was last saved</b><p>These styles are not used here until you add them.</p><ul>${fresh
    .map(
      (r) =>
        `<li><span><strong>${esc(r.title)}</strong> <small class="hint">${esc(r.summary)}</small></span><button class="button ghost small" data-action="project-add-new-style" data-record-id="${esc(r.id)}">Add to project</button></li>`,
    )
    .join(
      '',
    )}</ul><button class="link-btn" data-action="project-dismiss-new-styles">Not now</button></div>`;
}
function toast(message: string) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}
async function api<T = unknown>(url: string, options: RequestInit = {}): Promise<T> {
  const result = await fetch(url, {
    ...options,
    headers: {...(options.body ? {'Content-Type': 'application/json'} : {}), ...options.headers},
  });
  if (!result.ok) {
    let data: {message?: string} = {};
    try {
      data = await result.json();
    } catch {
      // Non-JSON error body: fall back to the status-based message below.
    }
    throw new Error(data.message || `Request failed ${result.status}`);
  }
  return result.json() as Promise<T>;
}
function layout(title: string, desc: string, action: string = '', body: string = '') {
  updateUrl();
  main.innerHTML = `<div class="hero"><div><div class="title-with-info"><h1>${esc(title)}</h1>${infoButton(active)}</div><p>${esc(desc)}</p></div>${action}</div>${body}`;
  $('breadcrumb').textContent = title;
}
/** Required links load wherever the style applies; conditional ones only when their task matches. */
function linkLabel(r: RecordItem) {
  const required = r.requiredIds?.length || 0;
  const conditional = r.supportingLinks?.length || 0;
  if (!required && !conditional) {
    return 'No links';
  }
  return [required ? `${required} required` : '', conditional ? `${conditional} conditional` : '']
    .filter(Boolean)
    .join(' · ');
}
/** How many styles link to this one: the reason a style with no links of its own still matters. */
function usedByText(id: string) {
  const n = items.filter(
    (r) =>
      r.id !== id &&
      (r.requiredIds?.includes(id) || r.supportingLinks?.some((l) => l.recordId === id)),
  ).length;
  return n ? `Used by ${n} style${n === 1 ? '' : 's'} · ` : '';
}
const templateBadges = {
  feature: 'Code template',
  operation: 'Code template',
  starter: 'Service starter',
};
function templateBadge(r: RecordItem) {
  if (r.kind !== 'example') {
    return '';
  }
  return `<span class="tag template-kind">${r.scaffold ? templateBadges[r.scaffold.mode] : 'Document template'}</span>`;
}
function scaffoldDetails(r: RecordItem) {
  const s = r.scaffold;
  if (!s) {
    return '';
  }
  const fits = [...(s.appliesTo?.patterns || []), ...(s.appliesTo?.languages || [])];
  return `<h4>Code template</h4><p>${esc({feature: 'New feature folder', operation: 'New operation in a feature (used when the feature has no operation to copy)', starter: 'New service'}[s.mode])}${fits.length ? ' · fits ' + esc(fits.join(', ')) : ''}</p>${s.create ? `<p>Creates the service with <code>${esc(s.create)}</code></p>` : ''}${s.files?.length ? `<ul>${s.files.map((f) => `<li><code>${esc((s.root ? s.root + '/' : '') + f.path)}</code></li>`).join('')}</ul>` : ''}`;
}
function styleContract(r: RecordItem) {
  return (
    scaffoldDetails(r) +
    (r.sourceStyleId
      ? `<p>Private preference · based on global version ${esc(r.sourceVersion ?? 'unknown')} · global identity ${esc(r.sourceStyleId)}</p>`
      : '') +
    (r.preferences?.length
      ? `<h4>Preference values</h4><ul>${r.preferences.map((p) => `<li>${esc(p.key)}: ${esc(p.value)}</li>`).join('')}</ul>`
      : '') +
    (r.skillBindings?.length
      ? `<h4>External procedures</h4><ul>${r.skillBindings.map((p) => `<li>${esc(p.name)} · ${p.required ? 'Required when applicable' : 'Optional'}${p.when ? ' · ' + esc(JSON.stringify(p.when)) : ''}<br>${esc(p.fallback)}</li>`).join('')}</ul>`
      : '') +
    (r.supportingLinks?.length
      ? `<h4>Conditional supporting guidance</h4><ul>${r.supportingLinks.map((p) => `<li>${esc(items.find((i) => i.id === p.recordId)?.title || p.recordId)} · ${esc(JSON.stringify(p.when))}</li>`).join('')}</ul>`
      : '') +
    (r.useWhen ? `<h4>Use when</h4><p>${esc(r.useWhen)}</p>` : '') +
    [
      ['Principles', r.principles],
      ['Legacy skill references', r.externalSkills],
      ['Worked examples', r.examples],
      ['Review criteria', r.reviewCriteria],
      [
        'Mandatory requirements',
        r.requirements?.map(
          (x) => x.label + (x.extension ? ' (' + x.extension + ' file required)' : ''),
        ),
      ],
    ]
      .map(([title, values]) =>
        Array.isArray(values) && values.length
          ? `<h4>${title}</h4><ul>${values.map((v) => `<li>${esc(v)}</li>`).join('')}</ul>`
          : '',
      )
      .join('')
  );
}
const librarySelection = new Set<string>();
let libraryImportBundle: unknown = null;
type LibraryImportPreview = {
  fingerprint: string;
  items: Array<{
    id: string;
    title: string;
    summary: string;
    content: string;
    kind: string;
    keyId: string;
    linkedIds: string[];
    action: string;
  }>;
};
let libraryImportPreview: LibraryImportPreview | null = null;
function libraryActionLabel(action: string) {
  if (action === 'create') {
    return 'New item';
  }
  if (action === 'keep') {
    return 'Keep existing item unchanged';
  }
  if (action === 'forgotten') {
    return 'You deleted this before — not restored';
  }
  return 'Conflicting key — cannot import';
}
function syncLibrarySelection() {
  const bar = document.getElementById('selectionBar');
  if (bar) {
    bar.hidden = !librarySelection.size;
    document.getElementById('selectionCount')!.textContent = `${librarySelection.size} selected`;
  }
  const boxes = Array.from(document.querySelectorAll<HTMLInputElement>('[data-library-select]'));
  boxes.forEach((input) => {
    input.checked = librarySelection.has(input.dataset.librarySelect!);
  });
  const all = document.getElementById('librarySelectAll') as HTMLInputElement | null;
  if (all) {
    const on = boxes.filter((input) => input.checked).length;
    all.checked = !!boxes.length && on === boxes.length;
    all.indeterminate = on > 0 && on < boxes.length;
  }
}
type CatalogCandidate = {
  id: string;
  version: number;
  title: string;
  eligible: boolean;
  reason: string;
  before: string;
  after: string;
};
function catalogCandidateHtml(c: CatalogCandidate, heading = true, withApply = true) {
  // Title, summary, Use when and tags lead the diff: they decide when agents find the style.
  const text = (json: string) => {
    try {
      const r = JSON.parse(json) as {
        title?: string;
        summary?: string;
        useWhen?: string;
        tags?: string[];
        content?: unknown;
      };
      return [
        `Title: ${r.title ?? ''}`,
        `Summary: ${r.summary ?? ''}`,
        `Use when: ${r.useWhen ?? ''}`,
        `Tags: ${[...(r.tags || [])].sort().join(', ')}`,
        '',
        String(r.content ?? ''),
      ].join('\n');
    } catch {
      return json;
    }
  };
  const d = lineDiff(text(c.before), text(c.after));
  const hint = c.eligible
    ? `A newer catalog version is ready. Your copy (v${c.version}) is unedited release content, so applying it saves a new version for every project that uses it; project-only copies are not changed.`
    : 'You edited this style, so it is not updated on its own. Replace with catalog version removes the lines marked − (your edits, including lessons you approved); your version stays in history and can be restored. To keep them, copy what you want from the catalog text by editing the style instead.';
  return `<article class="catalog-candidate">${heading ? `<h3>${esc(c.title)}</h3>` : ''}<p class="hint">${hint}</p><div class="diff-file"><div class="diff-head"><b>Style: yours → catalog</b><span class="diff-stat"><span class="good">+${d.added}</span> <span class="bad">−${d.removed}</span></span></div>${d.html}</div><details><summary>All fields (links, procedures, preferences)</summary><h4>Yours</h4><pre>${esc(c.before)}</pre><h4>Catalog</h4><pre>${esc(c.after)}</pre></details>${withApply ? `<div class="row-actions">${catalogApplyButton(c)}</div>` : ''}</article>`;
}
const catalogApplyButton = (c: CatalogCandidate) =>
  c.eligible
    ? `<button class="button primary small" data-catalog-apply="${esc(c.id)}" data-version="${c.version}">Apply this update</button>`
    : `<button class="button ghost small" data-catalog-apply="${esc(c.id)}" data-version="${c.version}" data-catalog-replace="${esc(c.title)}">Replace with catalog version</button>`;
// Catalog review shows one candidate at a time, ready updates first.
let catalogQueue: CatalogCandidate[] = [],
  catalogAt = 0;
async function loadCatalogReview(at: number) {
  catalogQueue = [...(await api<CatalogCandidate[]>('/api/catalog-upgrade'))].sort(
    (x, y) => Number(y.eligible) - Number(x.eligible),
  );
  catalogAt = at;
  renderCatalogReview();
}
function renderCatalogReview() {
  const n = catalogQueue.length;
  catalogAt = Math.max(0, Math.min(catalogAt, n - 1));
  $('historyEyebrow').textContent = 'LIBRARY UPDATE';
  $('historyTitle').textContent = 'Review catalog updates';
  const ready = catalogQueue.filter((c) => c.eligible).length;
  $('historyContent').innerHTML = n
    ? `<nav class="review-pager" aria-label="Catalog updates"><button class="button ghost small" data-catalog-step="-1" ${catalogAt === 0 ? 'disabled' : ''}>← Previous</button><span><b>${catalogAt + 1} of ${n}</b> · ${ready} ready to apply, ${n - ready} edited by you</span><span class="review-pager-actions">${catalogApplyButton(catalogQueue[catalogAt])}<button class="button ghost small" data-catalog-step="1" ${catalogAt === n - 1 ? 'disabled' : ''}>Next →</button></span></nav>${catalogCandidateHtml(catalogQueue[catalogAt], true, false)}`
    : empty('No catalog updates', 'Every style matches the latest catalog or was applied.');
}
// Shows catalog updates and the standards consolidation only when there is something to decide.
async function libraryNotices() {
  const soft = <T>(url: string) => api<T>(url).catch(() => null);
  const [catalog, standards] = await Promise.all([
    soft<CatalogCandidate[]>('/api/catalog-upgrade'),
    soft<{items: Array<{action: string}>}>('/api/standards-migration'),
  ]);
  const box = document.getElementById('libraryNotices');
  if (!box) {
    return;
  }
  const candidates = Array.isArray(catalog) ? catalog : [],
    ready = candidates.filter((c) => c.eligible).length,
    pending =
      (Array.isArray(standards?.items) ? standards.items : []).filter(
        (i) => i.action === 'create' || i.action === 'update',
      ).length || 0;
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  box.innerHTML = [
    ready
      ? `<div class="notice library-notice"><p><b>${plural(ready, 'catalog update')} ready to review.</b> A newer released version of ${ready === 1 ? 'a style' : 'styles'} you have not edited. Nothing changes until you apply it.</p><button class="button small" data-action="catalog-preview">Review updates</button></div>`
      : '',
    pending
      ? `<div class="notice library-notice"><p><b>Development standards can be consolidated.</b> ${plural(pending, 'style')} would move to one common standard with language substyles. Project selections are kept, and it can be undone.</p><button class="button small" data-action="standards-preview">Review consolidation</button></div>`
      : '',
  ].join('');
  for (const c of candidates) {
    const title = document
      .querySelector(`[data-edit="${CSS.escape(c.id)}"]`)
      ?.closest('tr')
      ?.querySelector('.record-copy strong');
    if (title && !title.parentElement?.querySelector('.catalog-tag')) {
      title.insertAdjacentHTML(
        'afterend',
        `<button class="tag catalog-tag" data-history="${esc(c.id)}" title="See the newer catalog version in this style's version history">${c.eligible ? 'Catalog update ready' : 'Newer catalog version'}</button>`,
      );
    }
  }
}
async function readLibraryFile(file: File) {
  libraryImportBundle = null;
  libraryImportPreview = null;
  $('libraryImportError').textContent = '';
  $('libraryImportItems').textContent = 'Reading library file…';
  ($('libraryImportDialog') as HTMLDialogElement).showModal();
  try {
    if (file.size > 4_900_000) {
      throw new Error('Choose a JSON library file smaller than 4.9 MB');
    }
    const bundle = JSON.parse(await file.text());
    const preview = await api<LibraryImportPreview>('/api/library/import/preview', {
      method: 'POST',
      body: JSON.stringify({bundle}),
    });
    libraryImportBundle = bundle;
    libraryImportPreview = preview;
    $('libraryImportItems').innerHTML = preview.items
      .map(
        (r) =>
          `<label class="dependency-choice"><input type="checkbox" data-library-import="${esc(r.id)}" ${r.action === 'create' ? 'checked' : ''} ${r.action === 'conflict' || r.action === 'forgotten' ? 'disabled' : ''}/><span><strong>${esc(r.title)}</strong><small>${esc(kindLabel(r.kind))} · ${esc(r.keyId)} · ${libraryActionLabel(r.action)}${r.linkedIds.length ? ` · ${r.linkedIds.length} linked items` : ''}</small></span></label><details><summary>Inspect ${esc(r.title)}</summary><p>${esc(r.summary)}</p><pre>${esc(r.content)}</pre></details>`,
      )
      .join('');
  } catch (e) {
    $('libraryImportItems').textContent = '';
    $('libraryImportError').textContent = e instanceof Error ? e.message : String(e);
  }
}
function recordTable(rows: RecordItem[]) {
  if (!rows.length) {
    return empty('No records yet', 'Create your first record, or adjust your search.');
  }
  const selectable = active !== 'projects';
  return `${rows.some((item) => item.skillWarnings?.length) ? `<div class="section-heading">${skillResolutionHelp()}<button class="button ghost small" data-action="skills-rescan">Rescan skills</button></div>` : ''}<div class="table-scroll"><table class="record-table"><thead><tr><th scope="col">${selectable ? '<div class="record-identity is-selectable"><label class="record-select"><input type="checkbox" id="librarySelectAll" aria-label="Select every style on this page" title="Select every style on this page"/></label><span>Name &amp; details</span></div>' : 'Name &amp; details'}</th><th scope="col">Capability type</th><th scope="col">References</th><th scope="col">Status</th><th scope="col">Presets</th><th scope="col" aria-sort="descending">Last updated</th><th scope="col">Actions</th></tr></thead><tbody>${rows.map((item) => `<tr><td><div class="record-identity${selectable ? ' is-selectable' : ''}">${selectable ? `<label class="record-select"><input type="checkbox" data-library-select="${esc(item.id)}" aria-label="Select ${esc(item.title)} for export" title="Select to export" ${librarySelection.has(item.id) ? 'checked' : ''}/></label>` : ''}<div class="record-copy"><strong>${esc(item.title)}</strong>${item.standardLanguage ? '<p class="standard-inheritance">↳ Inherits Global Development Standard</p>' : ''}${item.compatibility ? '<span class="tag">Compatibility</span>' : ''}${item.alwaysApply ? '<span class="tag" title="Sent to agents at every session start; Claude must load it before editing">Always apply</span>' : ''}${templateBadge(item)}<p>${esc(item.summary)}</p>${item.skillWarnings?.length ? `<details class="skill-warning"><summary>${skillIssueLabel(item.skillWarnings)}</summary><ul>${item.skillWarnings.map((w) => `<li>${skillWarningExplanation(w)}</li>`).join('')}</ul></details>` : ''}<details class="table-details"><summary>${item.kind === 'preference' ? 'View style guidelines' : 'View details'}</summary><pre>${esc(item.content)}</pre>${styleContract(item)}${item.requiredIds?.length ? `<p>Required-linked: ${item.requiredIds.map((id) => esc(items.find((r) => r.id === id)?.title || id)).join(', ')}</p>` : ''}</details></div></div></td><td>${esc(domainName(item.domain))}</td><td><button class="button ghost small" data-dependencies="${esc(item.id)}" aria-label="Manage linked styles for ${esc(item.title)}">${linkLabel(item)}</button><p class="reference-counts">${usedByText(item.id)}${(item.externalSkills?.length || 0) + (item.skillBindings?.length || 0)} procedure references · ${item.reviewCriteria?.length || 0} rules · ${item.examples?.length || 0} examples</p></td><td><span class="tag">${esc(item.status)}</span></td><td>${templateTags(item.id)}</td><td data-label="Last updated" class="nowrap"><time datetime="${esc(item.updatedAt)}" title="${esc(formatTime(item.updatedAt))}">${esc(ago(item.updatedAt))}</time><small class="record-version">v${item.version}</small></td><td><div class="row-actions">${item.kind === 'example' ? iconAction('copy', 'Copy template ' + item.title, `data-copy-template="${esc(item.id)}"`) : ''}${iconAction('edit', 'Edit ' + item.title, `data-edit="${esc(item.id)}"`)}${iconAction('history', 'History of ' + item.title, `data-history="${esc(item.id)}"`)}${iconAction('remove', 'Delete ' + item.title, `data-remove-kind="record" data-remove-id="${esc(item.id)}"`)}${item.projectId && active === 'projects' ? `<button class="button ghost small" data-publish="${item.id}">Publish to global</button>` : ''}</div></td></tr>`).join('')}</tbody></table></div>`;
}

let selectedGraphNode = '';
let graphShowContents = false;
let graph3d = false,
  graphYaw = 0,
  graphPitch = 0,
  graphSize = 1000;
let graphPoints = new Map<string, {x: number; y: number; z: number}>();
let graphOwners = new Map<string, string>();
const graphTypeNames: Record<string, string> = {
  preference: 'Preference',
  skill: 'Skill',
  review: 'Review rule',
  example: 'Template',
  tool: 'Tool',
};
let graphRecords = new Map<string, RecordItem>();
function dependencyMap(roots: RecordItem[]) {
  selectedGraphNode = '';
  if (!roots.length) {
    return empty('No matching styles', 'Adjust your search or create a style.');
  }
  const nodes = new Map<string, RecordItem>();
  const collect = (r: RecordItem) => {
    if (nodes.has(r.id)) {
      return;
    }
    nodes.set(r.id, r);
    for (const id of r.requiredIds || []) {
      const linked = items.find((i) => i.id === id);
      collect(
        linked ||
          ({
            id,
            title: 'Unavailable dependency',
            domain: 'unknown',
            status: 'unavailable',
            requiredIds: [],
          } as unknown as RecordItem),
      );
    }
  };
  roots.forEach(collect);
  const styleCount = nodes.size;
  graphRecords = new Map(nodes);
  graphOwners = new Map();
  if (graphShowContents) {
    for (const parent of [...nodes.values()]) {
      const root = {...parent, requiredIds: [...(parent.requiredIds || [])]};
      nodes.set(root.id, root);
      for (const [kind, values] of [
        ['skill', root.externalSkills],
        ['review', root.reviewCriteria],
        ['example', root.examples],
      ] as const) {
        values?.forEach((value, index) => {
          const id = `${root.id}:${kind}:${index}`;
          root.requiredIds!.push(id);
          graphOwners.set(id, root.id);
          const node = {
            ...parent,
            id,
            kind,
            title: value,
            summary: `${graphTypeNames[kind]} belonging to ${parent.title}`,
            content: value,
            domain: parent.domain,
            status: 'reference',
            requiredIds: [],
            externalSkills: [],
            reviewCriteria: [],
            examples: [],
            principles: [],
          };
          nodes.set(id, node);
          graphRecords.set(id, node);
        });
      }
    }
  }
  const links = [...nodes.values()].flatMap((r) =>
    (r.requiredIds || []).map((id) => ({from: r.id, to: id})),
  );
  graphYaw = 0;
  graphPitch = 0;
  const radius = Math.max(280, Math.sqrt(nodes.size) * 115);
  const width = radius * 2 + 240,
    height = width;
  graphSize = width;
  graphPoints = new Map();
  const entries = [...nodes.values()];
  entries.forEach((r, i) => {
    const angle = i * 2.399963,
      spread = radius * Math.sqrt((i + 0.5) / entries.length);
    graphPoints.set(r.id, {
      x: spread * Math.cos(angle),
      y: spread * Math.sin(angle),
      z: radius * 0.4 * Math.sin(i * 1.7),
    });
  });
  // A bounded spring layout keeps connected content near its owning style.
  for (let pass = 0; pass < 100; pass++) {
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const a = graphPoints.get(entries[i].id)!,
          b = graphPoints.get(entries[j].id)!;
        let dx = b.x - a.x,
          dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d < 190) {
          const push = (190 - d) * 0.08;
          dx = (dx / d) * push;
          dy = (dy / d) * push;
          a.x -= dx;
          a.y -= dy;
          b.x += dx;
          b.y += dy;
        }
      }
    }
    for (const link of links) {
      const a = graphPoints.get(link.from)!,
        b = graphPoints.get(link.to)!;
      const dx = b.x - a.x,
        dy = b.y - a.y,
        d = Math.hypot(dx, dy) || 1;
      const pull = (d - 210) * 0.008;
      a.x += (dx / d) * pull;
      a.y += (dy / d) * pull;
      b.x -= (dx / d) * pull;
      b.y -= (dy / d) * pull;
    }
  }
  // Finish with collision separation so spring attraction cannot leave labels overlapping.
  for (let pass = 0; pass < 40; pass++) {
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const a = graphPoints.get(entries[i].id)!,
          b = graphPoints.get(entries[j].id)!;
        const dx = b.x - a.x,
          dy = b.y - a.y,
          d = Math.hypot(dx, dy) || 1;
        if (d < 180) {
          const shift = (180 - d) / 2 + 0.1;
          a.x -= (dx / d) * shift;
          a.y -= (dy / d) * shift;
          b.x += (dx / d) * shift;
          b.y += (dy / d) * shift;
        }
      }
    }
  }
  const positions = new Map([...graphPoints].map(([id, p]) => [id, projectGraphPoint(p)]));
  const edges = links
    .map((e) => {
      const a = positions.get(e.from)!,
        b = positions.get(e.to)!;
      const distance = Math.hypot(b.x - a.x, b.y - a.y) || 1,
        dx = (b.x - a.x) / distance,
        dy = (b.y - a.y) / distance;
      const path = `M ${a.x + dx * 72 * a.scale} ${a.y + dy * 72 * a.scale} L ${b.x - dx * 78 * b.scale} ${b.y - dy * 78 * b.scale}`;
      return `<path class="dependency-edge" data-from="${esc(e.from)}" data-to="${esc(e.to)}" d="${path}" marker-end="url(#dependencyArrow)"><title>${esc(nodes.get(e.from)?.title)} ${graphOwners.has(e.to) ? 'contains' : 'requires'} ${esc(nodes.get(e.to)?.title)}</title></path>`;
    })
    .join('');
  const boxes = [...nodes.values()]
    .map((r) => {
      const p = positions.get(r.id)!;
      const label = r.title.length > 76 ? r.title.slice(0, 73) + '…' : r.title;
      return `<foreignObject data-graph-position="${esc(r.id)}" x="${p.x - 72}" y="${p.y - 72}" width="144" height="144" transform="translate(${p.x * (1 - p.scale)} ${p.y * (1 - p.scale)}) scale(${p.scale})"><div xmlns="http://www.w3.org/1999/xhtml" class="dependency-node graph-orb graph-type-${r.kind || 'preference'} ${roots.some((root) => root.id === r.id) ? '' : 'dependency-context'}"><button type="button" data-graph-node="${esc(r.id)}" aria-pressed="false" title="${esc(r.title)}" aria-label="Explore ${esc(r.title)}"><strong>${esc(label)}</strong><small>${esc(graphTypeNames[r.kind] || 'Style')}</small></button></div></foreignObject>`;
    })
    .join('');
  return `<p class="dependency-legend">Arrows mean “requires”, not execution order. ${styleCount} styles shown · ${nodes.size} total nodes. Select to highlight links and inspect content. Drag the background to ${graph3d ? 'rotate' : 'pan'}; drag nodes to arrange.</p><div class="graph-toolbar"><button class="button ghost small" data-graph-contents="toggle" aria-pressed="${graphShowContents}">${graphShowContents ? 'Show styles only' : 'Show all content nodes'}</button><div class="graph-key" aria-label="Node type legend">${Object.entries(
    graphTypeNames,
  )
    .map(
      ([kind, label]) =>
        `<span class="graph-key-item graph-type-${kind}"><i aria-hidden="true"></i>${label}</span>`,
    )
    .join(
      '',
    )}</div><div class="graph-controls" role="group" aria-label="Graph controls"><button class="button ghost small" data-graph-mode="2d" aria-pressed="${!graph3d}">2D</button><button class="button ghost small" data-graph-mode="3d" aria-pressed="${graph3d}">3D</button><button class="button ghost small" data-graph-orbit="left" aria-label="Rotate left">↶</button><button class="button ghost small" data-graph-orbit="right" aria-label="Rotate right">↷</button><button class="button ghost small" data-graph-zoom="in" aria-label="Zoom in">＋</button><button class="button ghost small" data-graph-zoom="out" aria-label="Zoom out">−</button><button class="button ghost small" data-graph-zoom="fit">Fit graph</button></div></div><div class="graph-workspace"><div class="dependency-canvas graph-explorer" tabindex="0" role="region" aria-label="Style dependency map"><svg id="dependencyGraph" data-size="${width}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" role="group" aria-label="Required style relationships"><defs><marker id="dependencyArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="dependency-arrow" d="M 0 0 L 10 5 L 0 10 z"/></marker></defs><g class="dependency-edges">${edges}</g>${boxes}</svg></div><aside id="graphDetails" class="graph-details" aria-label="Selected node details" hidden></aside></div>`;
}

function highlightDependencyNode(id: string) {
  selectedGraphNode = selectedGraphNode === id ? '' : id;
  const neighbors = new Set([selectedGraphNode]);
  document.querySelectorAll<SVGPathElement>('.dependency-edge').forEach((edge) => {
    const connected =
      edge.dataset.from === selectedGraphNode || edge.dataset.to === selectedGraphNode;
    edge.classList.toggle('is-highlighted', !!selectedGraphNode && connected);
    edge.classList.toggle('is-muted', !!selectedGraphNode && !connected);
    if (selectedGraphNode && connected) {
      neighbors.add(edge.dataset.from!);
      neighbors.add(edge.dataset.to!);
      edge.parentElement?.appendChild(edge);
    }
  });
  const detail =
    graphRecords.get(selectedGraphNode) || items.find((r) => r.id === selectedGraphNode);
  if ($('graphDetails')) {
    $('graphDetails').hidden = !detail;
    $('graphDetails').innerHTML = detail
      ? `<div class="graph-drawer-head"><strong>Node details</strong><button class="button ghost small" data-action="graph-close" aria-label="Close node details">Close ×</button></div><h3>${esc(detail.title)}</h3><p>${esc(detail.summary)}</p>${detail.status === 'reference' ? `<pre>${esc(detail.content)}</pre><button class="button ghost small" data-edit="${esc(graphOwners.get(detail.id) || '')}">Edit owning style</button>` : `<div class="row-actions"><button class="button ghost small" data-edit="${esc(detail.id)}">Edit style</button></div>${styleContract(detail)}`}`
      : '';
  }
  document.querySelectorAll<HTMLButtonElement>('[data-graph-node]').forEach((node) => {
    node.setAttribute('aria-pressed', String(node.dataset.graphNode === selectedGraphNode));
    node.classList?.toggle(
      'is-linked',
      !!selectedGraphNode && neighbors.has(node.dataset.graphNode!),
    );
    node.classList?.toggle(
      'is-muted',
      !!selectedGraphNode && !neighbors.has(node.dataset.graphNode!),
    );
  });
}

function closeGraphDetails() {
  const id = selectedGraphNode;
  if (!id) {
    return;
  }
  highlightDependencyNode(id);
  document.querySelectorAll<HTMLButtonElement>('[data-graph-node]').forEach((node) => {
    if (node.dataset.graphNode === id) {
      node.focus();
    }
  });
}

function zoomGraph(action: string) {
  const svg = document.getElementById('dependencyGraph');
  if (!svg) {
    return;
  }
  const size = Number(svg.dataset.size),
    v = (svg.getAttribute('viewBox') || '').split(' ').map(Number);
  if (action === 'fit') {
    const points = [...graphPoints.values()].map(projectGraphPoint);
    if (points.length) {
      const minX = Math.min(...points.map((p) => p.x - 90 * p.scale)),
        minY = Math.min(...points.map((p) => p.y - 90 * p.scale)),
        maxX = Math.max(...points.map((p) => p.x + 90 * p.scale)),
        maxY = Math.max(...points.map((p) => p.y + 90 * p.scale));
      const span = Math.max(maxX - minX, maxY - minY);
      svg.setAttribute(
        'viewBox',
        `${(minX + maxX - span) / 2} ${(minY + maxY - span) / 2} ${span} ${span}`,
      );
    } else {
      svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
    }
    return;
  }
  const width = Math.max(size / 5, Math.min(size * 2, v[2] * (action === 'in' ? 0.8 : 1.25)));
  svg.setAttribute(
    'viewBox',
    `${v[0] + (v[2] - width) / 2} ${v[1] + (v[3] - width) / 2} ${width} ${width}`,
  );
}
function projectGraphPoint(p: {x: number; y: number; z: number}) {
  const yaw = graph3d ? graphYaw : 0,
    pitch = graph3d ? graphPitch : 0;
  const x = p.x * Math.cos(yaw) + p.z * Math.sin(yaw),
    z = -p.x * Math.sin(yaw) + p.z * Math.cos(yaw);
  const y = p.y * Math.cos(pitch) - z * Math.sin(pitch),
    depth = p.y * Math.sin(pitch) + z * Math.cos(pitch);
  const scale = graph3d ? 1 / (1 + depth / (graphSize * 2)) : 1;
  return {x: graphSize / 2 + x * scale, y: graphSize / 2 + y * scale, scale, depth};
}
function updateGraphProjection() {
  const positions = new Map([...graphPoints].map(([id, p]) => [id, projectGraphPoint(p)]));
  document.querySelectorAll<SVGForeignObjectElement>('[data-graph-position]').forEach((node) => {
    const p = positions.get(node.dataset.graphPosition!);
    if (!p) {
      return;
    }
    node.setAttribute('x', String(p.x - 72));
    node.setAttribute('y', String(p.y - 72));
    node.setAttribute(
      'transform',
      `translate(${p.x * (1 - p.scale)} ${p.y * (1 - p.scale)}) scale(${p.scale})`,
    );
  });
  document.querySelectorAll<SVGPathElement>('.dependency-edge').forEach((edge) => {
    const a = positions.get(edge.dataset.from!),
      b = positions.get(edge.dataset.to!);
    if (!a || !b) {
      return;
    }
    const d = Math.hypot(b.x - a.x, b.y - a.y) || 1,
      dx = (b.x - a.x) / d,
      dy = (b.y - a.y) / d;
    edge.setAttribute(
      'd',
      `M ${a.x + dx * 72 * a.scale} ${a.y + dy * 72 * a.scale} L ${b.x - dx * 78 * b.scale} ${b.y - dy * 78 * b.scale}`,
    );
  });
}
let graphDragged = false;
let graphPan: {
  svg: Element;
  x: number;
  y: number;
  view: number[];
  scale: number;
  node?: string;
  yaw: number;
  pitch: number;
} | null = null;
document.addEventListener('pointerdown', (event) => {
  const target = event.target as Element,
    svg = target.closest('#dependencyGraph');
  if (!svg || event.button !== 0) {
    return;
  }
  const view = (svg.getAttribute('viewBox') || '').split(' ').map(Number),
    rect = svg.getBoundingClientRect();
  event.preventDefault();
  (target.closest('[data-graph-node]') as HTMLElement | null)?.focus();
  graphDragged = false;
  graphPan = {
    svg,
    x: event.clientX,
    y: event.clientY,
    view,
    scale: view[2] / Math.min(rect.width, rect.height),
    node: (target.closest('[data-graph-node]') as HTMLElement)?.dataset.graphNode,
    yaw: graphYaw,
    pitch: graphPitch,
  };
});
document.addEventListener('pointermove', (event) => {
  if (!graphPan) {
    return;
  }
  const {svg, x, y, view, scale, node, yaw, pitch} = graphPan;
  const dx = event.clientX - x,
    dy = event.clientY - y;
  if (Math.abs(dx) + Math.abs(dy) < 4) {
    return;
  }
  graphDragged = true;
  svg.setPointerCapture(event.pointerId);
  if (node) {
    const p = graphPoints.get(node);
    if (p) {
      const projection = projectGraphPoint(p),
        sx = (dx * scale) / projection.scale,
        sy = (dy * scale) / projection.scale;
      const cy = graph3d ? Math.cos(graphYaw) : 1,
        syaw = graph3d ? Math.sin(graphYaw) : 0,
        cp = graph3d ? Math.cos(graphPitch) : 1,
        sp = graph3d ? Math.sin(graphPitch) : 0;
      p.x += sx * cy + sy * sp * syaw;
      p.y += sy * cp;
      p.z += sx * syaw - sy * sp * cy;
      updateGraphProjection();
    }
    graphPan.x = event.clientX;
    graphPan.y = event.clientY;
  } else if (graph3d) {
    graphYaw = yaw + dx * 0.008;
    graphPitch = pitch + dy * 0.008;
    updateGraphProjection();
  } else {
    svg.setAttribute(
      'viewBox',
      `${view[0] - dx * scale} ${view[1] - dy * scale} ${view[2]} ${view[3]}`,
    );
  }
});
document.addEventListener('pointerup', () => {
  graphPan = null;
});
document.addEventListener('pointercancel', () => {
  graphPan = null;
  graphDragged = false;
});
const graphArrowOffsets: Record<string, [number, number]> = {
  ArrowLeft: [-20, 0],
  ArrowRight: [20, 0],
  ArrowUp: [0, -20],
  ArrowDown: [0, 20],
};
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && selectedGraphNode && !(event.target as Element).closest('dialog')) {
    event.preventDefault();
    closeGraphDetails();
    return;
  }
  const target = event.target as Element;
  if (
    !target.closest('.graph-explorer') ||
    !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)
  ) {
    return;
  }
  event.preventDefault();
  const id = (target.closest('[data-graph-node]') as HTMLElement)?.dataset.graphNode;
  const [dx, dy] = graphArrowOffsets[event.key] ?? [0, 0];
  if (id) {
    const point = graphPoints.get(id);
    if (point) {
      point.x += dx;
      point.y += dy;
    }
  } else if (graph3d) {
    graphYaw += dx * 0.01;
    graphPitch += dy * 0.01;
  } else {
    const svg = document.getElementById('dependencyGraph');
    if (svg) {
      const v = (svg.getAttribute('viewBox') || '').split(' ').map(Number);
      svg.setAttribute('viewBox', `${v[0] + dx} ${v[1] + dy} ${v[2]} ${v[3]}`);
    }
  }
  updateGraphProjection();
});
document.addEventListener(
  'wheel',
  (event) => {
    if (!(event.target as Element).closest('#dependencyGraph')) {
      return;
    }
    event.preventDefault();
    zoomGraph(event.deltaY < 0 ? 'in' : 'out');
  },
  {passive: false},
);

async function refresh() {
  try {
    summary = await api<Summary>('/api/summary');
    items = (await api<RecordItem[]>('/api/items')).filter((r) => r.status !== 'archived');
    await render();
  } catch (e) {
    summary = null;
    layout(
      'Local server unavailable',
      'Start the server in Terminal, then retry.',
      '',
      `<div class="card panel"><p role="alert">${esc(e instanceof Error ? e.message : 'Could not load local data.')}</p><button class="button primary space-top-16" data-action="retry">Retry</button></div>`,
    );
  }
}
async function render() {
  if (!summary) {
    return refresh();
  }
  if (['discover', 'baseline', 'review_simulator'].includes(active)) {
    diagnosticProjects = await api<ProjectConfig[]>('/api/projects');
  }
  document
    .querySelectorAll('[data-view]')
    .forEach((el) =>
      el.classList.toggle(
        'active',
        (el as HTMLElement).dataset.view ===
          (['preference', 'skill', 'example', 'review'].includes(active) ? 'preference' : active),
      ),
    );
  if (['trace', 'skills', 'discover', 'baseline'].includes(active) && $('advancedNav')) {
    ($('advancedNav') as HTMLDetailsElement).open = true;
  }
  if (active === 'skills') {
    return skillDiscovery();
  }
  if (active === 'projects') {
    return projectScreen();
  }
  if (active === 'overview') {
    return overview();
  }
  if (active === 'domains') {
    return domainsScreen();
  }
  if (active === 'discover' || active === 'baseline' || active === 'review_simulator') {
    return discover();
  }
  if (active === 'activation') {
    return activation();
  }
  if (active === 'feedback') {
    return feedback();
  }
  if (active === 'effectiveness') {
    return effectiveness();
  }
  if (active === 'history') {
    return activity();
  }
  if (active === 'trace') {
    return traceExplorer();
  }
  records(active);
}
let domainEditing = '',
  newDomainDraft = '';
const domainDrafts = new Map<string, string>();
function domainsScreen() {
  const registry = domainRegistry().filter((d) =>
    d.name.toLowerCase().includes(search.toLowerCase()),
  );
  layout(
    'Capabilities',
    'Manage the capabilities shown on your overview and used to organize styles.',
    '<div class="page-actions"><button class="button ghost" data-view="preference">Back to library</button><button class="button primary" data-action="capability-add">＋ Add capability</button></div>',
    `<p id="domainError" class="form-error" role="alert"></p><form id="capabilitySearchForm" class="toolbar"><input id="capabilitySearch" class="search" type="search" aria-label="Search capabilities" placeholder="Search capabilities…" value="${esc(search)}" /></form><p class="results-count">${registry.length} capabilities</p><div class="table-scroll"><table class="record-table domains-table"><thead><tr><th scope="col">Capability type</th><th scope="col" class="num">Styles</th><th scope="col" class="num">Skills</th><th scope="col" class="num">Examples</th><th scope="col" class="num">Rules</th><th scope="col" class="num">Projects</th><th scope="col">Actions</th></tr></thead><tbody>${pageItems(
      registry,
    )
      .map(
        (d) =>
          `<tr class="project-link-row" data-capability-row="${esc(d.id)}"><td>${domainEditing === d.id ? `<form id="domainRename"><label class="sr-only" for="domain-${esc(d.id)}">New name for ${esc(d.name)}</label><input id="domain-${esc(d.id)}" value="${esc(domainDrafts.get(d.id) ?? d.name)}" required maxlength="60" /><label class="check-inline"><input type="checkbox" id="domainCombinable-${esc(d.id)}" ${d.combinable ? 'checked' : ''} /> Projects can combine its styles</label></form>` : `<span class="cap-name"><a href="#/library?domain=${encodeURIComponent(d.id)}"><strong>${esc(d.name)}</strong></a>${d.combinable ? '<span class="tag" title="A project can select several styles from this capability">Combinable</span>' : ''}</span>${domainDrafts.has(d.id) ? '<small>Unsaved name</small>' : ''}`}</td><td class="num">${d.styles || 0}</td><td class="num">${d.skills || 0}</td><td class="num">${d.examples || 0}</td><td class="num">${d.rules || 0}</td><td class="num">${d.projects || 0}</td><td><div class="row-actions">${domainEditing === d.id ? `<button type="submit" form="domainRename" class="button primary small">Save</button><button type="button" class="button ghost small" data-cancel-domain="${esc(d.id)}">Cancel</button>` : `<button type="button" class="button ghost small" data-edit-domain="${esc(d.id)}" aria-label="Rename ${esc(d.name)}">Rename</button><button type="button" class="button ghost small" data-remove-kind="domain" data-remove-id="${esc(d.id)}">Delete</button>`}</div></td></tr>`,
      )
      .join(
        '',
      )}</tbody></table></div>${pagination(registry.length)}<p class="hint">Counts include global styles and their dependencies. Skills are requirements, not installed copies.</p>`,
  );
  $('capabilitySearch').addEventListener('input', () => {
    const input = $('capabilitySearch') as HTMLInputElement;
    const start = input.selectionStart,
      end = input.selectionEnd;
    search = input.value;
    page = 1;
    updateUrl(true);
    domainsScreen();
    const next = $('capabilitySearch') as HTMLInputElement;
    next.focus();
    if (start !== null && start !== undefined) {
      next.setSelectionRange(start, end);
    }
  });
  $('capabilitySearchForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    search = ($('capabilitySearch') as HTMLInputElement).value;
    page = 1;
    domainsScreen();
  });
  if (domainEditing && $('domainRename')) {
    $('domain-' + domainEditing).addEventListener('input', () => {
      domainDrafts.set(domainEditing, ($('domain-' + domainEditing) as HTMLInputElement).value);
    });
    $('domainRename').addEventListener('submit', (ev) => {
      ev.preventDefault();
      void saveDomainName(domainEditing);
    });
  }
}
async function saveDomainName(id?: string) {
  try {
    const name = ($(id ? 'domain-' + id : 'domainName') as HTMLInputElement).value;
    const combinable = id
      ? ($('domainCombinable-' + id) as HTMLInputElement).checked
      : document.querySelector<HTMLInputElement>('input[name="domainMode"]:checked')?.value !==
        'single';
    await api('/api/domains' + (id ? '/' + encodeURIComponent(id) : ''), {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify({name, combinable, expectedName: id ? domainName(id) : undefined}),
    });
    summary = await api<Summary>('/api/summary');
    $('domainError').textContent = '';
    if (id) {
      domainDrafts.delete(id);
      domainEditing = '';
    } else {
      newDomainDraft = '';
      ($('capabilityDialog') as HTMLDialogElement).close();
    }
    await render();
    toast(id ? 'Capability saved' : 'Capability created');
  } catch (e) {
    $(id ? 'domainError' : 'capabilityCreateError').textContent =
      e instanceof Error ? e.message : String(e);
  }
}
type OverviewCheck = {tone: 'bad' | 'warn'; text: string; action: string; href: string};
/** Each source is optional: a failed request becomes a check of its own, never a blank page. */
async function overview() {
  const soft = <T>(url: string) => api<T>(url).catch(() => null);
  const [health, effect, setup, projects, catalog] = await Promise.all([
    soft<LearningHealth>('/api/learning'),
    soft<{weeks: EffectWeek[]; adoption?: Adoption[]}>('/api/effectiveness'),
    soft<Record<string, {installed: boolean; changed: boolean}>>('/api/activation'),
    soft<ProjectConfig[]>('/api/projects'),
    soft<CatalogCandidate[]>('/api/catalog-upgrade'),
  ]);
  if (active !== 'overview') {
    return;
  }
  const checks: OverviewCheck[] = [];
  const add = (tone: OverviewCheck['tone'], text: string, action: string, href: string) =>
    checks.push({tone, text, action, href});
  const pending = health?.pending ?? 0;
  if (pending) {
    const late = (health?.oldestPendingDays ?? 0) >= 7;
    add(
      late ? 'bad' : 'warn',
      `${pending} proposed style change${pending === 1 ? '' : 's'} waiting for your OK${late ? `, oldest ${health!.oldestPendingDays} days` : ''}`,
      'Review',
      '#/feedback',
    );
  }
  for (const [key, st] of Object.entries(setup && typeof setup === 'object' ? setup : {})) {
    if (st && typeof st === 'object' && 'installed' in st) {
      if (!st.installed) {
        add(
          'warn',
          `${agentName(key)} is not connected, so it never receives your styles`,
          'Set up',
          '#/activation',
        );
      } else if (st.changed) {
        add(
          'bad',
          `${agentName(key)} hooks are out of date; reconnect so it gets current styles`,
          'Reconnect',
          '#/activation',
        );
      }
    }
  }
  for (const a of effect?.adoption || []) {
    const work = a.workSessions || 0;
    if (work >= 3 && (a.coveredSessions || 0) / work < 0.5) {
      add(
        'bad',
        `${agentName(a.agent)} loaded your styles in only ${a.coveredSessions || 0} of ${work} work sessions`,
        'See agents',
        '#/effectiveness',
      );
    }
  }
  const repeats = (effect?.weeks || []).reduce((n, w) => n + (w.repeats || 0), 0);
  if (repeats) {
    add(
      'bad',
      `Agents broke ${repeats} approved lesson${repeats === 1 ? '' : 's'} again`,
      'See daily work',
      '#/effectiveness?tab=daily',
    );
  }
  const updates = (Array.isArray(catalog) ? catalog : []).filter((c) => c.eligible).length;
  if (updates) {
    add(
      'warn',
      `${updates} catalog update${updates === 1 ? '' : 's'} ready for styles you have not edited`,
      'Review in library',
      '#/library',
    );
  }
  const openReqs = (health?.styleChecks || []).flatMap((c) =>
    (c.requirements || []).filter((q) => q.open),
  );
  const waiting = openReqs.filter((q) => q.decision).length;
  if (waiting) {
    add(
      'bad',
      `${waiting} review finding${waiting === 1 ? '' : 's'} waiting on your decision`,
      'Decide',
      '#/feedback?tab=checks',
    );
  }
  if (openReqs.length > waiting) {
    add(
      'warn',
      `${openReqs.length - waiting} style requirement${openReqs.length - waiting === 1 ? '' : 's'} still failing at their latest agent review`,
      'See what is open',
      '#/feedback?tab=checks',
    );
  }
  const stale = health?.staleExports || [];
  if (stale.length) {
    add(
      'warn',
      `${stale.length} exported rule file${stale.length === 1 ? ' is' : 's are'} older than the styles they copy`,
      'See files',
      '#/feedback?tab=checks',
    );
  }
  const p = health?.projects;
  if (p && (p.state === 'no-agent' || p.error)) {
    add(
      'bad',
      p.error
        ? `Automatic learning failed: ${p.error}`
        : 'Automatic learning needs the Codex or Claude command-line tool',
      'Check',
      '#/feedback?tab=auto',
    );
  }
  const skillIssues = items.filter((r) => r.skillWarnings?.length).length;
  if (skillIssues) {
    add(
      'warn',
      `${skillIssues} style${skillIssues === 1 ? ' references a skill' : 's reference skills'} that are missing or ambiguous`,
      'See skills',
      '#/skills?status=issues',
    );
  }
  if (projects && !projects.length) {
    add(
      'warn',
      'No project yet; styles apply only once a repository is linked to a project',
      'Create project',
      '#/projects/new',
    );
  }
  const missing = [
    [health, 'learning'],
    [effect, 'agent usage'],
    [setup, 'agent setup'],
  ]
    .filter(([v]) => !v)
    .map(([, name]) => name);
  if (missing.length) {
    add(
      'warn',
      `Could not check ${missing.join(', ')}; the local server did not answer`,
      'Retry',
      '#/overview',
    );
  }

  const work = (effect?.adoption || []).reduce((n, a) => n + (a.workSessions || 0), 0),
    covered = (effect?.adoption || []).reduce((n, a) => n + (a.coveredSessions || 0), 0);
  const styles = items.filter((r) => r.kind === 'preference' && !r.compatibility).length;
  const metric = (title: string, value: string, note: string, href: string, tone = '') =>
    `<${href ? `a href="${href}"` : 'div'} class="card trace-metric overview-metric"><div class="trace-metric-top"><span>${esc(title)}</span></div><b class="${tone}">${value}</b><small>${note}</small></${href ? 'a' : 'div'}>`;
  const summaryRow = `<section class="trace-metrics effect-metrics" aria-label="Summary">${[
    metric(
      'Needs you',
      String(checks.length),
      checks.length ? 'Items listed below' : 'Nothing to decide',
      '',
      checks.some((c) => c.tone === 'bad') ? 'bad' : '',
    ),
    metric(
      'Work sessions using styles',
      work ? pctText(pct(covered, work)) : '—',
      work ? `${covered} of ${work}, last 14 days` : 'No edits recorded yet',
      '#/effectiveness',
      work && covered / work < 0.5 ? 'bad' : '',
    ),
    metric(
      'Projects',
      String(projects?.length ?? '—'),
      'Each links a repository to its styles',
      '#/projects',
    ),
    metric('Styles', String(styles), `${health?.applied ?? 0} learned changes in use`, '#/library'),
  ].join('')}</section>`;
  const order = {bad: 0, warn: 1};
  const list = checks.length
    ? `<ul class="overview-checks">${checks
        .sort((a, b) => order[a.tone] - order[b.tone])
        .map(
          (c) =>
            `<li class="${c.tone}"><span class="overview-dot" aria-hidden="true"></span><span class="sr-only">${c.tone === 'bad' ? 'Problem:' : 'To do:'}</span><span>${esc(c.text)}</span>${c.href === '#/overview' ? `<button class="button ghost small" data-view="overview">${esc(c.action)}</button>` : `<a class="button ghost small" href="${c.href}">${esc(c.action)}</a>`}</li>`,
        )
        .join('')}</ul>`
    : empty('All clear', 'No decisions waiting, every agent is connected and loading your styles.');
  const recent = [...items]
    .filter((r) => !r.projectId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 5);
  layout(
    'Overview',
    'What needs your decision, and whether your agents are using your styles.',
    '',
    `${summaryRow}<section class="card panel"><div class="panel-head"><div><h2>Needs your attention</h2><p class="hint">Problems first. Each item opens the page where you fix it.</p></div></div>${list}</section>
    <section class="card panel"><div class="panel-head"><div><h2>Recently changed styles</h2></div><a class="link-btn" href="#/library">Open library →</a></div>${recent.map((r) => `<div class="activity-line"><div class="activity-text"><button class="link-btn recent-record" data-edit="${esc(r.id)}">${esc(r.title)}</button><p>${esc(domainName(r.domain))} · v${r.version}</p></div><span class="activity-time">${esc(formatTime(r.updatedAt))}</span></div>`).join('') || empty('No styles yet', 'Create your first style in the library')}</section>`,
  );
}
function records(kind: Kind) {
  items = items.filter((r) => !r.projectId);
  const matches = [...items]
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
    .filter(
      (r) =>
        r.kind === kind &&
        (showCompatibility || !r.compatibility) &&
        (domain === 'all' || r.domain === domain) &&
        (!search ||
          [r.title, r.summary, r.useWhen || '', r.content, ...r.tags]
            .join(' ')
            .toLowerCase()
            .includes(search.toLowerCase())),
    );
  const desc: Record<string, string> = {
    preference: 'Manage your working preferences across AI tools.',
    skill: 'Discoverable procedures that guide how agents perform specialized tasks.',
    example:
      'Reusable templates — document outlines, code scaffolds or prompts — that you and your agents start new work from.',
    review: 'Reusable quality rules with optional deterministic validation checks.',
    tool: 'Discoverable MCP capabilities. External invocation is disabled until you explicitly authorize it.',
  };
  const toolbar = `<div class="toolbar library-filters">${kind !== 'tool' ? '<select id="libraryType" class="select" aria-label="Library category">' + (['preference', 'example', 'review'] as Kind[]).map((k) => '<option value="' + k + '" ' + (k === kind ? 'selected' : '') + '>' + kindLabel(k) + 's</option>').join('') + '</select>' : ''}<input id="searchBox" aria-label="Search library" class="search" type="search" placeholder="Search ${esc(kindLabel(kind).toLowerCase())}s…" value="${esc(search)}" /><select id="domainFilter" aria-label="Filter by capability type" class="select"><option value="all">All capabilities</option>${domainOptions(domain)}</select></div>`;
  const visible = pageItems(matches);
  const compatCount = items.filter((r) => r.kind === kind && r.compatibility).length;
  layout(
    kind === 'tool' ? labels[kind] : 'Library',
    desc[kind],
    `<div class="page-actions"><div class="view-toggle" role="group" aria-label="Library view"><button class="button ghost" data-library-mode="table" aria-pressed="${libraryMode === 'table'}">Table</button><button class="button ghost" data-library-mode="map" aria-pressed="${libraryMode === 'map'}">Dependency map</button></div><button class="button ghost" data-action="library-import" title="Add styles from a library file exported on another machine">Import…</button><button class="button primary" data-action="add">＋ New ${esc(kindLabel(kind))}</button></div>`,
    `${toolbar}<div id="libraryNotices" class="library-notices"></div><div id="selectionBar" class="selection-bar" hidden><b id="selectionCount"></b><span class="hint">Export saves them, with the styles they link to, as a file you can import elsewhere.</span><button class="button small" data-action="library-export">Export</button><button class="button ghost small" data-action="library-clear">Clear selection</button></div><p class="results-count">${matches.length} ${esc(kindLabel(kind).toLowerCase())}${matches.length === 1 ? '' : 's'} · ${domain === 'all' ? 'All capabilities' : esc(domainName(domain))}${compatCount ? ` · <button class="link-btn" data-action="library-compatibility" title="Older records kept so existing project selections and links keep working">${showCompatibility ? 'Hide' : 'Show'} ${compatCount} compatibility record${compatCount === 1 ? '' : 's'}</button>` : ''}</p><section class="record-list">${libraryMode === 'map' ? dependencyMap(matches) : recordTable(visible)}</section><div id="recordPagination">${libraryMode === 'map' ? '' : pagination(matches.length)}</div>`,
  );
  syncLibrarySelection();
  if (kind === 'preference') {
    void libraryNotices();
  }

  $('libraryType')?.addEventListener('change', (ev) => {
    active = (ev.target as HTMLSelectElement).value as Kind;
    page = 1;
    search = '';
    domain = 'all';
    records(active as Kind);
  });
  const sb = $('searchBox') as HTMLInputElement;
  sb?.addEventListener('input', () => {
    search = sb.value;
    page = 1;
    updateUrl(true);
    const container = document.querySelector('.record-list');
    if (container) {
      const found = items.filter(
        (r) =>
          r.kind === kind &&
          (showCompatibility || !r.compatibility) &&
          (domain === 'all' || r.domain === domain) &&
          [r.title, r.summary, r.useWhen || '', r.content, ...r.tags]
            .join(' ')
            .toLowerCase()
            .includes(search.toLowerCase()),
      );
      const count = document.querySelector('.results-count');
      if (count) {
        count.textContent =
          String(found.length) +
          ' ' +
          kindLabel(kind).toLowerCase() +
          (found.length === 1 ? '' : 's') +
          ' · ' +
          (domain === 'all' ? 'All capabilities' : domainName(domain));
      }
      container.innerHTML =
        libraryMode === 'map' ? dependencyMap(found) : recordTable(pageItems(found));
      $('recordPagination').innerHTML = libraryMode === 'map' ? '' : pagination(found.length);
    }
  });
  $('domainFilter')?.addEventListener('change', (ev) => {
    domain = (ev.target as HTMLSelectElement).value;
    page = 1;
    records(kind);
  });
}
type ComplianceReview = {
  pendingTextChecks?: number;
  at: string;
  task: string;
  status: string;
  note: string;
  scope: string;
  results: Array<{
    style: string;
    label: string;
    recordVersion: number;
    status: string;
    verification: string;
    agentReported: string | null;
    note: string;
    artifacts: string[];
  }>;
  textFindings?: Array<{check: string; passed: boolean}>;
};
type ProjectActivity = {
  complianceReviews?: ComplianceReview[];
  linked: number;
  active: number;
  unlinkedCalls: number;
  sessions: {
    agent: string;
    threadId: string;
    lastSeen: string;
    calls: number;
    estimatedContextTokens?: number;
    active: boolean;
  }[];
};
type ProjectConfig = {
  activity?: ProjectActivity;
  id: string;
  name: string;
  description: string;
  assignments: {recordId: string; override: string | null}[];
  version: number;
  updatedAt: string;
};
let selectedProject: ProjectConfig | null = null;
let projectEditing = false;
let projectTab:
  'styles' | 'map' | 'personal' | 'lessons' | 'gaps' | 'activity' | 'hardening' | 'setup' =
  'styles';
async function repositoryRequest(projectId: string, folder: string, action: 'link' | 'test') {
  for (let attempt = 0; ; attempt++) {
    try {
      return await api<{
        file: string;
        matches?: boolean;
        projectId?: string;
        records?: {title: string}[];
      }>(`/api/projects/${projectId}/repository`, {
        method: 'POST',
        body: JSON.stringify({folder, action}),
      });
    } catch (e) {
      if (!(e instanceof TypeError)) {
        throw e;
      }
      if (attempt === 3) {
        throw new Error(
          'Cannot reach the local server. Check that npm start is running, wait for the server URL in Terminal, then retry. Your folder path has been kept.',
          {cause: e},
        );
      }
      $('repositoryResult').textContent = 'Waiting for the local server to restart…';
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
  }
}
type HardeningSettings = {
  enabled: boolean;
  acceptanceDir: string;
  checkCommands: string[];
  fullCheckCommands: string[];
  protectedPaths: string[];
  holdoutDir: string | null;
  holdoutCommand: string | null;
  timeoutSeconds: number;
};
type HardeningPack = {
  key: string;
  version: number;
  title: string;
  summary: string;
  useWhen: string;
  group: 'architecture' | 'add-on';
  requires: string[];
  conflictsWith: string[];
  rules: Array<{id: string; tell: string; severity: string}>;
};
type HardeningOverview = {
  root: string;
  status: 'off' | 'on' | 'misconfigured';
  reason: string;
  approvedAt: string | null;
  approved: {patterns: unknown; hardening: unknown} | null;
  file: {
    patterns: Record<string, unknown> | null;
    hardening: Record<string, unknown> | null;
  } | null;
  fileError: string;
  fileFingerprint: string | null;
  needsApproval: boolean;
  hardening: HardeningSettings | null;
  rules: {
    label: string;
    isDefault: boolean;
    languages: string[];
    count: number;
    blocking: number;
    disabled: Array<{id: string; reason: string}>;
  } | null;
  rulesError: string;
  catalog: HardeningPack[];
  locks: Array<{createdAt: string; fileCount: number; acceptanceDir: string}>;
  lastGate: {
    status: 'pass' | 'blocked';
    reason: string | null;
    at: string;
    checkout: string;
  } | null;
};
type FinalCheck = {
  status: 'pass' | 'fail' | 'not_verified';
  steps: Array<{id: string; label: string; status: string; note: string}>;
};

const hardeningStatus = {
  on: '<span class="chip ok">On</span>',
  off: '<span class="chip">Off</span>',
  misconfigured: '<span class="chip bad">Needs attention</span>',
};
const listText = (v: unknown) => (Array.isArray(v) ? v.join('\n') : '');
const splitLines = (v: string) =>
  v
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);

/** Setting-by-setting differences between the approved copy and the file. */
function hardeningDiff(o: HardeningOverview) {
  const rows: string[] = [];
  for (const section of ['hardening', 'patterns'] as const) {
    const before = (o.approved?.[section] || {}) as Record<string, unknown>;
    const after = (o.file?.[section] || {}) as Record<string, unknown>;
    for (const key of [...new Set([...Object.keys(before), ...Object.keys(after)])]) {
      const a = JSON.stringify(before[key] ?? null);
      const b = JSON.stringify(after[key] ?? null);
      if (a !== b) {
        rows.push(
          `<tr><th scope="row"><code>${section}.${esc(key)}</code></th><td><code>${esc(a)}</code></td><td><code>${esc(b)}</code></td></tr>`,
        );
      }
    }
  }
  return rows.length
    ? `<div class="table-scroll"><table class="hardening-diff"><caption class="sr-only">Changed settings</caption><thead><tr><th scope="col">Setting</th><th scope="col">Approved</th><th scope="col">In the file now</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`
    : '<p class="hint">No setting differs; only formatting changed.</p>';
}

const lockHint = {
  on: 'Lock after reviewing the tests. Lock again only when you change them.',
  off: 'Turn hardening on to lock acceptance tests.',
  misconfigured: 'Fix or approve the settings first.',
};

function hardeningView(o: HardeningOverview) {
  // The form shows the file's settings, so a hand edit can be reviewed before approval.
  const h = (o.file?.hardening || o.hardening || {}) as Partial<HardeningSettings>;
  const chosen = (o.file?.patterns || {}) as {
    architecture?: string;
    addons?: string[];
    referenceSlice?: string;
  };
  const pinned = (ref: unknown) => (typeof ref === 'string' ? ref.split('@') : ['', '']);
  const [archKey] = pinned(chosen.architecture);
  const addonKeys = (chosen.addons || []).map((a) => pinned(a)[0]);
  const on = h.enabled === true;
  const disabled = on ? '' : 'disabled';
  const arch = o.catalog.filter((p) => p.group === 'architecture');
  const addons = o.catalog.filter((p) => p.group === 'add-on');
  const approval = o.needsApproval
    ? `<section class="card panel hardening-alert" role="alert"><div class="spread-row"><h2>Changed outside Personal Brain</h2><span class="chip bad">Not approved</span></div><p>These settings in <code>.personal-brain.json</code> differ from the ones you approved. Agents cannot finish until you approve them or change them back.</p>${hardeningDiff(o)}<div class="row-actions"><button type="button" class="button primary" id="hardeningApprove">Approve these settings</button></div></section>`
    : '';
  const reason =
    o.status === 'misconfigured' && !o.needsApproval
      ? `<p class="notice" role="alert">${esc(o.reason)}</p>`
      : '';
  const lock = o.locks[0];
  return `<div class="section-heading"><div><div class="spread-row"><h2>Project hardening</h2><div class="row-actions">${hardeningStatus[o.status]}${iconAction('refresh', 'Check again', 'id="hardeningRefresh"')}</div></div><p class="hint">Agents finish only when the done gate passes, and they cannot change locked acceptance tests. Folder: <code>${esc(o.root)}</code>${o.approvedAt ? ` · approved ${esc(new Date(o.approvedAt).toLocaleString())}` : ''}</p></div></div>
  ${reason}${approval}
  <div class="hardening-grid">
    <form class="card panel" id="hardeningSettings">
      <h2>Settings</h2>
      <label class="check-row"><input type="checkbox" id="hdEnabled" ${on ? 'checked' : ''}/> Hardening on</label>
      <div class="field"><label for="hdAcceptance">Acceptance tests folder</label><input id="hdAcceptance" value="${esc(h.acceptanceDir || 'tests/acceptance')}" ${disabled}/></div>
      <div class="field"><label for="hdChecks">Done gate checks, in order (one command per line)</label><textarea id="hdChecks" class="code-input" rows="4" ${disabled}>${esc(listText(h.checkCommands))}</textarea></div>
      <div class="field"><label for="hdFull">Final check only (slow checks, one per line)</label><textarea id="hdFull" class="code-input" rows="2" ${disabled}>${esc(listText(h.fullCheckCommands))}</textarea></div>
      <div class="field"><label for="hdProtected">More protected paths (one per line)</label><textarea id="hdProtected" class="code-input" rows="2" ${disabled}>${esc(listText(h.protectedPaths))}</textarea><p class="hint">Always protected: the acceptance folder, .personal-brain.json, .claude/, .codex/ and .opencode/.</p></div>
      <div class="field-grid"><label>Hold-out tests folder (outside the project)<input id="hdHoldout" value="${esc(h.holdoutDir || '')}" placeholder="~/holdout/my-app" ${disabled}/></label><label>Hold-out command<input id="hdHoldoutCommand" class="code-input" value="${esc(h.holdoutCommand || '')}" placeholder="npm test -- --rootDir $HOLDOUT_DIR" ${disabled}/></label></div>
      <div class="field"><label for="hdTimeout">Time limit for all checks (seconds)</label><input id="hdTimeout" type="number" min="10" max="3600" value="${esc(h.timeoutSeconds || 600)}" ${disabled}/></div>
      <p class="form-error" id="hdSettingsError" role="alert"></p>
      <div class="row-actions"><button type="submit" class="button primary">Save settings</button></div>
    </form>
    <form class="card panel" id="hardeningPatterns">
      <h2>Code pattern</h2>
      <p class="hint">${o.rules ? `In force: <b>${esc(o.rules.label)}</b>${o.rules.isDefault ? ' (default)' : ''} · ${o.rules.count} rules, ${o.rules.blocking} block "done"${o.rules.languages.length ? ' · ' + esc(o.rules.languages.join(', ')) : ''}` : `<span class="bad">${esc(o.rulesError)}</span>`}</p>
      ${o.rules?.disabled.length ? `<p class="hint">Turned off: ${o.rules.disabled.map((d) => `${esc(d.id)} (${esc(d.reason)})`).join('; ')}</p>` : ''}
      <p class="hint hardening-note">Overrides and turned-off rules are edited in <code>.personal-brain.json</code>, then approved here.</p>
      <div class="field"><label for="hdArchitecture">Architecture (one)</label><select id="hdArchitecture" class="select"><option value="">Default — Modular feature slices</option>${arch.map((p) => `<option value="${esc(p.key)}" ${p.key === archKey ? 'selected' : ''}>${esc(p.title.replace(/^Code pattern — /, ''))} · v${p.version}</option>`).join('')}</select><p class="hint" id="hdArchitectureHint"></p></div>
      <fieldset class="field hardening-addons"><legend>Add-ons</legend>${
        addons.length
          ? addons
              .map(
                (p) =>
                  `<label class="check-row"><input type="checkbox" value="${esc(p.key)}" ${addonKeys.includes(p.key) ? 'checked' : ''}/> <span><b>${esc(p.title.replace(/^Code pattern — /, ''))}</b> · v${p.version}<br><span class="hint">${esc(p.summary)}</span></span></label>`,
              )
              .join('')
          : '<p class="hint">No add-on patterns yet.</p>'
      }</fieldset>
      <div class="field"><label for="hdReference">Reference feature agents copy (optional)</label><input id="hdReference" value="${esc(chosen.referenceSlice || '')}" placeholder="src/features/orders/"/></div>
      <p class="form-error" id="hdPatternsError" role="alert"></p>
      <div class="row-actions"><button type="submit" class="button primary">Save pattern</button></div>
    </form>
    <section class="card panel">
      <h2>Acceptance tests lock</h2>
      <p>${lock ? `<b>${lock.fileCount} ${lock.fileCount === 1 ? 'file' : 'files'}</b> in <code>${esc(lock.acceptanceDir)}</code>, locked ${esc(new Date(lock.createdAt).toLocaleString())}.` : 'Not locked yet. Agents cannot finish until you lock the acceptance tests.'}</p>
      ${
        o.locks.length > 1
          ? `<details><summary class="hint">Earlier locks (${o.locks.length - 1})</summary><ul>${o.locks
              .slice(1)
              .map(
                (l) =>
                  `<li class="hint">${l.fileCount} files · ${esc(new Date(l.createdAt).toLocaleString())}</li>`,
              )
              .join('')}</ul></details>`
          : ''
      }
      <p class="hint">${lockHint[o.status]}</p>
      <div class="row-actions"><button type="button" class="button ghost" id="hardeningLock" ${o.status === 'on' ? '' : 'disabled'}>${lock ? 'Lock again' : 'Lock acceptance tests'}</button></div>
    </section>
    <section class="card panel">
      <h2>Final check</h2>
      <p class="hint">Runs the done gate, the final-check commands and the hold-out tests. The result is saved to Agent activity. Hold-out output is never shown.</p>
      ${
        o.lastGate
          ? `<p class="hint">Last done gate, ${esc(new Date(o.lastGate.at).toLocaleString())}${o.lastGate.checkout && o.lastGate.checkout !== o.root ? ` in <code>${esc(o.lastGate.checkout)}</code>` : ''}: ${
              o.lastGate.status === 'pass'
                ? '<span class="chip ok">Passed</span>'
                : `<span class="chip bad">Failed</span></p><pre class="code-output">${esc(o.lastGate.reason || '')}</pre><p class="hint">An agent that stops with a failed gate is never accepted; run the final check after it is fixed.`
            }</p>`
          : ''
      }
      <div class="row-actions"><button type="button" class="button ghost" id="hardeningVerify" ${o.status === 'off' ? 'disabled' : ''}>Run final check</button></div>
      <div id="hardeningResult" aria-live="polite"></div>
    </section>
    <section class="card panel" id="templatesCard">
      <h2>Code templates</h2>
      <p class="hint">Agents call brain_scaffold before creating a feature or adding an operation. A new operation copies the feature's closest existing one; these templates cover new features and first operations.</p>
      <div id="templatesList" aria-live="polite"><p class="hint">Loading templates…</p></div>
      <form id="templateSave" class="template-save">
        <h3>Save a feature as a template</h3>
        <div class="field"><label for="tplFolder">Feature folder</label><input id="tplFolder" required placeholder="src/features/orders" /></div>
        <div class="field"><label for="tplKey">Template key</label><input id="tplKey" required pattern="[a-z][a-z0-9-]{1,59}" placeholder="orders-feature" /></div>
        <p class="form-error" id="tplError" role="alert"></p>
        <div class="row-actions"><button type="submit" class="button primary">Save as template</button></div>
      </form>
    </section>
  </div>`;
}

type ScaffoldOverview = {
  pattern: string | null;
  languages: string[];
  templates: Array<{
    key: string;
    version: number;
    title: string;
    summary: string;
    mode: string;
    files: string[];
    fits: boolean;
    projectOnly: boolean;
  }>;
};
const templateRow = (t: ScaffoldOverview['templates'][number]) =>
  `<li><b>${esc(t.title.replace(/^Code template — /, ''))}</b> <span class="tag">${esc(t.mode)}</span> <span class="hint">v${t.version} · ${t.files.length} files · ${esc(t.key)}</span><br><span class="hint">${esc(t.summary)}</span></li>`;
async function renderTemplates(projectId: string) {
  const list = $('templatesList');
  try {
    const o = await api<ScaffoldOverview>(`/api/projects/${projectId}/scaffolds`);
    const fit = o.templates.filter((t) => t.fits);
    const other = o.templates.filter((t) => !t.fits);
    list.innerHTML = `<p class="hint">For ${esc(o.pattern || 'an unresolved pattern')}${o.languages.length ? ' · ' + esc(o.languages.join(', ')) : ''}</p>${fit.length ? `<ul class="template-list">${fit.map(templateRow).join('')}</ul>` : '<p>No template fits this project yet. Save one of its features below.</p>'}${other.length ? `<details><summary class="hint">Other templates (${other.length})</summary><ul class="template-list">${other.map(templateRow).join('')}</ul></details>` : ''}`;
  } catch (e) {
    list.innerHTML = `<p class="bad" role="alert">${esc(e instanceof Error ? e.message : String(e))}</p>`;
  }
}

type Starter = {key: string; title: string; summary: string; firstFeature: string | null};
/** New service: the stack's own generator, then project, link, pattern and hardening. */
async function openServiceDialog() {
  let dialog = document.getElementById('serviceDialog') as HTMLDialogElement | null;
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.id = 'serviceDialog';
    dialog.className = 'dialog narrow';
    dialog.setAttribute('aria-labelledby', 'serviceTitle');
    document.body.append(dialog);
  }
  let list: Starter[];
  try {
    list = await api<Starter[]>('/api/starters');
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e));
    return;
  }
  dialog.innerHTML = `<div class="modal-head"><h2 id="serviceTitle">New service</h2><button type="button" class="close" id="serviceClose" aria-label="Close new service" title="Close new service">×</button></div>
  ${
    list.length
      ? `<form id="serviceForm"><p class="hint">Creates the repository with the stack's own generator, then a Personal Brain project with its styles, link, code pattern and hardening.</p>
    <div class="field"><label for="serviceStarter">Starter</label><select id="serviceStarter" class="select">${list.map((x) => `<option value="${esc(x.key)}">${esc(x.title.replace(/^Service starter — /, ''))}</option>`).join('')}</select><p class="hint" id="serviceSummary"></p></div>
    <div class="field"><label for="serviceName">Service name</label><input id="serviceName" required maxlength="60" placeholder="Payments API" /></div>
    <div class="field"><label for="serviceParent">Create it in (full path)</label><input id="serviceParent" required placeholder="~/code" /></div>
    <div class="field"><label for="serviceFeature">First feature (optional)</label><input id="serviceFeature" maxlength="60" placeholder="payments" /></div>
    <p class="form-error" id="serviceError" role="alert"></p>
    <div class="row-actions"><button type="submit" class="button primary" id="serviceCreate">Create service</button></div>
    <div id="servicePreview" class="service-preview" aria-live="polite"></div></form>`
      : '<p>No service starters in your library.</p>'
  }`;
  const close = () => dialog!.close();
  $('serviceClose').addEventListener('click', close);
  dialog.showModal();
  if (!list.length) {
    return;
  }
  const value = (id: string) => ($(id) as HTMLInputElement).value.trim();
  const summary = () => {
    const x = list.find((y) => y.key === value('serviceStarter'));
    $('serviceSummary').textContent = x ? x.summary : '';
    ($('serviceFeature') as HTMLInputElement).disabled = !x?.firstFeature;
  };
  summary();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const preview = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (!value('serviceName') || !value('serviceParent')) {
        $('servicePreview').innerHTML = '';
        return;
      }
      try {
        const p = await api<{dir: string; steps: string[]}>('/api/starters/preview', {
          method: 'POST',
          body: JSON.stringify({
            starter: value('serviceStarter'),
            name: value('serviceName'),
            parent: value('serviceParent'),
          }),
        });
        $('servicePreview').innerHTML =
          `<p><b>Will create</b> <code>${esc(p.dir)}</code></p><ol>${p.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>`;
      } catch (e) {
        $('servicePreview').innerHTML =
          `<p class="hint">${esc(e instanceof Error ? e.message : String(e))}</p>`;
      }
    }, 300);
  };
  $('serviceStarter').addEventListener('change', () => {
    summary();
    preview();
  });
  for (const id of ['serviceName', 'serviceParent']) {
    $(id).addEventListener('input', preview);
  }
  $('serviceForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('serviceCreate') as HTMLButtonElement;
    button.disabled = true;
    button.textContent = 'Creating… this can take a few minutes';
    $('serviceError').textContent = '';
    try {
      const r = await api<{dir: string; projectId: string}>('/api/starters/run', {
        method: 'POST',
        body: JSON.stringify({
          starter: value('serviceStarter'),
          name: value('serviceName'),
          parent: value('serviceParent'),
          feature: ($('serviceFeature') as HTMLInputElement).disabled
            ? ''
            : value('serviceFeature'),
        }),
      });
      close();
      toast(`Created ${r.dir}`);
      location.hash = `#/projects/${encodeURIComponent(r.projectId)}?tab=hardening`;
    } catch (e) {
      $('serviceError').textContent = e instanceof Error ? e.message : String(e);
    } finally {
      button.disabled = false;
      button.textContent = 'Create service';
    }
  });
}

async function renderHardening(projectId: string) {
  const panel = $('hardeningPanel');
  let o: HardeningOverview;
  try {
    o = await api<HardeningOverview>(`/api/projects/${projectId}/hardening`);
  } catch (e) {
    panel.innerHTML = `<div class="selection-empty"><h2>Project hardening is unavailable</h2><p role="alert">${esc(e instanceof Error ? e.message : String(e))}</p><div class="row-actions"><a class="button ghost small" href="#/projects/${encodeURIComponent(projectId)}?tab=setup">Repository setup</a></div></div>`;
    return;
  }
  panel.innerHTML = hardeningView(o);
  void renderTemplates(projectId);
  $('templateSave').addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      $('tplError').textContent = '';
      const saved = await api<{key: string; version: number; files: number}>(
        `/api/projects/${projectId}/scaffolds/save`,
        {
          method: 'POST',
          body: JSON.stringify({
            folder: ($('tplFolder') as HTMLInputElement).value.trim(),
            key: ($('tplKey') as HTMLInputElement).value.trim(),
          }),
        },
      );
      toast(`Saved ${saved.key} v${saved.version} with ${saved.files} files.`);
      await renderTemplates(projectId);
    } catch (e) {
      $('tplError').textContent = e instanceof Error ? e.message : String(e);
    }
  });
  const send = (path: string, method: string, payload?: object) =>
    api<HardeningOverview>(`/api/projects/${projectId}/hardening${path}`, {
      method,
      ...(payload ? {body: JSON.stringify(payload)} : {}),
    });
  const archHint = () => {
    const key = ($('hdArchitecture') as HTMLSelectElement).value || 'modular-feature-slices';
    const p = o.catalog.find((x) => x.key === key);
    $('hdArchitectureHint').textContent = p ? p.useWhen : '';
  };
  archHint();
  $('hdArchitecture').addEventListener('change', archHint);
  $('hardeningRefresh').addEventListener('click', () => void renderHardening(projectId));
  $('hdEnabled').addEventListener('change', () => {
    const on = ($('hdEnabled') as HTMLInputElement).checked;
    $('hardeningSettings')
      .querySelectorAll('input:not(#hdEnabled), textarea')
      .forEach((el) => ((el as HTMLInputElement).disabled = !on));
  });
  $('hardeningApprove')?.addEventListener('click', async () => {
    try {
      await send('/approve', 'POST', {fingerprint: o.fileFingerprint});
      toast('Settings approved.');
      await renderHardening(projectId);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
  });
  $('hardeningSettings').addEventListener('submit', async (event) => {
    event.preventDefault();
    const value = (id: string) => ($(id) as HTMLInputElement).value.trim();
    const holdout = value('hdHoldout');
    const hardening = {
      enabled: ($('hdEnabled') as HTMLInputElement).checked,
      acceptanceDir: value('hdAcceptance') || 'tests/acceptance',
      checkCommands: splitLines(value('hdChecks')),
      fullCheckCommands: splitLines(value('hdFull')),
      protectedPaths: splitLines(value('hdProtected')),
      holdoutDir: holdout || null,
      ...(holdout ? {holdoutCommand: value('hdHoldoutCommand')} : {}),
      timeoutSeconds: Number(value('hdTimeout')) || 600,
    };
    try {
      $('hdSettingsError').textContent = '';
      await send('', 'PUT', {hardening});
      toast(hardening.enabled ? 'Hardening settings saved and approved.' : 'Hardening turned off.');
      await renderHardening(projectId);
    } catch (e) {
      $('hdSettingsError').textContent = e instanceof Error ? e.message : String(e);
    }
  });
  $('hardeningPatterns').addEventListener('submit', async (event) => {
    event.preventDefault();
    const current = (o.file?.patterns || {}) as Record<string, unknown>;
    const keep = (key: string) => {
      // Keep an existing pin; new choices pin the current version.
      const old = [current.architecture, ...((current.addons as string[]) || [])].find(
        (ref) => typeof ref === 'string' && ref.startsWith(key + '@'),
      );
      return (old as string) || `${key}@${o.catalog.find((p) => p.key === key)!.version}`;
    };
    const architecture = ($('hdArchitecture') as HTMLSelectElement).value;
    const chosen = Array.from(
      $('hardeningPatterns').querySelectorAll<HTMLInputElement>('.hardening-addons input:checked'),
      (x) => x.value,
    );
    const reference = ($('hdReference') as HTMLInputElement).value.trim();
    const rest = Object.fromEntries(
      Object.entries(current).filter(([k]) => ['override', 'disable'].includes(k)),
    );
    const patterns =
      !architecture && !chosen.length && !reference && !Object.keys(rest).length
        ? null
        : {
            architecture: keep(architecture || 'modular-feature-slices'),
            ...(chosen.length ? {addons: chosen.map(keep)} : {}),
            ...rest,
            ...(reference ? {referenceSlice: reference} : {}),
          };
    try {
      $('hdPatternsError').textContent = '';
      await send('/patterns', 'PUT', {patterns});
      toast('Code pattern saved and approved.');
      await renderHardening(projectId);
    } catch (e) {
      $('hdPatternsError').textContent = e instanceof Error ? e.message : String(e);
    }
  });
  $('hardeningLock').addEventListener('click', async () => {
    if (
      !confirm(
        'Lock every file in the acceptance tests folder as reviewed? Agents will not be able to change them.',
      )
    ) {
      return;
    }
    try {
      await send('/lock', 'POST');
      toast('Acceptance tests locked.');
      await renderHardening(projectId);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
  });
  $('hardeningVerify').addEventListener('click', async () => {
    const button = $('hardeningVerify') as HTMLButtonElement;
    button.disabled = true;
    $('hardeningResult').innerHTML = '<p class="hint">Running checks…</p>';
    try {
      const r = await api<FinalCheck>(`/api/projects/${projectId}/hardening/verify`, {
        method: 'POST',
      });
      $('hardeningResult').innerHTML = `<p><b class="${r.status === 'pass' ? 'good' : 'bad'}">${
        r.status === 'pass'
          ? 'All checks passed.'
          : r.steps
              .filter((x) => x.status !== 'pass')
              .map(
                (x) =>
                  (x.status === 'fail' ? 'FAILED: ' : 'NOT VERIFIED: ') +
                  esc(x.label.toLowerCase()),
              )
              .join('<br>')
      }</b></p><ul class="hardening-steps">${r.steps.map((x) => `<li><span class="chip ${x.status === 'pass' ? 'ok' : 'bad'}">${({pass: 'Pass', fail: 'Fail', not_verified: 'Not verified'} as Record<string, string>)[x.status] || x.status}</span> ${esc(x.label)}${x.status === 'pass' ? '' : `<pre class="code-output">${esc(x.note)}</pre>`}</li>`).join('')}</ul>`;
    } catch (e) {
      $('hardeningResult').innerHTML =
        `<p class="bad" role="alert">${esc(e instanceof Error ? e.message : String(e))}</p>`;
    } finally {
      button.disabled = false;
    }
  });
}

function iconAction(
  icon: 'edit' | 'history' | 'publish' | 'remove' | 'open' | 'copy' | 'refresh',
  label: string,
  attribute: string,
) {
  const paths = {
    refresh: '<path d="M20 11a8 8 0 1 0-2 6 M20 4v7h-7"/>',
    open: '<path d="M4 12h16 m-6-6 6 6-6 6"/>',
    edit: '<path d="m16 3 5 5-12 12H4v-5L16 3Z M14 5l5 5"/>',
    history: '<path d="M3 11a9 9 0 1 1 2 7 M3 4v7h7 M12 7v5l3 2"/>',
    publish: '<path d="M12 16V3 m-5 5 5-5 5 5 M4 15v6h16v-6"/>',
    remove: '<path d="M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7"/>',
    copy: '<path d="M8 8h12v12H8z M16 8V4H4v12h4"/>',
  };
  return `<button type="button" class="button ghost icon-action" ${attribute} aria-label="${esc(label)}" title="${esc(label)}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[icon]}</svg><span class="action-tooltip" aria-hidden="true">${esc(label)}</span></button>`;
}
function projectStyleActions(r: RecordItem) {
  return `<div class="row-actions project-style-actions">${iconAction('edit', 'Edit for project', `data-edit="${esc(r.id)}"`)}${iconAction('history', 'History', `data-history="${esc(r.id)}"`)}${r.projectId ? iconAction('publish', 'Publish to global', `data-publish="${esc(r.id)}"`) + iconAction('remove', 'Delete private style', `data-remove-kind="record" data-remove-id="${esc(r.id)}"`) : ''}</div>`;
}
function projectOnboardingPrompt(id: string) {
  return `Personalize the selected styles for Personal Brain project ${id} from this existing repository.

1. Use projectId "${id}" on every Personal Brain call. Call brain_discover_project to read the linked repository evidence and selected styles. Discovery itself is read-only. If no styles are selected or the repository link is wrong, report that before making changes.
2. Inspect repository instructions, architecture documents and ADR amendments, representative backend/frontend code, tests and build configuration. Use files/fileOffset to retrieve additional evidence as needed. Extract established conventions, not proposed improvements. Preserve explicit amendments over superseded rules; flag unresolved contradictions.
3. Read selected styles and required links with brain_get; use brain_projects for the current project version. Preserve existing personal edits. Check installed skill references; report missing or ambiguous skills instead of inventing links.
4. Amend only selected styles where source evidence justifies a change. Include discovery keywords and Use when, principles, instructions, required skills, concrete examples and review criteria where relevant. Use brain_update_project_style with expectedVersion, expectedProjectVersion and sourceFiles containing the current file/digest pairs from discovery. Supply conflicts: [] only after resolving conflicts; leave affected styles unchanged when conflicts remain.
5. Shared styles must become project-private copies; existing private styles update in place. Keep the updated styles selected. Do not change global styles, other projects, capability types or repository source files. Do not create generic drafts. Refresh discovery and versions after each update; skip unchanged styles.
6. Verify with scoped brain_discover and brain_get. Report changed style titles/versions, source evidence, preserved dependencies, unresolved conflicts and missing skills. Distinguish changes saved in Personal Brain from suggestions that were not applied.`;
}
function projectAgentGuide(id: string) {
  return `<section class="agent-guide repository-settings"><div class="section-heading"><div><h2>Repository connection</h2><p>Manage the folder linked to this project.</p></div></div>
    <div class="repository-field"><label for="repositoryFolder">Repository folder</label><div class="folder-input"><input id="repositoryFolder" placeholder="Absolute path to your repository" spellcheck="false" autocomplete="off" /><button type="button" class="button ghost" id="browseRepositoryFolder" data-action="repository-browse">Browse folders</button></div></div>
    <div class="row-actions"><button type="button" class="button primary" data-action="repository-link">Save folder</button><button type="button" class="button ghost" data-action="repository-test">Check connection</button></div><p id="repositoryResult" role="status" aria-live="polite"></p>
    <div class="repository-configure"><div><h2>Project styles</h2><p>Use the same AI discovery and style selection workflow as project creation. Review changes before saving; global styles stay unchanged.</p></div><button class="button primary" data-action="project-edit">Discover & personalize with AI</button></div>
    <div class="repository-configure"><div><h2>Share approved preferences with the repository</h2><p>Write this project's approved preferences into a file your AI tools read on their own — useful for tools without a Personal Brain connection. Shared files such as AGENTS.md keep your own content; only the marked Personal Brain block changes. You see the exact file first.</p><input type="hidden" id="handoffProject" value="${esc(id)}"><div class="field"><label for="handoffTarget">File</label><select id="handoffTarget">${handoffTargets.map(([value, label]) => `<option value="${value}">${esc(label)}</option>`).join('')}</select></div></div><button type="button" class="button ghost" data-action="handoff-preview">Preview file</button></div><div id="handoffOut"></div>
    <details><summary>Agent connection details</summary><p>Open this folder in your connected agent. Its project configuration selects the styles automatically.</p><p>Project ID: <code>${esc(id)}</code></p><a href="#/activation">Manage agent setup</a></details></section>`;
}
let removalPreview: {kind: string; id: string; fingerprint: string} | null = null;
async function previewRemoval(kind: string, id: string) {
  const preview = await api<{
    kind: string;
    id: string;
    title: string;
    fingerprint: string;
    records: Array<{title: string}>;
    linkedRecords: Array<{title: string}>;
    projects: Array<{name: string}>;
    restored: Array<{title: string}>;
  }>(`/api/removal/${kind}/${id}`);
  removalPreview = preview;
  $('removalTitle').textContent =
    kind === 'reset' ? 'Reset project styles' : 'Delete ' + preview.title;
  $('removalContent').innerHTML =
    `<p>This permanently removes ${preview.records.length} record(s), their embedded skills/examples/rules, revisions, feedback and related trace events. ${preview.linkedRecords.length} surviving record(s) will have these dependency links removed; ${preview.projects.length} project(s) are affected. Shared dependencies are preserved.</p><details><summary>Affected links and projects</summary><ul>${preview.linkedRecords.map((r) => `<li>Unlink: ${esc(r.title)}</li>`).join('')}${preview.projects.map((p) => `<li>Project: ${esc(p.name)}</li>`).join('')}</ul></details><details><summary>Records to remove</summary><ul>${preview.records.map((r) => `<li>${esc(r.title)}</li>`).join('') || '<li>None</li>'}</ul></details>${kind === 'reset' ? `<p>All private styles and instruction overrides will be removed. Restore the shared selections saved before customization (or current shared selections if no baseline was saved):</p><ul>${preview.restored.map((r) => `<li>${esc(r.title)}</li>`).join('') || '<li>No available shared selections</li>'}</ul><p>Automatic repository-personalization reminders are paused after reset. You can explicitly run discovery with your agent.</p>` : ''}${kind === 'project' ? '<p>The project and its activity will be removed. Repository files are not deleted; remove its .personal-brain.json link before starting another session there.</p>' : ''}<p>This cannot be undone.</p>`;
  $('removalError').textContent = '';
  ($('removalDialog') as HTMLDialogElement).showModal();
}
type ProjectDiscovery = {
  folder: string | null;
  skills: Array<{id: string; name: string; scope: string; agent: string; file: string}>;
  references: Array<{
    recordId: string;
    title?: string;
    reference: string;
    status: string;
    skills?: Array<{name: string; scope: string; agent: string; file: string}>;
  }>;
  issues: Array<{type: string; message: string; recordId?: string}>;
  projectVersion: number;
  selectedStyles: Array<{id: string; title: string; version: number; private: boolean}>;
  files: string[];
  totalFiles: number;
  truncated: boolean;
  workflow: string;
  limitations: string;
};
let skillPage = 0;
let skillProject = '',
  skillQuery = '',
  skillStatus = 'all',
  skillRecord = '';
let skillScan: Pick<ProjectDiscovery, 'skills' | 'references' | 'issues'> = {
  skills: [],
  references: [],
  issues: [],
};
async function showProjectDiscovery(recordId?: string) {
  skillProject = selectedProject?.id || '';
  skillRecord = recordId || '';
  skillStatus = recordId ? 'issues' : 'all';
  skillQuery = '';
  active = 'skills';
  await render();
}
const skillStatusDisplays: Record<string, {tone: string; label: string}> = {
  missing: {tone: 'bad', label: 'Missing'},
  ambiguous: {tone: 'warn', label: 'Conflicting copies'},
  available: {tone: 'ok', label: 'Ready'},
};
function skillStatusDisplay(status: string) {
  return skillStatusDisplays[status] ?? {tone: '', label: 'Installed'};
}
function renderSkillResults() {
  const query = skillQuery.toLowerCase();
  const refs = skillScan.references.filter((ref) => !skillRecord || ref.recordId === skillRecord);
  const groups = new Map<
    string,
    {name: string; status: string; styles: Set<string>; skills: ProjectDiscovery['skills']}
  >();
  for (const ref of refs) {
    const name = ref.reference.replace(/\s*\([^)]*\)\s*$/, '').trim();
    const key =
      ref.skills
        ?.map((s) => s.file)
        .sort()
        .join('|') || name.toLowerCase();
    const group = groups.get(key) || {
      name,
      status: ref.status,
      styles: new Set<string>(),
      skills: (ref.skills as ProjectDiscovery['skills']) || [],
    };
    group.styles.add(ref.title || ref.recordId);
    groups.set(key, group);
  }
  if (!skillRecord) {
    for (const skill of skillScan.skills) {
      if ([...groups.values()].some((g) => g.skills.some((s) => s.file === skill.file))) {
        continue;
      }
      const key = 'installed:' + skill.name.toLowerCase();
      const group = groups.get(key) || {
        name: skill.name,
        status: 'installed',
        styles: new Set<string>(),
        skills: [],
      };
      group.skills.push(skill);
      groups.set(key, group);
    }
  }
  const rows = [...groups.values()].filter(
    (g) =>
      (skillStatus === 'all' ||
        (skillStatus === 'issues' && ['missing', 'ambiguous'].includes(g.status)) ||
        (skillStatus === 'required' && g.styles.size > 0)) &&
      [g.name, ...g.styles, ...g.skills.map((s) => s.file + ' ' + s.agent)]
        .join(' ')
        .toLowerCase()
        .includes(query),
  );
  rows.sort(
    (a, b) =>
      ({missing: 0, ambiguous: 1, available: 2, installed: 3})[a.status]! -
        {missing: 0, ambiguous: 1, available: 2, installed: 3}[b.status]! ||
      a.name.localeCompare(b.name),
  );
  $('skillResults').innerHTML =
    `<p class="hint" role="status">${rows.length} matching skills</p><div class="table-scroll"><table class="record-table skill-diagnostics-table"><thead><tr><th>Skill</th><th>Status</th><th>Required by</th><th>Installations</th></tr></thead><tbody>${
      rows
        .slice(skillPage * 20, (skillPage + 1) * 20)
        .map(
          (g) =>
            `<tr><td><strong>${esc(g.name)}</strong></td><td><span class="tag ${skillStatusDisplay(g.status).tone}">${skillStatusDisplay(g.status).label}</span></td><td>${[...g.styles].map((t) => `<div>${esc(t)}</div>`).join('') || '—'}</td><td>${g.skills.length ? `<details><summary>${g.skills.length} ${g.skills.length === 1 ? 'installation' : 'installations'}</summary>${g.skills.map((s) => `<p>${esc(s.scope)} · ${esc(s.agent)}<code>${esc(s.file)}</code></p>`).join('')}</details>` : 'No matching installation'}</td></tr>`,
        )
        .join('') || '<tr><td colspan="4">No skills match these filters.</td></tr>'
    }</tbody></table></div><div class="pagination"><span>Page ${skillPage + 1} of ${Math.max(1, Math.ceil(rows.length / 20))}</span><button class="button ghost small" data-action="skill-prev" ${skillPage === 0 ? 'disabled' : ''}>Previous</button><button class="button ghost small" data-action="skill-next" ${(skillPage + 1) * 20 >= rows.length ? 'disabled' : ''}>Next</button></div>`;
}
async function skillDiscovery() {
  skillPage = 0;
  const projects = await api<ProjectConfig[]>('/api/projects');
  layout(
    'Skill discovery',
    'Find installed skills and resolve requirements for your styles.',
    '<button class="button primary" data-action="skill-scan">Rescan skills</button>',
    `<section class="card panel"><div class="skill-filters"><label>Project scope<select id="skillProject"><option value="">Global styles</option>${projects.map((p) => `<option value="${esc(p.id)}" ${p.id === skillProject ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label><label>Search skills<input type="search" id="skillQuery" value="${esc(skillQuery)}" placeholder="Name, style, agent or path…"></label><label>Show<select id="skillStatus">${[
      ['all', 'All skills'],
      ['issues', 'Needs attention'],
      ['required', 'Required skills'],
    ]
      .map(([v, t]) => `<option value="${v}" ${v === skillStatus ? 'selected' : ''}>${t}</option>`)
      .join(
        '',
      )}</select></label></div>${skillRecord ? '<button class="button ghost small" data-action="skill-clear-style">Clear style filter</button>' : ''}<div id="skillScanMessage" role="status">Scanning installed skills…</div><div id="skillResults"></div></section>${skillResolutionHelp()}`,
  );
  $('skillProject').addEventListener('change', async () => {
    skillProject = ($('skillProject') as HTMLSelectElement).value;
    skillRecord = '';
    await skillDiscovery();
  });
  $('skillQuery').addEventListener('input', () => {
    skillPage = 0;
    skillQuery = ($('skillQuery') as HTMLInputElement).value;
    updateUrl(true);
    renderSkillResults();
  });
  $('skillStatus').addEventListener('change', () => {
    skillPage = 0;
    skillStatus = ($('skillStatus') as HTMLSelectElement).value;
    updateUrl();
    renderSkillResults();
  });
  updateUrl();
  try {
    const scope = skillProject;
    const data = await api<typeof skillScan>('/api/skills?projectId=' + encodeURIComponent(scope));
    if (active !== 'skills' || scope !== skillProject) {
      return;
    }
    skillScan = data;
    $('skillScanMessage').innerHTML = data.issues.length
      ? `<details><summary>Scan notices (${data.issues.length})</summary><ul>${data.issues.map((i) => `<li>${esc(i.message)}</li>`).join('')}</ul></details>`
      : '';
    renderSkillResults();
  } catch (e) {
    $('skillScanMessage').textContent = e instanceof Error ? e.message : String(e);
  }
}
function skillResolutionHelp() {
  return `<details class="skill-resolution-help"><summary>How to resolve skill issues</summary><p><strong>Missing:</strong> install the skill or correct its name in the style’s Required external skills field.</p><p><strong>Conflicting copies:</strong> compare installations and choose the intended version in your skill or plugin manager. A project-local installation takes precedence over global and agent copies; differing project-local copies still conflict.</p><p>Agents receive the conflict and candidate installation IDs. They can inspect a specific ID; Personal Brain does not choose a version automatically.</p><p>After making changes, click <strong>Rescan skills</strong>. This rereads installed skill files without changing them.</p></details>`;
}
function skillWarningExplanation(warning: string) {
  return `<strong>${esc(warning.replace(/: (missing|ambiguous)$/, ''))}</strong> — ${warning.endsWith(': missing') ? 'Missing' : 'Conflicting copies'}`;
}
function skillIssueLabel(warnings: string[]) {
  const missing = warnings.filter((w) => w.endsWith(': missing')).length;
  const ambiguous = warnings.length - missing;
  return [
    missing ? `${missing} missing skill${missing === 1 ? '' : 's'}` : '',
    ambiguous ? `${ambiguous} skill${ambiguous === 1 ? ' has' : 's have'} conflicting copies` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}
/** Copies the project's setup under a new name, then opens the copy. */
async function cloneProject(id: string) {
  const source = await api<ProjectConfig>(`/api/projects/${id}`);
  const name = prompt(
    'Name for the copy. Styles, selections and settings are copied; the repository link, feedback and activity are not.',
    'Copy of ' + source.name,
  );
  if (name === null) {
    return;
  }
  const copy = await api<ProjectConfig>(`/api/projects/${id}/clone`, {
    method: 'POST',
    body: JSON.stringify({name}),
  });
  toast(`Cloned as ${copy.name}. Link it to a repository to use it.`);
  location.hash = '#/projects/' + encodeURIComponent(copy.id);
}
async function projectScreen() {
  if (selectedProject) {
    items = (
      await api<RecordItem[]>('/api/items?projectId=' + encodeURIComponent(selectedProject.id))
    ).filter((r) => r.status !== 'archived');
  }
  if (projectEditing) {
    projectForm();
    return;
  }
  if (selectedProject) {
    selectedProject = await api<ProjectConfig>(`/api/projects/${selectedProject.id}`);
    let activity: ProjectActivity | null = null;
    let activityError = '';
    try {
      activity = await api<ProjectActivity>(`/api/projects/${selectedProject.id}/activity`);
    } catch (e) {
      activityError = e instanceof Error ? e.message : String(e);
    }
    let resolved: Array<RecordItem & {source: string}> = [];
    let scopeError = '';
    try {
      resolved = await api<Array<RecordItem & {source: string}>>(
        `/api/projects/${selectedProject.id}/resolved`,
      );
    } catch (e) {
      scopeError = e instanceof Error ? e.message : String(e);
    }
    const skillIssues = items.flatMap((r) =>
      (r.skillWarnings || []).map((reference) => ({recordId: r.id, reference})),
    );
    const tabs = `<nav class="project-tabs" aria-label="Project sections">${(
      [
        ['styles', 'Styles'],
        ['map', 'Dependency map'],
        ['gaps', 'Gaps'],
        ['activity', 'Agent activity'],
        ['hardening', 'Hardening & templates'],
        ['setup', 'Repository setup'],
      ] as const
    )
      .map(
        ([key, title]) =>
          `<a href="#/projects/${encodeURIComponent(selectedProject!.id)}${key === 'styles' ? '' : '?tab=' + key}" ${projectTab === key || (key === 'styles' && (projectTab === 'personal' || projectTab === 'lessons')) ? 'aria-current="page"' : ''}>${title}</a>`,
      )
      .join('')}</nav>`;
    const status = `<div class="project-status-strip"><span><strong>${selectedProject.assignments.length}</strong> selected</span><span><strong>${scopeError ? '—' : resolved.filter((r) => r.source === 'Required dependency').length}</strong> required dependencies</span><span>${activityError ? 'Activity unavailable' : `<strong>${activity?.active ?? 0}</strong> recently active · <strong>${activity?.linked ?? 0}</strong> linked conversations`}</span></div>`;
    const availableStyles = [
      ...resolved,
      ...items
        .filter(
          (r) =>
            r.projectId === selectedProject!.id &&
            !resolved.some((selected) => selected.id === r.id),
        )
        .map((r) => ({...r, source: 'Not selected'})),
    ];
    const lessonType = (r: RecordItem) =>
      r.projectId ? (['pitfall', 'term'] as const).find((t) => r.tags.includes(t)) : undefined;
    const lessons = availableStyles.filter((r) => lessonType(r));
    const rowsByTab: Partial<Record<typeof projectTab, typeof availableStyles>> = {
      personal: availableStyles.filter((r) => r.projectId === selectedProject!.id),
      lessons,
    };
    const styleRows = rowsByTab[projectTab] || availableStyles;
    const styles = `${projectTab === 'styles' ? newStylesNotice(selectedProject) : ''}<div class="section-heading"><div><h2>Project styles</h2><p class="hint">Selected styles, dependencies and private records in one place. Private records marked Not selected are not applied.</p></div><button class="button ghost small" data-action="private-style">New personalized style</button></div>
      <div class="page-actions style-scope-toolbar" aria-label="Style scope"><a class="button ghost small" href="#/projects/${encodeURIComponent(selectedProject.id)}" ${projectTab === 'styles' ? 'aria-current="page"' : ''}>All styles (${availableStyles.length})</a><a class="button ghost small" href="#/projects/${encodeURIComponent(selectedProject.id)}?tab=personal" ${projectTab === 'personal' ? 'aria-current="page"' : ''}>Private to this project (${availableStyles.filter((r) => r.projectId === selectedProject!.id).length})</a><a class="button ghost small" href="#/projects/${encodeURIComponent(selectedProject.id)}?tab=lessons" ${projectTab === 'lessons' ? 'aria-current="page"' : ''}>Mistakes &amp; glossary (${lessons.length})</a></div>
      ${scopeError ? `<p role="alert">${esc(scopeError)} <button class="button ghost small" data-action="project-edit">Review selections</button></p>` : ''}
      ${
        styleRows.length
          ? `<div class="table-scroll"><table class="record-table project-styles-table"><thead><tr><th scope="col">Style</th><th scope="col">Capability / type</th><th scope="col">Source</th><th scope="col">Actions</th></tr></thead><tbody>${pageItems(
              styleRows,
            )
              .map(
                (r) =>
                  `<tr><td><strong>${esc(r.title)}</strong>${skillIssues.some((issue) => issue.recordId === r.id) ? `<p role="status"><button class="button ghost small" data-skill-issues="${esc(r.id)}">${skillIssueLabel(skillIssues.filter((issue) => issue.recordId === r.id).map((issue) => issue.reference))}</button></p>` : ''}<details class="table-details"><summary>View style guidelines</summary><pre>${esc(r.content)}</pre>${styleContract(r)}</details></td><td>${esc(domainName(r.domain))}<p>${esc(kindLabel(r.kind))}</p></td><td><span class="tag">${esc(r.projectId ? 'Project-only' : 'Shared')}</span>${lessonType(r) ? ` <span class="tag">${lessonLabel[lessonType(r)!]}</span>` : ''}<p>${esc(r.source)} · ${esc(r.status)}</p></td><td>${projectStyleActions(r)}</td></tr>`,
              )
              .join('')}</tbody></table></div>${pagination(styleRows.length)}`
          : `<div class="selection-empty"><h2>${{lessons: 'No mistakes or glossary terms yet', personal: 'No project-only styles yet'}[projectTab as string] || 'No styles selected'}</h2><p>${projectTab === 'lessons' ? 'Agents add these when you correct a mistake or explain a project term. Every agent sees them at session start.' : 'Select shared styles in Configure project, or create a personalized style. Editing a shared selection creates a private copy.'}</p><div class="row-actions"><button class="button ghost small" data-action="project-edit">Configure project</button><button class="button ghost small" data-action="private-style">New personalized style</button></div></div>`
      }`;
    let content: string;
    if (projectTab === 'map') {
      content = scopeError ? `<p role="alert">${esc(scopeError)}</p>` : dependencyMap(resolved);
    } else if (projectTab === 'personal' || projectTab === 'lessons' || projectTab === 'styles') {
      content = styles;
    } else if (projectTab === 'gaps') {
      content = `<div class="section-heading"><div><h2>Gaps — required information</h2><p class="hint">What the selected styles and their required styles need to work: skills, required styles, tools and development tooling. Setting them up is optional.</p></div><button class="button ghost small" id="projectGapScan">Scan again</button></div><div id="projectGaps" role="status" aria-live="polite"><p>Checking selected styles…</p></div>`;
    } else if (projectTab === 'activity') {
      content = projectActivityPanel(activity, activityError);
    } else if (projectTab === 'hardening') {
      content = `<div id="hardeningPanel" aria-live="polite"><p class="hint">Loading project hardening…</p></div>`;
    } else {
      content = `<div class="project-scope"><div class="project-id"><span class="chip">Project ID</span><code>${esc(selectedProject.id)}</code></div>${projectAgentGuide(selectedProject.id)}</div>`;
    }
    layout(
      selectedProject.name,
      selectedProject.description && selectedProject.description !== selectedProject.name
        ? selectedProject.description
        : "Manage this project's working styles and agent connections.",
      `<div class="page-actions"><button class="button primary" data-action="project-edit">Configure project</button><details class="page-overflow"><summary class="button ghost">More</summary><div><button class="button ghost small" data-clone-project="${esc(selectedProject.id)}">Clone project</button><button class="button ghost small" data-remove-kind="reset" data-remove-id="${esc(selectedProject.id)}">Reset styles</button><button class="button ghost small" data-remove-kind="project" data-remove-id="${esc(selectedProject.id)}">Delete project</button></div></details></div>`,
      status + tabs + content,
    );
    if (projectTab === 'hardening') {
      await renderHardening(selectedProject.id);
      return;
    }
    if (projectTab === 'gaps') {
      const project = selectedProject;
      const scan = async () => {
        $('projectGaps').innerHTML = '<p>Checking selected styles…</p>';
        try {
          const result = await api<GapScan>(`/api/projects/${project.id}/gaps`);
          if (selectedProject?.id === project.id && $('projectGaps')) {
            $('projectGaps').innerHTML = gapsPanel(result);
          }
        } catch (e) {
          if ($('projectGaps')) {
            $('projectGaps').innerHTML =
              `<p role="alert">Gap check failed: ${esc(e instanceof Error ? e.message : String(e))}</p>`;
          }
        }
      };
      $('projectGapScan').addEventListener('click', () => void scan());
      await scan();
      return;
    }
    if (projectTab === 'setup') {
      const agents = [...new Set((activity?.sessions || []).map((s) => s.agent))];
      $('repositoryResult').textContent = agents.length
        ? 'Observed agent calls: ' +
          agents.join(', ') +
          '. This confirms prior use, not a live connection.'
        : 'No project-linked agent calls observed yet.';
      try {
        const state = await api<{folder: string; linked: boolean; error: string}>(
          `/api/projects/${selectedProject.id}/repository`,
        );
        ($('repositoryFolder') as HTMLInputElement).value = state.folder;
        $('repositoryResult').textContent +=
          (state.linked ? ' Repository link verified.' : ' Repository link not verified.') +
          (state.error ? ' ' + state.error : '');
      } catch {
        $('repositoryResult').textContent += ' Repository status unavailable.';
      }
    }
    return;
  }
  const projects = await api<ProjectConfig[]>('/api/projects');
  const matches = () =>
    projects.filter((p) =>
      [p.name, p.description].join(' ').toLowerCase().includes(search.toLowerCase()),
    );
  const found = matches();
  layout(
    'Projects',
    'Choose a project to manage its styles and agent connections.',
    '<div class="page-actions"><button class="button ghost" data-action="templates-open">Presets</button><button class="button ghost" data-action="service-new">New service</button><button class="button primary" data-action="project-new">＋ New Project</button></div>',
    projects.length
      ? `<div class="toolbar project-list-toolbar"><input id="projectSearch" class="search" type="search" aria-label="Search projects" placeholder="Search projects…" value="${esc(search)}" /><span id="projectCount" class="hint" aria-live="polite">${found.length} of ${projects.length} projects</span></div><div id="projectList">${projectListTable(found)}</div><div id="projectPagination">${pagination(found.length)}</div><p class="hint project-activity-note">Recently active: a call received in the last 15 minutes.</p>`
      : empty(
          'Create your first project',
          'Select reusable styles from your library, then link a repository to load them automatically.',
        ),
  );
  $('projectSearch')?.addEventListener('input', () => {
    search = ($('projectSearch') as HTMLInputElement).value;
    page = 1;
    const found = matches();
    $('projectList').innerHTML = projectListTable(found);
    $('projectPagination').innerHTML = pagination(found.length);
    $('projectCount').textContent = `${found.length} of ${projects.length} projects`;
    updateUrl(true);
  });
}
function projectListTable(projects: ProjectConfig[]) {
  if (!projects.length) {
    return empty('No matching projects', 'Try a different project name.');
  }
  return `<div class="table-scroll"><table class="record-table projects-table"><thead><tr><th scope="col">Project</th><th scope="col">Selections</th><th scope="col">Agent activity</th><th scope="col">Updated</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>${pageItems(
    projects,
  )
    .map(
      (p) =>
        `<tr class="project-link-row" data-project-row="${esc(p.id)}"><td><a class="project-title-link" href="#/projects/${encodeURIComponent(p.id)}">${esc(p.name)}</a>${p.description && p.description !== p.name ? `<p>${esc(p.description)}</p>` : ''}</td><td><span class="tag ${p.assignments.length ? '' : 'needs-selection'}">${p.assignments.length ? p.assignments.length + ' selected' : 'No styles selected'}</span></td><td>${p.activity ? `<strong>${p.activity.active} recently active</strong><p>${p.activity.linked} linked conversations</p>` : '<span class="hint">Not available</span>'}</td><td>${esc(formatTime(p.updatedAt))}</td><td><div class="row-actions project-list-actions">${iconAction('open', `Open ${p.name}`, `data-project="${esc(p.id)}"`)}${iconAction('copy', `Clone ${p.name}`, `data-clone-project="${esc(p.id)}"`)}${iconAction('remove', `Delete ${p.name}`, `data-remove-kind="project" data-remove-id="${esc(p.id)}"`)}</div></td></tr>`,
    )
    .join('')}</tbody></table></div>`;
}

function projectActivityPanel(activity: ProjectActivity | null, error: string) {
  return `<section class="project-scope agent-activity"><div class="section-heading"><h2>Agent conversations · ${error ? 'Activity unavailable' : `${activity?.active ?? 0} recently active / ${activity?.linked ?? 0} linked`}</h2><button type="button" class="button ghost small" data-action="project-refresh">Refresh activity</button></div><p class="hint">Recently active: a call received in the last 15 minutes.</p>${
    error
      ? `<p role="alert">${esc(error)}</p>`
      : `<p class="hint">${activity?.unlinkedCalls ?? 0} calls without a conversation ID (not counted as threads).</p><div class="table-scroll"><table class="record-table"><thead><tr><th>Agent / thread</th><th>Activity</th><th>Estimated context tokens</th><th>Last seen</th></tr></thead><tbody>${
          pageItems(activity?.sessions || [])
            .map(
              (s) =>
                `<tr><td><strong>${esc(s.agent)}</strong><p>${esc(s.threadId)}</p></td><td>${s.active ? 'Recently active' : 'No recent activity'}<p><a href="#/trace?projectId=${encodeURIComponent(selectedProject!.id)}&amp;agent=${encodeURIComponent(s.agent)}&amp;runId=${encodeURIComponent(s.threadId)}">View audit history · ${s.calls} calls</a></p></td><td>${s.estimatedContextTokens ?? 0}<p class="hint">Hook characters ÷ 4; not AI billing</p></td><td>${esc(formatTime(s.lastSeen))}</td></tr>`,
            )
            .join('') ||
          '<tr><td colspan="4">No linked conversations observed yet. Start an agent with this project scope and enabled hooks.</td></tr>'
        }</tbody></table></div>${pagination(activity?.sessions.length || 0)}`
  }</section>`;
}
const templates = () => summary?.projectTemplates || [];
function templateTags(id: string) {
  const names = templates().filter((t) => t.styleIds.includes(id));
  return names.length
    ? names.map((t) => `<span class="tag">${esc(t.name)}</span>`).join(' ')
    : '<span class="hint">—</span>';
}
// One style per kind and capability, except in combinable capabilities (same rule as projects).
// Mirrors BrainDB.selectionSlot: combinable capabilities and project lessons stack.
const styleSlot = (r: RecordItem) =>
  r.kind +
  ':' +
  r.domain +
  (domainRegistry().find((d) => d.id === r.domain)?.combinable ||
  ['pitfall', 'term'].some((t) => r.tags.includes(t))
    ? ':' + r.id
    : '');
function templatesList() {
  $('templatesBody').innerHTML =
    `<div class="section-heading"><p class="hint">A preset is a named set of shared styles. Choose one when you create a project to preselect its styles. Starter is preselected and can't be deleted.</p><button type="button" class="button primary small" data-action="template-new">＋ New preset</button></div><div class="table-scroll"><table class="record-table"><thead><tr><th scope="col">Preset</th><th scope="col">Styles</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>${templates()
      .map(
        (t) =>
          `<tr><td><strong>${esc(t.name)}</strong>${t.builtIn ? ' <span class="tag">Preselected</span>' : ''}</td><td>${t.styleIds.length}</td><td><div class="row-actions">${iconAction('edit', 'Edit preset ' + t.name, `data-template-edit="${esc(t.id)}"`)}${t.builtIn ? '' : iconAction('remove', 'Delete preset ' + t.name, `data-template-delete="${esc(t.id)}"`)}</div></td></tr>`,
      )
      .join('')}</tbody></table></div>`;
}
function templateEdit(t: ProjectTemplate | null) {
  const eligible = items.filter(
    (r) => !r.projectId && r.status === 'active' && (r.kind === 'preference' || r.kind === 'skill'),
  );
  const chosen = new Set(t?.styleIds || []);
  $('templatesBody').innerHTML =
    `<form id="templateForm"><div class="field"><label for="templateName">Preset name</label><input id="templateName" required maxlength="80" value="${esc(t?.name || '')}" placeholder="e.g. Backend service" /></div>${
      t
        ? ''
        : `<div class="field"><label for="templateFrom">Start from</label><select id="templateFrom"><option value="">No styles</option>${templates()
            .map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`)
            .join('')}</select></div>`
    }<div class="field"><label for="templateSearch">Styles</label><input id="templateSearch" type="search" placeholder="Search styles…" /><div class="style-selection-toolbar"><label class="inline-field"><input id="templateSelectedOnly" type="checkbox" /> Selected only</label><span id="templateCount" class="hint" aria-live="polite"></span></div></div><div id="templateStyles" class="assignment-list">${eligible
      .map(
        (r) =>
          `<label class="assignment-choice" data-template-row="${esc((r.title + ' ' + domainName(r.domain)).toLowerCase())}" data-slot="${esc(styleSlot(r))}"><input type="checkbox" name="templateStyle" value="${esc(r.id)}" ${chosen.has(r.id) ? 'checked' : ''} /><span><strong>${esc(r.title)}</strong><small>${esc(domainName(r.domain))} · ${esc(kindLabel(r.kind))}</small></span></label>`,
      )
      .join(
        '',
      )}</div><div id="templateError" class="form-error" role="alert"></div><div class="modal-foot"><button type="button" class="button soft" id="templateBack">Back</button><button type="submit" class="button primary">Save preset</button></div></form>`;
  const boxes = () =>
    Array.from(document.querySelectorAll<HTMLInputElement>('input[name="templateStyle"]'));
  const slotOf = (b: HTMLInputElement) => b.closest<HTMLElement>('[data-slot]')!.dataset.slot;
  // Same one-per-slot rule as projects: other styles in a taken slot are disabled.
  const sync = () => {
    const taken = new Set(
      boxes()
        .filter((b) => b.checked)
        .map(slotOf),
    );
    for (const b of boxes()) {
      b.disabled = !b.checked && taken.has(slotOf(b));
    }
    $('templateCount').textContent = `${boxes().filter((b) => b.checked).length} selected`;
  };
  sync();
  $('templateStyles').addEventListener('change', sync);
  $('templateFrom')?.addEventListener('change', (e) => {
    const from = new Set(
      templates().find((x) => x.id === (e.target as HTMLSelectElement).value)?.styleIds || [],
    );
    boxes().forEach((b) => (b.checked = from.has(b.value)));
    sync();
    filter();
  });
  // Search and "Selected only" combine; unchecking a style under "Selected only" keeps it visible until the filter changes.
  const filter = () => {
    const q = ($('templateSearch') as HTMLInputElement).value.trim().toLowerCase();
    const selectedOnly = ($('templateSelectedOnly') as HTMLInputElement).checked;
    document.querySelectorAll<HTMLElement>('[data-template-row]').forEach((row) => {
      const box = row.querySelector<HTMLInputElement>('input')!;
      row.hidden = (!!q && !row.dataset.templateRow!.includes(q)) || (selectedOnly && !box.checked);
    });
  };
  $('templateSearch').addEventListener('input', filter);
  $('templateSelectedOnly').addEventListener('change', filter);
  $('templateBack').addEventListener('click', templatesList);
  $('templateForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const body = JSON.stringify({
      name: ($('templateName') as HTMLInputElement).value,
      styleIds: boxes()
        .filter((b) => b.checked)
        .map((b) => b.value),
    });
    try {
      await api(t ? `/api/project-templates/${t.id}` : '/api/project-templates', {
        method: t ? 'PUT' : 'POST',
        body,
      });
      summary = await api<Summary>('/api/summary');
      toast('Preset saved');
      templatesList();
    } catch (e) {
      $('templateError').textContent = e instanceof Error ? e.message : String(e);
    }
  });
  $('templateName').focus();
}
function projectForm() {
  onboardingAbort?.abort();
  onboardingAbort = null;
  onboardingStep = 0;
  onboardingGaps = null;
  onboardingGapsKey = '';
  onboardingReplaceLink = null;
  const eligible = items.filter(
    (r) =>
      ((!r.projectId || r.projectId === selectedProject?.id) &&
        r.status === 'active' &&
        r.kind !== 'tool' &&
        (selectedProject || r.kind === 'preference' || r.kind === 'skill') &&
        (!r.compatibility || selectedProject?.assignments.some((a) => a.recordId === r.id))) ||
      selectedProject?.assignments.some((a) => a.recordId === r.id),
  );
  layout(
    selectedProject ? 'Configure project' : 'New project',
    selectedProject
      ? 'Choose the records for this project. Global defaults apply only when no project is specified.'
      : 'Link your source folder, discover relevant styles, and review your selections before creating the project.',
    '',
    `<form id="projectForm" class="project-form"><div class="project-meta"><div class="field"><label for="projectName">Project name</label><input id="projectName" required maxlength="150" value="${esc(selectedProject?.name || '')}" /></div><div class="field"><label for="projectDescription">Description (optional)</label><input id="projectDescription" maxlength="1200" value="${esc(selectedProject?.description || '')}" /></div></div>
    <div class="style-selector"><div class="field style-search-field"><label for="assignmentSearch">Search styles</label><input id="assignmentSearch" type="search" placeholder="Search by name, capability or keyword…" /><p id="assignmentSearchResult" class="hint" aria-live="polite"></p></div><div class="style-selection-toolbar"><label class="inline-field"><input id="selectedOnly" type="checkbox" /> Selected only <span id="selectedCount" class="tag" aria-live="polite"></span></label><span id="availableCount" class="hint"></span></div><div id="availableAssignments" class="assignment-list">${
      eligible
        .map((r) => {
          let a;
          if (selectedProject) {
            a = selectedProject.assignments.find((a) => a.recordId === r.id);
          } else if (summary?.projectDefaultStyleIds?.includes(r.id)) {
            a = {recordId: r.id, override: null};
          }
          return `<article class="assignment-row" data-assignment-row="${esc(r.id)}" data-slot="${esc(styleSlot(r))}"><label class="assignment-choice"><input type="checkbox" name="assignment" value="${esc(r.id)}" ${a ? 'checked' : ''} /><span><strong>${esc(r.title)}</strong><small>${esc(domainName(r.domain))} · ${esc(kindLabel(r.kind))} · ${r.projectId ? 'Project-private' : 'Shared library'}</small></span><span class="assignment-state tag"></span></label><p class="hint">${esc(r.summary)}</p>${r.requiredIds?.length ? `<details class="assignment-dependencies"><summary>${r.requiredIds.length} required dependencies</summary><ul>${r.requiredIds.map((id) => `<li>${esc(items.find((i) => i.id === id)?.title || 'Unavailable record')}</li>`).join('')}</ul></details>` : ''}<details class="shared-instructions"><summary>Style guidelines &amp; requirements</summary><pre>${esc(r.content)}</pre>${styleContract(r)}</details><details class="project-override" ${a?.override ? 'open' : ''} ${a ? '' : 'hidden'}><summary>Customize for this project</summary><label for="override-${esc(r.id)}" class="hint">Optional project-only override: replaces the shared instruction text in this project. Keep applicable shared requirements in your text. Leave blank to inherit the global style; global records and other projects are unchanged.</label><textarea id="override-${esc(r.id)}" rows="3" maxlength="100000" ${a ? '' : 'disabled'}>${esc(a?.override || '')}</textarea></details></article>`;
        })
        .join('') ||
      '<p class="hint">No active library records available. Activate a style in Library to select it here.</p>'
    }</div><p id="noAssignments" class="selection-empty" hidden>No styles selected. Turn off Selected only to browse styles.</p></div>
    <div class="project-save-bar"><span id="projectSelectionSummary" aria-live="polite"></span><div class="page-actions"><button type="button" class="button soft" data-action="project-cancel">Cancel</button><button type="submit" class="button primary">Save project</button></div></div><div class="form-error" id="projectError" role="alert"></div></form>`,
  );
  projectFormDirty = false;
  syncProjectSelection();
  $('assignmentSearch').addEventListener('input', filterProjectStyles);
  $('selectedOnly').addEventListener('change', filterProjectStyles);
  filterProjectStyles();
  if (!selectedProject) {
    setupProjectWizard();
  } else {
    $('projectForm')
      .querySelector('.project-meta')!
      .insertAdjacentHTML('afterend', aiDiscoverySection());
    bindAiDiscovery();
  }
}
let onboardingStep = 0,
  onboardingAbort: AbortController | null = null,
  onboardingGaps: GapScan | null = null,
  onboardingGapsKey = '',
  onboardingReplaceLink: ExistingLink | null = null;
type ExistingLink = {
  projectId: string;
  projectName: string | null;
  file: string;
  inFolder: boolean;
};
function linkChoiceHtml(existing: ExistingLink) {
  const where = existing.inFolder ? 'This folder' : `A parent folder (${esc(existing.file)})`;
  const replace = existing.inFolder
    ? 'create a new project that replaces the link when you finish setup. The other project is kept.'
    : 'create a new project for this folder only. Its own .personal-brain.json takes precedence over the parent link.';
  const replaceButton =
    '<button type="button" class="button ghost small" data-link-choice="replace">Create a new project here</button>';
  if (!existing.projectName) {
    return `<p><strong>${where} is linked to a project that isn't in this Personal Brain</strong> (ID <code>${esc(existing.projectId)}</code>), for example one set up on another computer.</p><p>Choose another folder, or ${replace}</p><div class="row-actions">${replaceButton}</div>`;
  }
  return `<p><strong>${where} is already linked to the project “${esc(existing.projectName)}”.</strong></p><p>Edit that project, or ${replace}</p><div class="row-actions"><button type="button" class="button ghost small" data-link-choice="edit">Edit “${esc(existing.projectName)}”</button>${replaceButton}</div>`;
}
function showLinkChoice(existing: ExistingLink) {
  const panel = $('onboardingLinkChoice');
  panel.innerHTML = linkChoiceHtml(existing);
  panel.hidden = false;
  panel
    .querySelector('[data-link-choice="edit"]')
    ?.addEventListener('click', () => void editLinkedProject(existing.projectId));
  panel.querySelector('[data-link-choice="replace"]')?.addEventListener('click', () => {
    onboardingReplaceLink = existing;
    panel.hidden = true;
    void advanceOnboarding();
  });
  panel.focus();
}
async function editLinkedProject(projectId: string) {
  try {
    selectedProject = await api<ProjectConfig>('/api/projects/' + encodeURIComponent(projectId));
  } catch (e) {
    $('projectError').textContent = e instanceof Error ? e.message : String(e);
    return;
  }
  projectFormDirty = false;
  projectEditing = true;
  projectForm();
  updateUrl();
}
const discoveryStep = 1,
  configurationStep = 2,
  gapsStep = 3,
  reviewStep = 4;
type Gap = {
  type: 'dependency' | 'skill' | 'tool' | 'dev-tool';
  required: boolean;
  recordId: string;
  recordTitle: string;
  name: string;
  status: string;
  message: string;
  setup: string;
};
type GapScan = {
  folder: string | null;
  scannedStyles: Array<{id: string; title: string}>;
  gaps: Gap[];
  issues: Array<{message: string}>;
};
const gapTypeLabels: Record<Gap['type'], string> = {
  dependency: 'Required style',
  skill: 'Skill',
  tool: 'Tool',
  'dev-tool': 'Development tooling',
};
function gapsPanel(scan: GapScan) {
  if (!scan.scannedStyles.length) {
    return '<div class="selection-empty"><h2>No styles to check</h2><p>Select styles first; gaps are detected from what the selected styles need.</p></div>';
  }
  // One row per distinct gap; several styles often need the same skill or tool.
  const groups = new Map<string, {gap: Gap; neededBy: string[]}>();
  for (const gap of scan.gaps) {
    const key = [gap.type, gap.name, gap.status].join('\u0000');
    const group = groups.get(key);
    if (group) {
      group.neededBy.push(gap.recordTitle);
      group.gap = {...group.gap, required: group.gap.required || gap.required};
    } else {
      groups.set(key, {gap, neededBy: [gap.recordTitle]});
    }
  }
  const rows = [...groups.values()];
  const required = rows.filter((row) => row.gap.required).length;
  const optional = rows.length - required;
  const scope = `Checked ${scan.scannedStyles.length} styles${scan.folder ? ' against ' + esc(scan.folder) : '. No repository folder is linked, so repository checks were skipped'}.`;
  if (!rows.length) {
    return `<div class="selection-empty"><h2>No gaps found</h2><p>Every selected style has what it needs. ${scope}</p></div>`;
  }
  const tableRows = rows
    .map(
      ({gap, neededBy}) =>
        `<tr><td><strong>${esc(gap.name)}</strong><p><span class="tag">${esc(gapTypeLabels[gap.type])}</span> <span class="tag">${gap.required ? 'Required' : 'Recommended'}</span> ${esc(gap.status)}</p>${neededBy.length === 1 ? `<p class="hint">${esc(gap.message)}</p>` : ''}</td><td><ul class="plain-list">${neededBy.map((title) => `<li>${esc(title)}</li>`).join('')}</ul></td><td>${esc(gap.setup)}</td></tr>`,
    )
    .join('');
  return `<p><strong>${required}</strong> required · <strong>${optional}</strong> recommended. ${scope}</p><div class="table-scroll"><table class="record-table gaps-table"><thead><tr><th scope="col">Gap</th><th scope="col">Needed by</th><th scope="col">How to set it up</th></tr></thead><tbody>${tableRows}</tbody></table></div>${scan.issues.length ? `<details><summary>${scan.issues.length} scan notes</summary><ul>${scan.issues.map((i) => `<li>${esc(i.message)}</li>`).join('')}</ul></details>` : ''}`;
}
function onboardingGapKey() {
  const chosen = Array.from(
    document.querySelectorAll<HTMLInputElement>('input[name="assignment"]:checked'),
  ).map((input) => input.value);
  return JSON.stringify([chosen, ($('onboardingFolder') as HTMLInputElement).value]);
}
async function scanOnboardingGaps() {
  const form = $('projectForm');
  const key = onboardingGapKey();
  const [recordIds, folder] = JSON.parse(key) as [string[], string];
  $('onboardingGaps').innerHTML = '<p>Checking selected styles…</p>';
  try {
    const scan = await api<GapScan>('/api/gaps/scan', {
      method: 'POST',
      body: JSON.stringify({recordIds, folder}),
    });
    if ($('projectForm') !== form) {
      return;
    }
    onboardingGaps = scan;
    onboardingGapsKey = key;
    $('onboardingGaps').innerHTML = gapsPanel(scan);
  } catch (e) {
    if ($('projectForm') !== form) {
      return;
    }
    onboardingGaps = null;
    onboardingGapsKey = '';
    $('onboardingGaps').innerHTML =
      `<p role="alert">Gap check failed: ${esc(e instanceof Error ? e.message : String(e))}. Scan again, or continue without it.</p>`;
  }
  if (onboardingStep === gapsStep) {
    $('projectForm').querySelector('button[type="submit"]')!.textContent =
      onboardingSubmitLabel(gapsStep);
  }
}
async function openFolderBrowser(
  inputId: string,
  buttonId = 'browseOnboardingFolder',
  errorId = 'projectError',
) {
  const input = $(inputId) as HTMLInputElement,
    button = $(buttonId) as HTMLButtonElement;
  button.disabled = true;
  button.textContent = 'Choose in folder dialog…';
  $(errorId).textContent = '';
  try {
    const result = await api<{path: string | null}>('/api/folders/select', {method: 'POST'});
    if (result.path && input.isConnected) {
      input.value = result.path;
      input.dispatchEvent(new Event('input', {bubbles: true}));
    }
  } catch (error) {
    if (input.isConnected) {
      $(errorId).textContent = error instanceof Error ? error.message : String(error);
    }
  } finally {
    button.disabled = false;
    button.textContent = 'Browse folders';
    if (button.isConnected) {
      button.focus();
    }
  }
}
function filterProjectStyles() {
  const query = ($('assignmentSearch') as HTMLInputElement).value.trim().toLowerCase();
  let visible = 0;
  const selectedOnly = ($('selectedOnly') as HTMLInputElement)?.checked;
  const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-assignment-row]'));
  for (const row of rows) {
    const r = items.find((r) => r.id === row.dataset.assignmentRow)!;
    const selected = row.querySelector<HTMLInputElement>('input[name="assignment"]')!.checked;
    row.hidden =
      !!(selectedOnly && !selected) ||
      ![r.title, r.summary, domainName(r.domain), ...(r.tags || [])]
        .join(' ')
        .toLowerCase()
        .includes(query);
    if (!row.hidden) {
      visible++;
    }
  }
  $('noAssignments').hidden =
    !selectedOnly ||
    rows.some((row) => row.querySelector<HTMLInputElement>('input[name="assignment"]')!.checked);
  $('assignmentSearchResult').textContent = visible
    ? `${visible} ${selectedOnly ? 'selected ' : ''}styles shown`
    : 'No matching styles. Clear the search or turn off Selected only.';
}
function aiDiscoverySection() {
  return `<section><h2 tabindex="-1" class="wizard-heading">Discover &amp; personalize with AI</h2><p>Codex or Claude recommends styles and drafts project-specific guidelines using repository evidence. Review each suggestion before saving; global styles stay unchanged.</p><p class="hint">Selected source text and style guidelines are sent to your chosen CLI provider. Requires an installed, signed-in CLI. Source may contain sensitive information; review the folder before starting.</p><div class="wizard-ai-actions"><label class="inline-field">Agent<select id="onboardingAgent"><option value="codex">Codex</option><option value="claude">Claude</option></select></label><button type="button" class="button ghost" id="onboardingAnalyze">Discover &amp; personalize</button><button type="button" class="button ghost" id="onboardingStop" hidden>Cancel analysis</button></div><div id="onboardingFindings" role="status" aria-live="polite"><p>Analysis is optional. Continue to select styles manually.</p></div></section>`;
}
function bindAiDiscovery() {
  $('onboardingAnalyze').addEventListener('click', () => void analyzeOnboarding());
  $('onboardingStop').addEventListener('click', () => onboardingAbort?.abort());
}
function configurationSection() {
  const capabilities = domainRegistry().filter((domain) =>
    items.some(
      (record) =>
        record.domain === domain.id &&
        record.status === 'active' &&
        !record.projectId &&
        !record.compatibility &&
        ['preference', 'skill'].includes(record.kind),
    ),
  );
  return `<section data-wizard-step="${configurationStep}" class="configuration-step">
    <h2 tabindex="-1" class="wizard-heading">Configure your project</h2>
    <p>Browse capabilities, add preferences and Library skills, then review what your agents will use.</p>
    <div class="configuration-grid">
      <div class="configuration-catalog">
        ${
          templates().length
            ? `<label for="projectTemplate">Start from preset<select id="projectTemplate">${templates()
                .map(
                  (t) =>
                    `<option value="${esc(t.id)}">${esc(t.name)} (${t.styleIds.length} ${t.styleIds.length === 1 ? 'style' : 'styles'})</option>`,
                )
                .join(
                  '',
                )}</select></label><p class="hint template-hint">Replaces the current selection with the template's styles. You can still change them below.</p>`
            : ''
        }
        <div class="configuration-filters">
          <label for="configurationCapability">Capability<select id="configurationCapability"><option value="">All capabilities</option>${capabilities.map((domain) => `<option value="${esc(domain.id)}">${esc(domain.name)}</option>`).join('')}</select></label>
          <label for="configurationKind">Show<select id="configurationKind"><option value="">Preferences &amp; skills</option><option value="preference">Preferences</option><option value="skill">Library skills</option></select></label>
        </div>
        <label for="configurationSearch">Find preferences or skills<input id="configurationSearch" type="search" placeholder="Search by name or keyword…" /></label>
        <p class="hint">A capability groups related styles. Choose the individual preferences and skills your project needs.</p>
        <p id="configurationCount" class="hint" role="status"></p>
        <div id="configurationOptions" class="configuration-options"></div>
      </div>
      <aside class="configuration-summary" aria-label="Project configuration">
        <h3>Selected configuration</h3>
        <div id="configurationSelected"></div>
        <h3>Skill references</h3>
        <p class="hint">Included by selected preferences and required styles. Availability is checked in Check gaps; references do not install skills.</p>
        <div id="configurationSkills"></div>
      </aside>
    </div>
  </section>`;
}

function configurationRecords(selectedIds: string[]) {
  const included = new Map<string, RecordItem>();
  const visit = (id: string) => {
    if (included.has(id)) {
      return;
    }
    const record = items.find((item) => item.id === id);
    if (!record) {
      return;
    }
    included.set(id, record);
    record.requiredIds?.forEach(visit);
  };
  selectedIds.forEach(visit);
  return [...included.values()];
}

function renderConfiguration() {
  if (!$('configurationOptions')) {
    return;
  }
  const inputs = Array.from(
    document.querySelectorAll<HTMLInputElement>('input[name="assignment"]'),
  );
  const selected = inputs.filter((input) => input.checked).map((input) => input.value);
  const included = configurationRecords(selected);
  const capability = ($('configurationCapability') as HTMLSelectElement).value;
  const kind = ($('configurationKind') as HTMLSelectElement).value;
  const query = ($('configurationSearch') as HTMLInputElement).value.trim().toLowerCase();
  const options = items.filter(
    (record) =>
      inputs.some((input) => input.value === record.id) &&
      !record.compatibility &&
      (!capability || record.domain === capability) &&
      (!kind || record.kind === kind) &&
      [record.title, record.summary, ...(record.tags || [])]
        .join(' ')
        .toLowerCase()
        .includes(query),
  );
  $('configurationCount').textContent = `${options.length} available · ${selected.length} selected`;
  $('configurationOptions').innerHTML =
    options
      .map((record) => {
        const input = inputs.find((candidate) => candidate.value === record.id)!;
        const inherited = !input.checked && included.some((item) => item.id === record.id);
        let selectionHint = '';
        if (inherited) {
          selectionHint = ' · Required by your selection';
        } else if (input.disabled) {
          selectionHint = ' · Another style selected for this capability';
        }
        return `<article class="configuration-option">
      <label class="assignment-choice"><input type="checkbox" data-configuration-select="${esc(record.id)}" ${input.checked || inherited ? 'checked' : ''} ${input.disabled || inherited ? 'disabled' : ''}/><span><strong>${esc(record.title)}</strong><small>${esc(domainName(record.domain))} · ${esc(kindLabel(record.kind))}${selectionHint}</small></span></label>
      <p>${esc(record.summary)}</p>
      <details class="table-details"><summary>Guidelines &amp; requirements</summary><pre>${esc(record.content)}</pre>${styleContract(record)}</details>
      ${input.checked ? `<details class="project-override" ${($('override-' + record.id) as HTMLTextAreaElement).value ? 'open' : ''}><summary>Customize for this project</summary><label for="configurationOverride-${esc(record.id)}" class="hint">Optional project-only override: replaces shared instructions for this project. Keep applicable requirements. Leave blank to inherit the global style.</label><textarea id="configurationOverride-${esc(record.id)}" data-configuration-override="${esc(record.id)}" rows="3" maxlength="100000">${esc(($('override-' + record.id) as HTMLTextAreaElement).value)}</textarea></details>` : ''}
    </article>`;
      })
      .join('') ||
    '<p class="selection-empty">No matching Library items. Try another capability or clear the search. Skill references appear alongside your selected preferences.</p>';
  $('configurationSelected').innerHTML = included.length
    ? `<ul class="configuration-selected">${included.map((record) => `<li><div><strong>${esc(record.title)}</strong><small>${esc(domainName(record.domain))} · ${selected.includes(record.id) ? 'Selected' : 'Required dependency'}</small></div>${selected.includes(record.id) ? `<button type="button" class="button ghost small" data-configuration-remove="${esc(record.id)}" aria-label="Remove ${esc(record.title)}">Remove</button>` : ''}</li>`).join('')}</ul>`
    : '<p class="selection-empty">Nothing selected yet. Add preferences or Library skills from the list.</p>';
  const references = new Map<string, Set<string>>();
  for (const record of included) {
    for (const name of [
      ...(record.externalSkills || []),
      ...(record.skillBindings || []).map((binding) => binding.name),
    ]) {
      const owners = references.get(name) || new Set<string>();
      owners.add(record.title);
      references.set(name, owners);
    }
  }
  $('configurationSkills').innerHTML = references.size
    ? `<ul class="configuration-references">${[...references].map(([name, owners]) => `<li><strong>${esc(name)}</strong><small>From ${esc([...owners].join(', '))}</small></li>`).join('')}</ul>`
    : '<p class="hint">No external skill references in this selection.</p>';
}

function setConfigurationSelection(id: string, selected: boolean) {
  const input = Array.from(
    document.querySelectorAll<HTMLInputElement>('input[name="assignment"]'),
  ).find((candidate) => candidate.value === id);
  if (!input || (selected && input.disabled)) {
    return;
  }
  input.checked = selected;
  projectFormDirty = true;
  syncProjectSelection();
  const replacement = Array.from(
    document.querySelectorAll<HTMLInputElement>('[data-configuration-select]'),
  ).find((candidate) => candidate.dataset.configurationSelect === id && !candidate.disabled);
  (replacement || $('configurationSearch')).focus();
}

function bindConfiguration() {
  $('configurationOptions').addEventListener('input', (event) => {
    const textarea = event.target as HTMLTextAreaElement;
    const recordId = textarea.dataset.configurationOverride;
    if (!recordId) {
      return;
    }
    ($('override-' + recordId) as HTMLTextAreaElement).value = textarea.value;
    projectFormDirty = true;
    syncProjectSelection(false);
  });
  $('projectTemplate')?.addEventListener('change', (e) => {
    const chosen = new Set(
      templates().find((t) => t.id === (e.target as HTMLSelectElement).value)?.styleIds || [],
    );
    document
      .querySelectorAll<HTMLInputElement>('#availableAssignments input[name="assignment"]')
      .forEach((input) => (input.checked = chosen.has(input.value)));
    projectFormDirty = true;
    syncProjectSelection();
    filterProjectStyles();
  });
  $('configurationSearch').addEventListener('input', renderConfiguration);
  $('configurationCapability').addEventListener('change', renderConfiguration);
  $('configurationKind').addEventListener('change', renderConfiguration);
  $('configurationOptions').addEventListener('change', (event) => {
    const input = event.target as HTMLInputElement;
    if (input.dataset.configurationSelect) {
      setConfigurationSelection(input.dataset.configurationSelect, input.checked);
    }
  });
  $('configurationSelected').addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
      '[data-configuration-remove]',
    );
    if (button) {
      setConfigurationSelection(button.dataset.configurationRemove!, false);
    }
  });
}

function setupProjectWizard() {
  const form = $('projectForm') as HTMLFormElement;
  form.noValidate = true;
  form.classList.add('project-wizard');
  const steps = ['Project & folder', 'Discover & personalize', 'Configure', 'Check gaps', 'Review'];
  form.insertAdjacentHTML(
    'afterbegin',
    `<ol class="wizard-steps" aria-label="Project setup progress">${steps.map((s, i) => `<li data-wizard-label="${i}"><span>${i + 1}</span>${s}</li>`).join('')}</ol>`,
  );
  const meta = form.querySelector<HTMLElement>('.project-meta')!;
  meta.dataset.wizardStep = '0';
  meta.insertAdjacentHTML(
    'beforeend',
    '<div class="field wizard-folder"><label for="onboardingFolder">Repository folder</label><div class="folder-input"><input id="onboardingFolder" required placeholder="Absolute path on the computer running Personal Brain" aria-describedby="folderHint" /><button type="button" class="button ghost" id="browseOnboardingFolder">Browse folders</button></div><p id="folderHint" class="hint">Choose an existing folder. Finishing setup writes .personal-brain.json here so agents can detect this project.</p><div id="onboardingLinkChoice" class="notice" role="alert" tabindex="-1" hidden></div></div>',
  );
  const selections = form.querySelector<HTMLElement>('.style-selector')!;
  selections.hidden = true;
  meta.insertAdjacentHTML(
    'afterend',
    aiDiscoverySection().replace('<section>', `<section data-wizard-step="${discoveryStep}">`) +
      configurationSection() +
      `<section data-wizard-step="${gapsStep}"><h2 tabindex="-1" class="wizard-heading">Check gaps</h2><p>Find what your selected styles need to work: skills, required styles, tools and development tooling. Setting them up is optional; you can skip and fix gaps later from the project's Gaps tab.</p><div class="row-actions"><button type="button" class="button ghost small" id="onboardingGapScan">Scan again</button></div><div id="onboardingGaps" role="status" aria-live="polite"></div></section>` +
      `<section data-wizard-step="${reviewStep}"><h2 tabindex="-1" class="wizard-heading">Review your project</h2><div id="onboardingReview"></div><p>Only selected styles and required dependencies apply. Shared styles remain unchanged. Accepted AI drafts are saved as project-only overrides.</p></section>`,
  );
  bindConfiguration();
  $('onboardingGapScan').addEventListener('click', () => void scanOnboardingGaps());
  form
    .querySelector('.project-save-bar .page-actions')!
    .insertAdjacentHTML(
      'afterbegin',
      '<button type="button" class="button ghost" id="onboardingBack">Back</button>',
    );
  $('browseOnboardingFolder').addEventListener('click', () =>
    openFolderBrowser('onboardingFolder'),
  );
  $('onboardingBack').addEventListener('click', () => showOnboardingStep(onboardingStep - 1));
  bindAiDiscovery();
  $('onboardingFolder').addEventListener('input', () => {
    onboardingReplaceLink = null;
    $('onboardingLinkChoice').hidden = true;
    $('onboardingFindings').textContent =
      'Folder changed. Run analysis again for current recommendations.';
    document.querySelectorAll('.wizard-recommendation').forEach((el) => el.remove());
  });
  showOnboardingStep(0, false);
}
function onboardingSubmitLabel(step: number) {
  if (step === reviewStep) {
    return 'Create project';
  }
  if (step === gapsStep) {
    return onboardingGaps?.gaps.length ? 'Skip for now' : 'Continue';
  }
  return step === discoveryStep ? 'Continue to configure' : 'Continue';
}
function showOnboardingStep(step: number, focus = true) {
  onboardingStep = step;
  document
    .querySelectorAll<HTMLElement>('[data-wizard-step]')
    .forEach((el) => (el.hidden = Number(el.dataset.wizardStep) !== step));
  document.querySelectorAll<HTMLElement>('[data-wizard-label]').forEach((el) => {
    if (Number(el.dataset.wizardLabel) === step) {
      el.setAttribute('aria-current', 'step');
    } else {
      el.removeAttribute('aria-current');
    }
  });
  $('onboardingBack').hidden = step === 0;
  $('projectForm').querySelector('button[type="submit"]')!.textContent =
    onboardingSubmitLabel(step);
  $('projectForm').querySelector('button[type="submit"]')!.className =
    step === discoveryStep ? 'button ghost' : 'button primary';
  $('projectError').textContent = '';
  $('projectSelectionSummary').hidden = step !== configurationStep;
  if (step === configurationStep) {
    renderConfiguration();
  }
  if (step === gapsStep && onboardingGapsKey !== onboardingGapKey()) {
    void scanOnboardingGaps();
  }
  if (step === reviewStep) {
    const chosen = Array.from(
      document.querySelectorAll<HTMLInputElement>('input[name="assignment"]:checked'),
    );
    $('onboardingReview').innerHTML =
      `<dl class="wizard-review"><dt>Project</dt><dd>${esc(($('projectName') as HTMLInputElement).value)}</dd><dt>Repository</dt><dd>${esc(($('onboardingFolder') as HTMLInputElement).value)}</dd><dt>Selected styles (${chosen.length})</dt><dd>${chosen.length ? `<ul>${chosen.map((input) => `<li>${esc(items.find((r) => r.id === input.value)!.title)}</li>`).join('')}</ul>` : 'No styles selected. Agents will receive no project styles.'}</dd>${onboardingReplaceLink ? `<dt>Repository link</dt><dd>Replaces the link to ${esc(onboardingReplaceLink.projectName ? '“' + onboardingReplaceLink.projectName + '”' : 'project ' + onboardingReplaceLink.projectId)}. That project is kept but no longer used for this folder.</dd>` : ''}${onboardingGaps?.gaps.length ? `<dt>Open gaps (${onboardingGaps.gaps.length})</dt><dd>Skipped for now. Fix them later from the project's Gaps tab.</dd>` : ''}</dl>`;
  }
  if (focus) {
    document
      .querySelector<HTMLElement>(
        `[data-wizard-step="${step}"] .wizard-heading, [data-wizard-step="${step}"] input`,
      )
      ?.focus();
  }
}
async function advanceOnboarding() {
  const form = $('projectForm'),
    button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  button.disabled = true;
  try {
    if (onboardingStep === 0) {
      for (const id of ['projectName', 'projectDescription', 'onboardingFolder']) {
        if (!($(id) as HTMLInputElement).reportValidity()) {
          return;
        }
      }
      if (!($('projectName') as HTMLInputElement).value.trim()) {
        throw new Error('Enter a project name.');
      }
      const result = await api<{folder: string; existing?: ExistingLink | null}>(
        '/api/onboarding/folder',
        {
          method: 'POST',
          body: JSON.stringify({folder: ($('onboardingFolder') as HTMLInputElement).value}),
        },
      );
      if ($('projectForm') !== form) {
        return;
      }
      ($('onboardingFolder') as HTMLInputElement).value = result.folder;
      if (result.existing && !onboardingReplaceLink) {
        showLinkChoice(result.existing);
        return;
      }
    }
    showOnboardingStep(onboardingStep + 1);
  } catch (error) {
    if ($('projectForm') === form) {
      $('projectError').textContent = error instanceof Error ? error.message : String(error);
    }
  } finally {
    button.disabled = false;
  }
}
async function analyzeOnboarding() {
  const form = $('projectForm'),
    controller = new AbortController();
  onboardingAbort = controller;
  const buttons = Array.from(
    form.querySelectorAll<HTMLButtonElement>('.project-save-bar button, #onboardingAnalyze'),
  );
  buttons.forEach((b) => (b.disabled = true));
  $('onboardingStop').hidden = false;
  $('onboardingFindings').textContent =
    'Analyzing repository… Usually a few minutes. Large libraries are analyzed in several agent calls and take longer.';
  try {
    const result = await api<{
      recommendations: Array<{
        id: string;
        reason: string;
        customizationNote?: string;
        projectGuidelines?: string;
      }>;
      files: string[];
      issues: Array<{message: string}>;
      limited: boolean;
    }>('/api/onboarding/analyze', {
      method: 'POST',
      signal: controller.signal,
      body: JSON.stringify({
        projectId: selectedProject?.id,
        folder: ($('onboardingFolder') as HTMLInputElement)?.value,
        agent: ($('onboardingAgent') as HTMLSelectElement).value,
      }),
    });
    if ($('projectForm') !== form) {
      return;
    }
    document.querySelectorAll('.wizard-recommendation').forEach((el) => el.remove());
    let autoSelected = 0;
    for (const recommendation of result.recommendations) {
      const row = Array.from(form.querySelectorAll<HTMLElement>('[data-assignment-row]')).find(
        (r) => r.dataset.assignmentRow === recommendation.id,
      );
      if (!row) {
        continue;
      }
      const checkbox = row.querySelector<HTMLInputElement>('input[name="assignment"]')!;
      if (!selectedProject && !checkbox.checked && !checkbox.disabled) {
        checkbox.checked = true;
        autoSelected++;
        projectFormDirty = true;
        syncProjectSelection();
      }
      const proposal = document.createElement('details');
      proposal.className = 'wizard-recommendation';
      proposal.innerHTML = `<summary>AI suggestion &amp; project draft</summary><p>${esc(recommendation.reason)}</p><p>${esc(recommendation.customizationNote || '')}</p>${recommendation.projectGuidelines ? `<pre>${esc(recommendation.projectGuidelines)}</pre>` : '<p>No repository-specific adaptation is justified. Use the existing style.</p>'}<button type="button" class="button ghost small">Use suggestion</button>`;
      row.querySelector('.assignment-choice')!.after(proposal);
      proposal.querySelector('button')!.addEventListener('click', () => {
        const checkbox = row.querySelector<HTMLInputElement>('input[name="assignment"]')!;
        if (checkbox.disabled) {
          $('projectError').textContent =
            'Remove the other selected style in this capability before using this suggestion.';
          return;
        }
        const field = row.querySelector<HTMLTextAreaElement>('textarea')!;
        if (recommendation.projectGuidelines) {
          if (
            field.value.trim() &&
            !confirm('Replace this project customization with the AI draft?')
          ) {
            return;
          }
          field.value =
            items.find((r) => r.id === recommendation.id)!.content +
            '\n\nProject-specific guidelines\n' +
            recommendation.projectGuidelines;
        }
        checkbox.checked = true;
        projectFormDirty = true;
        syncProjectSelection();
        proposal.querySelector('button')!.textContent = 'Suggestion applied to draft';
      });
    }
    $('onboardingFindings').innerHTML =
      `<p><strong>${result.recommendations.length} styles suggested.</strong> ${selectedProject ? 'Review each AI suggestion on its style card and choose Use suggestion to add it to your project draft.' : `${autoSelected} suitable styles automatically added. Review or change your selections in Configure. Existing selections and customizations are kept; conflicting styles are not added. AI guideline drafts are not applied automatically.`} Nothing is saved yet.</p><ul>${result.recommendations.map((r) => `<li><strong>${esc(items.find((i) => i.id === r.id)?.title || r.id)}</strong> — ${esc(r.reason)}</li>`).join('')}</ul><details><summary>Evidence and limitations</summary><p>Read: ${result.files.map(esc).join(', ')}. This is a bounded scan, not a complete code review.</p>${result.limited ? '<p>The file index was truncated.</p>' : ''}${result.issues.map((i) => `<p>${esc(i.message)}</p>`).join('')}</details>`;
  } catch (error) {
    if ($('projectForm') === form) {
      $('onboardingFindings').textContent = controller.signal.aborted
        ? 'Analysis cancelled. Retry or continue to select styles manually.'
        : (error instanceof Error ? error.message : String(error)) +
          ' You can retry or continue manually.';
    }
  } finally {
    if ($('projectForm') === form) {
      buttons.forEach((b) => (b.disabled = false));
      $('onboardingStop').hidden = true;
    }
    if (onboardingAbort === controller) {
      onboardingAbort = null;
    }
  }
}
let projectFormDirty = false;
function confirmLeaveProject() {
  if (!projectFormDirty || !document.getElementById('projectForm')) {
    return true;
  }
  if (!confirm('Discard unsaved project changes?')) {
    return false;
  }
  onboardingAbort?.abort();
  projectFormDirty = false;
  return true;
}
function syncProjectSelection(refreshConfiguration = true) {
  const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-assignment-row]'));
  const selectedSlots = new Set(
    rows
      .filter((row) => row.querySelector<HTMLInputElement>('input[name="assignment"]')!.checked)
      .map((row) => row.dataset.slot),
  );
  const required = new Set<string>();
  const collectRequired = (id: string) => {
    for (const child of items.find((r) => r.id === id)?.requiredIds || []) {
      if (required.has(child)) {
        continue;
      }
      required.add(child);
      collectRequired(child);
    }
  };
  rows
    .filter((row) => row.querySelector<HTMLInputElement>('input[name="assignment"]')!.checked)
    .forEach((row) => collectRequired(row.dataset.assignmentRow!));
  let selected = 0,
    overrides = 0;
  for (const row of rows) {
    const input = row.querySelector<HTMLInputElement>('input[name="assignment"]')!;
    const chosen = input.checked;
    const field = row.querySelector<HTMLTextAreaElement>('textarea')!;
    const custom = chosen && !!field.value.trim();
    if (chosen) {
      selected++;
    }
    if (custom) {
      overrides++;
    }
    input.disabled = !chosen && selectedSlots.has(row.dataset.slot);
    field.disabled = !chosen;
    row.querySelector<HTMLElement>('.project-override')!.hidden = !chosen;
    let state: string;
    if (chosen && custom) {
      state = 'Project override';
    } else if (chosen) {
      const ownerProjectId = items.find((r) => r.id === row.dataset.assignmentRow)?.projectId;
      state = ownerProjectId ? 'Selected · project-private' : 'Selected · shared';
    } else if (required.has(input.value)) {
      state = 'Required dependency';
    } else {
      state = input.disabled ? 'Another record selected' : 'Not selected';
    }
    row.querySelector<HTMLElement>('.assignment-state')!.textContent = state;
    row.classList.toggle('is-selected', chosen);
  }
  $('selectedCount').textContent = String(selected) + ' selected';
  $('availableCount').textContent = String(rows.length - selected) + ' available';
  $('noAssignments').hidden = selected > 0;
  $('projectSelectionSummary').textContent =
    `${selected} selected · ${overrides} overrides · Changes apply after saving`;
  if ($('assignmentSearch')) {
    filterProjectStyles();
  }
  if (refreshConfiguration) {
    renderConfiguration();
  }
}
async function saveProject(ev: Event) {
  ev.preventDefault();
  if (!selectedProject && onboardingStep < reviewStep) {
    await advanceOnboarding();
    return;
  }
  const assignments = Array.from(
    document.querySelectorAll<HTMLInputElement>('input[name="assignment"]:checked'),
  ).map((input) => ({
    recordId: input.value,
    override: ($('override-' + input.value) as HTMLTextAreaElement).value.trim() || null,
  }));
  const project = {
    name: ($('projectName') as HTMLInputElement).value,
    description: ($('projectDescription') as HTMLInputElement).value,
    assignments,
  };
  try {
    const submit = $('projectForm').querySelector<HTMLButtonElement>('button[type="submit"]')!;
    submit.disabled = true;
    try {
      selectedProject = await api<ProjectConfig>(
        selectedProject ? `/api/projects/${selectedProject.id}` : '/api/onboarding/create',
        {
          method: selectedProject ? 'PUT' : 'POST',
          body: JSON.stringify(
            selectedProject
              ? {project, expectedVersion: selectedProject.version}
              : {
                  project,
                  folder: ($('onboardingFolder') as HTMLInputElement).value,
                  replaceLink: onboardingReplaceLink !== null,
                },
          ),
        },
      );
    } finally {
      submit.disabled = false;
    }
    projectFormDirty = false;
    projectEditing = false;
    page = 1;
    await projectScreen();
  } catch (e) {
    $('projectError').textContent = e instanceof Error ? e.message : String(e);
  }
}
/** One row per Claude Code account (CLAUDE_CONFIG_DIR); each is connected separately. */
function claudeAccountsSection(
  accounts: Array<{
    dir: string;
    label: string;
    source: 'default' | 'shell' | 'found' | 'added';
    exists: boolean;
    hooks: boolean;
    mcp: boolean;
    command: string;
  }>,
) {
  const from = {
    default: 'Default folder',
    shell: 'From a shell alias',
    found: 'Found on this computer',
    added: 'Added by you',
  };
  const state = (ok: boolean, name: string) =>
    `<span class="tag ${ok ? 'ok' : 'bad'}">${name} ${ok ? 'connected' : 'missing'}</span>`;
  const connected = accounts.filter((a) => a.hooks && a.mcp).length;
  const rows = accounts
    .map((a) => {
      const name = a.label || a.dir.split(/[\\/]/).pop() || a.dir;
      const ready = a.hooks && a.mcp;
      const status = a.exists
        ? state(a.hooks, 'Hooks') + state(a.mcp, 'MCP')
        : '<span class="tag">Not used yet</span>';
      const fix = ready
        ? ''
        : `<div class="copy-command"><pre class="setup-command">${esc(a.command)}</pre><button type="button" class="button ghost small" data-copy-command="${esc(a.command)}" aria-label="Copy connect command for ${esc(name)}">Copy</button></div>${a.exists ? '' : '<p class="hint">Start Claude Code with this account once, or run the command now; it creates the folder.</p>'}`;
      const remove =
        a.source === 'added'
          ? iconAction(
              'remove',
              'Remove ' + name + ' from this list',
              `data-claude-dir-remove="${esc(a.dir)}"`,
            )
          : '';
      return `<li class="claude-account"><div class="spread-row"><div><strong>${esc(name)}</strong> <span class="hint">${from[a.source]}</span><p><code>${esc(a.dir)}</code></p></div><div class="row-actions">${status}${remove}</div></div>${fix}</li>`;
    })
    .join('');
  return `<section class="card panel claude-accounts space-top-12" aria-labelledby="claudeAccountsTitle">
    <div class="spread-row"><h2 id="claudeAccountsTitle">Claude Code accounts</h2><div class="row-actions"><span class="chip ${connected === accounts.length ? 'ok' : 'bad'}">${connected} of ${accounts.length} connected</span>${iconAction('refresh', 'Check again', 'id="claudeAccountsRefresh"')}</div></div>
    <p>Each Claude Code account (a <code>CLAUDE_CONFIG_DIR</code> folder) has its own hooks and MCP servers, so connect each one. Accounts come from your shell aliases, <code>~/.claude-*</code> folders and folders you add.</p>
    <ul class="plain-list claude-account-list">${rows}</ul>
    <form id="claudeAccountAdd" class="claude-account-add" novalidate><label for="claudeAccountDir">Add a Claude config folder</label><div class="claude-account-add-row"><input id="claudeAccountDir" required maxlength="500" placeholder="~/.claude-work" spellcheck="false" autocomplete="off" /><button type="submit" class="button primary small">Add folder</button></div><p id="claudeAccountError" class="bad" role="alert"></p></form>
  </section>`;
}
async function activation() {
  type AgentStatus = {agent: string; file: string; installed: boolean; changed: boolean};
  type ClaudeAccount = {
    dir: string;
    label: string;
    source: 'default' | 'shell' | 'found' | 'added';
    exists: boolean;
    hooks: boolean;
    mcp: boolean;
    command: string;
  };
  const statuses = await api<{
    claude: AgentStatus;
    codex: AgentStatus;
    opencode: AgentStatus;
    claudeDirs?: ClaudeAccount[];
  }>('/api/activation');
  const accounts = statuses.claudeDirs || [];
  const info = await aboutReady;
  const cli = 'personal-brain';
  const copyLine = (command: string, label: string) =>
    `<div class="copy-command"><pre class="setup-command">${esc(command)}</pre><button type="button" class="button ghost small" data-copy-command="${esc(command)}" aria-label="Copy ${esc(label)}">Copy</button></div>`;
  // The command is always personal-brain; these are the fallbacks when it is not installed or not on PATH.
  const otherWays = (sub: string) =>
    info
      ? `<details><summary>Other ways to run it</summary><ul class="plain-list run-options"><li><b>Without installing</b>, through npx${copyLine(info.npx + ' ' + sub, 'npx command')}</li>${info.mode === 'source' ? `<li><b>From this source checkout</b>${copyLine(info.raw + ' ' + sub, 'full command')}</li>` : ''}</ul></details>`
      : '';
  const chatProjects = await api<ProjectConfig[]>('/api/projects');
  const okIcon =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';
  const warnIcon =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 7v6 M12 17h.01"/></svg>';
  const agents = [
    {
      key: 'claude',
      name: 'Claude Code',
      status: statuses.claude,
      does: 'Startup and prompt hooks add your style index to each session.',
      command: cli + ' connect claude',
      sub: 'connect claude',
      after: `Installs the hooks and registers the MCP server with the claude CLI. Then restart Claude Code.`,
    },
    {
      key: 'codex',
      name: 'Codex CLI',
      status: statuses.codex,
      does: 'Startup and prompt hooks add your style index to each session.',
      command: cli + ' connect codex',
      sub: 'connect codex',
      after: `Installs the hooks and registers the MCP server with the codex CLI. Then restart Codex, open <code>/hooks</code> and trust the Personal Brain hooks.`,
    },
    {
      key: 'opencode',
      name: 'OpenCode',
      status: statuses.opencode,
      does: 'One plugin registers the MCP server and adds your style index to each session. Your <code>opencode.json</code> is not edited.',
      command: cli + ' connect opencode',
      sub: 'connect opencode',
      after: `Installs the plugin. Then restart OpenCode.`,
    },
  ];
  layout(
    'Agent setup',
    'Connect your coding agents and ChatGPT to your styles.',
    '',
    `<section class="agent-grid">${agents.map((a) => `<article class="card panel agent-card" data-agent="${a.key}"><div class="spread-row"><h2>${esc(a.name)}</h2><span class="chip ${a.status.installed ? 'ok' : 'bad'}">${a.status.installed ? okIcon + ' Connected' : warnIcon + ' Not connected'}</span></div><p>${a.does}</p><div class="copy-command"><pre class="setup-command">${esc(a.command)}</pre><button type="button" class="button ghost small" data-copy-command="${esc(a.command)}" aria-label="Copy ${esc(a.name)} install command">Copy</button></div><p class="hint">${a.after} To undo, run <code>${esc(a.command.replace(' connect ', ' disconnect '))}</code>.</p>${otherWays(a.sub)}<p class="hint">Installed file: <code>${esc(a.status.file)}</code></p></article>`).join('')}</section>
    ${claudeAccountsSection(accounts)}
    <p class="hint space-top-12">Connected means the Personal Brain hook or plugin file is installed. It does not prove the agent has loaded or trusted it; Trace Explorer shows real activity. Connect every agent at once with <code>${esc(cli)} connect all</code>.</p>${info?.mode === 'npx' ? `<div class="notice" role="note"><strong>You are running Personal Brain through npx.</strong> Hooks and plugins point to the npx cache, which npm can clear. For connections that keep working, install it once with <code>npm install -g personal-brain-style</code>, then use <code>personal-brain</code> in place of <code>npx --yes personal-brain-style</code> and reinstall the hooks.</div>` : ''}
    <section class="card panel chat-setup" aria-labelledby="chatTitle">
      <div class="spread-row"><h2 id="chatTitle">ChatGPT</h2><span id="chatStatus" class="chip bad">Not connected</span></div>
      <p>Let ChatGPT look up one project's styles while you chat. It can read styles but cannot change them or run local skills.</p>
      <label class="inline-field">Project<select id="chatProject"><option value="">Choose a project</option>${chatProjects.map((p) => `<option value="${esc(p.id)}" ${chatProjects.length === 1 ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      <div id="chatSetup" class="space-top-12"><p class="hint">Choose a project to see the setup steps.</p></div>
    </section>
`,
  );
  main.querySelectorAll<HTMLButtonElement>('[data-copy-command]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(b.dataset.copyCommand!);
        toast('Command copied');
      } catch {
        toast('Select the command text to copy it.');
      }
    }),
  );
  $('claudeAccountsRefresh').addEventListener('click', () => void activation());
  ($('claudeAccountAdd') as HTMLFormElement).addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('claudeAccountDir') as HTMLInputElement;
    const error = $('claudeAccountError');
    try {
      await api('/api/activation/claude-dirs', {
        method: 'POST',
        body: JSON.stringify({dir: input.value}),
      });
      toast('Claude account added');
      await activation();
    } catch (err) {
      error.textContent = err instanceof Error ? err.message : String(err);
      input.focus();
    }
  });
  main.querySelectorAll<HTMLButtonElement>('[data-claude-dir-remove]').forEach((b) =>
    b.addEventListener('click', async () => {
      await api('/api/activation/claude-dirs', {
        method: 'DELETE',
        body: JSON.stringify({dir: b.dataset.claudeDirRemove}),
      });
      toast('Removed from this list. The folder and its settings were not changed.');
      await activation();
    }),
  );
  let chatPoll: ReturnType<typeof setTimeout> | undefined;
  // Ticks are a per-viewer convenience; storage may be unavailable, so every read and write is guarded.
  const ticked = (project: string) => {
    try {
      return new Set<string>(JSON.parse(localStorage.getItem('pb-chat-steps:' + project) || '[]'));
    } catch {
      return new Set<string>();
    }
  };
  const saveTicks = (project: string, set: Set<string>) => {
    try {
      localStorage.setItem('pb-chat-steps:' + project, JSON.stringify([...set]));
    } catch {
      /* progress just isn't remembered */
    }
  };
  const showChat = async () => {
    clearTimeout(chatPoll);
    const id = ($('chatProject') as HTMLSelectElement).value;
    if (!id) {
      $('chatSetup').innerHTML = '<p class="hint">Choose a project to see the setup steps.</p>';
      return;
    }
    try {
      const [setup, seen] = await Promise.all([
        api<{
          connectCommand: string;
          connectRaw: string;
          connectNpx: string;
          commandOnPath: boolean;
          tunnelClient: boolean;
        }>('/api/chatgpt/setup?projectId=' + encodeURIComponent(id)),
        api<TraceEntry[]>(
          `/api/trace?limit=50&agent=chatgpt&channel=mcp&projectId=${encodeURIComponent(id)}`,
        ),
      ]);
      if (active !== 'activation' || ($('chatProject') as HTMLSelectElement).value !== id) {
        return;
      }
      // Handshakes also come from tunnel-client doctor; only a real tool call proves ChatGPT is using it.
      const ticks = ticked(id),
        last = seen.find(
          (e) => e.eventType !== 'mcp.initialize' && e.eventType !== 'mcp.tools.list',
        );
      const done = (n: string) => {
        if (n === '1') {
          return setup.tunnelClient && ticks.has('1');
        }
        if (n === '2') {
          return ticks.has('2');
        }
        if (n === '3') {
          return ticks.has('3') || !!last;
        }
        return !!last;
      };
      const status = $('chatStatus');
      status.className = 'chip ' + (last ? 'ok' : 'bad');
      status.textContent = last
        ? 'Connected · last request ' + formatTime(last.occurredAt)
        : 'Not connected';
      const check = (n: string, label: string) =>
        `<label class="check-inline"><input type="checkbox" data-chat-step="${n}" ${ticks.has(n) ? 'checked' : ''} /> ${label}</label>`;
      const step = (n: string, title: string, body: string) =>
        `<li class="${done(n) ? 'done' : ''}"><span class="step-mark" aria-hidden="true">${done(n) ? '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 12l5 5 9-10"/></svg>' : n}</span><div><h3>${title}${done(n) ? ' <span class="sr-only">(done)</span>' : ''}</h3>${body}</div></li>`;
      $('chatSetup').innerHTML = `<ol class="setup-steps">
        ${step('1', 'Check you have what you need', `<ul class="plain-list"><li>${setup.tunnelClient ? '<span class="tag ok">Found</span> tunnel-client is installed on this computer.' : '<span class="tag bad">Missing</span> Install tunnel-client from <a href="https://platform.openai.com/settings/organization/tunnels" target="_blank" rel="noreferrer">OpenAI Platform → Tunnels ↗</a>, then reopen this page.'}</li><li>A ChatGPT workspace where an admin allows custom MCP servers.</li><li>OpenAI Platform roles: Tunnels <b>Read + Manage</b> to create a tunnel, Tunnels <b>Read + Use</b> to run it. New roles can take up to 30 minutes.</li></ul>${check('1', 'My workspace and roles are ready')}`)}
        ${step('2', 'Create a tunnel and a key on OpenAI Platform', `<ol><li>Open <a href="https://platform.openai.com/settings/organization/tunnels" target="_blank" rel="noreferrer">Tunnels ↗</a>, create a tunnel, link it to your ChatGPT workspace, and copy its ID (starts with <code>tunnel_</code>).</li><li>Open <a href="https://platform.openai.com/settings/organization/api-keys" target="_blank" rel="noreferrer">API keys ↗</a> and create a key with Tunnels Read + Use. Keep it for the next step; Personal Brain never stores it.</li></ol>${check('2', 'I have the tunnel ID and the key')}`)}
        ${step('3', 'Start the tunnel on this computer', `<p>Copy this command and paste it into Terminal. It asks for the tunnel ID and the key (typed hidden), checks the setup, then starts the tunnel. Keep Terminal open while you use ChatGPT; Ctrl+C stops it.</p><div class="copy-command"><pre class="setup-command">${esc(setup.connectCommand)}</pre><button type="button" class="button primary small" id="copyChatConnect">Copy command</button></div><details${setup.commandOnPath ? '' : ' open'}><summary>Other ways to run it</summary><ul class="plain-list run-options">${setup.commandOnPath ? '' : `<li><b>Install the command once</b> (recommended)<div class="copy-command"><pre class="setup-command">npm install -g personal-brain-style</pre><button type="button" class="button ghost small" data-copy-command="npm install -g personal-brain-style" aria-label="Copy install command">Copy</button></div></li>`}<li><b>Without installing</b>, through npx<div class="copy-command"><pre class="setup-command">${esc(setup.connectNpx)}</pre><button type="button" class="button ghost small" data-copy-command="${esc(setup.connectNpx)}" aria-label="Copy npx command">Copy</button></div></li>${info?.mode === 'source' ? `<li><b>From this source checkout</b><div class="copy-command"><pre class="setup-command">${esc(setup.connectRaw)}</pre><button type="button" class="button ghost small" data-copy-command="${esc(setup.connectRaw)}" aria-label="Copy full command">Copy</button></div></li>` : ''}</ul></details>${check('3', 'Terminal says the tunnel is healthy')}`)}
        ${step('4', 'Add it in ChatGPT', `<ol><li>Open <a href="https://chatgpt.com/plugins" target="_blank" rel="noreferrer">ChatGPT Plugins ↗</a>, select <b>+</b> → <b>Add custom MCP server</b>.</li><li>Under <b>Connection</b> choose <b>Tunnel</b>, pick your tunnel, then <b>I understand and want to continue</b> → <b>Create as a plugin</b>.</li><li>In a chat, turn the plugin on and ask: <i>“Use Personal Brain to find my styles for writing a BRD.”</i></li></ol><p class="hint" role="status">${last ? `ChatGPT reached Personal Brain at ${esc(formatTime(last.occurredAt))}. You're set up.` : "Waiting for ChatGPT's first request… this updates by itself."}</p>`)}
      </ol>
      <details><summary>What ChatGPT can see</summary><p>Only this project's selected styles and the styles they require, including their text and examples. No repository files, local skills or edits. Each request appears in Trace Explorer under ChatGPT.</p></details>`;
      $('chatSetup')
        .querySelectorAll<HTMLButtonElement>('[data-copy-command]')
        .forEach((b) =>
          b.addEventListener('click', async () => {
            try {
              await navigator.clipboard.writeText(b.dataset.copyCommand!);
              toast('Command copied');
            } catch {
              toast('Select the command text to copy it.');
            }
          }),
        );
      $('copyChatConnect').addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(setup.connectCommand);
          toast('Command copied — paste it into Terminal');
        } catch {
          toast('Select the command text to copy it.');
        }
      });
      $('chatSetup')
        .querySelectorAll<HTMLInputElement>('[data-chat-step]')
        .forEach((box) =>
          box.addEventListener('change', () => {
            const set = ticked(id);
            if (box.checked) {
              set.add(box.dataset.chatStep!);
            } else {
              set.delete(box.dataset.chatStep!);
            }
            saveTicks(id, set);
            void showChat().then(() =>
              (
                $('chatSetup').querySelector(
                  `[data-chat-step="${box.dataset.chatStep}"]`,
                ) as HTMLInputElement | null
              )?.focus(),
            );
          }),
        );
      if (!last) {
        chatPoll = setTimeout(() => {
          if (active === 'activation' && !document.hidden) {
            void showChat();
          } else if (active === 'activation') {
            chatPoll = setTimeout(showChat, 5000);
          }
        }, 5000);
      }
    } catch (e) {
      $('chatSetup').textContent = e instanceof Error ? e.message : String(e);
    }
  };
  $('chatProject').addEventListener('change', showChat);
  if (($('chatProject') as HTMLSelectElement).value) {
    void showChat();
  }
}
let diagnosticProject = '',
  diagnosticProjects: ProjectConfig[] = [];
function diagnosticScope() {
  return `<div class="toolbar"><label class="inline-field">Project scope<select id="diagnosticProject"><option value="">Global defaults (no project)</option>${diagnosticProjects.map((p) => `<option value="${esc(p.id)}" ${diagnosticProject === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label><p class="hint">Diagnostics simulate retrieval and checks; they do not contact an agent.</p></div>`;
}
function discover() {
  if (active === 'baseline') {
    layout(
      'Startup index',
      'Preview the compact index for the selected scope.',
      '',
      `${diagnosticScope()}<div class="card panel space-top-18"><h2>Baseline context ${infoButton('baseline')}</h2><p>Record titles, IDs and versions only. Full instructions load through brain_get when needed.</p><button data-action="bootstrap" class="button soft baseline-action">Show startup index</button><div class="code-output" id="bootstrapResults">Choose Show startup index to preview.</div></div>`,
    );
    return;
  }
  if (active === 'review_simulator') {
    layout(
      'Text validation',
      'Run deterministic text checks; manual review criteria remain pending.',
      '',
      `${diagnosticScope()}<div class="card panel space-top-18"><h2>Text review simulator ${infoButton('review_simulator')}</h2><div class="field"><label for="reviewDomain">Capability type</label><select id="reviewDomain" class="select">${domainOptions('writing')}</select></div><div class="field"><label for="reviewText">Artifact text</label><textarea id="reviewText" rows="4" placeholder="Paste document text here"></textarea></div><button class="button primary small" data-action="review">Run checks</button><div id="reviewResults" class="code-output review-output">Waiting for input.</div></div>`,
    );
    return;
  }
  layout(
    'Style discovery',
    'Find styles, skills and tools for one task.',
    '',
    `${diagnosticScope()}<div class="split-box discovery-grid"><section class="card panel"><h2>Find the right skill ${infoButton('discover')}</h2><p>Describe the task in natural language.</p><div class="field space-top-20"><label for="discoveryTask">Task</label><textarea id="discoveryTask" rows="4">Draw an editable IoT platform architecture diagram with clear service boundaries</textarea></div><button class="button primary" data-action="discover">Discover capabilities</button></section><section class="card panel"><h2>Discovery results</h2><div class="code-output" id="discoveryResults">Run a discovery search to inspect matching skills, styles, and tools.</div></section></div>`,
  );
}

type InboxItem = {
  id: string;
  recordId: string | null;
  rating: string;
  note: string;
  createdAt: string;
  projectId: string | null;
  source: 'user' | 'agent' | 'projects';
  proposedContent: string | null;
  baseVersion: number | null;
  diagnosis: 'revision' | 'execution' | 'missing';
  status: 'pending' | 'accepted' | 'dismissed' | 'superseded';
  decidedAt: string | null;
  appliedVersion: number | null;
  action: 'revise' | 'remember' | 'forget';
  proposal: {
    title: string;
    domain: string;
    type?: 'pitfall' | 'term';
    code?: {kind: 'template' | 'pattern'; key: string};
  } | null;
  evidenceIds: string[];
  target: {title: string; content: string; version: number; status: string; shared: boolean} | null;
  stale: boolean;
  lostObligations: string[];
  fixtureFailures: string[];
  evidence: {
    independent: number;
    counter: number;
    competing: number;
    reviews: {passed: number; failed: number};
  };
  analysis?: {
    agent: string;
    conflicts: string[];
    resolution?: string;
    sources: Array<{
      id?: string;
      title: string;
      version?: number;
      project: string;
      projectId?: string | null;
    }>;
    fields: Record<string, string | string[] | undefined>;
    projectOnly?: Array<{projectId: string; name: string}>;
  } | null;
};
type LearningHealth = {
  mode: 'off' | 'suggest' | 'explicit';
  staleExports?: Array<{projectId: string; project: string; path: string}>;
  styleChecks: Array<{
    id: string;
    title: string;
    version: number;
    passed: number;
    failed: number;
    agents: Record<string, {passed: number; failed: number}>;
    open?: number;
    fixed?: number;
    requirements?: Array<{
      id: string;
      label: string;
      passed: number;
      failed: number;
      open: boolean;
      decision: boolean;
      lastFailure?: {note: string; at: string; agent: string; runId: string; project: string};
      openItems?: Array<{
        note: string;
        at: string;
        agent: string;
        runId: string;
        project: string;
        workItem: string;
        failures: number;
      }>;
    }>;
  }>;
  retentionDays: number;
  pausedProjects: string[];
  explicitProjects: string[];
  suppressions: number;
  autoConsolidate: boolean;
  integrations: Array<{agent: string; events: number; lastAt: string; failures: number}>;
  recentAutomatic: Array<{at: string; detail: string}>;
  pending: number;
  reviewed: number;
  accepted: number;
  dismissed: number;
  applied: number;
  reverted: number;
  averageReviewHours: number | null;
  oldestPendingDays: number | null;
  autoProjects: boolean;
  autoProjectsAsked: boolean;
  agent: '' | 'codex' | 'claude';
  projects: {
    state: 'running' | 'watching' | 'nothing-to-compare' | 'no-agent' | 'off';
    agent: string | null;
    customizedProjects: number;
    customizedStyles: number;
    running: RunSummary | null;
    last: RunSummary | null;
    error: string | null;
    intervalMinutes: number;
    lastCheck: {at: string; result: string} | null;
  };
};
const inboxFilter = {status: 'pending'};
/** '' = every scope, 'global' = shared styles, otherwise a project id. Filtered in the page. */
let inboxScope = '';
const sourceLabel = {user: 'From you', agent: 'From agent', projects: 'From your projects'};
/** Project and global items look different by icon, text and colour, never colour alone. */
function scopeChip(projectId: string | null, projectName: (id: string) => string) {
  const folder = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h7l2 2h9v11H3z"/></svg>';
  const globe =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/></svg>';
  return projectId
    ? `<span class="chip scope-chip scope-project" title="Learned in this project; saves to it only">${folder}Project · ${esc(projectName(projectId))}</span>`
    : `<span class="chip scope-chip scope-global" title="Applies to every project">${globe}Global · all projects</span>`;
}
const rewrittenFieldLabels: Array<[string, string]> = [
  ['summary', 'Summary'],
  ['useWhen', 'Use when'],
  ['tags', 'Discovery keywords'],
  ['principles', 'Principles'],
  ['examples', 'Examples'],
  ['reviewCriteria', 'Review criteria'],
];
function projectEvidence(f: NonNullable<InboxItem['analysis']>) {
  const fields = rewrittenFieldLabels
    .map(([k, label]) => {
      const v = f.fields[k];
      const text = Array.isArray(v) ? v.join('\n') : v || '';
      return text ? `<h4>${label}</h4><pre>${esc(text)}</pre>` : '';
    })
    .join('');
  return `<details><summary>Learned from ${f.sources.length} source style(s)</summary><ul>${f.sources.map((s) => `<li>${esc(s.title)}${s.version ? ` · v${s.version}` : ''} · ${esc(s.project)}</li>`).join('')}</ul></details>${fields ? `<details><summary>Also updates summary, keywords, principles and criteria</summary>${fields}<p class="hint">Mandatory requirements, checks, required links and skills stay as they are.</p></details>` : ''}`;
}
const handoffTargets = [
  ['agents', 'AGENTS.md — Codex and most other agents'],
  ['claude', 'CLAUDE.md — Claude Code'],
  ['gemini', 'GEMINI.md — Gemini CLI'],
  ['copilot', '.github/copilot-instructions.md — GitHub Copilot'],
  ['cursor', '.cursor/rules/personal-brain.mdc — Cursor'],
  ['preferences', '.personal-brain/preferences.md — reference copy'],
] as const;
const handoffState = (p: {unchanged: boolean; existingHash: string | null; managed?: boolean}) => {
  if (p.unchanged) {
    return 'file is already up to date';
  }
  if (!p.existingHash) {
    return 'new file';
  }
  return p.managed
    ? 'updates the Personal Brain block; the rest of the file is kept'
    : 'replaces the existing file';
};
const handoffAutoButton = (on: boolean) =>
  on
    ? '<button class="button ghost small" data-action="handoff-auto" data-enabled="0">Stop updating automatically</button>'
    : '<button class="button ghost small" data-action="handoff-auto" data-enabled="1">Keep updated automatically</button>';
let handoffPending: {
  projectId: string;
  target: string;
  path: string;
  contentHash: string;
  existingHash: string | null;
} | null = null;
const diagnosisLabel = {
  revision: 'Proposed change',
  execution: 'Rule exists — check it was loaded and followed',
  missing: 'No rule targeted — may need a new style',
};
const lessonLabel = {pitfall: 'Mistake to avoid', term: 'Glossary term'} as const;
const codeLabel = {
  template: 'Code template from the repository',
  pattern: 'Code pattern from the repository',
};
const actionLabel = {
  revise: 'Revise style',
  remember: 'Remember new style',
  forget: 'Forget style',
};
const OBLIGATION_WORD = /^(must|never|always|required|shall|mandatory|don't|do)$/i;
// Word-level LCS diff. Removed obligation words get a stronger mark so dropped rules stand out.
/** Proposals that change mandatory text, conflict or are out of date must be applied one by one. */
const needsOwnReview = (r: InboxItem) =>
  r.stale ||
  !!r.fixtureFailures.length ||
  !!r.analysis?.conflicts.length ||
  !!r.lostObligations.length;
/** Agents cite sources as "projectId:recordId"; show the style and project names instead. */
function readableNote(r: InboxItem) {
  let note = r.note;
  for (const s of r.analysis?.sources || []) {
    if (s.id) {
      note = note.split(s.id).join(`"${s.title}" (${s.project})`);
    }
  }
  return note.replace(
    /\b[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(:[0-9a-f-]{36})?\b/g,
    'a project style',
  );
}
const OBLIGATION_SENTENCE = /\b(must|never|always|required|do not|don't|shall|mandatory)\b/i;
const lineKey = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const wordsOf = (s: string) => new Set(lineKey(s).split(' ').filter(Boolean));
/** Lightly edited lines get word highlights; rewritten ones are shown as plain - and + lines. */
function similarLines(a: string, b: string) {
  const x = wordsOf(a),
    y = wordsOf(b);
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / (Math.min(x.size, y.size) || 1) >= 0.5;
}
/** LCS over two token lists: 'same', 'del' (only in a) or 'ins' (only in b), in order. */
function lcs<T>(a: T[], b: T[], eq: (x: T, y: T) => boolean) {
  const dp = Array.from({length: a.length + 1}, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i][j] = eq(a[i], b[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const ops: ['same' | 'del' | 'ins', T][] = [];
  let i = 0,
    j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && eq(a[i], b[j])) {
      ops.push(['same', b[j++]]);
      i++;
    } else if (j < b.length && (i === a.length || dp[i][j + 1] >= dp[i + 1][j])) {
      ops.push(['ins', b[j++]]);
    } else {
      ops.push(['del', a[i++]]);
    }
  }
  return ops;
}
/** Old and new text of one edited line, with the changed words marked on each side. */
function wordSides(before: string, after: string): [string, string] {
  const a = before.split(/(\s+)/),
    b = after.split(/(\s+)/);
  let old = '',
    now = '';
  for (const [op, w] of lcs(a, b, (x, y) => x === y)) {
    if (op === 'same') {
      old += esc(w);
      now += esc(w);
    } else if (op === 'del') {
      old += w.trim()
        ? `<del${OBLIGATION_WORD.test(w) ? ' class="lost"' : ''}>${esc(w)}</del>`
        : esc(w);
    } else {
      now += w.trim() ? `<ins>${esc(w)}</ins>` : esc(w);
    }
  }
  return [old, now];
}
type DiffRow = {
  op: 'same' | 'del' | 'ins';
  old?: number;
  new?: number;
  html: string;
  lost?: boolean;
};
/**
 * Unified line diff, like `git diff`: removed lines (-), added lines (+), three lines of
 * context around each change and folded runs of unchanged lines. Removed lines that carry an
 * obligation (must, never…) are marked, so a dropped rule stands out.
 */
function lineDiff(before: string, after: string, context = 3) {
  const a = before ? before.split('\n') : [],
    b = after ? after.split('\n') : [];
  // ponytail: O(n·m) table; styles are a few hundred lines, so this stays small.
  const ops = lcs(
    a,
    b,
    (x, y) => lineKey(x) === lineKey(y) && (x.trim() !== '' || y.trim() === ''),
  );
  const rows: DiffRow[] = [];
  let oldNo = 0,
    newNo = 0,
    dels: string[] = [],
    inss: string[] = [];
  const flush = () => {
    const pairs = Math.min(dels.length, inss.length);
    const out: DiffRow[] = [];
    const added: DiffRow[] = [];
    dels.forEach((d, k) => {
      const n = k < pairs ? inss[k] : undefined;
      const [oldHtml, newHtml] =
        n !== undefined && similarLines(d, n)
          ? wordSides(d, n)
          : [esc(d), n === undefined ? '' : esc(n)];
      out.push({op: 'del', old: ++oldNo, html: oldHtml, lost: OBLIGATION_SENTENCE.test(d)});
      if (n !== undefined) {
        added.push({op: 'ins', new: 0, html: newHtml});
      }
    });
    for (const n of inss.slice(pairs)) {
      added.push({op: 'ins', new: 0, html: esc(n)});
    }
    for (const r of added) {
      r.new = ++newNo;
    }
    rows.push(...out, ...added);
    dels = [];
    inss = [];
  };
  for (const [op, line] of ops) {
    if (op === 'same') {
      flush();
      rows.push({op, old: ++oldNo, new: ++newNo, html: esc(line)});
    } else {
      (op === 'del' ? dels : inss).push(line);
    }
  }
  flush();
  const changed = rows.map((r, i) => (r.op === 'same' ? -1 : i)).filter((i) => i >= 0);
  const keep = new Set<number>();
  for (const i of changed) {
    for (let k = Math.max(0, i - context); k <= Math.min(rows.length - 1, i + context); k++) {
      keep.add(k);
    }
  }
  const sign = {same: ' ', del: '-', ins: '+'};
  let html = '',
    skipped = 0;
  const fold = () => {
    if (skipped) {
      html += `<tr class="diff-fold"><td colspan="4">⋯ ${skipped} unchanged line${skipped === 1 ? '' : 's'}</td></tr>`;
      skipped = 0;
    }
  };
  rows.forEach((r, i) => {
    if (!keep.has(i)) {
      skipped++;
      return;
    }
    fold();
    html += `<tr class="diff-${r.op}${r.lost ? ' lost' : ''}"><td class="diff-no">${r.old ?? ''}</td><td class="diff-no">${r.new ?? ''}</td><td class="diff-sign" aria-label="${{same: 'unchanged', del: 'removed', ins: 'added'}[r.op]}">${sign[r.op]}</td><td class="diff-line">${r.html || ' '}</td></tr>`;
  });
  fold();
  const count = (op: DiffRow['op']) => rows.filter((r) => r.op === op).length;
  return {
    added: count('ins'),
    removed: count('del'),
    html: changed.length
      ? `<div class="table-scroll"><table class="git-diff"><colgroup><col class="diff-col-no"><col class="diff-col-no"><col class="diff-col-sign"><col></colgroup><tbody>${html}</tbody></table></div>`
      : '<p class="hint">No text changes.</p>',
  };
}
function reviewLine(x: {passed: number; failed: number}, version?: number) {
  if (!x.passed && !x.failed) {
    return '';
  }
  return ` · agent reviews of v${version}: ${x.passed} check(s) passed${x.failed ? `, <span class="bad">${x.failed} failed</span>` : ''}`;
}
/** Per-agent split, so a style that fails in one tool but not another stands out. */
function byAgent(agents: Record<string, {passed: number; failed: number}> = {}) {
  const parts = Object.entries(agents).map(
    ([name, x]) =>
      `${esc(name === 'unknown' ? 'earlier reviews' : agentName(name))} ${x.passed}✓${x.failed ? ` <span class="bad">${x.failed}✗</span>` : ''}`,
  );
  return parts.length ? `<br><span class="hint">${parts.join(' · ')}</span>` : '';
}
/** Evaluation half of the loop: how each style's current version does in agents' reviews. */
/** Exported rule files that lag behind approved styles, so tools reading them drift apart. */
function staleExportsCard(rows: LearningHealth['staleExports'] = []) {
  if (!rows.length) {
    return '';
  }
  return `<section class="card panel"><h2>Rule files out of date</h2><p class="hint">Styles changed after these files were written. Agents that read them instead of Personal Brain still follow the old version.</p><ul>${rows.map((r) => `<li><code>${esc(r.path)}</code> in <a href="#/projects/${esc(r.projectId)}">${esc(r.project)}</a> — open the project and write the file again</li>`).join('')}</ul></section>`;
}
function styleChecksCard(rows: LearningHealth['styleChecks']) {
  if (!rows.length) {
    return '';
  }
  const body = rows
    .map(
      (r) =>
        `<tr><td data-label="Style"><button class="link-btn" data-edit="${esc(r.id)}">${esc(r.title)}</button> <small class="hint">v${r.version}</small></td><td class="num" data-label="Still failing">${r.open ? `<span class="bad">${r.open}</span>` : '0'}</td><td class="num" data-label="Fixed later">${r.fixed ?? 0}</td><td class="num" data-label="Passed">${r.passed}</td><td class="num" data-label="Failed results">${r.failed}</td><td data-label="By agent">${byAgent(r.agents).replace('<br>', '') || '—'}</td></tr>`,
    )
    .join('');
  const open = rows.flatMap((r) =>
    (r.requirements || []).filter((q) => q.open).map((q) => ({style: r, q})),
  );
  type OpenItem = {
    note: string;
    at: string;
    agent: string;
    runId: string;
    project: string;
    projectId?: string;
    workItem: string;
    failures: number;
  };
  reviewFindings = [];
  const needsUser =
    /\b(user|your)\b[^.]{0,30}\b(decision|decide|approv)|\bdecision (is )?needed|\bwaits? (on|for) (the )?user/i;
  // One row per task: you prompt its agent or decide on it as a whole.
  type TaskRow = {
    key: string;
    workItem: string;
    project: string;
    lastAt: string;
    runId: string;
    state: 0 | 1 | 2;
    findings: number[];
  };
  const tasks = new Map<string, TaskRow>();
  for (const {style, q} of open) {
    const items: OpenItem[] =
      q.openItems ?? (q.lastFailure ? [{...q.lastFailure, workItem: '', failures: q.failed}] : []);
    for (const o of items) {
      const key = `${o.projectId || o.project}|${o.workItem}`;
      const row = tasks.get(key) || {
        key,
        workItem: o.workItem,
        project: o.project,
        lastAt: '',
        runId: o.runId,
        state: 2,
        findings: [],
      };
      if (o.at > row.lastAt) {
        row.lastAt = o.at;
        row.runId = o.runId;
      }
      let state: 0 | 1 | 2 = 2;
      if (q.decision && needsUser.test(o.note)) {
        state = 0;
      } else if (o.failures >= 2) {
        state = 1;
      }
      row.state = Math.min(row.state, state) as 0 | 1 | 2;
      row.findings.push(
        reviewFindings.push({
          recordId: style.id,
          recordVersion: style.version,
          requirementId: q.id,
          label: q.label,
          style: style.title,
          projectId: o.projectId || '',
          project: o.project,
          workItem: o.workItem,
          note: o.note,
          at: o.at,
          failures: o.failures,
        }) - 1,
      );
      tasks.set(key, row);
    }
  }
  const states = [
    {
      label: 'Needs you',
      tone: 'bad',
      next: 'The agent says this needs your decision. Read the findings, decide, then tell the agent.',
    },
    {
      label: 'Failed again',
      tone: 'bad',
      next: 'Both review rounds are used up, so the lead decides: fix, accept with a reason, follow-up task or drop. Security and data-loss findings come to you.',
    },
    {
      label: 'Not re-checked',
      tone: 'warn',
      next: 'Reviewed once and not scored since. The rework usually fixed it: copy the prompt so the agent runs round 2, or record your decision.',
    },
  ];
  const taskRows = [...tasks.values()].sort(
    (a, b) => a.state - b.state || b.lastAt.localeCompare(a.lastAt),
  );
  const counts = [0, 1, 2].map((s) => taskRows.filter((r) => r.state === s).length);
  const taskRow = (r: TaskRow) => {
    const st = states[r.state];
    const first = r.findings[0];
    const list = r.findings
      .map((i) => {
        const f = reviewFindings[i];
        return `<li><label class="finding-pick"><input type="checkbox" name="finding" value="${i}" checked form="decide-${first}" aria-label="Include ${esc(f.label)} in the decision" /><span><b>${esc(f.label)}</b><small>${esc(f.style)}${(f.failures || 0) >= 2 ? ` · <span class="bad">failed ${f.failures} times</span>` : ''}</small><span class="finding-note">${esc(f.note || 'No note')}</span></span></label></li>`;
      })
      .join('');
    return `<details class="task-row" data-task="${esc(r.key)}"><summary><span class="task-id">${r.workItem ? esc(r.workItem) : '<i>No task ID</i>'}</span><span class="task-project">${esc(r.project)}</span><span class="task-count">${r.findings.length} finding${r.findings.length === 1 ? '' : 's'}</span><span class="state-pill ${st.tone}">${st.label}</span><span class="task-when" title="${esc(formatTime(r.lastAt))}">${esc(ago(r.lastAt))}</span></summary><div class="task-body"><p class="check-step">${st.next}</p><ul class="task-findings">${list}</ul><div class="task-actions"><button type="button" class="button small" data-copy-finding="${first}" title="Copies a message for the lead agent in ${esc(r.project)} covering every finding of this task">Copy prompt for the agent</button><details class="check-review" data-review-run="${esc(r.runId)}" data-review-at="${esc(r.lastAt)}"><summary>Show latest review</summary><div class="check-review-body"><p class="hint">Loading the review…</p></div></details></div><form class="decide-form" id="decide-${first}" data-decide-task="${first}"><span class="decide-title">Or decide on the ticked findings yourself</span><label>Decision<select name="decision"><option value="fixed">Fixed, verified outside a review</option><option value="accepted">Accept the risk</option><option value="follow-up">Move to a follow-up task</option><option value="dropped">The change was dropped</option></select></label><label class="decide-reason">Reason<input name="reason" maxlength="500" placeholder="Why, or which task follows it up" /></label><button class="button primary small" type="submit">Save decision</button></form></div></details>`;
  };
  const decisions = taskRows.length
    ? `<div class="task-summary" role="list">${states.map((s, i) => `<span role="listitem" class="state-pill ${counts[i] ? s.tone : 'muted'}">${counts[i]} ${s.label.toLowerCase()}</span>`).join('')}<span class="hint">${taskRows.length} tasks · ${reviewFindings.length} open findings</span></div><div class="task-list"><div class="task-head" aria-hidden="true"><span>Task</span><span>Project</span><span>Findings</span><span>State</span><span>Last review</span></div>${taskRows.map(taskRow).join('')}</div>`
    : empty(
        'Nothing open',
        'Every requirement that failed passed in a later review of the same task. No decision needed.',
      );
  const bulk = reviewFindings.length
    ? `<div class="notice check-bulk"><p><b>Clear old findings.</b> Close every open finding older than the age you choose, for example from tasks that have moved on. Each is recorded as your decision.</p><form class="check-bulk-form" data-close-stale-form="1"><label>Older than<select name="days">${[1, 3, 7, 14].map((d) => `<option value="${d}" ${d === 7 ? 'selected' : ''}>${d} day${d === 1 ? '' : 's'}</option>`).join('')}</select></label><button class="button small" type="submit">Close old findings</button></form></div>`
    : '';
  return `<section class="card panel"><h2>What needs you</h2><p class="hint">One row per task whose latest agent review still has failing requirements. Open a row to see the findings, then copy a prompt so its agent re-checks them, or record your decision to close them. A failure that passed in a later review of the same task needs nothing. Results are reported by the agents, so read them as a signal, not proof.</p>${bulk}${decisions}</section><section class="card panel"><h2>How your styles hold up</h2><p class="hint">Results for each style's current version. Still failing counts requirements whose latest result is a failure; fixed later counts those that passed afterwards.</p><div class="table-scroll"><table class="record-table effect-table"><thead><tr><th scope="col">Style</th><th scope="col" class="num">Still failing</th><th scope="col" class="num">Fixed later</th><th scope="col" class="num">Passed</th><th scope="col" class="num">Failed results</th><th scope="col">By agent</th></tr></thead><tbody>${body}</tbody></table></div></section>`;
}
type ReviewResult = {
  label?: string;
  style?: string;
  status: string;
  note?: string;
  proofNote?: string;
};
type ReviewEvent = {
  eventType: string;
  occurredAt: string;
  agent: string;
  metadata?: {complianceReport?: string};
};
// The full review behind a finding: task, verdict, every scored requirement and the session it ran in.
function reviewDetailHtml(events: ReviewEvent[], at: string, runId: string) {
  const reviews = events.filter((e) => e.eventType === 'compliance.review');
  const event = reviews.find((e) => e.occurredAt === at) || reviews[0];
  if (!event) {
    return '<p class="hint">This review is no longer in the trace (it may be past the retention period).</p>';
  }
  let report: {task?: string; workItem?: string; status?: string; results?: ReviewResult[]};
  try {
    report = JSON.parse(event.metadata?.complianceReport || '{}');
  } catch {
    report = {};
  }
  const results = report.results || [];
  const order: Record<string, number> = {fail: 0, not_verified: 1, pass: 2};
  const label: Record<string, string> = {
    fail: '<span class="bad">Failed</span>',
    not_verified: 'Not verified',
    pass: '<span class="good">Passed</span>',
  };
  const scored = results
    .filter((r) => r.status in order)
    .sort((a, b) => order[a.status] - order[b.status]);
  const rows = scored
    .map(
      (r) =>
        `<tr><td data-label="Requirement">${esc(r.label || '')}</td><td data-label="Style">${esc(r.style || '')}</td><td data-label="Result">${label[r.status]}</td><td data-label="Finding">${esc(r.note || r.proofNote || '—')}</td></tr>`,
    )
    .join('');
  const skipped = results.length - scored.length;
  const times = events.map((e) => e.occurredAt).sort();
  const table = rows
    ? `<div class="table-scroll"><table class="record-table review-results"><thead><tr><th scope="col">Requirement</th><th scope="col">Style</th><th scope="col">Result</th><th scope="col">Finding</th></tr></thead><tbody>${rows}</tbody></table></div>`
    : '<p class="hint">No requirement was scored in this review.</p>';
  return `<p class="check-review-meta"><b>Task:</b> ${esc(report.task || 'not recorded')}${report.workItem ? ` · <b>ID:</b> ${esc(report.workItem)}` : ''} · <b>Verdict:</b> ${label[report.status || ''] || esc(report.status || '—')}</p>${table}${skipped ? `<p class="hint">${skipped} more criteria were not scored or did not apply.</p>` : ''}<div class="row-actions"><span class="hint">Session: ${events.length} event${events.length === 1 ? '' : 's'}, ${esc(formatTime(times[0]))} to ${esc(formatTime(times[times.length - 1]))}</span><a class="button ghost small" href="#/trace?runId=${encodeURIComponent(runId)}">Open full session in Trace</a></div>`;
}
type ReviewFinding = {
  recordId: string;
  recordVersion: number;
  requirementId: string;
  label: string;
  style?: string;
  failures?: number;
  projectId: string;
  project: string;
  workItem: string;
  note: string;
  at: string;
};
// Open findings as last rendered, so page actions can refer to them by index.
let reviewFindings: ReviewFinding[] = [];
/** A message for the lead agent covering every open finding of the same task. */
function findingPrompt(f: ReviewFinding) {
  const same = reviewFindings.filter(
    (x) => x.projectId === f.projectId && x.workItem === f.workItem,
  );
  const task = f.workItem ? `task ${f.workItem}` : 'this project';
  const lines = same.map(
    (x) => `- ${x.label} (review of ${x.at.slice(0, 10)}): ${x.note || 'no note'}`,
  );
  return [
    `Personal Brain still shows ${same.length} review finding${same.length === 1 ? '' : 's'} open for ${task} in ${f.project}:`,
    ...lines,
    '',
    `Check whether the rework fixed ${same.length === 1 ? 'it' : 'them'}. Then run round 2 for ${task}: call brain_review${f.workItem ? ` with workItem "${f.workItem}"` : ''} and score each of these requirements again, as a pass with proof or a fail with the finding.`,
    'For any finding you decide not to fix, record it as a fail whose note starts with "Decided:" and names the decision (accepted with the reason, follow-up task, or dropped). Security, data-loss or requirement-breaking findings come to me first.',
  ].join('\n');
}
async function recordFindingDecision(items: ReviewFinding[], decision: string, reason: string) {
  const result = await api<{recorded: number; tasks: number}>('/api/review-findings/decision', {
    method: 'POST',
    body: JSON.stringify({items, decision, reason}),
  });
  toast(`Recorded your decision on ${result.recorded} finding${result.recorded === 1 ? '' : 's'}`);
  await feedback();
}
type CodeEvidence = {
  checkedAt?: string;
  files?: number;
  languages?: string[];
  rules?: Array<{
    id: string;
    severity: string;
    check: string;
    violations: number;
    examples: string[];
  }>;
  notVerified?: string[];
  source?: string;
};
/** Review view of an agent-extracted code template or pattern. */
function codeProposalView(
  title: string,
  code: {kind: 'template' | 'pattern'; key: string},
  text: string,
) {
  let data: {
    summary?: string;
    useWhen?: string;
    scaffold?: {
      mode: string;
      root?: string;
      appliesTo?: {patterns?: string[]; languages?: string[]};
      files?: Array<{path: string; content: string}>;
    };
    pattern?: {
      group: string;
      settings?: Record<string, unknown>;
      rules: Array<{id: string; tell: string; severity: string}>;
    };
    evidence?: CodeEvidence;
  };
  try {
    data = JSON.parse(text);
  } catch {
    return `<p class="bad">This proposal is not valid JSON; edit it or dismiss it.</p>`;
  }
  const head = `<div class="diff-head"><b>${code.kind === 'template' ? 'New code template' : 'New code pattern'}: ${esc(title)} <span class="hint">key ${esc(code.key)}</span></b></div>`;
  const intro = `<p>${esc(data.summary || '')}</p><p class="hint">${esc(data.useWhen || '')} If a ${code.kind} with this key exists, applying makes its next version; projects keep their pinned version.</p>`;
  if (code.kind === 'template') {
    const s = data.scaffold;
    const fits = [...(s?.appliesTo?.patterns || []), ...(s?.appliesTo?.languages || [])];
    return `<div class="diff-file code-proposal">${head}${intro}<p class="hint">From <code>${esc(data.evidence?.source || '')}</code> · goes to <code>${esc(s?.root || '')}</code>${fits.length ? ' · fits ' + esc(fits.join(', ')) : ''}. Placeholders like {{pb:name}} stand for the new feature's name.</p><ul class="code-files">${(s?.files || []).map((f) => `<li><details><summary><code>${esc(f.path)}</code></summary><pre>${esc(f.content)}</pre></details></li>`).join('')}</ul></div>`;
  }
  const e = data.evidence;
  const rules = data.pattern?.rules || [];
  const fit = new Map((e?.rules || []).map((x) => [x.id, x]));
  const broken = (e?.rules || []).filter((x) => x.violations > 0).length;
  const checkable = (e?.rules || []).filter((x) => x.check !== 'review').length;
  const summary = e?.rules
    ? `<p class="${broken ? 'bad' : 'good'}"><b>Checked on this repository:</b> ${e.files} files${e.languages?.length ? ' (' + esc(e.languages.join(', ')) + ')' : ''} · ${checkable - broken} of ${checkable} checkable rules already hold${broken ? `; ${broken} broken in the code today` : ''}${e.checkedAt ? ` · ${esc(new Date(e.checkedAt).toLocaleString())}` : ''}</p>${e.notVerified?.length ? `<p class="hint">Not verified: ${esc(e.notVerified.join('; '))}</p>` : ''}`
    : '<p class="hint">No evidence attached.</p>';
  return `<div class="diff-file code-proposal">${head}${intro}${summary}<div class="table-scroll"><table class="record-table"><caption class="sr-only">Proposed rules</caption><thead><tr><th scope="col">Rule</th><th scope="col">Severity</th><th scope="col">In the code now</th></tr></thead><tbody>${rules
    .map((r) => {
      const f = fit.get(r.id);
      let now = '<span class="hint">not checked</span>';
      if (f?.violations) {
        now = `<span class="bad">${f.violations} broken</span><br><span class="hint">${esc(f.examples.join(', '))}</span>`;
      } else if (f?.check === 'review') {
        now = '<span class="hint">review question: not checked automatically</span>';
      } else if (f) {
        now = '<span class="good">holds</span>';
      }
      return `<tr><td><b>${esc(r.id)}</b><p>${esc(r.tell)}</p></td><td><span class="tag">${esc(r.severity)}</span></td><td>${now}</td></tr>`;
    })
    .join(
      '',
    )}</tbody></table></div><details><summary>Settings and full rules (JSON)</summary><pre>${esc(JSON.stringify(data.pattern, null, 2))}</pre></details></div>`;
}

function inboxItem(r: InboxItem, projectName: (id: string) => string) {
  const t = r.target;
  const warnings = [
    r.fixtureFailures.length
      ? 'Regression fixtures fail (cannot apply): ' + r.fixtureFailures.join(' | ')
      : '',
    r.stale ? 'Style changed since this was proposed — applying will conflict.' : '',
    r.lostObligations.length ? 'Drops mandatory statements: ' + r.lostObligations.join(' | ') : '',
    r.evidence.competing ? `${r.evidence.competing} other pending proposal(s) for this style.` : '',
    r.analysis?.conflicts.length
      ? 'Conflicting guidance (Apply asks you to confirm; Edit to adjust first): ' +
        r.analysis.conflicts.join(' | ')
      : '',
  ].filter(Boolean);
  let change = '',
    separate = '';
  if (r.action === 'forget') {
    change = `<p>Archive <b>${esc(t?.title || 'missing style')}</b>. Reversible from History.</p>`;
  } else if (r.proposal?.code && r.proposedContent != null) {
    change = codeProposalView(r.proposal.title, r.proposal.code, r.proposedContent);
  } else if (r.proposedContent != null) {
    const revise = !!t && r.action === 'revise';
    const title = r.proposal
      ? (r.proposal.type ? lessonLabel[r.proposal.type] : 'New style') +
        ': ' +
        esc(r.proposal.title) +
        ' · ' +
        esc(domainName(r.proposal.domain))
      : `${esc(t?.title || 'Style')} <span class="hint">v${r.baseVersion} → proposed</span>`;
    const d = lineDiff(revise ? t!.content : '', r.proposedContent);
    change = `<div class="diff-file"><div class="diff-head"><b>${title}</b><span class="diff-stat"><span class="good">+${d.added}</span> <span class="bad">−${d.removed}</span></span></div>${d.html}</div>`;
    separate = revise
      ? `<details><summary>Show current and proposed in full</summary><h4>Current</h4><pre>${esc(t!.content)}</pre><h4>Proposed</h4><pre>${esc(r.proposedContent)}</pre></details>`
      : '';
  }
  const projectOnly =
    r.action === 'revise' && r.projectId && t?.shared && r.proposedContent != null
      ? `<button class="button small" data-feedback-decision="accept" data-feedback-scope="project" data-feedback-id="${r.id}">Project only</button>`
      : (r.analysis?.projectOnly || [])
          .map(
            (p) =>
              `<button class="button small" data-feedback-decision="accept" data-feedback-scope="project" data-feedback-project="${esc(p.projectId)}" data-feedback-id="${r.id}" title="Save the proposed text as ${esc(p.name)}'s own copy; the global style stays as it is">Apply to ${esc(p.name)} only</button>`,
          )
          .join('');
  const applyLabel = r.action === 'revise' && r.proposedContent == null ? 'Acknowledge' : 'Apply';
  // Stale or fixture-failing proposals cannot apply as written; conflicts and dropped
  // statements ask for confirmation on Apply instead.
  const blocked = r.stale || !!r.fixtureFailures.length;
  const needsReview = needsOwnReview(r);
  const apply = blocked
    ? `<button type="button" class="button small" disabled title="${r.stale ? 'Style changed since this was proposed — dismiss it' : 'Edit the proposal so the fixtures pass'}">Apply</button>`
    : `<button class="button small primary" data-feedback-decision="accept" data-feedback-id="${r.id}">${applyLabel}</button>`;
  const editable = r.proposedContent != null && r.action !== 'forget' && !r.stale;
  const editor = editable
    ? `<details data-proposal-editor><summary class="button small">Edit</summary><form data-proposal-form="${esc(r.id)}" aria-label="Edit proposal for ${esc(t?.title || 'style')}"><div class="field"><label for="proposal-content-${esc(r.id)}">Proposed text</label><textarea id="proposal-content-${esc(r.id)}" name="content" rows="14" required maxlength="100000">${esc(r.proposedContent)}</textarea></div>${r.analysis?.conflicts.length ? `<div class="field"><label for="proposal-resolution-${esc(r.id)}">How you resolved the conflicts (optional)</label><textarea id="proposal-resolution-${esc(r.id)}" name="conflictResolution" rows="2" maxlength="4000"></textarea></div>` : ''}<p class="bad" data-proposal-error role="alert" tabindex="-1"></p><button type="submit" class="button primary small">Save and apply</button></form></details>`
    : '';
  const actions =
    r.status === 'pending'
      ? `<div class="row-actions proposal-actions">${apply}${blocked ? '' : projectOnly}${r.evidenceIds.length ? `<button class="button small" data-feedback-decision="split" data-feedback-id="${r.id}">Split</button>` : ''}<button class="button ghost small" data-feedback-decision="dismiss" data-feedback-id="${r.id}">Dismiss</button>${editor}</div>`
      : `<p class="hint">${esc(r.status)}${r.appliedVersion ? ` · applied as v${r.appliedVersion}` : ''}</p>`;
  const tools =
    r.recordId && t
      ? `<details><summary>Why is this style applied or missing?</summary><button class="button ghost small" data-explain="${r.recordId}" data-explain-project="${r.projectId || ''}">Explain</button><pre id="explain-${r.id}" data-explain-out="${r.recordId}"></pre></details>${
          r.action === 'revise'
            ? `<details><summary>Regression fixtures for ${esc(t.title)}</summary><p class="hint">Phrases a revision must keep, and phrases it must not introduce. One per line. A failing fixture blocks Apply.</p><div class="field"><label for="fxKeep-${r.id}">Must keep</label><textarea id="fxKeep-${r.id}" rows="3" data-fixture-keep="${r.recordId}"></textarea></div><div class="field"><label for="fxAvoid-${r.id}">Must not contain</label><textarea id="fxAvoid-${r.id}" rows="2" data-fixture-avoid="${r.recordId}"></textarea></div><button class="button small" data-fixture-load="${r.id}" data-fixture-record="${r.recordId}" data-fixture-project="${r.projectId || ''}">Load</button> <button class="button small" data-fixture-save="${r.id}" data-fixture-record="${r.recordId}" data-fixture-project="${r.projectId || ''}">Save fixtures</button></details>`
            : ''
        }`
      : '';
  const evidence = r.recordId
    ? `<div class="evidence"><p class="hint">${r.evidence.independent} correction(s) · ${r.evidence.counter} accepted outcome(s) under the current rule${r.evidenceIds.length ? ` · consolidates ${r.evidenceIds.length} item(s)` : ''}${reviewLine(r.evidence.reviews, t?.version)}</p></div>`
    : '';
  const more = separate + (r.analysis ? projectEvidence(r.analysis) : '') + tools;
  return `<div class="feedback-item diag-${r.diagnosis} ${r.projectId ? 'is-project' : 'is-global'}"><div class="spread-row"><label class="inline-check"><input type="checkbox" data-inbox-select="${r.id}" data-inbox-blocked="${needsReview}" aria-label="Select item"> ${ch(r.proposal?.code ? codeLabel[r.proposal.code.kind] : actionLabel[r.action])} ${ch(sourceLabel[r.source])} ${scopeChip(r.projectId, projectName)}</label><span class="hint">${esc(formatTime(r.createdAt))}</span></div>${r.diagnosis === 'revision' || r.proposal?.code ? '' : `<p class="hint">${esc(diagnosisLabel[r.diagnosis])}</p>`}<p>${esc(readableNote(r))}</p>${warnings.map((w) => `<p class="bad">${esc(w)}</p>`).join('')}${evidence}${change}${r.analysis?.resolution ? `<p><b>Your conflict resolution:</b> ${esc(r.analysis.resolution)}</p>` : ''}${r.analysis && r.status === 'pending' ? `<p class="hint">Apply creates a new version of the global style for every project that uses it.${r.analysis.projectOnly?.length ? ` Apply to ${esc(r.analysis.projectOnly.map((p) => p.name).join(' or '))} only saves a private copy there and leaves the global style unchanged.` : ' Project-only copies are not changed.'}</p>` : ''}${actions}${more ? `<details class="proposal-more"><summary>More about this change</summary>${more}</details>` : ''}</div>`;
}
function comparisonResult(run: RunSummary) {
  if (run.status === 'ready') {
    return run.proposals ? `${run.proposals} proposal(s)` : 'nothing needed changing';
  }
  const what =
    run.status === 'cancelled' ? 'stopped' : 'failed' + (run.error ? ' — ' + esc(run.error) : '');
  return `<span class="bad">${what}</span>`;
}
function ago(iso: string) {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (minutes < 1) {
    return 'just now';
  }
  return minutes < 60 ? `${minutes} min ago` : formatTime(iso);
}
const checkResult: Record<string, string> = {
  started: 'started a comparison',
  unchanged: 'no project styles changed since the last comparison',
  'nothing-to-compare': 'no project has customized styles yet',
  'no-agent': 'no Codex or Claude command-line tool found',
  busy: 'a comparison was still running',
  failed: 'could not start a comparison',
  off: 'automatic comparison was off',
  running: 'a comparison was running',
};
function learningState(p: LearningHealth['projects']): [string, string] {
  if (p.state === 'running') {
    return ['running', 'Comparing now'];
  }
  if (p.state === 'off') {
    return ['off', 'Off'];
  }
  return p.state === 'no-agent' || p.error ? ['attention', 'Needs attention'] : ['on', 'On'];
}
function nextCheck(p: LearningHealth['projects']) {
  if (p.state === 'off' || p.state === 'running') {
    return '—';
  }
  if (!p.lastCheck) {
    return 'within a minute of starting Personal Brain';
  }
  const due = Date.parse(p.lastCheck.at) + p.intervalMinutes * 60000 - Date.now();
  if (due < -2 * p.intervalMinutes * 60000) {
    return '<span class="bad">overdue — background checks only run while Personal Brain is running; restart it</span>';
  }
  return due <= 0 ? 'any moment' : `in about ${Math.ceil(due / 60000)} min`;
}
function autoLearningStatus(health: LearningHealth) {
  const p = health.projects;
  const [tone, label] = learningState(p);
  const agents = health.integrations;
  const failures = agents.reduce((n, i) => n + i.failures, 0);
  const describe: Record<string, string> = {
    running: `comparing ${p.customizedProjects} project(s) with ${esc(agentName(p.running?.agent || ''))} · <span id="learnElapsed">${p.running ? elapsed(p.running.createdAt) : ''}</span> <button class="link-btn" data-action="learning-stop" data-run="${esc(p.running?.id || '')}">Stop</button>`,
    watching: `watching ${p.customizedProjects} project(s) with ${p.customizedStyles} customized style(s); compares them again when they change`,
    'nothing-to-compare':
      'no project has customized a shared style yet, so there is nothing to compare. It starts by itself once one does.',
    'no-agent':
      'install and sign in to the Codex or Claude command-line tool so projects can be compared',
    off: 'projects are not compared. <button class="link-btn" data-action="learning-toggle" data-on="1">Turn on</button>',
  };
  const row = (term: string, value: string) => `<dt>${term}</dt><dd>${value}</dd>`;
  const lastCheck = p.lastCheck
    ? `${ago(p.lastCheck.at)} — ${esc(checkResult[p.lastCheck.result] || p.lastCheck.result)}`
    : 'not yet';
  const lastRun = p.last
    ? `${esc(formatTime(p.last.createdAt))} · ${esc(agentName(p.last.agent))} · ${(p.last.projectIds || []).length} project(s) — ${comparisonResult(p.last)}`
    : 'none yet';
  const fromAgents = agents.length
    ? `${agents.map((i) => `${esc(i.agent)} (last ${ago(i.lastAt)})`).join(', ')}${failures ? ` · <span class="bad">${failures} failed</span>` : ''}`
    : 'none has sent a correction yet. <button class="link-btn" data-view="activation">Connect an agent</button>';
  const canCompare = p.state === 'watching' || p.state === 'nothing-to-compare';
  return `<section id="learnStatus" class="card panel learning-status" aria-live="polite"><div class="spread-row"><h2>Automatic learning <span class="learn-badge ${tone}">${label}</span></h2>${canCompare ? '<button class="button small soft" data-action="learning-check">Compare now</button>' : ''}</div><dl>${row('Projects', describe[p.state] || '')}${row('Last check', lastCheck)}${row('Next check', nextCheck(p))}${row('Last comparison', lastRun)}${row('Agents', fromAgents)}</dl>${p.error ? `<p class="bad">${esc(p.error)}</p>` : ''}</section>`;
}
// Keeps the status card current while the page is open, without resetting the rest of the page.
function bindAutoStatus(health: LearningHealth) {
  clearTimeout(learnPoll);
  const wasRunning = health.projects.state === 'running';
  learnPoll = setTimeout(
    async () => {
      if (active !== 'feedback') {
        return;
      }
      const latest = await api<LearningHealth>('/api/learning').catch(() => null);
      if (!latest || active !== 'feedback') {
        return;
      }
      if (
        wasRunning !== (latest.projects.state === 'running') &&
        !document.querySelector('[data-proposal-editor][open]')
      ) {
        await feedback();
        return;
      }
      const card = document.getElementById('learnStatus');
      if (card) {
        card.outerHTML = autoLearningStatus(latest);
      }
      bindAutoStatus(latest);
    },
    wasRunning ? 2500 : 30000,
  );
}
let learnTab: 'proposals' | 'checks' | 'auto' | 'settings' = 'proposals';
async function feedback() {
  const q = new URLSearchParams(Object.entries(inboxFilter).filter(([, v]) => v));
  const [all, health, projects] = await Promise.all([
    api<InboxItem[]>('/api/feedback?' + q),
    api<LearningHealth>('/api/learning'),
    api<ProjectConfig[]>('/api/projects'),
  ]);
  if (active !== 'feedback') {
    return;
  }
  const projectName = (id: string) => projects.find((p) => p.id === id)?.name || 'Project';
  // Two separate questions, so no proposal is counted twice in one group:
  // which styles a change edits, and which projects it was learned from.
  const changesTo = (r: InboxItem) => r.projectId || 'global';
  const learnedFrom = (r: InboxItem) =>
    new Set((r.analysis?.sources || []).map((x) => x.projectId).filter((id): id is string => !!id));
  const matches = (r: InboxItem, scope: string) =>
    scope.startsWith('from:') ? learnedFrom(r).has(scope.slice(5)) : changesTo(r) === scope;
  const records = all.filter((r) => !inboxScope || matches(r, inboxScope));
  const tally = (keys: (r: InboxItem) => Iterable<string>) => {
    const counts = new Map<string, number>();
    for (const r of all) {
      for (const k of keys(r)) {
        counts.set(k, (counts.get(k) || 0) + 1);
      }
    }
    return counts;
  };
  const opt = (value: string, label: string, n: number) =>
    `<option value="${esc(value)}"${value === inboxScope ? ' selected' : ''}>${esc(label)} (${n})</option>`;
  // Global first, then projects by name.
  const editKey = (id: string) => (id === 'global' ? '' : projectName(id));
  const edits = [...tally((r) => [changesTo(r)])].sort(([a], [b]) =>
    editKey(a).localeCompare(editKey(b)),
  );
  const sources = [...tally((r) => [...learnedFrom(r)].map((id) => 'from:' + id))].sort(
    ([a], [b]) => projectName(a.slice(5)).localeCompare(projectName(b.slice(5))),
  );
  const scopeSelect = `<label class="inline-field learn-scope">Show<select id="learnScope"><option value="">All proposals (${all.length})</option><optgroup label="Changes to">${edits
    .map(([id, n]) => opt(id, id === 'global' ? 'Global styles' : `${projectName(id)} styles`, n))
    .join('')}</optgroup>${
    sources.length
      ? `<optgroup label="Learned from">${sources.map(([id, n]) => opt(id, projectName(id.slice(5)), n)).join('')}</optgroup>`
      : ''
  }</select></label>`;
  const option = (value: string, label: string, current: string) =>
    `<option value="${esc(value)}"${value === current ? ' selected' : ''}>${esc(label)}</option>`;
  const step = (name: string, value: number, label: string, cls = '') =>
    `<li class="flow-step${cls}"><span class="flow-name">${name}</span><b>${value}</b><span>${esc(label)}</span></li>`;
  const late = (health.oldestPendingDays ?? 0) >= 7 ? ' late' : '';
  const flow = `<section class="learning-flow" aria-label="Learning loop"><ol>${step('Learn', health.pending + health.accepted + health.dismissed, 'lessons captured')}${step('Feedback', health.pending, 'waiting for your OK', health.pending ? ' attention' + late : '')}${step('Consent', health.accepted, `applied · ${health.dismissed} dismissed`)}${step('Reuse', health.applied - health.reverted, health.reverted ? `in use · ${health.reverted} reverted` : 'in use by agents', health.reverted ? ' warn' : '')}</ol></section>`;
  const tab = (status: string, label: string) =>
    `<button class="button small${inboxFilter.status === status ? ' primary' : ' soft'}" data-learn-tab="${status}" aria-pressed="${inboxFilter.status === status}">${label}</button>`;
  const tabs = `<div class="row-actions learn-filters">${scopeSelect}<div class="row-actions" role="group" aria-label="Show">${tab('pending', `Waiting (${health.pending})`)}${tab('accepted', 'Applied')}${tab('dismissed', 'Dismissed')}</div></div>`;
  const reviewOnly = records.filter(needsOwnReview).length;
  const bulk =
    inboxFilter.status === 'pending' && records.length > 1
      ? `<div class="row-actions learn-bulk"><label class="inline-check"><input type="checkbox" id="learnSelectAll"> Select all</label><button class="button small" data-inbox-bulk="accept">Apply selected</button><button class="button ghost small" data-inbox-bulk="dismiss">Dismiss selected</button>${reviewOnly ? `<span class="hint">${reviewOnly} of ${records.length} drop mandatory text, conflict or are out of date, so Apply selected skips them. Open each one to apply or edit it.</span>` : ''}</div>`
      : '';
  const emptyText: Record<string, [string, string]> = {
    pending: [
      'Nothing needs your OK',
      'Learning keeps running. New proposals from your agents and projects will appear here.',
    ],
    accepted: ['Nothing applied yet', 'Changes you apply are listed here.'],
    dismissed: [
      'Nothing dismissed',
      'Dismissed proposals are listed here and not suggested again.',
    ],
  };
  const [emptyTitle, emptyHint] = emptyText[inboxFilter.status] || emptyText.pending;
  const auto = health.recentAutomatic.length
    ? `<section class="card panel"><h2>Recent automatic actions</h2>${health.recentAutomatic.map((a) => `<p class="hint">${esc(formatTime(a.at))} · ${esc(a.detail)}</p>`).join('')}</section>`
    : '';
  const settings = `<section class="card panel learning-settings"><h2>Settings</h2><div class="field space-top-20"><label for="learnMode">Learning</label><select id="learnMode">${option('suggest', 'On — ask me before changing anything', health.mode)}${option('explicit', 'On — save my own remember/forget requests right away', health.mode)}${option('off', 'Off — stop learning', health.mode)}</select></div><label class="inline-check learn-auto"><input type="checkbox" id="learnAutoProjects"${health.autoProjects ? ' checked' : ''}> Compare my projects automatically when their styles change</label><div class="field"><label for="learnAgent">Agent used to compare projects</label><select id="learnAgent">${option('', 'Automatic (Codex, else Claude)', health.agent)}${option('codex', 'Codex', health.agent)}${option('claude', 'Claude', health.agent)}</select></div><label class="inline-check learn-auto"><input type="checkbox" id="learnAuto"${health.autoConsolidate ? ' checked' : ''}> Merge identical proposals into one</label><div class="field"><label for="learnRetention">Forget decided items after (days, 0 = never)</label><input id="learnRetention" type="number" min="0" max="3650" value="${health.retentionDays}"></div><fieldset class="field"><legend>Don't learn from these projects</legend>${projects.map((p) => `<label class="inline-check"><input type="checkbox" data-learn-pause="${p.id}"${health.pausedProjects.includes(p.id) ? ' checked' : ''}> ${esc(p.name)}</label>`).join('') || '<p class="hint">No projects</p>'}</fieldset><fieldset class="field"><legend>Save right away in these projects</legend><p class="hint">Agents' remember/forget requests for these projects, including mistakes to avoid and glossary terms, are saved without asking. Remove any of them later from the project's Styles tab.</p>${projects.map((p) => `<label class="inline-check"><input type="checkbox" data-learn-explicit="${p.id}"${(health.explicitProjects || []).includes(p.id) ? ' checked' : ''}${health.mode === 'suggest' ? '' : ' disabled'}> ${esc(p.name)}</label>`).join('') || '<p class="hint">No projects</p>'}</fieldset><p class="hint">${health.suppressions} dismissed idea(s) won't be suggested again.${health.suppressions ? ' <button class="link-btn" data-action="learning-clear-suppressions">Allow dismissed ideas again</button>' : ''}</p><button class="button primary" data-action="learning-settings">Save settings</button></section>`;
  // Asked once: comparing projects uses the user's agent account, so it is off until they choose.
  const askAutoLearning = `<section class="card panel learning-ask" aria-labelledby="learnAskTitle"><h2 id="learnAskTitle">Learn from your projects automatically?</h2><p>When a project's customized styles change, Personal Brain asks your Codex or Claude command-line tool to compare them and suggest updates to your shared styles. This uses your agent account. Nothing changes until you apply a suggestion, and you can change this later in Settings.</p><div class="row-actions"><button class="button primary" data-learn-auto-answer="on">Turn on</button><button class="button ghost" data-learn-auto-answer="off">Keep it off</button></div></section>`;
  const tell = `<details class="card panel learning-tell"><summary>Tell Personal Brain something yourself</summary><div class="field space-top-20"><label for="fbNote">What should agents do differently?</label><textarea id="fbNote" rows="4" placeholder="e.g. Never compress code into one line"></textarea></div><button class="button primary small" data-action="feedback">Send</button></details>`;
  const [tone, state] = learningState(health.projects);
  const checks = staleExportsCard(health.staleExports) + styleChecksCard(health.styleChecks);
  const nav = `<nav class="project-tabs" aria-label="Learning sections">${(
    [
      ['proposals', `Proposed changes${health.pending ? ` (${health.pending})` : ''}`],
      ['checks', 'Review follow-ups'],
      ['auto', `Automatic learning <span class="learn-badge ${tone}">${state}</span>`],
      ['settings', 'Settings'],
    ] as const
  )
    .map(
      ([key, title]) =>
        `<a href="#/feedback${key === 'proposals' ? '' : '?tab=' + key}" ${learnTab === key ? 'aria-current="page"' : ''}>${title}</a>`,
    )
    .join('')}</nav>`;
  const bodies: Record<typeof learnTab, () => string> = {
    proposals: () =>
      `<section class="card panel"><div class="spread-row"><h2>Proposed changes ${infoButton('feedback')}</h2>${tabs}</div>${bulk}<div class="feedback-list space-top-18">${
        pageItems(records)
          .map((r) => inboxItem(r, projectName))
          .join('') || empty(emptyTitle, emptyHint)
      }</div>${pagination(records.length)}</section>${tell}`,
    checks: () =>
      checks ||
      `<section class="card panel">${empty('No style results yet', 'Results appear when agents review their work against your styles')}</section>`,
    auto: () => autoLearningStatus(health) + auto,
    settings: () => settings,
  };
  layout(
    'Learning',
    'Personal Brain learns from your agents and projects on its own. You only say yes or no to each proposed change.',
    '',
    `${health.autoProjectsAsked ? '' : askAutoLearning}${flow}${nav}<div class="learn-body">${bodies[learnTab]()}</div>`,
  );
  $('learnScope')?.addEventListener('change', async (ev) => {
    inboxScope = (ev.target as HTMLSelectElement).value;
    page = 1;
    await feedback();
  });
  main.querySelectorAll<HTMLButtonElement>('[data-learn-tab]').forEach((b) =>
    b.addEventListener('click', async () => {
      inboxFilter.status = b.dataset.learnTab!;
      page = 1;
      await feedback();
    }),
  );
  $('learnSelectAll')?.addEventListener('change', (ev) => {
    const on = (ev.target as HTMLInputElement).checked;
    main.querySelectorAll<HTMLInputElement>('[data-inbox-select]').forEach((c) => (c.checked = on));
  });
  // Per-project save-at-once only changes anything while the global mode asks first.
  document.getElementById('learnMode')?.addEventListener('change', (e) => {
    const suggest = (e.target as HTMLSelectElement).value === 'suggest';
    main
      .querySelectorAll<HTMLInputElement>('[data-learn-explicit]')
      .forEach((c) => (c.disabled = !suggest));
  });
  main.querySelectorAll<HTMLButtonElement>('[data-learn-auto-answer]').forEach((b) =>
    b.addEventListener('click', async () => {
      const on = b.dataset.learnAutoAnswer === 'on';
      try {
        await api('/api/learning/settings', {
          method: 'PUT',
          body: JSON.stringify({
            mode: health.mode,
            retentionDays: health.retentionDays,
            pausedProjects: health.pausedProjects,
            autoProjects: on,
          }),
        });
        toast(
          on
            ? 'Automatic learning from projects is on'
            : 'Automatic learning from projects stays off',
        );
      } catch (e) {
        toast(e instanceof Error ? e.message : String(e));
      }
      await feedback();
    }),
  );
  bindAutoStatus(health);
}
type EffectWeek = {
  week: string;
  prompts: number;
  sessions: number;
  corrections: number | null;
  recordedPrompts: number;
  lessons: number;
  repeats: number;
};
type BenchTask = {
  id: string;
  title: string;
  projectId: string;
  prompt: string;
  checks: Array<{kind: string; value: string}>;
  acceptance?: {command: string; holdoutDir: string | null};
};
type BenchResult = {
  taskId: string;
  agent: string;
  condition: 'with' | 'without';
  run: number;
  passed: number;
  total: number;
  failed: string[];
  error?: string;
  seconds: number;
};
type BenchRun = {
  id: string;
  status: string;
  createdAt: string;
  agents: string[];
  runs: number;
  taskIds: string[];
  planned: number;
  results: BenchResult[];
  error?: string;
};
let benchEditing: string | null = null;
let benchPoll: ReturnType<typeof setTimeout> | undefined;
const pct = (passed: number, total: number) => (total ? Math.round((passed / total) * 100) : null);
const pctText = (v: number | null) => (v === null ? '—' : v + '%');
type Adoption = {
  agent: string;
  workSessions?: number | null;
  coveredSessions?: number | null;
  sessions: number;
  prompts: number;
  loads: number;
  reviews: number;
  lessons: number;
  errors: number;
};
/** Share of work sessions that loaded styles, as a bar plus count; null before tool hooks recorded any. */
function sessionShare(covered: number, work: number) {
  const share = Math.round((covered / work) * 100);
  return `<meter class="effect-meter" min="0" max="100" low="50" optimum="100" value="${share}" aria-hidden="true"></meter><span class="${share < 50 ? 'bad' : ''}">${share}%</span> <span class="hint">${covered} of ${work}</span>`;
}
/** Per-agent use of the shared styles; a low share means that agent works without them. */
function adoptionTable(rows: Adoption[] = []) {
  if (!rows.length) {
    return empty(
      'No agent activity yet',
      'Connect an agent in Agent setup; its hooks record activity here.',
    );
  }
  const row = (a: Adoption) =>
    `<tr><td data-label="Agent"><strong>${esc(agentName(a.agent))}</strong></td><td data-label="Work sessions using styles">${a.workSessions ? sessionShare(a.coveredSessions || 0, a.workSessions) : '<span class="hint">No edits recorded yet</span>'}</td><td class="num" data-label="Style loads">${a.loads}</td><td class="num" data-label="Reviews">${a.reviews}</td><td class="num" data-label="Lessons sent">${a.lessons}</td><td class="num" data-label="Tool errors">${a.errors ? `<span class="bad">${a.errors}</span>` : 0}</td></tr>`;
  return `<div class="table-scroll"><table class="record-table effect-table"><thead><tr><th scope="col">Agent</th><th scope="col">Work sessions using styles</th><th scope="col" class="num">Style loads</th><th scope="col" class="num">Reviews</th><th scope="col" class="num">Lessons sent</th><th scope="col" class="num">Tool errors</th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table></div>`;
}
const weekLabel = (w: string) => w.replace(/^(\d{4})-(\d+)$/, 'Week $2, $1');
const correctionRate = (w: EffectWeek) =>
  w.corrections === null ? null : pct(w.corrections, w.recordedPrompts);
function weeksTable(weeks: EffectWeek[]) {
  if (!weeks.length) {
    return empty(
      'No agent prompts yet',
      'Connect an agent; prompts are counted through its hooks.',
    );
  }
  const row = (w: EffectWeek) => {
    const rate =
      w.corrections === null
        ? '<span class="hint">Not recorded</span>'
        : `${pctText(correctionRate(w))} <span class="hint">${w.corrections} of ${w.recordedPrompts}</span>`;
    return `<tr><td data-label="Week">${esc(weekLabel(w.week))}</td><td class="num" data-label="Prompts">${w.prompts}</td><td data-label="Corrections">${rate}</td><td class="num" data-label="Lessons captured">${w.lessons}</td><td class="num" data-label="Repeated lessons">${w.repeats ? `<span class="bad">${w.repeats}</span>` : 0}</td></tr>`;
  };
  return `<div class="table-scroll"><table class="record-table effect-table"><thead><tr><th scope="col">Week</th><th scope="col" class="num">Prompts</th><th scope="col">Corrections</th><th scope="col" class="num">Lessons captured</th><th scope="col" class="num">Repeated lessons</th></tr></thead><tbody>${[...weeks].reverse().map(row).join('')}</tbody></table></div>`;
}
const benchRate = (rows: BenchResult[]) =>
  pct(
    rows.reduce((n, r) => n + r.passed, 0),
    rows.reduce((n, r) => n + r.total, 0),
  );
/** Points gained with styles over without; null when either side has no scored answer. */
function benchGap(run: BenchRun, agent?: string, taskId?: string) {
  const pick = (condition: string) =>
    run.results.filter(
      (r) =>
        !r.error &&
        r.condition === condition &&
        (!agent || r.agent === agent) &&
        (!taskId || r.taskId === taskId),
    );
  const w = benchRate(pick('with')),
    wo = benchRate(pick('without'));
  return {
    w,
    wo,
    d: w === null || wo === null ? null : w - wo,
    misses: pick('with').flatMap((r) => r.failed),
  };
}
const gapTone = (d: number | null) => ({1: 'good', [-1]: 'bad'})[Math.sign(d ?? 0)] || '';
const gapText = (d: number | null) =>
  d === null ? '—' : `<b class="${gapTone(d)}">${d > 0 ? '+' : ''}${d} pts</b>`;
const checkKinds: Record<string, string> = {
  contains: 'Contains',
  absent: 'Leaves out',
  regex: 'Matches',
};
/** "regex: x" → kind word and the value, so a check reads as a sentence, not raw text. */
function checkText(label: string) {
  const [, kind = '', value = label] = /^(\w+): ([\s\S]*)$/.exec(label) || [];
  return `<span class="check-kind">${esc(checkKinds[kind] || kind)}</span> <code>${esc(value)}</code>`;
}
/** Missed checks for one side: "Passed", "Missed", or "Missed 2 of 3" when runs disagree. */
function checkCell(results: BenchResult[], label: string) {
  if (!results.length) {
    return '<span class="hint">No answer</span>';
  }
  const missed = results.filter((r) => r.failed.includes(label)).length;
  if (!missed) {
    return '<span class="good">Passed</span>';
  }
  return `<span class="bad">Missed${results.length > 1 ? ` ${missed} of ${results.length}` : ''}</span>`;
}
const benchBar = (label: string, rate: number | null, cls: string) =>
  `<span class="bench-bar ${cls}"><span>${label}</span>${rate === null ? '<span class="hint">No answer</span>' : `<meter min="0" max="100" value="${rate}" aria-label="${label} ${rate}%"></meter><b>${rate}%</b>`}</span>`;
/** Pass rate with and without styles, one expandable row per task and agent, from one comparison run. */
function benchSummary(run: BenchRun, tasks: BenchTask[], withDate = true) {
  const rows = run.taskIds
    .flatMap((id) =>
      run.agents.map((a) => {
        const task = tasks.find((t) => t.id === id);
        const g = benchGap(run, a, id);
        const side = (c: string) =>
          run.results.filter(
            (r) => !r.error && r.condition === c && r.agent === a && r.taskId === id,
          );
        const [withRuns, withoutRuns] = [side('with'), side('without')];
        // Checks as the task defines them now, plus any missed check since removed from it.
        const labels = [
          ...new Set([
            ...(task?.checks || []).map((c) => `${c.kind}: ${c.value}`),
            ...[...withRuns, ...withoutRuns].flatMap((r) => r.failed),
          ]),
        ];
        const checks = labels
          .map((l) => ({l, w: checkCell(withRuns, l), wo: checkCell(withoutRuns, l)}))
          // Checks where styles made a difference first.
          .sort((x, y) => Number(x.w === x.wo) - Number(y.w === y.wo));
        const missedWith = new Set(g.misses).size;
        let note = 'Every check passed with styles.';
        if (g.w === null) {
          note = 'No scored answer with styles; the calls failed.';
        } else if (missedWith) {
          note = `${missedWith} check${missedWith > 1 ? 's' : ''} missed with styles.`;
        }
        const table = labels.length
          ? `<table class="record-table bench-checks"><thead><tr><th scope="col">Check</th><th scope="col">With styles</th><th scope="col">Without</th></tr></thead><tbody>${checks.map((c) => `<tr><td data-label="Check">${checkText(c.l)}</td><td data-label="With styles">${c.w}</td><td data-label="Without">${c.wo}</td></tr>`).join('')}</tbody></table>`
          : '';
        return `<details class="bench-row"><summary><span class="bench-task"><strong>${esc(task?.title || 'Deleted task')}</strong>${run.agents.length > 1 ? ` <span class="hint">${esc(agentName(a))}</span>` : ''}</span><span class="bench-bars">${benchBar('With styles', g.w, 'with')}${benchBar('Without', g.wo, 'without')}</span><span class="bench-diff">${gapText(g.d)}</span></summary><div class="bench-body"><p class="hint">${note}</p>${table}</div></details>`;
      }),
    )
    .join('');
  const errors = run.results.filter((r) => r.error);
  const meta = [
    withDate ? esc(formatTime(run.createdAt)) : '',
    run.agents.map(agentName).join(', '),
    `${run.runs} run${run.runs > 1 ? 's' : ''} per task`,
    `${run.results.length - errors.length} of ${run.planned} calls answered`,
    run.status === 'ready' ? '' : esc(run.status),
  ].filter(Boolean);
  const status =
    run.status === 'running'
      ? `<p class="hint" aria-live="polite">Running · ${run.results.length} of ${run.planned} agent calls done <button class="link-btn" data-bench-stop="${esc(run.id)}">Stop</button></p>`
      : `<p class="hint">${meta.join(' · ')}</p>`;
  const errorNote = errors.length
    ? `<p class="bench-warning" role="status">${errors.length} call${errors.length > 1 ? 's' : ''} failed, so some tasks show no answer. ${esc(errors[0].error || '')}</p>`
    : '';
  return `${status}${errorNote}<div class="bench-list"><div class="bench-head" aria-hidden="true"><span>Task</span><span>Checks passed</span><span>Difference</span></div>${rows}</div>`;
}
function benchTaskForm(task: BenchTask | null, projects: ProjectConfig[]) {
  const checks = task ? task.checks.map((c) => `${c.kind}: ${c.value}`).join('\n') : '';
  return `<form id="benchTaskForm" class="effect-task-form"><h3>${task ? 'Edit task' : 'New task'}</h3><div class="effect-form-grid"><div class="field"><label for="benchTitle">Title</label><input id="benchTitle" name="title" required maxlength="150" value="${esc(task?.title || '')}"></div><div class="field"><label for="benchProject">Project whose styles it tests</label><select id="benchProject" name="projectId" required>${projects.map((p) => `<option value="${esc(p.id)}"${p.id === task?.projectId ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div></div><div class="field"><label for="benchPrompt">Prompt — a real request from your work</label><textarea id="benchPrompt" name="prompt" rows="4" required maxlength="20000">${esc(task?.prompt || '')}</textarea></div><div class="field"><label for="benchChecks">Checks, one per line</label><textarea id="benchChecks" name="checks" rows="4" aria-describedby="benchChecksHelp" placeholder="contains: <html&#10;absent: TODO&#10;regex: flowchart|sequenceDiagram">${esc(checks)}</textarea><p class="hint" id="benchChecksHelp">Start each line with <code>contains:</code>, <code>absent:</code> or <code>regex:</code>; matching ignores case. Check what your styles ask for. Optional for repository tasks.</p></div><fieldset class="field"><legend>Repository task (optional): judge the code, not the answer</legend><div class="effect-form-grid"><div class="field"><label for="benchAcceptance">Acceptance command</label><input id="benchAcceptance" name="acceptanceCommand" maxlength="500" placeholder="npm test" value="${esc(task?.acceptance?.command || '')}" aria-describedby="benchRepoHelp"></div><div class="field"><label for="benchHoldout">Hold-out folder</label><input id="benchHoldout" name="holdoutDir" placeholder="/Users/me/holdout/orders" value="${esc(task?.acceptance?.holdoutDir || '')}" aria-describedby="benchRepoHelp"></div></div><p class="hint" id="benchRepoHelp">With a command, every call works in a fresh git worktree of the project's linked repository at its last commit: with styles uses your normal hooks and Personal Brain, without turns them off. The command decides pass or fail; with a hold-out folder it runs again with <code>HOLDOUT_DIR</code> set, and the agent never sees those tests.</p></fieldset><p class="bad" id="benchTaskError" role="alert"></p><div class="row-actions"><button type="submit" class="button primary small">${task ? 'Save task' : 'Add task'}</button><button type="button" class="button ghost small" data-bench-cancel-edit>Cancel</button></div></form>`;
}
let effectTab: 'agents' | 'daily' | 'compare' = 'agents';
async function effectiveness() {
  clearTimeout(benchPoll);
  const [data, projects] = await Promise.all([
    api<{
      weeks: EffectWeek[];
      adoption?: Adoption[];
      tasks: BenchTask[];
      runs: BenchRun[];
    }>('/api/effectiveness'),
    api<ProjectConfig[]>('/api/projects'),
  ]);
  if (active !== 'effectiveness') {
    return;
  }
  const {weeks, adoption = [], tasks, runs} = data;
  const latest = runs[0];
  const running = latest?.status === 'running';
  const projectName = (id: string) => projects.find((p) => p.id === id)?.name || 'Removed project';

  // Summary: one number per question the page answers.
  const work = adoption.reduce((n, a) => n + (a.workSessions || 0), 0),
    covered = adoption.reduce((n, a) => n + (a.coveredSessions || 0), 0);
  const recorded = weeks.filter((w) => w.corrections !== null);
  const [thisWeek, lastWeek] = [recorded.at(-1), recorded.at(-2)];
  const repeats = weeks.reduce((n, w) => n + w.repeats, 0);
  const gap = latest ? benchGap(latest).d : null;
  const metric = (title: string, value: string, note: string, tone = '') =>
    `<div class="card trace-metric"><div class="trace-metric-top"><span>${esc(title)}</span></div><b class="${tone}">${value}</b><small>${note}</small></div>`;
  const summary = `<section class="trace-metrics effect-metrics" aria-label="Summary">${[
    metric(
      'Work sessions using styles',
      work ? pctText(pct(covered, work)) : '—',
      work ? `${covered} of ${work} sessions with edits, last 14 days` : 'No edits recorded yet',
      work && covered / work < 0.5 ? 'bad' : '',
    ),
    metric(
      'Corrections',
      thisWeek ? pctText(correctionRate(thisWeek)) : '—',
      thisWeek
        ? `of prompts in ${esc(weekLabel(thisWeek.week))}${lastWeek ? ` · ${pctText(correctionRate(lastWeek))} the week before` : ''}`
        : 'Not recorded yet',
    ),
    metric(
      'Repeated lessons',
      String(repeats),
      repeats ? 'Approved lessons the agent broke again' : 'No approved lesson broken again',
      repeats ? 'bad' : '',
    ),
    metric(
      'With vs without styles',
      gap === null ? '—' : `${gap > 0 ? '+' : ''}${gap} pts`,
      latest ? `Latest comparison, ${esc(formatTime(latest.createdAt))}` : 'No comparison yet',
      gapTone(gap),
    ),
  ].join('')}</section>`;

  const tabs = `<nav class="project-tabs" aria-label="Effectiveness sections">${(
    [
      ['agents', 'Agents'],
      ['daily', 'Daily work'],
      ['compare', 'With vs without'],
    ] as const
  )
    .map(
      ([key, title]) =>
        `<a href="#/effectiveness${key === 'agents' ? '' : '?tab=' + key}" ${effectTab === key ? 'aria-current="page"' : ''}>${title}</a>`,
    )
    .join('')}</nav>`;

  let body: string;
  if (effectTab === 'agents') {
    body = `<section class="card panel"><div class="panel-head"><div><h2>Styles in use, by agent</h2><p class="hint">Last 14 days. A work session is one where the agent edited files; it should load your styles in most of them.</p></div></div>${adoptionTable(adoption)}</section>`;
  } else if (effectTab === 'daily') {
    body = `<section class="card panel"><div class="panel-head"><div><h2>Daily work</h2><p class="hint">Corrections are prompts that state a lasting preference ("always…", "next time…", "don't…"); they should fall as styles cover more. A repeated lesson means an approved style is not being followed.</p></div></div>${weeksTable(weeks)}</section>`;
  } else {
    const editing =
      benchEditing === 'new' ? null : tasks.find((t) => t.id === benchEditing) || null;
    const form = benchEditing ? benchTaskForm(editing, projects) : '';
    const taskRows = tasks
      .map(
        (t) =>
          `<tr><td data-label="Include"><input type="checkbox" data-bench-task="${esc(t.id)}" checked aria-label="Include ${esc(t.title)}"></td><td data-label="Task"><strong>${esc(t.title)}</strong></td><td data-label="Project">${esc(projectName(t.projectId))}</td><td class="num" data-label="Checks">${t.acceptance ? `Repository${t.checks.length ? ` + ${t.checks.length}` : ''}` : t.checks.length}</td><td><div class="row-actions">${iconAction('edit', 'Edit ' + t.title, `data-bench-edit="${esc(t.id)}"`)}${iconAction('remove', 'Delete ' + t.title, `data-bench-delete="${esc(t.id)}"`)}</div></td></tr>`,
      )
      .join('');
    const runBar = `<div class="effect-run-bar"><fieldset class="inline-field"><legend class="sr-only">Agents</legend><span class="effect-run-label">Agents</span><label class="inline-check"><input type="checkbox" data-bench-agent="codex" checked> Codex</label><label class="inline-check"><input type="checkbox" data-bench-agent="claude" checked> Claude</label></fieldset><label class="inline-field effect-run-label">Runs per task<select id="benchRuns">${[1, 2, 3, 4, 5].map((n) => `<option${n === 3 ? ' selected' : ''}>${n}</option>`).join('')}</select></label><button class="button primary" data-action="bench-run"${running ? ' disabled' : ''}>Run comparison</button><span class="hint" id="benchPlanned" aria-live="polite"></span></div><p class="hint">Uses your Codex or Claude account. Each run answers every task twice: with the project styles and without. Three runs per task smooth out answers that vary.</p>`;
    const tasksBlock = tasks.length
      ? `<div class="table-scroll"><table class="record-table effect-table"><thead><tr><th scope="col"><span class="sr-only">Include</span></th><th scope="col">Task</th><th scope="col">Project</th><th scope="col" class="num">Checks</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>${taskRows}</tbody></table></div>${runBar}`
      : empty(
          'No tasks yet',
          'Add 5–20 real requests from your work, each with checks for what your styles ask for.',
        );
    const older = runs
      .slice(1)
      .map(
        (r) =>
          `<details class="effect-older"><summary>${esc(formatTime(r.createdAt))} · ${r.agents.map(agentName).join(', ')} · ${r.taskIds.length} task${r.taskIds.length > 1 ? 's' : ''} · ${gapText(benchGap(r).d)}</summary>${benchSummary(r, tasks, false)}</details>`,
      )
      .join('');
    body = `<section class="card panel"><div class="panel-head"><div><h2>Latest result</h2><p class="hint">Share of checks passed by the same task, answered with and without your styles.</p></div></div>${latest ? benchSummary(latest, tasks) : empty('No comparison yet', 'Choose tasks below and run a comparison.')}${older ? `<h3 class="space-top-18">Earlier comparisons</h3>${older}` : ''}</section><section class="card panel"><div class="panel-head"><div><h2>Tasks</h2><p class="hint">Select the tasks to compare.</p></div>${benchEditing ? '' : '<button class="button ghost small" data-bench-add>＋ New task</button>'}</div>${form}${tasksBlock}</section>`;
  }
  layout(
    'Effectiveness',
    'Is Personal Brain making AI output better? Agent use, corrections in daily work, and the same tasks with and without your styles.',
    '',
    summary + tabs + body,
  );
  const planned = () => {
    const out = document.getElementById('benchPlanned');
    if (!out) {
      return;
    }
    const n =
      main.querySelectorAll('[data-bench-task]:checked').length *
      main.querySelectorAll('[data-bench-agent]:checked').length *
      Number(($('benchRuns') as HTMLSelectElement).value) *
      2;
    out.textContent = `${n} agent call(s)${n > 60 ? ' — the limit is 60' : ''}`;
    main.querySelector<HTMLButtonElement>('[data-action="bench-run"]')!.disabled =
      running || n === 0 || n > 60;
  };
  planned();
  main
    .querySelectorAll('[data-bench-task], [data-bench-agent], #benchRuns')
    .forEach((el) => el.addEventListener('change', planned));
  document.getElementById('benchTaskForm')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const form = new FormData(ev.target as HTMLFormElement);
    const id = benchEditing === 'new' ? null : benchEditing;
    try {
      await api(id ? `/api/bench/tasks/${id}` : '/api/bench/tasks', {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify({
          title: form.get('title'),
          projectId: form.get('projectId'),
          prompt: form.get('prompt'),
          checks: form.get('checks'),
          acceptanceCommand: form.get('acceptanceCommand'),
          holdoutDir: form.get('holdoutDir'),
        }),
      });
      benchEditing = null;
      toast('Task saved');
      await effectiveness();
    } catch (e) {
      $('benchTaskError').textContent = e instanceof Error ? e.message : String(e);
    }
  });
  if (running) {
    benchPoll = setTimeout(() => void effectiveness(), 3000);
  }
}
async function benchClick(button: HTMLElement) {
  const d = button.dataset;
  if (d.benchEdit || d.benchAdd !== undefined) {
    benchEditing = d.benchEdit || 'new';
    await effectiveness();
    $('benchTitle').focus();
  } else if (d.benchCancelEdit !== undefined) {
    benchEditing = null;
    await effectiveness();
  } else if (d.benchDelete) {
    if (confirm('Delete this task? Past comparison results keep its scores.')) {
      await api(`/api/bench/tasks/${d.benchDelete}`, {method: 'DELETE'});
      await effectiveness();
    }
  } else if (d.benchStop) {
    await api(`/api/bench/runs/${d.benchStop}/cancel`, {method: 'POST', body: '{}'});
    await effectiveness();
  } else if (d.action === 'bench-run') {
    const values = (sel: string, key: string) =>
      Array.from(main.querySelectorAll<HTMLInputElement>(sel + ':checked')).map(
        (i) => i.dataset[key]!,
      );
    await api('/api/bench/runs', {
      method: 'POST',
      body: JSON.stringify({
        taskIds: values('[data-bench-task]', 'benchTask'),
        agents: values('[data-bench-agent]', 'benchAgent'),
        runs: Number(($('benchRuns') as HTMLSelectElement).value),
      }),
    });
    toast('Comparison started');
    await effectiveness();
  } else {
    return false;
  }
  return true;
}
const OBLIGATION_ERROR = 'Proposal drops mandatory statements';
const CONFLICT_ERROR = 'Resolve conflicting guidance';
/** Sends a decision; dropped statements and analyzer conflicts each need one confirmation. */
async function decideInboxItem(
  id: string,
  decision: string,
  scope?: string,
  edit?: {content: string; conflictResolution?: string},
  projectId?: string,
) {
  const body: Record<string, unknown> = {decision, scope, projectId, ...edit};
  for (;;) {
    try {
      return await api(`/api/feedback/${id}/decision`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (
        message.startsWith(OBLIGATION_ERROR) &&
        !body.acknowledgeRemovals &&
        confirm(message + '\n\nApply anyway?')
      ) {
        body.acknowledgeRemovals = true;
      } else if (
        message.startsWith(CONFLICT_ERROR) &&
        !body.conflictResolution &&
        confirm('This proposal has conflicting guidance (listed on the card).\n\nApply it anyway?')
      ) {
        body.conflictResolution = 'Applied after reviewing the listed conflicts.';
      } else {
        throw e;
      }
    }
  }
}
async function applyEditedProposal(form: HTMLFormElement) {
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const error = form.querySelector<HTMLElement>('[data-proposal-error]')!;
  const data = new FormData(form);
  button.disabled = true;
  error.textContent = '';
  try {
    await decideInboxItem(form.dataset.proposalForm!, 'accept', undefined, {
      content: String(data.get('content') || ''),
      conflictResolution: String(data.get('conflictResolution') || '').trim() || undefined,
    });
    toast('Edited proposal applied');
    await feedback();
  } catch (e) {
    error.textContent = e instanceof Error ? e.message : String(e);
    error.focus();
  } finally {
    button.disabled = false;
  }
}
async function bulkInbox(kind: string) {
  const selected = Array.from(
    document.querySelectorAll<HTMLInputElement>('[data-inbox-select]:checked'),
  );
  const blocked =
    kind === 'accept' ? selected.filter((i) => i.dataset.inboxBlocked === 'true').length : 0;
  const ids = selected
    .filter((i) => kind !== 'accept' || i.dataset.inboxBlocked !== 'true')
    .map((i) => i.dataset.inboxSelect!);
  if (!ids.length) {
    throw new Error(
      blocked
        ? 'Selected proposals need individual review. Apply them one at a time.'
        : 'Select items first',
    );
  }
  const results = await api<Array<{ok: boolean; error?: string}>>('/api/feedback/bulk', {
    method: 'POST',
    body: JSON.stringify({ids, decision: kind}),
  });
  const failed = results.filter((r) => !r.ok);
  toast(
    failed.length
      ? `${results.length - failed.length} done, ${failed.length} failed: ${failed[0].error}`
      : `${results.length} item(s) ${kind === 'accept' ? 'applied' : 'dismissed'}${blocked ? `; ${blocked} blocked proposal(s) skipped — review individually` : ''}`,
  );
  await feedback();
}
async function activity() {
  const records =
    await api<Array<{action: string; target: string; detail: string; createdAt: string}>>(
      '/api/audit',
    );
  layout(
    'Activity & Versioning',
    'Every edit creates a new revision. Review activity and restore past versions from the library.',
    '',
    `<div class="card panel"><h2>Recent activity ${infoButton('history')}</h2>${
      pageItems(records)
        .map(
          (r) =>
            `<div class="activity-line"><span class="activity-icon">↺</span><div class="activity-text"><b>${esc(r.action)} · ${esc(r.detail)}</b><p>${esc(r.target)}</p></div><span class="activity-time">${esc(formatTime(r.createdAt))}</span></div>`,
        )
        .join('') || empty('No activity', 'Create a record to start your revision history')
    }${pagination(records.length)}</div>`,
  );
}

type TraceEntry = {
  id: string;
  occurredAt: string;
  runId: string;
  agent: string;
  channel: string;
  eventType: string;
  outcome: string;
  recordIds: string[];
  recordVersions: Record<string, number>;
  metadata: Record<string, unknown>;
  demo: boolean;
};
type TraceStats = {
  estimatedContextTokens?: number;
  tokenUsageNote?: string;
  events: number;
  startup: number;
  promptMatches: number;
  discovery: number;
  retrieval: number;
  reviews: number;
  feedback: number;
  styles?: StyleUsage[];
  note: string;
};
type StyleUsage = {
  recordId: string;
  title: string | null;
  kind: string | null;
  version: number | null;
  loaded: number;
  byAgent: Record<string, number>;
  sessions: number;
  offered: number;
  reviewed: number;
  lastUsed: string | null;
};
let traceStylesAll = false;
function styleUsagePanel(styles: StyleUsage[]) {
  const shown = traceStylesAll ? styles : styles.slice(0, 10);
  const body = shown
    .map((s) => {
      const agents = Object.entries(s.byAgent)
        .sort((a, b) => b[1] - a[1])
        .map(
          ([a, n], i, all) =>
            `<span class="nowrap">${esc(agentName(a))} ${n}${i < all.length - 1 ? ' ·' : ''}</span>`,
        )
        .join(' ');
      return `<tr><td><button class="link-btn" data-trace-record="${esc(s.recordId)}" title="Show this style's events">${esc(s.title || 'Deleted record ' + s.recordId.slice(0, 8))}</button>${s.kind ? ` <small class="hint">${esc(s.kind)}${s.version ? ' · v' + s.version : ''}</small>` : ''}</td><td class="num" data-label="Loaded"><b>${s.loaded}</b></td><td data-label="By agent">${agents || '—'}</td><td class="num" data-label="Sessions">${s.sessions}</td><td class="num" data-label="Offered">${s.offered}${s.offered ? `<small class="hint nowrap" title="Loads as a share of hook offers; low means the style is offered for tasks it does not fit"> · ${Math.min(100, Math.round((100 * s.loaded) / s.offered))}% loaded</small>` : ''}</td><td class="num" data-label="Reviewed">${s.reviewed}</td><td class="nowrap" data-label="Last loaded">${s.lastUsed ? esc(formatTime(s.lastUsed)) : '—'}</td></tr>`;
    })
    .join('');
  return `<section class="card panel space-top-18"><div class="panel-head"><div><h2>Style usage ${infoButton('trace_styles')}</h2><p>Most loaded first. Counts cover the selected project, all time.</p></div>${styles.length > 10 ? `<button class="button ghost small" data-action="trace-styles-toggle">${traceStylesAll ? 'Show top 10' : `Show all ${styles.length}`}</button>` : ''}</div>
    ${styles.length ? `<div class="table-scroll"><table class="record-table style-usage"><thead><tr><th scope="col">Style</th><th scope="col" class="num">Loaded</th><th scope="col">By agent</th><th scope="col" class="num">Sessions</th><th scope="col" class="num">Offered</th><th scope="col" class="num">Reviewed</th><th scope="col">Last loaded</th></tr></thead><tbody>${body}</tbody></table></div>` : empty('No style usage recorded yet', 'Counts appear when agents load styles through Personal Brain')}
  </section>`;
}
// Project comparisons run automatically on the server; the Learning page only shows their state.
let learnPoll: ReturnType<typeof setTimeout> | undefined;
type RunSummary = {
  id: string;
  agent: string;
  status: string;
  createdAt: string;
  projectIds?: string[];
  proposals?: number;
  error?: string;
};
const agentName = (a: string) =>
  ({claude: 'Claude', codex: 'Codex', opencode: 'OpenCode', chatgpt: 'ChatGPT'})[a] || a;
function elapsed(from: string) {
  const s = Math.max(0, Math.round((Date.now() - new Date(from).getTime()) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}
let traceProject = 'all',
  traceAgent = 'all',
  traceChannel = 'all',
  traceRecord = 'all',
  traceRun = '',
  traceDemo = false;
function traceQuery() {
  const query = new URLSearchParams({
    limit: '300',
    projectId: traceProject,
    agent: traceAgent,
    channel: traceChannel,
  });
  if (traceRun) {
    query.set('runId', traceRun);
  }
  if (traceRecord !== 'all') {
    query.set('recordId', traceRecord);
  }
  if (traceDemo) {
    query.set('demo', '1');
  }
  return query.toString();
}
let traceTab: 'timeline' | 'styles' = 'timeline';
let traceTimer: ReturnType<typeof setTimeout> | undefined,
  traceLive = true;
async function traceExplorer() {
  clearTimeout(traceTimer);
  const [stats, events, projects] = await Promise.all([
    api<TraceStats>(`/api/trace/stats?projectId=${encodeURIComponent(traceProject)}`),
    api<TraceEntry[]>(`/api/trace?${traceQuery()}`),
    api<ProjectConfig[]>('/api/projects'),
  ]);
  const traceItems =
    traceProject !== 'all' && traceProject !== 'unscoped'
      ? await api<RecordItem[]>(`/api/projects/${encodeURIComponent(traceProject)}/resolved`)
      : items;
  const recordOptions = [...traceItems]
    .sort((a, b) => a.title.localeCompare(b.title))
    .map(
      (r) =>
        `<option value="${esc(r.id)}" ${traceRecord === r.id ? 'selected' : ''}>${esc(r.title)} — ${esc(r.kind)}</option>`,
    )
    .join('');
  const kpi = [
    [
      stats.startup,
      'Startup injections',
      'trace_startup',
      'How often a session startup hook emitted baseline context',
    ],
    [
      stats.promptMatches,
      'Task matches',
      'trace_prompt',
      'How often a task hook emitted relevant instructions',
    ],
    [
      stats.estimatedContextTokens ?? 0,
      'Estimated context tokens',
      'trace_tokens',
      'All recorded hooks · characters ÷ 4, not AI usage or billing',
    ],
    [
      stats.discovery,
      'Discovery calls',
      'trace_discovery',
      'MCP search calls made by connected agents',
    ],
    [
      stats.retrieval,
      'Instruction loads',
      'trace_loads',
      'Full record retrieval calls through the MCP',
    ],
    [
      stats.reviews,
      'Review calls',
      'trace_reviews',
      'Submitted artifact text validations through the MCP',
    ],
  ];
  const reverse = traceRecord !== 'all' ? traceItems.find((r) => r.id === traceRecord) : null;
  const rows = pageItems(events)
    .map((e) => {
      const refs = e.recordIds
        .slice(0, 12)
        .map((id) => {
          const item = traceItems.find((x) => x.id === id);
          return `<span class="trace-ref" title="Version at time of call">${esc(item?.title || id.slice(0, 8))} <small>v${esc(e.recordVersions?.[id] || '?')}</small></span>`;
        })
        .join('');
      const meta = Object.entries({
        ...e.metadata,
        ...(typeof e.metadata?.contextChars === 'number'
          ? {estimatedContextTokens: Math.ceil(e.metadata.contextChars / 4)}
          : {}),
      })
        .filter(([k]) => k !== 'complianceReport')
        .map(([k, v]) => `<span><b>${esc(k)}</b> ${esc(v)}</span>`)
        .join('');
      return `<article class="trace-event ${e.demo ? 'trace-demo' : ''}">
      <div class="trace-rail"><span class="trace-dot ${esc(e.channel)}${/error|fail|denied|reject/i.test(e.outcome) ? ' bad' : ''}"></span></div>
      <div class="trace-body">
        <div class="trace-heading"><div><span class="chip ${esc(e.channel)}">${esc(e.channel)}</span><b>${esc(e.eventType)}</b>${e.demo ? '<span class="trace-tag">DEMO ONLY</span>' : ''}</div><time>${esc(formatTime(e.occurredAt))}</time></div>
        <div class="trace-sub"><span class="tag">${esc(projects.find((p) => p.id === e.metadata?.projectId)?.name || 'No project')}</span><span class="agent-label">${esc(agentName(e.agent))}</span><span class="trace-outcome ${/error|fail|denied|reject/i.test(e.outcome) ? 'bad' : 'ok'}">${esc(e.outcome)}</span>${traceRun === e.runId ? `<code>${esc(e.runId)}</code>` : `<button class="link-btn trace-session" data-trace-run="${esc(e.runId)}" title="Show only this session">${esc(e.runId)}</button>`}</div>
        ${refs ? `<div class="trace-refs">${refs}</div>` : ''}
        <details><summary>Details</summary><h4>Request</h4><pre>${esc(JSON.stringify({event: e.eventType, sessionId: e.runId, tool: e.metadata.tool, domain: e.metadata.domain, taskCharacters: e.metadata.promptChars}, null, 2))}</pre><h4>Response</h4><pre>${esc(JSON.stringify({outcome: e.outcome, recordIds: e.recordIds, recordVersions: e.recordVersions, resultCount: e.metadata.resultCount, checkCount: e.metadata.checkCount, passed: e.metadata.passed, reviewStatus: e.metadata.reviewStatus, evidenceCount: e.metadata.evidenceCount}, null, 2))}</pre><h4>Recorded evidence</h4><div class="trace-metadata">${meta || 'No metadata was captured'}</div><p class="hint">Metadata only; request and response bodies were not recorded.</p></details>
      </div>
    </article>`;
    })
    .join('');
  const select = (id: string, label: string, opts: string, cls = '') =>
    `<label${cls ? ` class="${cls}"` : ''}>${label}<select id="${id}">${opts}</select></label>`;
  const projectSelect = select(
    'traceProject',
    'Project',
    `<option value="all">All projects</option><option value="unscoped" ${traceProject === 'unscoped' ? 'selected' : ''}>No project</option>${projects.map((p) => `<option value="${esc(p.id)}" ${traceProject === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}`,
  );
  const nav = `<nav class="project-tabs" aria-label="Trace sections">${(
    [
      ['timeline', 'Event timeline'],
      ['styles', `Style usage${stats.styles?.length ? ` (${stats.styles.length})` : ''}`],
    ] as const
  )
    .map(([key, title]) => {
      const q = new URLSearchParams(currentRoute().split('?')[1] || '');
      if (key === 'styles') {
        q.set('tab', 'styles');
      } else {
        q.delete('tab');
      }
      return `<a href="#/trace?${esc(q.toString())}" ${traceTab === key ? 'aria-current="page"' : ''}>${title}</a>`;
    })
    .join('')}</nav>`;
  const timeline = `<section class="card panel trace-results">
      <div class="panel-head"><div><h2>Observed event timeline ${infoButton('trace_timeline')}</h2><p class="hint">Newest first. ${events.length} events match the filters below.</p></div><div class="row-actions"><label class="inline-check"><input type="checkbox" id="traceLive" ${traceLive ? 'checked' : ''} /> Live updates</label><span class="hint" id="traceUpdated" role="status">${traceLive ? 'Checked ' + new Date().toLocaleTimeString() : 'Paused'}</span><button class="button ghost small" data-action="trace-refresh">Refresh</button><button class="button soft small" data-action="trace-export">Export JSON</button></div></div>
      <div class="trace-controls trace-filters">${select('traceAgent', 'Agent', `<option value="all">All agents</option>${['claude', 'codex', 'opencode', 'chatgpt', 'unknown'].map((a) => `<option value="${a}" ${traceAgent === a ? 'selected' : ''}>${esc(agentName(a))}</option>`).join('')}`)}${select('traceChannel', 'Channel', `<option value="all">All channels</option>${['hook', 'mcp'].map((a) => `<option value="${a}" ${traceChannel === a ? 'selected' : ''}>${a === 'mcp' ? 'MCP' : 'Hook'}</option>`).join('')}`)}${select('traceRecord', 'Style or skill', `<option value="all">All styles and skills</option>${recordOptions}`)}<label class="filter-session">Session ID<input id="traceRun" value="${esc(traceRun)}" placeholder="All sessions" /></label></div>
      ${reverse ? `<div class="notice"><b>Reverse trace active:</b> ${esc(reverse.title)} — current v${reverse.version}. Event badges show the version recorded at emission, which can differ from the current version.</div>` : ''}
      <div class="trace-timeline">${rows || empty('No matching trace events', 'Run Claude, Codex, OpenCode or ChatGPT with Personal Brain connected; their calls appear here')}</div>${pagination(events.length)}
    </section>`;
  const styleTab = styleUsagePanel(stats.styles || []);
  // The project is the page scope: it sets the totals and both tabs. Timeline filters only narrow the list.
  const scopeName =
    {all: 'all projects', unscoped: 'events with no project'}[traceProject] ||
    projects.find((p) => p.id === traceProject)?.name ||
    'this project';
  const scope = `<div class="trace-scope trace-controls">${projectSelect}<p class="hint">Totals below cover ${esc(scopeName)}, all time. Timeline filters don't change them.</p></div>`;
  layout(
    'Trace Explorer',
    'Inspect observed style retrieval and review activity by project.',
    '',
    `${scope}<section class="trace-metrics" aria-label="Totals for ${esc(scopeName)}">${kpi.map(([value, title, key, description]) => `<div class="card trace-metric"><div class="trace-metric-top"><span>${esc(title)}</span>${infoButton(String(key))}</div><b>${Number(value).toLocaleString()}</b><small>${esc(description)}</small></div>`).join('')}</section>${nav}${traceTab === 'styles' ? styleTab : timeline}`,
  );
  $('traceLive')?.addEventListener('change', () => {
    traceLive = ($('traceLive') as HTMLInputElement).checked;
    $('traceUpdated').textContent = traceLive ? 'Live' : 'Paused';
  });
  // Live timeline: poll quietly and re-render only when the visible result set changed.
  // Pauses while the user reads an expanded event, edits a filter, pages back or hides the tab.
  const shown = events.map((e) => e.id).join(',');
  const tick = async () => {
    if (active !== 'trace') {
      return;
    }
    const busy =
      !traceLive ||
      document.hidden ||
      page !== 1 ||
      !!main.querySelector('.trace-timeline details[open]') ||
      !!document.activeElement?.closest('.trace-controls');
    if (!busy) {
      try {
        const latest = await api<TraceEntry[]>(`/api/trace?${traceQuery()}`);
        if (active !== 'trace') {
          return;
        }
        if (latest.map((e) => e.id).join(',') !== shown) {
          const y = window.scrollY;
          await traceExplorer();
          window.scrollTo(0, y);
          return;
        }
        const label = document.getElementById('traceUpdated');
        if (label) {
          label.textContent = 'Checked ' + new Date().toLocaleTimeString();
        }
      } catch {
        /* Keep the current timeline; the next tick retries. */
      }
    }
    traceTimer = setTimeout(tick, 5000);
  };
  traceTimer = setTimeout(tick, 5000);
  document.querySelectorAll<HTMLButtonElement>('[data-trace-record]').forEach((button) =>
    button.addEventListener('click', async () => {
      page = 1;
      traceRecord = button.dataset.traceRecord!;
      traceTab = 'timeline';
      updateUrl();
      await traceExplorer();
      document.querySelector('.trace-results')?.scrollIntoView({block: 'start'});
    }),
  );
  main.querySelectorAll<HTMLButtonElement>('[data-trace-run]').forEach((button) =>
    button.addEventListener('click', async () => {
      page = 1;
      traceRun = button.dataset.traceRun!;
      updateUrl();
      await traceExplorer();
    }),
  );
  for (const id of ['traceProject', 'traceAgent', 'traceChannel', 'traceRecord', 'traceRun']) {
    $(id)?.addEventListener('change', async () => {
      page = 1;
      const value = (key: string, current: string) =>
        ($(key) as HTMLInputElement | null)?.value.trim() ?? current;
      const changedProject = traceProject !== value('traceProject', traceProject);
      traceProject = value('traceProject', traceProject);
      traceAgent = value('traceAgent', traceAgent);
      traceChannel = value('traceChannel', traceChannel);
      traceRun = changedProject ? '' : value('traceRun', traceRun);
      traceRecord = changedProject ? 'all' : value('traceRecord', traceRecord);
      updateUrl();
      await traceExplorer();
    });
  }
}

function showEditorTab(index: number, focus = false) {
  document.querySelectorAll<HTMLButtonElement>('#editor [data-editor-tab]').forEach((button) => {
    const selected = Number(button.dataset.editorTab) === index;
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
    if (selected && focus) {
      button.focus();
    }
  });
  for (let i = 0; i < 4; i++) {
    $('editPanel' + i).hidden = i !== index;
  }
}
function filterEditorLinks() {
  const query = ($('editRequiredSearch') as HTMLInputElement).value.trim().toLowerCase();
  let visible = 0;
  document.querySelectorAll<HTMLElement>('#editRequired .dependency-choice').forEach((row) => {
    row.hidden = !(row.textContent || '').toLowerCase().includes(query);
    if (!row.hidden) {
      visible++;
    }
    const mode = row.querySelector<HTMLSelectElement>('select.link-mode')?.value || '';
    const when = row.querySelector<HTMLElement>('.link-when');
    if (when) {
      when.hidden = mode !== 'conditional';
    }
  });
  const modes = editorLinks();
  $('editRequiredCount').textContent =
    `${visible} matching styles · ${modes.required.length} always · ${modes.conditional.length} only when`;
  linkSummary();
}
// What the edited style pulls in, conditionally pulls in, and who pulls it in.
let editorLinkContext: {usedBy: string} = {usedBy: ''};
const LINK_ACTIVITIES = `<datalist id="linkActivities">${['analyze', 'research', 'architecture', 'design', 'plan', 'implement', 'refactor', 'test', 'review', 'document', 'release', 'operate'].map((a) => `<option value="${a}"></option>`).join('')}</datalist>`;
const linkList = (v: string) =>
  v
    .split(',')
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
/** The links chosen in the editor: always (required) and only-when (conditional). */
function editorLinks() {
  const required: string[] = [];
  const conditional: Array<{recordId: string; when: Record<string, unknown>; title: string}> = [];
  document.querySelectorAll<HTMLElement>('#editRequired .dependency-choice').forEach((row) => {
    const select = row.querySelector<HTMLSelectElement>('select.link-mode');
    const id = select?.dataset?.linkId;
    if (!select || !id) {
      return;
    }
    if (select.value === 'required') {
      required.push(id);
    } else if (select.value === 'conditional') {
      // Keep conditions this form does not show (formats, frameworks, targets).
      const kept = JSON.parse(row.dataset.when || '{}') as Record<string, unknown>;
      const activities = linkList(
        row.querySelector<HTMLInputElement>('[data-when="activities"]')!.value,
      );
      const languages = linkList(
        row.querySelector<HTMLInputElement>('[data-when="languages"]')!.value,
      );
      const when: Record<string, unknown> = {...kept};
      delete when.activities;
      delete when.languages;
      conditional.push({
        recordId: id,
        title: row.querySelector('strong')?.textContent || id,
        when: {
          ...when,
          ...(activities.length ? {activities} : {}),
          ...(languages.length ? {languages} : {}),
        },
      });
    }
  });
  return {required, conditional};
}
const whenText = (w: Record<string, unknown>) =>
  Object.entries(w)
    .map(([k, v]) => `${k === 'activities' ? 'when' : 'for'} ${(v as string[]).join('/')}`)
    .join(', ') || 'condition not set';
function linkSummary() {
  const box = document.getElementById('editLinkSummary');
  if (!box) {
    return;
  }
  const links = editorLinks();
  const chip = (id: string, title: string, extra = '') =>
    `<span class="link-chip${extra ? ' conditional' : ''}">${esc(title)}${extra ? ` <small>${esc(extra)}</small>` : ''}<button type="button" class="link-chip-remove" data-unlink="${esc(id)}" aria-label="Remove link to ${esc(title)}" title="Remove link">×</button></span>`;
  const title = (id: string) => items.find((r) => r.id === id)?.title || id;
  const chips =
    links.required.map((id) => chip(id, title(id))).join('') +
    links.conditional.map((l) => chip(l.recordId, l.title, whenText(l.when))).join('');
  box.innerHTML = `<div><b>Loads with this style</b>${chips ? `<div class="link-chips">${chips}</div>` : '<p class="hint">Nothing. Add a link below.</p>'}</div><div><b>Used by</b>${editorLinkContext.usedBy}</div>`;
}
let editorDirty = false;
function closeEditor() {
  if (editorDirty && !confirm('Discard unsaved changes to this record?')) {
    return;
  }
  editorDirty = false;
  editor.close();
}
function openEditor(record: RecordItem | null = null) {
  editing = record;
  $('editKindField').hidden = record?.kind === 'skill';
  const projectEdit = record && active === 'projects' && selectedProject;
  if (projectEdit && record) {
    const recordId = record.id;
    const override = selectedProject!.assignments.find((a) => a.recordId === recordId)?.override;
    if (override) {
      record = {...record, content: override};
    }
  }
  let editorTitle: string;
  if (projectEdit) {
    editorTitle = record!.projectId ? 'Edit project-only style' : 'Customize project style';
  } else if (record) {
    editorTitle = 'Edit style';
  } else {
    editorTitle =
      active === 'projects' && selectedProject
        ? 'Create project-private style'
        : 'Create knowledge record';
  }
  $('editorTitle').textContent = editorTitle;
  $('editDomain').innerHTML = domainOptions(record?.domain || 'general');
  const fields: Record<string, string> = {
    editContract: JSON.stringify(
      {
        compatibility: record?.compatibility,
        standardLanguage: record?.standardLanguage,
        appliesWhen: record?.appliesWhen,
        preferences: record?.preferences || [],
        skillBindings: record?.skillBindings || [],
      },
      null,
      2,
    ),
    editKeyId: record?.keyId || '',
    editKind:
      (record?.kind === 'skill' ? 'preference' : record?.kind) ||
      (['preference', 'example', 'review', 'tool'].includes(active) ? active : 'preference'),
    editDomain: record?.domain || 'general',
    editTitle: record?.title || '',
    editSummary: record?.summary || '',
    editUseWhen: record?.useWhen || '',
    editExamples: record?.examples?.join('\n') || '',
    editPrinciples: record?.principles?.join('\n') || '',
    editExternalSkills: record?.externalSkills?.join('\n') || '',
    editReviewCriteria: record?.reviewCriteria?.join('\n') || '',
    editContent: record?.content || '',
    editTags: record?.tags.join(', ') || '',
    editPriority: String(record?.priority ?? 70),
    editStatus: record?.status || 'active',
    editRequirements: record?.requirements?.length
      ? JSON.stringify(record.requirements, null, 2)
      : '',
    editChecks: record?.checks.length ? JSON.stringify(record.checks, null, 2) : '',
    editBackend: record?.backend ? JSON.stringify(record.backend, null, 2) : '',
  };
  for (const [id, value] of Object.entries(fields)) {
    ($(id) as HTMLInputElement).value = value;
  }
  ($('editAlwaysApply') as HTMLInputElement).checked = !!record?.alwaysApply;
  ($('editKeyId') as HTMLInputElement).readOnly = !!record;
  const conditionalLinks = new Map(
    (record?.supportingLinks || []).map((l) => [l.recordId, l.when as Record<string, string[]>]),
  );
  const linked = new Set([...(record?.requiredIds || []), ...conditionalLinks.keys()]);
  const required = new Set(record?.requiredIds || []);
  const owner = record?.projectId || (active === 'projects' ? selectedProject?.id : undefined);
  // Styles that already load this one (directly or through others): linking them back would loop.
  const loads = new Set<string>();
  for (let grew = !!record; grew;) {
    grew = false;
    for (const r of items) {
      if (
        !loads.has(r.id) &&
        (r.requiredIds || []).some((id) => id === record!.id || loads.has(id))
      ) {
        loads.add(r.id);
        grew = true;
      }
    }
  }
  const users = items.filter(
    (r) =>
      (r.requiredIds || []).includes(record?.id || '-') ||
      (r.supportingLinks || []).some((l) => l.recordId === record?.id),
  );
  editorLinkContext = {
    usedBy: users.length
      ? `<p class="hint">${users.length} style${users.length === 1 ? '' : 's'} load this one, so changes here reach them too: ${users.map((r) => esc(r.title)).join(', ')}</p>`
      : '<p class="hint">No other style loads this one.</p>',
  };
  const choices = items
    .filter(
      (r) =>
        (!r.projectId || r.projectId === owner) &&
        r.id !== record?.id &&
        (linked.has(r.id) || (r.status === 'active' && !r.compatibility && !loads.has(r.id))),
    )
    .sort((a, b) => Number(linked.has(b.id)) - Number(linked.has(a.id)));
  const checkbox = (id: string, title: string, detail: string) => {
    const when = conditionalLinks.get(id) || {};
    let mode = '';
    if (required.has(id)) {
      mode = 'required';
    } else if (conditionalLinks.has(id)) {
      mode = 'conditional';
    }
    const option = (value: string, label: string) =>
      `<option value="${value}" ${mode === value ? 'selected' : ''}>${label}</option>`;
    return `<div class="dependency-choice" data-when="${esc(JSON.stringify(when))}"><span><strong>${esc(title)}</strong><small>${esc(detail)}</small></span><select class="link-mode select" data-link-id="${esc(id)}" aria-label="Link to ${esc(title)}">${option('', 'No link')}${option('required', 'Always')}${option('conditional', 'Only when…')}</select><span class="link-when" ${mode === 'conditional' ? '' : 'hidden'}><label>Tasks<input data-when="activities" value="${esc((when.activities || []).join(', '))}" placeholder="implement, design" list="linkActivities" /></label><label>Languages<input data-when="languages" value="${esc((when.languages || []).join(', '))}" placeholder="typescript, csharp" /></label></span></div>`;
  };
  $('editRequired').innerHTML =
    choices
      .map((r) =>
        checkbox(
          r.id,
          r.title,
          domainName(r.domain) + (r.status !== 'active' ? ' · ' + r.status : ''),
        ),
      )
      .join('') +
      [...linked]
        .filter((id) => !items.some((r) => r.id === id))
        .map((id) =>
          checkbox(id, 'Unavailable dependency', id + ' · remove this link or restore the record'),
        )
        .join('') || '<p class="hint">No active records available to link.</p>';
  $('editRequired').innerHTML += LINK_ACTIVITIES;
  ($('editRequiredSearch') as HTMLInputElement).value = '';
  filterEditorLinks();
  // Templates hold shared styles only.
  $('editTemplatesField').hidden = !!owner;
  $('editTemplates').innerHTML = templates()
    .map(
      (t) =>
        `<label class="inline-check"><input type="checkbox" data-edit-template="${esc(t.id)}" ${record && t.styleIds.includes(record.id) ? 'checked' : ''} /> ${esc(t.name)}</label>`,
    )
    .join('');
  showEditorTab(0);
  $('editError').textContent = '';
  editorDirty = false;
  editor.showModal();
}
function parseJson<T>(input: string, fallback: T): T {
  if (!input.trim()) {
    return fallback;
  }
  try {
    return JSON.parse(input) as T;
  } catch {
    throw new Error('Invalid JSON in requirements, checks or tool backend');
  }
}
function lines(id: string) {
  return ($(id) as HTMLTextAreaElement).value
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}
async function saveEditor(ev: SubmitEvent) {
  ev.preventDefault();
  try {
    const linksToSave = editorLinks();
    const unset = linksToSave.conditional.find((l) => !Object.keys(l.when).length);
    if (unset) {
      showEditorTab(2);
      throw new Error(`Choose the tasks or languages for "${unset.title}", or link it Always.`);
    }
    if (linksToSave.required.length > 12 || linksToSave.conditional.length > 12) {
      showEditorTab(2);
      throw new Error('A style can have at most 12 Always links and 12 Only-when links.');
    }
    const record = {
      ...parseJson<Record<string, unknown>>(($('editContract') as HTMLTextAreaElement).value, {}),
      keyId: ($('editKeyId') as HTMLInputElement).value.trim() || undefined,
      projectId:
        editing?.projectId ||
        (active === 'projects' && selectedProject ? selectedProject?.id : undefined),
      kind: editing?.kind === 'skill' ? 'skill' : ($('editKind') as HTMLInputElement).value,
      domain: ($('editDomain') as HTMLInputElement).value,
      title: ($('editTitle') as HTMLInputElement).value,
      summary: ($('editSummary') as HTMLInputElement).value,
      content: ($('editContent') as HTMLTextAreaElement).value,
      requiredIds: linksToSave.required,
      supportingLinks: linksToSave.conditional.map(({recordId, when}) => ({recordId, when})),
      useWhen: ($('editUseWhen') as HTMLInputElement).value,
      alwaysApply: ($('editAlwaysApply') as HTMLInputElement).checked,
      tags: ($('editTags') as HTMLInputElement).value
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      priority: Number(($('editPriority') as HTMLInputElement).value),
      status: ($('editStatus') as HTMLInputElement).value,
      examples: lines('editExamples'),
      principles: lines('editPrinciples'),
      externalSkills: lines('editExternalSkills'),
      reviewCriteria: lines('editReviewCriteria'),
      requirements: parseJson(($('editRequirements') as HTMLTextAreaElement).value, []),
      checks: parseJson(($('editChecks') as HTMLTextAreaElement).value, []),
      backend: parseJson(($('editBackend') as HTMLTextAreaElement).value, null),
    };
    if (record.kind === 'tool' && record.backend) {
      if (
        !confirm(
          'External MCP tool commands can access your computer. Only configure trusted tools and leave them disabled until reviewed. Continue?',
        )
      ) {
        return;
      }
    }
    const templateChanges = $('editTemplatesField').hidden
      ? []
      : Array.from(document.querySelectorAll<HTMLInputElement>('[data-edit-template]'))
          .map((box) => ({
            id: box.dataset.editTemplate!,
            enabled: box.checked,
            had:
              !!editing &&
              !!templates()
                .find((t) => t.id === box.dataset.editTemplate)
                ?.styleIds.includes(editing.id),
          }))
          .filter((c) => c.enabled !== c.had);
    if (
      templateChanges.some((c) => c.enabled) &&
      (record.status !== 'active' || !['preference', 'skill'].includes(record.kind))
    ) {
      throw new Error('Only active preferences can be added to a project preset.');
    }
    let saved: {id: string} | undefined;
    if (
      editing &&
      active === 'projects' &&
      selectedProject &&
      (!editing.projectId || selectedProject.assignments.some((a) => a.recordId === editing!.id))
    ) {
      await api(`/api/projects/${selectedProject.id}/items/${editing.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          expectedVersion: editing.version,
          expectedProjectVersion: selectedProject.version,
          record,
        }),
      });
    } else if (editing) {
      saved = await api<{id: string}>(
        `/api/items/${editing.id}${editing.projectId ? '?projectId=' + encodeURIComponent(editing.projectId) : ''}`,
        {method: 'PUT', body: JSON.stringify({expectedVersion: editing.version, record})},
      );
    } else {
      saved = await api<{id: string}>('/api/items', {method: 'POST', body: JSON.stringify(record)});
    }
    const replaced: string[] = [];
    for (const change of saved ? templateChanges : []) {
      const result = await api<{replaced: string[]}>(
        `/api/project-templates/${change.id}/styles/${saved!.id}`,
        {method: 'PUT', body: JSON.stringify({enabled: change.enabled})},
      );
      replaced.push(...result.replaced.map((id) => items.find((i) => i.id === id)?.title || id));
    }
    const note = replaced.length ? ` It replaces ${replaced.join(', ')} in a template.` : '';
    editorDirty = false;
    editor.close();
    toast('Saved a new version successfully.' + note);
    await refresh();
  } catch (e) {
    $('editError').textContent = e instanceof Error ? e.message : String(e);
  }
}
async function showHistory(id: string) {
  const record = items.find((i) => i.id === id);
  if (!record) {
    return;
  }
  const history = await api<
    Array<{version: number; action: string; at: string; snapshot: RecordItem}>
  >(
    `/api/items/${id}/history${record.projectId ? '?projectId=' + encodeURIComponent(record.projectId) : ''}`,
  );
  $('historyEyebrow').textContent = 'VERSION HISTORY';
  $('historyTitle').textContent = record.title;
  const global = record.sourceStyleId
    ? await api<RecordItem>(`/api/items/${record.sourceStyleId}`).catch(() => null)
    : null;
  const globalHistory =
    global && record.sourceVersion
      ? await api<Array<{version: number; snapshot: RecordItem}>>(
          `/api/items/${global.id}/history`,
        ).catch(() => [])
      : [];
  const base = globalHistory.find((r) => r.version === record.sourceVersion)?.snapshot;
  const comparison = (r: RecordItem) =>
    JSON.stringify(
      {
        content: r.content,
        preferences: r.preferences,
        requiredIds: r.requiredIds,
        supportingLinks: r.supportingLinks,
        skillBindings: r.skillBindings,
        externalSkills: r.externalSkills,
        requirements: r.requirements,
        reviewCriteria: r.reviewCriteria,
      },
      null,
      2,
    );
  const origin = global
    ? `<details><summary>Compare private preference with global v${global.version} (base ${record.sourceVersion ?? 'unknown'})</summary><h3>Original base</h3><pre>${base ? esc(comparison(base)) : 'Base snapshot unavailable; do not infer what changed.'}</pre><h3>Current global</h3><pre>${esc(comparison(global))}</pre><h3>Current private</h3><pre>${esc(comparison(record))}</pre><p>No automatic rebase is performed. Restore history or edit deliberately after comparing.</p></details>`
    : '';
  const decisions = await api<InboxItem[]>(
    '/api/feedback?status=&recordId=' + encodeURIComponent(id),
  ).catch(() => [] as InboxItem[]);
  const candidate = record.projectId
    ? undefined
    : (
        await api<CatalogCandidate[]>('/api/catalog-upgrade').catch(() => [] as CatalogCandidate[])
      ).find((c) => c.id === id);
  const catalog = candidate
    ? `<section class="history-catalog"><h3>${candidate.eligible ? 'Catalog update ready' : 'Newer catalog version'}</h3>${catalogCandidateHtml(candidate, false)}</section>`
    : '';
  const fromInbox = new Set(decisions.map((d) => d.appliedVersion).filter(Boolean));
  const versions = history.map((r) => ({
    at: r.at,
    html: `<li class="history-entry tl-version${r.action === 'restore' ? ' tl-restore' : ''}"><div><b>Version ${r.version} · ${r.action === 'restore' ? 'reverted' : esc(r.action)}${fromInbox.has(r.version) ? ' · from Learning' : ''}</b><p>${esc(formatTime(r.at))}</p><p>${esc(r.snapshot.summary.slice(0, 100))}</p></div>${r.version < record.version ? `<button class="button ghost small" data-restore="${id}" data-version="${r.version}">Restore</button>` : '<span class="chip">Current</span>'}</li>`,
  }));
  const events = decisions
    .filter((d) => d.status !== 'superseded')
    .map((d) => ({
      at: d.decidedAt || d.createdAt,
      html: `<li class="tl-event tl-${d.status}"><b>${esc(d.status === 'accepted' ? 'Consent: applied' : 'Feedback: ' + d.status)}</b> <span class="hint">${esc(formatTime(d.decidedAt || d.createdAt))}</span><p>${esc(d.note.slice(0, 140))}</p></li>`,
    }));
  // Newest first; versions and inbox decisions share one rail so you can see why each version exists.
  catalogQueue = [];
  revisions.classList.toggle('wide', !!candidate);
  $('historyContent').innerHTML =
    catalog +
    origin +
    `<ol class="history-timeline">${[...versions, ...events]
      .sort((x, y) => y.at.localeCompare(x.at))
      .map((e) => e.html)
      .join('')}</ol>`;
  revisions.showModal();
}
async function restoreRecord(id: string, version: number) {
  const rec = items.find((i) => i.id === id);
  if (!rec) {
    return;
  }
  if (
    !confirm(`Restore version ${version}? This creates a new version and preserves all history.`)
  ) {
    return;
  }
  try {
    await api(
      `/api/items/${id}/restore${rec.projectId ? '?projectId=' + encodeURIComponent(rec.projectId) : ''}`,
      {method: 'POST', body: JSON.stringify({version, expectedVersion: rec.version})},
    );
    revisions.close();
    toast('Restored as a new version');
    await refresh();
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e));
  }
}
async function delegated(ev: MouseEvent) {
  const target = ev.target as HTMLElement;
  const button = target.closest<HTMLButtonElement>('button');
  if (!button) {
    const capability = target.closest<HTMLElement>('[data-capability-row]');
    if (
      capability &&
      !target.closest('a,input,select,textarea') &&
      !window.getSelection()?.toString()
    ) {
      location.hash = '/library?domain=' + encodeURIComponent(capability.dataset.capabilityRow!);
      return;
    }
    const row = target.closest<HTMLElement>('[data-project-row]');
    if (row && !target.closest('a,input,select,textarea')) {
      try {
        selectedProject = await api<ProjectConfig>(`/api/projects/${row.dataset.projectRow}`);
        active = 'projects';
        projectEditing = false;
        projectTab = 'styles';
        page = 1;
        await projectScreen();
      } catch (e) {
        toast(e instanceof Error ? e.message : String(e));
      }
    }
    return;
  }
  try {
    if (button.dataset.action === 'library-clear') {
      librarySelection.clear();
      syncLibrarySelection();
      return;
    }
    if (button.dataset.action === 'library-import') {
      const input = $('libraryImportFile') as HTMLInputElement;
      input.value = '';
      input.click();
      return;
    }
    if (button.dataset.action === 'library-import-close') {
      ($('libraryImportDialog') as HTMLDialogElement).close();
      return;
    }
    if (button.dataset.action === 'library-import-all') {
      document
        .querySelectorAll<HTMLInputElement>('[data-library-import]:not(:disabled)')
        .forEach((input) => (input.checked = true));
      return;
    }
    if (button.dataset.action === 'library-import-none') {
      document
        .querySelectorAll<HTMLInputElement>('[data-library-import]')
        .forEach((input) => (input.checked = false));
      return;
    }
    if (button.dataset.action === 'library-export') {
      button.disabled = true;
      try {
        const bundle = await api<{records: unknown[]}>('/api/library/export', {
          method: 'POST',
          body: JSON.stringify({ids: [...librarySelection]}),
        });
        const url = URL.createObjectURL(
          new Blob([JSON.stringify(bundle, null, 2)], {type: 'application/json'}),
        );
        const link = document.createElement('a');
        link.href = url;
        link.download = 'personal-brain-library.json';
        link.click();
        URL.revokeObjectURL(url);
        toast(`Exported ${bundle.records.length} items, including linked dependencies`);
      } finally {
        button.disabled = false;
      }
      return;
    }
    if (button.dataset.action === 'library-import-apply') {
      if (!libraryImportPreview) {
        return;
      }
      const ids = Array.from(
        document.querySelectorAll<HTMLInputElement>('[data-library-import]:checked'),
      ).map((input) => input.dataset.libraryImport!);
      if (!ids.length) {
        $('libraryImportError').textContent = 'Select at least one item to import';
        return;
      }
      button.disabled = true;
      $('libraryImportError').textContent = '';
      try {
        const result = await api<{created: number; kept: number}>('/api/library/import', {
          method: 'POST',
          body: JSON.stringify({
            bundle: libraryImportBundle,
            ids,
            fingerprint: libraryImportPreview.fingerprint,
          }),
        });
        ($('libraryImportDialog') as HTMLDialogElement).close();
        await refresh();
        toast(`Imported ${result.created} items; kept ${result.kept} existing items`);
      } catch (e) {
        $('libraryImportError').textContent = e instanceof Error ? e.message : String(e);
      } finally {
        button.disabled = false;
      }
      return;
    }
    if (button.dataset.action === 'library-compatibility') {
      showCompatibility = !showCompatibility;
      page = 1;
      records(active as Kind);
      return;
    }
    if (button.dataset.action === 'standards-preview') {
      const preview = await api<{
        fingerprint: string;
        conflicts: string[];
        items: Array<{
          title: string;
          action: string;
          reason: string;
          before: unknown;
          after: unknown;
        }>;
      }>('/api/standards-migration');
      standardsPreviewFingerprint = preview.fingerprint;
      $('historyEyebrow').textContent = 'LIBRARY UPDATE';
      $('historyTitle').textContent = 'Review development standards consolidation';
      const changed = preview.items.filter((item) => item.action !== 'keep');
      $('historyContent').innerHTML =
        `<p>One common standard and seven language substyles. Existing IDs and project selections are preserved. Personal edits require review.</p>` +
        changed
          .map(
            (item) =>
              `<article><h3>${esc(item.title)} · ${esc(item.action)}</h3><p>${esc(item.reason)}</p><details><summary>Compare proposed changes</summary><h4>Current</h4><pre>${esc(JSON.stringify(item.before, null, 2))}</pre><h4>Proposed</h4><pre>${esc(JSON.stringify(item.after, null, 2))}</pre></details></article>`,
          )
          .join('') +
        (changed.length
          ? `<button class="button primary" data-action="standards-apply" ${preview.conflicts.length ? 'disabled' : ''}>Apply reviewed consolidation</button>`
          : '<p>The standards are up to date.</p>');
      revisions.showModal();
      return;
    }
    if (button.dataset.action === 'standards-apply' || button.dataset.standardsRollback) {
      button.disabled = true;
      try {
        if (button.dataset.standardsRollback) {
          await api('/api/standards-migration/rollback', {
            method: 'POST',
            body: JSON.stringify({migrationId: button.dataset.standardsRollback}),
          });
          $('historyContent').textContent =
            'Previous records restored through new revisions; new profiles archived.';
        } else {
          const result = await api<{changed: number; created: number; migrationId: string | null}>(
            '/api/standards-migration',
            {method: 'POST', body: JSON.stringify({fingerprint: standardsPreviewFingerprint})},
          );
          $('historyContent').innerHTML =
            `<p>Updated ${result.changed} records and added ${result.created} language profiles. Project selections are unchanged.</p>${result.migrationId ? `<button class="button ghost" data-standards-rollback="${esc(result.migrationId)}">Undo this consolidation</button>` : ''}`;
        }
        await refresh();
      } catch (error) {
        button.disabled = false;
        const message = document.createElement('p');
        message.setAttribute('role', 'alert');
        message.textContent = error instanceof Error ? error.message : String(error);
        button.after(message);
      }
      return;
    }
    if (button.dataset.action === 'catalog-preview') {
      await loadCatalogReview(0);
      revisions.classList.add('wide');
      revisions.showModal();
      return;
    }
    if (button.dataset.copyFinding) {
      const f = reviewFindings[Number(button.dataset.copyFinding)];
      if (f) {
        try {
          await navigator.clipboard.writeText(findingPrompt(f));
          toast('Prompt copied. Paste it into the lead agent in ' + f.project);
        } catch {
          toast('Could not copy. Allow clipboard access and try again.');
        }
      }
      return;
    }
    if (button.dataset.unlink) {
      const select = document.querySelector<HTMLSelectElement>(
        `#editRequired select.link-mode[data-link-id="${CSS.escape(button.dataset.unlink)}"]`,
      );
      if (select) {
        select.value = '';
        editorDirty = true;
        filterEditorLinks();
      }
      return;
    }
    if (button.dataset.catalogStep) {
      catalogAt += Number(button.dataset.catalogStep);
      renderCatalogReview();
      $('historyContent').scrollIntoView({block: 'start'});
      return;
    }
    if (button.dataset.catalogApply) {
      const replace = button.dataset.catalogReplace;
      if (
        replace !== undefined &&
        !confirm(
          `Replace your edited "${replace}" with the catalog version?\n\nThe lines marked − in the diff are removed, including lessons you approved. Your current version stays in history and can be restored from there.`,
        )
      ) {
        return;
      }
      const label = button.textContent;
      button.disabled = true;
      button.textContent = 'Applying…';
      try {
        await api('/api/catalog-upgrade', {
          method: 'POST',
          body: JSON.stringify({
            id: button.dataset.catalogApply,
            expectedVersion: Number(button.dataset.version),
            ...(replace !== undefined ? {replaceEdits: true} : {}),
          }),
        });
        button.textContent = 'Applied';
        toast('Updated shared preference; private copies preserved');
        await refresh();
        void libraryNotices();
        if (catalogQueue.length) {
          // Stay at the same position: the applied update leaves the list.
          await loadCatalogReview(catalogAt);
        }
      } catch (e) {
        button.disabled = false;
        button.textContent = label;
        const error = document.createElement('p');
        error.setAttribute('role', 'alert');
        error.textContent = e instanceof Error ? e.message : String(e);
        button.after(error);
      }
      return;
    }
    if (button.dataset.copyOnboarding) {
      try {
        await navigator.clipboard.writeText(projectOnboardingPrompt(button.dataset.copyOnboarding));
        toast('Onboarding prompt copied');
      } catch {
        toast('Could not copy. Select and copy the visible onboarding prompt.');
      }
      return;
    }
    if (button.dataset.removeKind) {
      await previewRemoval(button.dataset.removeKind, button.dataset.removeId!);
      return;
    }
    if (button.dataset.action === 'removal-cancel') {
      ($('removalDialog') as HTMLDialogElement).close();
      removalPreview = null;
      return;
    }
    if (button.dataset.action === 'removal-confirm' && removalPreview) {
      button.disabled = true;
      try {
        const {kind, id, fingerprint} = removalPreview;
        await api(`/api/removal/${kind}/${id}`, {
          method: 'POST',
          body: JSON.stringify({fingerprint}),
        });
        ($('removalDialog') as HTMLDialogElement).close();
        removalPreview = null;
        if (kind === 'project' && selectedProject?.id === id) {
          selectedProject = null;
          projectEditing = false;
        }
        await refresh();
        toast(kind === 'reset' ? 'Project styles reset' : 'Deleted');
      } catch (e) {
        $('removalError').textContent = e instanceof Error ? e.message : String(e);
      } finally {
        button.disabled = false;
      }
      return;
    }
    if (button.dataset.graphContents) {
      graphShowContents = !graphShowContents;
      const host = document.querySelector('.graph-workspace')?.parentElement;
      if (host) {
        await render();
        zoomGraph('fit');
      }
      return;
    }
    if (button.dataset.graphMode) {
      graph3d = button.dataset.graphMode === '3d';
      graphYaw = 0;
      graphPitch = 0;
      updateGraphProjection();
      document
        .querySelectorAll<HTMLElement>('[data-graph-mode]')
        .forEach((el) =>
          el.setAttribute('aria-pressed', String((el.dataset.graphMode === '3d') === graph3d)),
        );
      return;
    }
    if (button.dataset.graphOrbit) {
      graphYaw += button.dataset.graphOrbit === 'left' ? -0.2 : 0.2;
      updateGraphProjection();
      return;
    }
    if (button.dataset.graphZoom) {
      zoomGraph(button.dataset.graphZoom);
      return;
    }
    if (button.dataset.publish && selectedProject) {
      const record = items.find(
        (r) => r.id === button.dataset.publish && r.projectId === selectedProject!.id,
      );
      if (!record) {
        return;
      }
      if (
        !confirm(
          `Publish "${record.title}" to the global library? This creates shared copies of this record and its required private dependencies, including their instructions, skill references, examples and rules. The shared copy replaces the private one in this project, so it moves to All styles and stays selected. Other projects can then select it too.`,
        )
      ) {
        return;
      }
      const result = await api<{published: RecordItem[]}>(
        `/api/projects/${selectedProject.id}/items/${record.id}/publish`,
        {method: 'POST', body: JSON.stringify({expectedVersion: record.version})},
      );
      toast(`Published ${result.published.length} shared record(s)`);
      await refresh();
      return;
    }
    if (button.dataset.action === 'private-style') {
      openEditor();
      return;
    }
    if (button.dataset.action === 'capability-add') {
      ($('domainName') as HTMLInputElement).value = newDomainDraft;
      $('capabilityCreateError').textContent = '';
      document.querySelector<HTMLInputElement>(
        'input[name="domainMode"][value="combine"]',
      )!.checked = true;
      ($('capabilityDialog') as HTMLDialogElement).showModal();
      $('domainName').focus();
      return;
    }
    if (button.dataset.action === 'service-new') {
      void openServiceDialog();
      return;
    }
    if (button.dataset.action === 'templates-open') {
      templatesList();
      ($('templatesDialog') as HTMLDialogElement).showModal();
      return;
    }
    if (button.dataset.action === 'templates-close') {
      ($('templatesDialog') as HTMLDialogElement).close();
      return;
    }
    if (button.dataset.action === 'template-new') {
      templateEdit(null);
      return;
    }
    if (button.dataset.templateEdit) {
      templateEdit(templates().find((t) => t.id === button.dataset.templateEdit) || null);
      return;
    }
    if (button.dataset.templateDelete) {
      const t = templates().find((t) => t.id === button.dataset.templateDelete);
      if (
        t &&
        confirm(`Delete the preset "${t.name}"? Projects already created from it don't change.`)
      ) {
        await api(`/api/project-templates/${t.id}`, {method: 'DELETE'});
        summary = await api<Summary>('/api/summary');
        toast('Preset deleted');
        templatesList();
      }
      return;
    }
    if (button.dataset.action === 'capability-close') {
      ($('capabilityDialog') as HTMLDialogElement).close();
      return;
    }
    if (button.dataset.libraryMode) {
      libraryMode = button.dataset.libraryMode === 'map' ? 'map' : 'table';
      records(active as Kind);
      return;
    }
    if (button.dataset.action === 'graph-close') {
      closeGraphDetails();
      return;
    }
    if (button.dataset.graphNode) {
      if (graphDragged) {
        graphDragged = false;
        return;
      }
      highlightDependencyNode(button.dataset.graphNode);
      return;
    }
    if (button.dataset.dependencies) {
      const item = items.find((i) => i.id === button.dataset.dependencies);
      if (item) {
        openEditor(item);
        showEditorTab(2);
        $('editRequiredSearch').focus();
      }
      return;
    }
    if (button.dataset.project) {
      selectedProject = await api<ProjectConfig>(`/api/projects/${button.dataset.project}`);
      active = 'projects';
      projectEditing = false;
      projectTab = 'styles';
      page = 1;
      await projectScreen();
      return;
    }
    if (button.dataset.page) {
      page = Number(button.dataset.page);
      await render();
      return;
    }
    if (button.dataset.info) {
      showHelp(button.dataset.info);
      return;
    }
    if (button.dataset.editDomain) {
      domainEditing = button.dataset.editDomain;
      domainsScreen();
      $('domain-' + domainEditing).focus();
      return;
    }
    if (button.dataset.copyTemplate) {
      const t = items.find((r) => r.id === button.dataset.copyTemplate);
      if (t) {
        try {
          await navigator.clipboard.writeText(t.content);
          toast('Template copied');
        } catch {
          toast('Open the template and copy its content.');
        }
      }
      return;
    }
    if (button.dataset.cancelDomain) {
      domainDrafts.delete(button.dataset.cancelDomain);
      domainEditing = '';
      domainsScreen();
      return;
    }
    if (button.dataset.view) {
      if (!confirmLeaveProject()) {
        return;
      }
      active = button.dataset.view as View;
      items = items.filter((r) => !r.projectId);
      selectedProject = null;
      projectEditing = false;
      search = '';
      domain = 'all';
      page = 1;
      await render();
      return;
    }
    if (active === 'effectiveness' && (await benchClick(button))) {
      return;
    }
    if (button.dataset.cloneProject) {
      await cloneProject(button.dataset.cloneProject);
      return;
    }
    if (button.dataset.edit) {
      const item = items.find((i) => i.id === button.dataset.edit);
      if (item) {
        openEditor(item);
      }
      return;
    }
    if (button.dataset.rescanSkills) {
      await showProjectDiscovery(
        button.dataset.rescanSkills === 'all' ? undefined : button.dataset.rescanSkills,
      );
      return;
    }
    if (button.dataset.skillIssues) {
      await showProjectDiscovery(button.dataset.skillIssues);
      return;
    }
    if (button.dataset.history) {
      await showHistory(button.dataset.history);
      return;
    }
    if (button.dataset.restore) {
      await restoreRecord(button.dataset.restore, Number(button.dataset.version));
      return;
    }
    if (button.dataset.feedbackId) {
      button.disabled = true;
      try {
        await decideInboxItem(
          button.dataset.feedbackId,
          button.dataset.feedbackDecision!,
          button.dataset.feedbackScope,
          undefined,
          button.dataset.feedbackProject,
        );
        toast('Saved');
      } finally {
        await feedback();
      }
      return;
    }
    if (button.dataset.explain) {
      const q = button.dataset.explainProject
        ? '?projectId=' + encodeURIComponent(button.dataset.explainProject)
        : '';
      const out = button.parentElement!.querySelector('pre')!;
      out.textContent = JSON.stringify(
        await api(`/api/learning/explain/${button.dataset.explain}${q}`),
        null,
        2,
      );
      return;
    }
    if (button.dataset.fixtureLoad || button.dataset.fixtureSave) {
      const id = button.dataset.fixtureLoad || button.dataset.fixtureSave;
      const q = button.dataset.fixtureProject
        ? '?projectId=' + encodeURIComponent(button.dataset.fixtureProject)
        : '';
      const url = `/api/learning/fixtures/${button.dataset.fixtureRecord}${q}`;
      const keep = $('fxKeep-' + id) as HTMLTextAreaElement;
      const avoid = $('fxAvoid-' + id) as HTMLTextAreaElement;
      const lines = (t: HTMLTextAreaElement) =>
        t.value
          .split('\n')
          .map((x) => x.trim())
          .filter(Boolean);
      const fixtures = await api<{keep: string[]; avoid: string[]}>(
        url,
        button.dataset.fixtureSave
          ? {method: 'PUT', body: JSON.stringify({keep: lines(keep), avoid: lines(avoid)})}
          : {},
      );
      keep.value = fixtures.keep.join('\n');
      avoid.value = fixtures.avoid.join('\n');
      if (button.dataset.fixtureSave) {
        toast('Fixtures saved');
        await feedback();
      }
      return;
    }
    if (button.dataset.inboxBulk) {
      await bulkInbox(button.dataset.inboxBulk);
      return;
    }
    switch (button.dataset.action) {
      case 'skills-rescan':
        button.disabled = true;
        await refresh();
        return;
      case 'repository-browse':
        await openFolderBrowser('repositoryFolder', 'browseRepositoryFolder', 'repositoryResult');
        break;
      case 'repository-link':
      case 'repository-test': {
        if (!selectedProject) {
          break;
        }
        const folder = ($('repositoryFolder') as HTMLInputElement).value.trim();
        const result = $('repositoryResult');
        if (!folder) {
          result.textContent = 'Enter the absolute path to your repository folder.';
          $('repositoryFolder').focus();
          break;
        }
        button.disabled = true;
        result.textContent = 'Checking…';
        try {
          const link = button.dataset.action === 'repository-link';
          const data = await repositoryRequest(selectedProject.id, folder, link ? 'link' : 'test');
          if (link) {
            result.textContent = `Linked: ${data.file}. Start a new agent session in this repository.`;
          } else if (data.matches) {
            result.textContent = `Configuration ready: ${data.records?.length || 0} records resolved for this project. Confirm agent calls in Agent conversations.`;
          } else {
            result.textContent = `This folder resolves to ${data.projectId || 'global defaults'}, not this project.`;
          }
        } catch (e) {
          result.textContent = e instanceof Error ? e.message : String(e);
        } finally {
          button.disabled = false;
        }
        break;
      }
      case 'skill-prev':
        skillPage--;
        renderSkillResults();
        break;
      case 'skill-next':
        skillPage++;
        renderSkillResults();
        break;
      case 'skill-scan':
        await skillDiscovery();
        break;
      case 'skill-clear-style':
        skillRecord = '';
        await skillDiscovery();
        break;
      case 'project-refresh':
        await projectScreen();
        break;
      case 'project-add-new-style': {
        const project = selectedProject!;
        button.disabled = true;
        try {
          selectedProject = await api<ProjectConfig>(`/api/projects/${project.id}`, {
            method: 'PUT',
            body: JSON.stringify({
              project: {
                name: project.name,
                description: project.description,
                assignments: [
                  ...project.assignments,
                  {recordId: button.dataset.recordId!, override: null},
                ],
              },
              expectedVersion: project.version,
            }),
          });
          toast('Style added to this project');
          await projectScreen();
        } catch (e) {
          button.disabled = false;
          toast(e instanceof Error ? e.message : 'Could not add the style');
        }
        break;
      }
      case 'project-dismiss-new-styles':
        try {
          localStorage.setItem(
            `pb-new-styles-seen:${selectedProject!.id}`,
            new Date().toISOString(),
          );
        } catch {
          /* Without storage the notice simply shows again next time. */
        }
        await projectScreen();
        break;
      case 'project-new':
        selectedProject = null;
        projectEditing = true;
        projectForm();
        break;
      case 'project-edit':
        projectEditing = true;
        projectForm();
        break;
      case 'project-cancel':
        if (!confirmLeaveProject()) {
          break;
        }
        projectEditing = false;
        await projectScreen();
        break;

      case 'trace-refresh': {
        await traceExplorer();
        break;
      }
      case 'trace-styles-toggle': {
        traceStylesAll = !traceStylesAll;
        await traceExplorer();
        break;
      }
      case 'trace-export': {
        const data = await api<TraceEntry[]>(`/api/trace?${traceQuery()}`);
        const blob = new Blob(
          [JSON.stringify({exportedAt: new Date().toISOString(), items: data}, null, 2)],
          {type: 'application/json'},
        );
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'personal-brain-trace.json';
        link.click();
        URL.revokeObjectURL(url);
        break;
      }
      case 'import-styles': {
        await api('/api/styles/seed', {method: 'POST'});
        search = '';
        domain = 'all';
        await refresh();
        toast('Sample styles loaded; existing edits preserved');
        break;
      }
      case 'seed': {
        const r = await api<{created: number}>('/api/examples/seed', {method: 'POST'});
        toast(`${r.created} new examples added; existing edits preserved`);
        await refresh();
        break;
      }
      case 'retry':
        await refresh();
        break;
      case 'add':
        openEditor();
        break;
      case 'discover': {
        diagnosticProject = ($('diagnosticProject') as HTMLSelectElement).value;
        $('discoveryResults').textContent = JSON.stringify(
          await api(
            `/api/discover?projectId=${encodeURIComponent(diagnosticProject)}&q=${encodeURIComponent(($('discoveryTask') as HTMLTextAreaElement).value)}`,
          ),
          null,
          2,
        );
        break;
      }
      case 'bootstrap': {
        diagnosticProject = ($('diagnosticProject') as HTMLSelectElement).value;
        $('bootstrapResults').textContent = (
          await api<{text: string}>(
            '/api/bootstrap?projectId=' + encodeURIComponent(diagnosticProject),
          )
        ).text;
        break;
      }
      case 'review': {
        diagnosticProject = ($('diagnosticProject') as HTMLSelectElement).value;
        $('reviewResults').textContent = JSON.stringify(
          await api('/api/review', {
            method: 'POST',
            body: JSON.stringify({
              projectId: diagnosticProject || undefined,
              domain: ($('reviewDomain') as HTMLInputElement).value,
              content: ($('reviewText') as HTMLTextAreaElement).value,
            }),
          }),
          null,
          2,
        );
        break;
      }
      case 'feedback': {
        const note = ($('fbNote') as HTMLTextAreaElement).value.trim();
        if (!note) {
          throw new Error('Feedback note required');
        }
        await api('/api/feedback', {
          method: 'POST',
          body: JSON.stringify({rating: 'correction', note}),
        });
        toast('Thanks — it will appear as a proposal when it changes a style');
        await feedback();
        break;
      }
      case 'learning-settings': {
        await api('/api/learning/settings', {
          method: 'PUT',
          body: JSON.stringify({
            mode: ($('learnMode') as HTMLSelectElement).value,
            retentionDays: Number(($('learnRetention') as HTMLInputElement).value),
            pausedProjects: Array.from(
              document.querySelectorAll<HTMLInputElement>('[data-learn-pause]:checked'),
            ).map((i) => i.dataset.learnPause),
            explicitProjects: Array.from(
              document.querySelectorAll<HTMLInputElement>('[data-learn-explicit]:checked'),
            ).map((i) => i.dataset.learnExplicit),
            autoConsolidate: ($('learnAuto') as HTMLInputElement).checked,
            autoProjects: ($('learnAutoProjects') as HTMLInputElement).checked,
            agent: ($('learnAgent') as HTMLSelectElement).value,
          }),
        });
        toast('Learning settings saved');
        await feedback();
        break;
      }
      case 'handoff-preview': {
        const projectId = ($('handoffProject') as HTMLSelectElement).value;
        const target = ($('handoffTarget') as HTMLSelectElement | null)?.value || 'preferences';
        const preview = await api<{
          path: string;
          content: string;
          contentHash: string;
          existingHash: string | null;
          unchanged: boolean;
          managed: boolean;
          styles: number;
          approxTokens: number;
          autoUpdate: boolean;
        }>(`/api/projects/${projectId}/handoff?target=${encodeURIComponent(target)}`);
        handoffPending = {projectId, target, ...preview};
        $('handoffOut').innerHTML =
          `<p class="hint">${esc(preview.path)} · ${preview.styles} preference(s) · about ${preview.approxTokens} tokens loaded on every prompt · ${handoffState(preview)}</p><pre class="code-output">${esc(preview.content)}</pre><div class="row-actions">${preview.unchanged ? '' : '<button class="button primary small" data-action="handoff-write">Write this file</button>'}${handoffAutoButton(preview.autoUpdate)}</div>`;
        break;
      }
      case 'handoff-auto': {
        if (!handoffPending) {
          throw new Error('Preview the file first');
        }
        const enabled = button.dataset.enabled === '1';
        const {projectId, target, path} = handoffPending;
        if (
          enabled &&
          !confirm(
            `Rewrite ${path} automatically whenever this project's styles change? Only the Personal Brain block changes in shared files; review and commit the changes yourself.`,
          )
        ) {
          break;
        }
        const result = await api<{autoUpdate: boolean}>(`/api/projects/${projectId}/handoff/auto`, {
          method: 'POST',
          body: JSON.stringify({target, enabled}),
        });
        button.outerHTML = handoffAutoButton(result.autoUpdate);
        toast(
          result.autoUpdate
            ? `${path} now updates by itself`
            : `${path} updates only when you write it`,
        );
        break;
      }
      case 'handoff-write': {
        if (!handoffPending) {
          throw new Error('Preview the file first');
        }
        const {projectId, target, contentHash, existingHash, path} = handoffPending;
        if (!confirm(`Write ${path} into the project repository? Review and commit it yourself.`)) {
          break;
        }
        await api(`/api/projects/${projectId}/handoff`, {
          method: 'POST',
          body: JSON.stringify({contentHash, existingHash, target}),
        });
        handoffPending = null;
        $('handoffOut').innerHTML = `<p class="good">Wrote ${esc(path)}</p>`;
        break;
      }
      case 'learning-check': {
        const {result} = await api<{result: string}>('/api/learning/check', {
          method: 'POST',
          body: '{}',
        });
        toast('Checked: ' + (checkResult[result] || result));
        await feedback();
        break;
      }
      case 'learning-stop': {
        await api(`/api/learning/runs/${button.dataset.run}/cancel`, {method: 'POST', body: '{}'});
        await feedback();
        break;
      }
      case 'learning-toggle': {
        const current = await api<LearningHealth>('/api/learning');
        await api('/api/learning/settings', {
          method: 'PUT',
          body: JSON.stringify({
            mode: current.mode,
            retentionDays: current.retentionDays,
            pausedProjects: current.pausedProjects,
            autoProjects: button.dataset.on === '1',
          }),
        });
        await feedback();
        break;
      }
      case 'learning-clear-suppressions': {
        if (confirm('Dismissed ideas may be suggested again. Continue?')) {
          await api('/api/learning/suppressions', {method: 'DELETE'});
          await feedback();
        }
        break;
      }
    }
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e));
  }
}
document.addEventListener('click', delegated);
document.addEventListener('submit', (ev) => {
  const form = ev.target as HTMLFormElement;
  if (form.dataset?.closeStaleForm) {
    ev.preventDefault();
    const days = Number(new FormData(form).get('days')) || 7;
    const before = new Date(Date.now() - days * 864e5).toISOString();
    const old = reviewFindings.filter((f) => f.at < before);
    const span = `${days} day${days === 1 ? '' : 's'}`;
    if (!old.length) {
      toast(`No open finding is older than ${span}`);
      return;
    }
    if (
      confirm(
        `Close ${old.length} finding${old.length === 1 ? '' : 's'} older than ${span} as stale? Each is recorded as your decision; a later failing review of the same task opens it again.`,
      )
    ) {
      recordFindingDecision(old, 'stale', '').catch((e) =>
        toast(e instanceof Error ? e.message : String(e)),
      );
    }
    return;
  }
  if (!form.dataset?.decideTask) {
    return;
  }
  ev.preventDefault();
  const data = new FormData(form);
  // The finding checkboxes sit in the list above and join this form through their form attribute.
  const chosen = data
    .getAll('finding')
    .map((i) => reviewFindings[Number(i)])
    .filter(Boolean);
  const decision = String(data.get('decision')),
    reason = String(data.get('reason') || '').trim();
  if (!chosen.length) {
    toast('Tick at least one finding to decide on');
    return;
  }
  if (!reason && decision !== 'fixed') {
    toast('Give a reason for this decision');
    (form.elements.namedItem('reason') as HTMLInputElement).focus();
    return;
  }
  const submit = form.querySelector('button')!;
  submit.disabled = true;
  recordFindingDecision(chosen, decision, reason).catch((e) => {
    submit.disabled = false;
    toast(e instanceof Error ? e.message : String(e));
  });
});
// Load a review the first time its "Show review" is opened. toggle does not bubble, so capture it.
document.addEventListener(
  'toggle',
  (ev) => {
    const details = ev.target as HTMLDetailsElement;
    const runId = details.dataset?.reviewRun;
    if (!details.open || !runId || details.dataset.loaded) {
      return;
    }
    details.dataset.loaded = '1';
    const body = details.querySelector('.check-review-body')!;
    api<ReviewEvent[]>(`/api/trace?runId=${encodeURIComponent(runId)}&limit=200`)
      .then((events) => {
        body.innerHTML = reviewDetailHtml(events, details.dataset.reviewAt || '', runId);
      })
      .catch((e) => {
        delete details.dataset.loaded;
        body.innerHTML = `<p class="bad" role="alert">Could not load the review: ${esc(e instanceof Error ? e.message : String(e))}</p>`;
      });
  },
  true,
);
document.addEventListener('change', (ev) => {
  const input = ev.target as HTMLInputElement;
  if (input.id === 'librarySelectAll') {
    document.querySelectorAll<HTMLInputElement>('[data-library-select]').forEach((box) => {
      if (input.checked) {
        librarySelection.add(box.dataset.librarySelect!);
      } else {
        librarySelection.delete(box.dataset.librarySelect!);
      }
    });
    syncLibrarySelection();
  }
  if (input.dataset.librarySelect) {
    if (input.checked) {
      librarySelection.add(input.dataset.librarySelect);
    } else {
      librarySelection.delete(input.dataset.librarySelect);
    }
    syncLibrarySelection();
  }
  if (input.id === 'libraryImportFile' && input.files?.[0]) {
    void readLibraryFile(input.files[0]);
  }
});
type About = {
  version: string;
  builtAt: string | null;
  mode: 'source' | 'npx' | 'global';
  cli: string;
  onPath: boolean;
  npx: string;
  raw: string;
};
const aboutReady = api<About>('/api/about')
  .then((a) => {
    const el = document.getElementById('buildInfo');
    if (el) {
      el.innerHTML = `<strong>Personal Brain v${esc(a.version)}</strong><br>Built ${a.builtAt ? esc(new Date(a.builtAt).toLocaleString(undefined, {year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'})) : 'unknown'}`;
    }
    return a;
  })
  .catch(() => null);
function setMenu(open: boolean) {
  document.querySelector('.sidebar')?.classList.toggle('menu-open', open);
  $('menuToggle').setAttribute('aria-expanded', String(open));
}
$('menuToggle').addEventListener('click', () =>
  setMenu($('menuToggle').getAttribute('aria-expanded') !== 'true'),
);
document.addEventListener('click', (ev) => {
  if ((ev.target as HTMLElement).closest?.('.sidebar [data-view]')) {
    setMenu(false);
  }
});
document.addEventListener('change', (ev) => {
  const target = ev.target as HTMLInputElement;
  if (target.name === 'assignment') {
    syncProjectSelection();
  }
});
document.addEventListener('input', (ev) => {
  const target = ev.target as HTMLElement;
  if (target.closest('#projectForm')) {
    projectFormDirty = true;
  }
  if (target.id.startsWith('override-')) {
    syncProjectSelection();
  }
});
document.addEventListener('submit', (ev) => {
  const form = ev.target as HTMLFormElement;
  if (form.dataset.proposalForm) {
    ev.preventDefault();
    void applyEditedProposal(form);
    return;
  }
  if ((ev.target as HTMLElement).id === 'projectForm') {
    void saveProject(ev);
  }
});
$('closeEditor').addEventListener('click', closeEditor);
$('cancelEditor').addEventListener('click', closeEditor);
$('editForm').addEventListener('input', (event) => {
  if ((event.target as HTMLElement).id !== 'editRequiredSearch') {
    editorDirty = true;
  }
});
$('editRequiredSearch').addEventListener('input', filterEditorLinks);
$('editRequired').addEventListener('change', filterEditorLinks);
$('editRequired').addEventListener('input', (event) => {
  if ((event.target as HTMLElement).matches('[data-when]')) {
    linkSummary();
  }
});
document
  .querySelectorAll<HTMLButtonElement>('#editor [data-editor-tab]')
  .forEach((button, index) => {
    button.addEventListener('click', () => showEditorTab(index));
    button.addEventListener('keydown', (event) => {
      const tabTargets: Record<string, number> = {
        ArrowRight: (index + 1) % 4,
        ArrowLeft: (index + 3) % 4,
        Home: 0,
        End: 3,
      };
      const next = Object.hasOwn(tabTargets, event.key) ? tabTargets[event.key] : null;
      if (next !== null) {
        event.preventDefault();
        showEditorTab(next, true);
      }
    });
  });
$('editForm').addEventListener(
  'invalid',
  (event) => {
    const panel = (event.target as HTMLElement).closest('[role="tabpanel"]');
    if (panel) {
      showEditorTab(Number(panel.id.replace('editPanel', '')));
    }
  },
  true,
);
editor.addEventListener('cancel', (ev) => {
  ev.preventDefault();
  closeEditor();
});
$('closeRevisions').addEventListener('click', () => revisions.close());
revisions.addEventListener('close', () => {
  revisions.classList.remove('wide');
  catalogQueue = [];
});
$('closeHelp').addEventListener('click', () => ($('helpDialog') as HTMLDialogElement).close());
$('domainName').addEventListener('input', () => {
  newDomainDraft = ($('domainName') as HTMLInputElement).value;
});
$('domainCreate').addEventListener('submit', (ev) => {
  ev.preventDefault();
  void saveDomainName();
});
$('editForm').addEventListener('submit', (ev) => {
  void saveEditor(ev as SubmitEvent);
});
function currentRoute() {
  let path = active as string;
  const params = new URLSearchParams();
  if (['preference', 'skill', 'example', 'review'].includes(active)) {
    path = 'library';
    if (active !== 'preference') {
      params.set('type', active);
    }
  }
  if (active === 'projects' && selectedProject) {
    path += '/' + encodeURIComponent(selectedProject.id) + (projectEditing ? '/configure' : '');
  } else if (active === 'projects' && projectEditing) {
    path += '/new';
  }
  if (['preference', 'skill', 'example', 'review', 'tool'].includes(active)) {
    if (search) {
      params.set('q', search);
    }
    if (domain !== 'all') {
      params.set('domain', domain);
    }
    if (libraryMode !== 'table') {
      params.set('mode', libraryMode);
    }
  }
  const pageTab = {effectiveness: effectTab, feedback: learnTab, trace: traceTab}[active as string];
  if (pageTab && !['agents', 'proposals', 'timeline'].includes(pageTab)) {
    params.set('tab', pageTab);
  }
  if (active === 'trace') {
    params.set('projectId', traceProject);
    params.set('agent', traceAgent);
    params.set('channel', traceChannel);
    if (traceRun) {
      params.set('runId', traceRun);
    }
    if (traceRecord !== 'all') {
      params.set('recordId', traceRecord);
    }
    if (traceDemo) {
      params.set('demo', '1');
    }
  }
  if (active === 'skills') {
    if (skillProject) {
      params.set('projectId', skillProject);
    }
    if (skillQuery) {
      params.set('q', skillQuery);
    }
    if (skillRecord) {
      params.set('recordId', skillRecord);
    }
    params.set('status', skillStatus);
  }
  if (active === 'domains' && search) {
    params.set('q', search);
  }
  if (active === 'projects') {
    if (selectedProject && projectTab !== 'styles' && !projectEditing) {
      params.set('tab', projectTab);
    }
    if (!selectedProject && search) {
      params.set('q', search);
    }
  }
  if (page > 1) {
    params.set('page', String(page));
  }
  return '#/' + path + (params.size ? '?' + params.toString() : '');
}
let readingRoute = false;
function updateUrl(replace = false) {
  if (typeof window === 'undefined' || readingRoute) {
    return;
  }
  const route = currentRoute();
  if (window.location.hash !== route) {
    window.history[replace || !window.location.hash ? 'replaceState' : 'pushState'](
      null,
      '',
      route,
    );
  }
}
async function readRoute() {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const parts = path.split('/');
  const params = new URLSearchParams(query);
  if (parts[0] === 'library') {
    const type = params.get('type') || '';
    active = ['preference', 'example', 'review'].includes(type) ? (type as Kind) : 'preference';
  } else {
    active = Object.hasOwn(labels, parts[0]) ? (parts[0] as View) : 'overview';
  }
  if (active === 'skill') {
    active = 'preference';
  }
  search = params.get('q') || '';
  domain = params.get('domain') || 'all';
  libraryMode = params.get('mode') === 'map' ? 'map' : 'table';
  page = Math.max(1, Math.min(10000, Number(params.get('page')) || 1));
  const tab = params.get('tab') || '';
  projectTab = ['map', 'personal', 'lessons', 'gaps', 'activity', 'hardening', 'setup'].includes(
    tab,
  )
    ? (tab as typeof projectTab)
    : 'styles';
  if (active === 'effectiveness') {
    effectTab = ['daily', 'compare'].includes(tab) ? (tab as typeof effectTab) : 'agents';
  }
  if (active === 'feedback') {
    learnTab = ['checks', 'auto', 'settings'].includes(tab)
      ? (tab as typeof learnTab)
      : 'proposals';
  }
  if (active === 'trace') {
    traceTab = tab === 'styles' ? 'styles' : 'timeline';
  }
  if (active === 'trace') {
    traceRun = params.get('runId') || '';
    traceProject = params.get('projectId') || 'all';
    traceAgent = params.get('agent') || 'all';
    traceChannel = params.get('channel') || 'all';
    traceRecord = params.get('recordId') || 'all';
    traceDemo = params.get('demo') === '1';
  }
  if (active === 'skills') {
    skillProject = params.get('projectId') || '';
    skillQuery = params.get('q') || '';
    skillRecord = params.get('recordId') || '';
    skillStatus = ['issues', 'required'].includes(params.get('status') || '')
      ? params.get('status')!
      : 'all';
  }
  selectedProject = null;
  projectEditing = false;
  if (active === 'projects' && parts[1]) {
    if (parts[1] === 'new') {
      projectEditing = true;
    } else if (/^[a-f0-9-]{36}$/i.test(parts[1])) {
      selectedProject = await api<ProjectConfig>('/api/projects/' + encodeURIComponent(parts[1]));
      projectEditing = parts[2] === 'configure';
    }
  }
}
async function loadRoute() {
  try {
    readingRoute = true;
    await readRoute();
    await refresh();
    readingRoute = false;
    updateUrl(true);
  } catch (e) {
    layout(
      'Could not open this page',
      e instanceof Error ? e.message : String(e),
      '<button class="button primary" data-view="projects">All projects</button>',
    );
  } finally {
    readingRoute = false;
  }
}
if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', (ev) => {
    if (!confirmLeaveProject()) {
      history.replaceState(null, '', ev.oldURL);
      return;
    }
    void loadRoute();
  });
  window.addEventListener('beforeunload', (ev) => {
    if (editorDirty || (projectFormDirty && document.getElementById('projectForm'))) {
      ev.preventDefault();
    }
  });
  void loadRoute();
} else {
  void refresh();
}
