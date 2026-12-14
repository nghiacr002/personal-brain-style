# Project hardening

Project hardening makes coding agents finish only when the project's own checks pass. Agents cannot change the acceptance tests you locked, and your final check decides whether the work is accepted. Everything runs on your machine: no CI, no GitHub, git optional.

```
agent edits ──▶ pre-tool guard ──▶ protected path? ──yes──▶ denied, reason sent to agent
                                        │no ──▶ matching code pattern rules shown to the agent
                                        ▼
               after the edit ──▶ path/imports/semgrep rules on that file ──▶ violations sent back
agent says done ──▶ done gate: settings approved ─▶ lock exists ─▶ locked files unchanged
                ─▶ no skipped/focused tests ─▶ code pattern "block" rules ─▶ each check command exits 0
                                        │ any failure: "NOT DONE: …" goes back to the agent
                                        ▼
you run "harden verify" ──▶ done gate + full checks + hold-out tests ──▶ saved to project activity
```

## Requirements

- The project folder is linked (Projects → project → Link repository), so it has `.personal-brain.json`. Unregistered folders get no Personal Brain styles or checks at all.
- Hooks are up to date: run `personal-brain connect claude` (and `codex`) once after updating, then start new agent sessions.

## Turn it on

In the app: open the project, then the **Hardening** tab. Tick **Hardening on**, fill in the checks and **Save settings**. Saving writes `.personal-brain.json` and approves it in one step. The tab also locks the tests, runs the final check, and shows any hand edit next to what you approved.

Or, in the project folder, in your own terminal:

```
personal-brain harden init
```

This adds a `hardening` section to `.personal-brain.json` (check commands are suggested from `package.json`), shows it, and asks you to type the project name to approve it. Settings:

| Setting | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Turns hardening on or off |
| `acceptanceDir` | `tests/acceptance` | Folder of locked acceptance tests |
| `checkCommands` | from `package.json` | Run in order by the done gate; each must exit 0 |
| `fullCheckCommands` | `[]` | Slow checks for your final check only (mutation, secret scan) |
| `protectedPaths` | `[]` | Extra paths agents may not write. Always added: the acceptance folder, `.personal-brain.json`, `.claude/**`, `.codex/**`, `.opencode/**` |
| `holdoutDir`, `holdoutCommand` | `null` | Hold-out tests outside the project; the command gets `HOLDOUT_DIR` |
| `timeoutSeconds` | `600` | Time limit for all check commands together |

Unknown keys are rejected. To change settings later, edit the file yourself, then run `personal-brain harden approve`. Until you approve, the done gate blocks with "project configuration changed outside Personal Brain".

## Lock the acceptance tests

After reviewing the tests in `acceptanceDir`, use **Lock acceptance tests** on the Hardening tab, or:

```
personal-brain harden lock
```

Personal Brain stores a SHA-256 of every file. Lock again only when **you** change the tests; earlier locks stay as history.

## Before accepting the work

Use **Run final check** on the Hardening tab, or:

```
personal-brain harden verify
```

It runs the done gate, `fullCheckCommands` and the hold-out tests, prints a Pass/Fail line for each, and saves the result to project activity. Hold-out output is never shown or stored, only pass or fail. With hardening off nothing is checked, so the result is **Not verified**, never a pass.

The Hardening tab also shows the latest done gate result. When an agent stops while the gate still fails (Claude and Codex let it stop the second time, so it cannot loop), you see a warning, the session context of the next session repeats it, and it stays until a later run passes.

## Worktrees

Settings always come from the approved project folder. When an agent works in a git worktree of it, the done gate, the code pattern checks and `harden check`/`harden verify` run in that worktree, and its own acceptance tests and `.personal-brain.json` are protected too. The gate's first line names the worktree it checked.

## Evidence in reviews

In a hardened project, `brain_review` accepts a command's exit code only when the done gate ran that command in the same checkout in the last two hours, and nothing in that checkout has changed since (in git: the commit plus every changed, staged or untracked file). Each checkout keeps its own result, so agents in parallel worktrees do not overwrite each other's evidence. An exit code the agent only reports stays **Not verified**; running `personal-brain harden check` first turns it into an observed pass. Each review also says whether every pass was observed by Personal Brain (`observed`) and how many rest on the agent's word.

## Code patterns

Every session and every agent in a hardened project follows one code pattern. The patterns are rule packs stored in Personal Brain (the **Code patterns** capability), not in the repository.

