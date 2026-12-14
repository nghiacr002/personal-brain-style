# Personal Brain

**Your working preferences, applied consistently across AI tools.**

Personal Brain stores how you want work done: communication preferences, quality expectations, artifact formats and review criteria. External skills provide task procedures. Manage preferences locally and retrieve them through Claude Code, Codex CLI, OpenCode, ChatGPT (read-only) or Claude Desktop.

Task resolution makes applicability, conflicts and provenance visible. It does not guarantee that a host model follows instructions. See [the preference contract](docs/PREFERENCE-CONTRACT.md) for precedence, conditional guidance and safe catalog upgrades.

## What you get

- **A style library** of 69 release records: development and language standards (TypeScript, C#, Python, Java, Swift, Kotlin, Dart), logging and tracing, performance and scaling, architecture, diagrams, UI/UX, review, git, 11 document templates and an HTML page template.
- **Projects** that select styles, adapt them privately to a repository and report the skills and tools they still need.
- **Agent connections** for Claude Code, Codex CLI and OpenCode (hooks and MCP), ChatGPT (read-only) and Claude Desktop.
- **Proof-based reviews**: an agent's pass counts only with a command, a file Personal Brain checks or a captured output.
- **Project hardening and code templates**: locked acceptance tests, a final check that decides when work is accepted, code pattern rules, and feature and operation templates agents start from ([Hardening](docs/HARDENING.md), [Code templates](docs/SCAFFOLDING.md)).
- **Usage and effectiveness**: how often each style is loaded, and with/without comparisons on your own tasks.
- **A learning loop** that proposes style updates from your corrections and projects; nothing changes without your consent.

## How it works

Choose shared styles, adapt them privately to your repository, and let your agent retrieve the instructions needed for each task. A learning loop — learn, feedback, consent, reuse — brings reusable lessons back to the shared library, and nothing changes without your consent.

```mermaid
flowchart TD
    Library["Global style library"] -->|Select starting styles|Project["Project styles and required dependencies"]
    Repo["Existing repository"] -->|Read source evidence|Personalize["Agent personalizes selected styles"]
    Project --> Personalize
    Personalize -->|Save private changes|Project

    Project -->|Project-scoped discovery|MCP["Personal Brain MCP"]
    MCP -->|Load task instructions on demand|Agent["Claude Code, Codex or OpenCode"]
    Skills["Installed external skills"] -->|Read required procedures|Agent
    Agent --> Work["Develop and verify deliverables"]
    Work --> Review["Review against prepared instructions"]
    Review -->|Record evidence and gaps|Trace["Local reviews and activity traces"]

    Agent -->|Learn: corrections, remember and forget|Proposals
    Project -->|Learn: compare selected projects|Analysis["Project analysis with Codex or Claude"]
    Analysis --> Proposals["Feedback: proposed style changes on the Learning page"]
    Proposals -->|Consent: you apply or dismiss|Library
    Library -->|Reuse: agents load approved versions|MCP

    classDef shared fill:#fff1e6,stroke:#a9431e,color:#292524;
    classDef project fill:#eef3e5,stroke:#526b2d,color:#292524;
    classDef agent fill:#eaf2f8,stroke:#36637d,color:#292524;
    class Library,Proposals shared;
    class Project,Repo,Trace project;
    class Personalize,MCP,Agent,Skills,Work,Review,Analysis agent;
```

**Legend:** orange = shared styles and proposals; green = project context and records; blue = agent workflow. Arrows show information flow or an explicit action. (The diagram renders on GitHub; on npm it shows as Mermaid source.) Styles and review evidence are stored locally in SQLite. Learning from projects sends selected instructions to the chosen agent provider; applying a proposal updates shared styles without overwriting private copies. Recorded reviews do not prove that an agent followed every instruction.

## Export and import library items

In **Library → Table**, check individual items or choose **Select visible items**, then **Export selected**. Selection persists across pages and categories until cleared. The JSON download includes required and conditional linked dependencies so links can be restored on another installation.

Choose **Import library**, open an exported JSON file, inspect the preview and select the items to import. New linked dependencies are included automatically. Existing keys are kept unchanged; incompatible types, capabilities or statuses are reported as conflicts. Imports are atomic and reject stale previews. Shared library records and capability metadata transfer; project-private records, assignments and revision history do not. Imported MCP tools remain disabled. Files are limited to 300 records and under 4.9 MB.

## Install

Requires Node.js 22.13+; Node 24 LTS is recommended. Stable releases are published under the `latest` tag.

```sh
npm install -g personal-brain-style
personal-brain setup
```

Open http://127.0.0.1:4177. Setup starts the local workspace; create a project, select styles and link its repository in the UI. It does not change agent configuration automatically. Keep the process running while using the browser UI.

For a temporary preview: `npx personal-brain-style setup`. A global installation is recommended for daily use; agents connected from an npx copy start through npx, which is slower per hook call.

## Fresh-install global styles

The first start with a new data directory installs the bundled release catalog: 69 records (56 styles, one review checklist, 11 document templates and the HTML document template; seven are compatibility records that keep old links working and are hidden from lists) in nine capabilities: Foundations; Quality & review; Product & analysis; Architecture; Drawing; UI/UX design; Engineering standards; Delivery & operations; Writing documents. This works with `personal-brain setup`, `personal-brain mcp` and `personal-brain seed`. Dependencies receive local IDs. The full list is in [Style catalog](docs/STYLE-CATALOG.md).

All nine capabilities are **combinable**: a project may select several styles from one capability. Switch a capability to **Pick one** (styles are alternatives, such as two palettes) under **Capabilities → Rename**, or choose **Combine styles** / **Pick one** when adding it. Pick one is refused while any project selects two styles in that capability. A style may require up to 12 others, without cycles; required styles load transitively. Format styles (Draw.io, Mermaid) are selected per project, never required.

Writing documents holds Document writing, the format styles, the _Document format_ rule and 11 document templates (PRD, Roadmap, BRD, ADR, HLD, LLD, API specification, Database design, Test plan and test cases, Integration specification, Runbook). A new document is a self-contained HTML file unless the user asks for Markdown or the file already exists as .md; _Document format_ is always applied in projects that select it, and the analysis, full-delivery and research project templates select it. Every new HTML document starts from the _HTML document template_: left menu, header with document ID, version, status and release date, numbered references and version history. The type template supplies the sections, the HTML template the page. A style that produces a document requires its template; the requirement applies only when that document is in scope. Each template marks its sections as required, conditional ("when …") or optional, gives the document a stable ID (HLD-NNN, BRD-NNN, PRD-NNN, TP-NNN, ADR-NNNN …) and carries a checkable requirement that the header shows that ID and every required section has its own heading. The PRD has a traceability section, and the test plan has a test case catalogue and a requirement coverage section. Styles name skills by their plain installed name with a "(when …)" condition. Nothing requires installing new skills, and a missing skill never blocks work.

Besides _Document format_, one style is **always applied**: _Agent roles_, sent to agents at every session start. It routes work by type (Quick, Bug, Feature, Refactor, Large or new project in slices, Review only, and Critical: the full flow for one task, only when you ask for it), treats high risk as a modifier that adds risk tests, approval and a fresh review, and splits work between Claude (lead, analysis, design, UI and integration) and Codex (building and review). Every project keeps one delivery plan (`docs/delivery-plan.html`, from the _Delivery plan and status_ template) with epics, features and tasks, whose status and "Where we are" summary Claude updates at every event so managers can see progress. Headless Claude coding workers run with Claude Code's experimental Code Mode. Worker and reviewer share one risk checklist, every branch's suite runs before its review, and each review's defect classes go into a known-traps file that later hand-offs link. To swap the roles, select _Agent roles (Codex leads)_ instead: Codex leads, Claude workers build the server code and the UI, and a fresh Codex run reviews high-risk Claude branches. A project selects one of the two; each lead playbook reaches only its lead agent, so workers load just the styles their hand-off lists. See the [workflow diagram](docs/agent-roles-flow.html).

Project templates preselect styles for a new project: **Starter** (built in), **Analysis & design only**, **Build & verify — development from agreed design**, **Full delivery — analysis to release** and **Research & proof of concept**. Manage them under **Projects → Templates**.

Existing libraries and edits are preserved. Restarting does not reset styles or add deleted records. The release catalog contains no projects, private styles, conversations, audit history or tool credentials. It is a release snapshot, not synchronization between computers. Maintainers update `src/styles/global-style-catalog.ts` from reviewed global records before releasing changes.

## Create a project

Open **Projects → New Project**. The wizard guides you through:

1. **Project & folder:** enter a name, then use **Browse folders** to select an existing repository on the computer running Personal Brain, or paste its absolute path. The standard operating-system folder dialog opens on the server computer; no files are uploaded. Linux requires Zenity and a graphical session. If a dialog cannot open, paste the path instead. Already-linked folders are rejected without changing their links.
2. **Discover & personalize with AI:** optionally ask an installed, signed-in Codex or Claude CLI to recommend styles and draft project-specific guidelines. This sends bounded repository evidence and style guidelines to the chosen provider. Review the reasons and proposed guidelines on each card, then choose **Use suggestion**. Adaptations preserve the base guidelines and are saved as project-only overrides; global styles stay unchanged. You can cancel, retry or continue manually.
3. **Configure:** optionally start from a template, then search immediately by name, capability or keyword. In a combinable capability you can select several styles; in a Pick one capability, one. Selected styles remain visible; customization drafts survive search and Back navigation.
4. **Check gaps:** see what the selected styles need to work — skills, required styles, tools and development tooling — and how to set each up. Gaps are optional; skip and fix them later from the project's **Gaps** tab. Different copies of a skill for different agents are fine (Claude loads its own, Codex and OpenCode load `~/.agents/skills`); only two different copies that the same agent would load are flagged.
5. **Review:** check the folder and selections, then create the project and repository link. Required dependencies are validated before saving.

AI discovery uses repository instructions, README and build manifests, not an exhaustive code review. Existing projects use the same workflow through **Repository setup → Discover & personalize with AI**, then save their reviewed selections. Closing or reloading an unfinished wizard discards its unsaved draft after the browser's leave warning.

## Connect your agent

```sh
personal-brain connect claude     # hooks + MCP server, via the claude CLI
personal-brain connect codex      # hooks + MCP server, via the codex CLI
personal-brain connect opencode   # one plugin: MCP server + context
personal-brain connect all        # all three
```

`connect` installs the hooks (or the OpenCode plugin) and registers the MCP server with the agent's own CLI; `disconnect` removes both. Without a global install use `npx --yes personal-brain-style connect …`: agents are then started through npx pinned to that version, so clearing the npx cache does not break them. **Agent setup** always shows `personal-brain …`; when that command is not installed it shows the install command and, under **Other ways to run it**, the npx form and (from a source checkout) the absolute command. If an agent CLI is missing, `connect` prints the registration command to run yourself.

Restart your agent and approve hooks where required (Codex: `/hooks`). The UI provides repository linking and project personalization instructions. External skills are references; they must be installed separately.

Once hooks are active, Brain preference edits do not require restarting the agent. Each submitted message checks a per-session fingerprint of the current effective instructions, including project overrides and dependencies. Changes trigger a reload notice even for “continue” or “ok”; unchanged sessions receive no extra refresh notice. The notice tells the agent to rediscover the ongoing task and reload current instructions before continuing. Hosts without a session ID receive that reminder on every prompt. Updates take effect at the next prompt, not midway through an answer; the agent still has to follow the reload instructions. This applies to hooks running this version, not an older pinned installation.

File edits wait until the task's styles are loaded. In Claude Code, Codex (`apply_patch`) and OpenCode, an edit is denied until every always-apply style and every style the current prompt matched has been loaded at its current version in this session, through the hook or through Personal Brain's MCP calls that pass the session's `threadId`. A style revised mid-session must be loaded again. After two denials in a turn edits pass, so a broken Personal Brain never locks an agent out, except in a hardened project or with `PB_STRICT=1`, where they never pass unloaded. Long prompts are matched on their first 3,000 and last 1,000 characters.

### Unattended workers (software factories, CI)

Workers started from code get the same hooks as an interactive session, provided they load the settings `connect` wrote. Verified with `claude -p`, the Claude Agent SDK (0.3.346) and `codex exec` (0.173):

- **Set `PB_STRICT=1`** in the worker's environment. Nobody watches an unattended run, so edits never pass after denials, shell commands wait for the styles too (a shell redirect would otherwise skip the edit gate), and a folder with no project or a host that sends no session ID is blocked instead of silently ungated.
- **Agent SDK:** leave `settingSources` out (it loads all settings, hooks included) or include `'user'`. `settingSources: []` loads no hooks, and the worker then runs without any enforcement.
- **Codex:** run `personal-brain connect codex` again after upgrading. Codex starts MCP servers with a cleaned environment; `connect` now adds `env_vars = ["PB_HOME", "PB_PROJECT_ID"]` to the server entry so the server reads the same library and project as the hooks. Hooks also need the `hooks` feature, which is on by default (`codex features list`).
- **Project:** commit `.personal-brain.json`, so a fresh clone or a worktree finds its project, or set `PB_PROJECT_ID`.
- **Decisions:** styles tell agents to ask the user before overriding a style. An unattended worker cannot ask, so it stops and reports the question; give the worker task instructions that fit the selected styles.

Subagents (Claude Code and Codex `SubagentStart`) get the same start context as a session: the project scope, the style index and every always-apply style. Each subagent is its own session, so the parent's loads do not count for it: it loads its styles itself before editing, and its MCP calls pass its own `threadId`.

From a source checkout, `bash scripts/activate-personal-brain.sh --apply` or `--repair` installs Claude/Codex hooks and the OpenCode plugin. With no arguments it previews all three; `--status` reports their installation state. `--remove` removes the hooks and OpenCode plugin but preserves Claude/Codex MCP registrations. Restart OpenCode after installing or removing its plugin. For just one agent, use `personal-brain connect opencode` (or `codex` / `claude`).

`hooks install|remove|status claude|codex|opencode|both|all` still manages only the hooks or plugin; `personal-brain doctor` prints the MCP registration commands. OpenCode uses one managed plugin file, `~/.config/opencode/plugins/personal-brain.js`; the generated plugin supports the V2 setup API and retains the V1 server entry point (V1 1.18.29+). Plugin loading and MCP connection were verified with OpenCode 2.2.5; model-driven behaviour and V1 runtime remain unverified. The Agent setup card status means the hook or plugin file is installed, not that the agent loaded it.

For ChatGPT, open **Agent setup → ChatGPT** and select a project. See [ChatGPT connection](docs/CHATGPT.md). OpenAI tunnel access and workspace authorization are required. The helper currently requires Bash.

## Claude Desktop: local installation

From this repository, use Linux/macOS Bash or Windows **Git Bash with native Windows Node.js**:

```sh
bash scripts/activate-personal-brain.sh --desktop
bash scripts/activate-personal-brain.sh --repair --desktop
bash scripts/activate-personal-brain.sh --status --desktop
```

The first command previews the configuration. Repair creates or refreshes this installation's Desktop MCP entry, backs up existing configuration, and preserves other servers. Fully quit and reopen Claude Desktop afterward. It launches its own MCP process; `npm start` remains the separate browser UI server.

Without Bash, including Windows PowerShell, use the same installer through npm:

```sh
npm run cli -- desktop repair
npm run cli -- desktop status
npm run cli -- desktop remove
```

Optionally append `--project YOUR_PROJECT_ID` to set a default project, or `--config "ABSOLUTE_CONFIG_PATH"` to use the file shown by Claude Desktop's Edit Config. Defaults are `%APPDATA%/Claude/claude_desktop_config.json` on Windows, `$XDG_CONFIG_HOME/Claude/claude_desktop_config.json` (or `~/.config/Claude/`) on Linux, and `~/Library/Application Support/Claude/claude_desktop_config.json` on macOS. Alternate Windows/MSIX or Linux installations may require `--config`. Use native Windows Node for Windows Desktop; running inside WSL targets Linux paths and is not a Windows Desktop installation.

The `--desktop` option does not install Claude Code/Codex hooks. Existing activation commands without it retain their CLI-agent behavior. Configuration success is not proof of a live Desktop connection; check the server status in Claude Desktop after restarting.

## Using the UI

The sidebar groups pages into **Workspace** (Overview, Projects, Library, Learning, Effectiveness), **Setup** (Agent setup, Capabilities) and **Diagnostics** (Trace Explorer, Skill discovery, Style discovery, Startup index). Diagnostics is collapsed and opens when one of its pages is active. The footer shows the version and UI build time.

The Library type **Templates** holds reusable document outlines, code templates and service starters. Each row has a Copy action; agents find document templates through MCP discovery and code templates through `brain_scaffold`. In data and the API the record kind remains `example`. See [docs/SCAFFOLDING.md](docs/SCAFFOLDING.md) for code templates and new services, and [docs/HARDENING.md](docs/HARDENING.md) for project hardening and code patterns.

Trace Explorer, under Diagnostics, updates live every 5 seconds. Its **Style usage** table counts, per style, how often agents loaded it (by agent and session), how often hooks offered it and the share of offers that were loaded, and how often reviews checked against it; select a style to filter the timeline. See [Trace Explorer](docs/TRACE.md).

**Effectiveness** measures whether styles help: how often your prompts still correct the agent, and a controlled comparison that runs the same task with and without the project styles in Codex or Claude and scores both answers with the same checks (contains, absent, regex). A repository task judges the code instead: each call works in a fresh git worktree of the linked repository, with Personal Brain's hooks on or off, and your acceptance command (plus optional hold-out tests) decides pass or fail.

A project's tabs are Styles, Dependency map, Gaps, Agent activity and Repository setup. The Styles tab lists library styles added since the project was last saved, so a new release style or your own new style is not missed; **Add to project** selects it.

## Learning loop and project instructions

Learning runs on its own in one loop: **Learn → Feedback → Consent → Reuse**. Agents relay corrections and your explicit remember/forget requests as they work, and — if you turn it on when the Learning page first asks (it is off by default) — whenever a project's customized styles change, Personal Brain asks Codex or Claude to compare them and propose shared-style updates (no agent call when nothing changed). The **Learning** page shows what it is doing and lists proposed changes; your only step is to apply or dismiss each one. Applying creates a new style version that agents reuse on their next task, and History can restore. Proposals from your projects re-check that their sources and the shared style are unchanged, and never overwrite project-private copies.

Agents can use `brain_prepare` to load a version-bound task instruction set, then `brain_review` to check the same set before completion. A requirement passes only with proof of the kind it names: a command and its exit code, a repository file (optionally containing given text, which Personal Brain checks) or a captured output sample. Review criteria an agent does not claim are advisory. A review with no passing requirement stays _not verified_. See [Learning and instruction workflow](docs/LEARNING-AND-INSTRUCTIONS.md) for research decisions, examples and verification limits.

## Data and upgrades

Data stays in ~/.personal-brain-style by default; PB_HOME selects another directory. The package contains no user database, credentials or installed third-party skill files. A new data directory receives the release catalog; review styles before selecting them for a project.

```sh
personal-brain backup /absolute/path/brain-backup.sqlite
npm install -g personal-brain-style
personal-brain doctor
```

After an upgrade, **Library → … → Review catalog updates** lists release styles that changed, including styles whose links to other styles changed. A style you have not edited, from any earlier release, can be updated in one step; styles with your own edits are kept and shown for manual comparison.

Stop the running server before upgrading. Restart afterward. Run `personal-brain connect …` again if the installation path or npx version changes, and once after upgrading to 1.4.0 so Claude Code and Codex get the new `SubagentStart` hook. Keep backups before upgrades; do not run an older version against a migrated database.

To uninstall, run `personal-brain disconnect all`, then `npm uninstall -g personal-brain-style`. Your database is preserved. Removing the data folder is a separate, destructive action.

## Development

Source is grouped by responsibility, with one stable CLI entry point:

```text
src/
  cli.ts          CLI entry point for local and packaged execution
  core/           Models, validation, ranking metadata and SQLite storage
  projects/       Project scope, repository evidence and skill discovery
  instructions/   Task preparation, compliance, review and learning from projects
  agents/         MCP transport, agent hooks, OpenCode plugin, connect launcher and tool bridge
  server/         Local HTTP API and static file serving
  styles/         Release style catalog (global-style-catalog.ts), seeds and versioned upgrades
web/              Browser TypeScript source
public/           HTML, CSS and generated browser JavaScript
scripts/          Development, packaging and agent setup commands
tests/            Behavior and regression tests
examples/         Sample style catalog
docs/             Architecture, workflows and operating guides
dist/             Generated npm package contents (do not edit)
```

Keep agent and HTTP adapters thin; place shared behavior in the relevant source module. Update importing tests when moving a module. Keep the `src/cli.ts` entry point stable for existing agent registrations. The package build recursively compiles source modules and preserves their directory layout.

```sh
npm install
npm run build:package
npm test
npm pack
node scripts/test-package.mjs
```

After editing the style catalog, regenerate its documentation with `node scripts/run.mjs scripts/catalog-doc.mjs` (writes docs/STYLE-CATALOG.md), then record the release fingerprints with `node scripts/run.mjs scripts/catalog-baseline.mjs` so unedited styles stay upgradable. Release steps are in [npm release](docs/NPM-RELEASE.md).

### Common development standard and language substyles

The Library has one **Global Development Standard**, inherited by TypeScript,
C#/.NET, Python, Java, Swift, Kotlin and Dart substyles. Select the relevant language
in your project; common rules load once. Framework rules apply only to the task.
Explicit repository settings override personal formatting defaults.

For preparation/review, pass known `context.languages`, `context.frameworks` and
`context.targets` (for example `typescript`, `react`, `web`). Pass empty arrays when
none apply; omit unknown context and resolve the resulting questions rather than
guessing. Examples of other targets: `api`, `worker`, `cli`, `sdk`, `mobile`.

Existing libraries can use **Library → … → Review standards consolidation**.
The version-bound preview preserves IDs, private copies, project selections and
history; personal edits or overrides require manual comparison. Successful batches
offer guarded Undo. Fresh seeds already include the hierarchy. Compatibility
records are hidden from normal Library lists/discovery but retain old references.
Restart long-running MCP hosts after upgrading to load the extended context schema.
See the [rule mapping and migration report](docs/research/development-standards-implementation-2026-11-07.md).

The npm artifact includes compiled JavaScript and the prebuilt browser UI. No runtime npm dependencies are required. The CLI and UI run locally on loopback; retrieved content is shared with the agent provider when requested. Trace events show observed activity, not proof of model compliance.

MIT licensed. See [platform verification and remaining Windows/macOS checks](docs/PLATFORM-SUPPORT.md). Native platform CI is configured; results must be checked before claiming full compatibility.

## Project and support

Source: [nghiacr002/personal-brain-style](https://github.com/nghiacr002/personal-brain-style). Report reproducible problems through [GitHub Issues](https://github.com/nghiacr002/personal-brain-style/issues).

Package discovery keywords are maintained in `package.json`; npm displays them after the next published version. They describe MCP, agent instructions, skills, project styles and the learning loop.

### Create project-private styles through MCP

Agents can call `brain_create_project_style` with an explicit `projectId`, the current `expectedProjectVersion` from `brain_projects`, and a `style` containing `keyId` (a stable lowercase slug), `domain`, `title`, `summary` and `content`. Optional fields include skill references, templates (`examples`), review criteria and required style IDs. The capability must already exist.

The style is private to that project and selected by default. Use `select: false` to save an unselected alternative. If that capability is Pick one and already has a selected style, update it with `brain_update_project_style` or change the selection in Configure project. Matching uses the immutable `keyId`, not the display title. A global match is selected and personalized for the project; a private match is updated rather than duplicated. Different projects can own the same private key until publishing establishes its global identity. Publishing reuses an existing global key and never overwrites its content; private variants retain their content and link to the global style. Global edits belong in the Library or the Learning page. New keys are generated from the title when omitted. The editor displays the key and locks it after creation. Existing conflicting legacy records retain distinct keys and their original content/history. Restart an existing MCP connection to discover the new tool; the ChatGPT read-only connection does not expose it.

## Instruction delivery and quality

Agents receive compact instructions: shared boilerplate and sections that repeat a style's summary, _Use when_ or principles are removed before delivery. Hooks offer a style only when the prompt matches its title, tags or _Use when_ text strongly enough, not only body words. The session hook gives the agent its session ID to pass as `threadId`, so MCP calls and reviews appear under that session in Trace Explorer.

See [delivery diagnostics and the retrieval baseline](docs/INSTRUCTION-QUALITY.md) for doctor observations, MCP compatibility and the repeatable `npm run test:quality` check.