- **Default:** with no choice, `modular-feature-slices` applies and the session says "(default)".
- **Choose:** on the Hardening tab, pick one architecture and any add-ons, then **Save pattern**. Choices are pinned to the version you saw (`clean-architecture@1`); updating a pack never changes a project until you change the pin.
- **Seed packs:** architectures `modular-feature-slices`, `clean-architecture`, `hexagonal`, `layered`, `modular-monolith`; add-ons `cqrs`, `ddd-aggregates`, `result-errors`, `outbox-events`, `mvvm`, `feature-sliced-frontend`. `personal-brain pattern list` shows them; `pattern show <name>` prints one as JSON.
- **Where rules act:** session start announces the rule set and version; before an edit the agent sees only the rules covering that file; after the edit the fast checks run on it; the done gate runs every `block` rule on the whole project.
- **Language paths:** packs are language-neutral. A pack's `structureLinks` supply paths per detected language (for example .NET projects use `**/*Domain`, `**/*Infrastructure`).

### Overrides and turned-off rules

Edit `patterns` in `.personal-brain.json`, then approve it on the Hardening tab (or `personal-brain harden approve`):

```json
"patterns": {
  "architecture": "clean-architecture@1",
  "addons": ["cqrs@1"],
  "override": {"clean-architecture/layers": {"domain": "core"}, "cqrs/handlers-in-fixed-folders": {"severity": "warn"}},
  "disable": [{"id": "clean-architecture/application-no-infrastructure", "reason": "legacy module, remove by Q2"}],
  "referenceSlice": "src/features/orders/"
}
```

`override` keys name a pack setting (`pack/setting`) or a rule (`pack/rule`, which may change only `severity` or `applies_to`). Every `disable` entry needs a reason. Unknown keys, two architectures, a missing `requires` or a `conflictsWith` clash are rejected, and the done gate reports "hardening misconfigured".

### Write your own pack

Write a JSON file and save it with `personal-brain pattern save pack.json` (interactive terminal; saving an existing pack makes a new version):

```json
{
  "key": "company-base",
  "title": "Company base rules",
  "summary": "House rules for every service.",
  "useWhen": "Use for all company services.",
  "pattern": {
    "group": "add-on",
    "settings": {"handlers": "src/**/handlers"},
    "rules": [
      {"id": "handlers-no-db", "tell": "Handlers call repositories, never the DB client directly.",
       "applies_to": ["{handlers}/**"], "severity": "block", "check": {"imports": {"forbid": ["src/**/db/**"]}}},
      {"id": "money-is-decimal", "tell": "Money is always a decimal type, never float.",
       "applies_to": ["src/**"], "severity": "block", "check": {"semgrep": {"rule": "rules: [...]"}}}
    ]
  }
}
```

| Check | What it does |
|---|---|
| `path` | `allow` / `deny` globs and a `name` regular expression for files in scope |
| `imports` | `forbid` / `allow` globs on import targets (relative, `@/`, dotted names); `sameSlice` allows imports inside the file's own slice |
| `semgrep` | Runs the local Semgrep CLI with the stored rule. Not installed: the rule is "not enforced" before edits and blocks the done gate as "checker unavailable" unless its severity is `warn` |
| `command` | Runs a command at the done gate; with `script` and `sha256`, a changed script blocks with "check script changed since pinned" |
| `review` | Questions the agent must answer in its hand-off; never blocks |

Globs use `{setting}` or `{setting.key}` from the pack's `settings`. Agents cannot create or change packs, but they can propose new ones learned from a repository with `brain_propose_pattern`; the proposal shows how well the rules fit that code and waits on the Learning page (see [SCAFFOLDING.md](SCAFFOLDING.md)).

## Commands

| Command | Who | What |
|---|---|---|
| `harden status` | anyone | Current state, protected paths, lock |
| `harden check` | anyone, agents included | Runs the done gate now. Exits 0 when it passes, 1 when blocked and 3 when hardening is off (nothing was checked), so a CI step never reads "off" as a pass |
| `harden init`, `approve`, `lock`, `verify` | you only | Need an interactive terminal and the typed project name; agents' shell calls to them are also denied |
| `pattern list`, `pattern show <name>` | anyone | The code pattern catalog |
| `pattern save <pack.json>` | you only | Creates a pack or a new version of one |

## Host coverage

| Host | Guard | Done gate |
|---|---|---|
| Claude Code | Edit, Write, MultiEdit, NotebookEdit and Bash | `Stop` hook |
| Codex | Bash and apply_patch | `Stop` hook |
| opencode | `tool.execute.before` in the plugin (if the guard cannot start in a hardened folder, the tool call is blocked); rule violations are appended to the edit's result | Not enforced: opencode has no blocking completion hook. The session context tells the agent to run `harden check`; your `harden verify` still catches everything |
| Other hosts | Not enforced | Not enforced |

## Honest limit

An agent with full shell rights on the same machine could still find a workaround (for example, writing the database through an unusual command, or sending the app's own browser headers to its local API). If Personal Brain cannot open its database, the hooks of a folder whose `.personal-brain.json` enables hardening block rather than allow. Rule checks that cannot read a file (unreadable, over 8 MB, or a project over 100,000 files) report it as not verified instead of passing. The guard stops normal drift and shortcuts, and the lock catches any change to the tests. Your own `harden verify` is the final judge.
