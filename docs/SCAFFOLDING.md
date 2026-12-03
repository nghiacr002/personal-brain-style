# Code templates and service starters

Templates create, pattern rules keep. A code template gives an agent a ready file plan for something new; the project's code pattern rules (see [HARDENING.md](HARDENING.md)) keep that code in shape afterwards. Personal Brain plans; the agent writes the files, so the edit guard and the rule checks cover generated code too.

```
new feature ──────────▶ brain_scaffold mode "feature"   ──▶ template that fits the code pattern + language
new operation in a ───▶ brain_scaffold mode "operation" ──▶ the feature's closest existing operation, renamed,
existing feature                                            + every touch point (exports, routes, registrations)
                                                            (no operation yet: the operation template)
change existing ──────▶ no template: clarify, regression test first, done gate (Project hardening)
behaviour
new service ──────────▶ personal-brain start / New service ──▶ stack generator + project, link, pattern, hardening
```

## Library templates

The Library type **Templates** has three badges:

| Badge | What it is |
|---|---|
| Document template | A document outline (ADR, PRD, LLD …). Unchanged. |
| Code template | A `feature` or `operation` scaffold: files with placeholders, the code pattern and languages it fits. |
| Service starter | A `starter`: the stack's create command, styles, code pattern, hardening and a first feature. |

Placeholders: `{{pb:name}}` kebab-case, `{{pb:Name}}` PascalCase, `{{pb:nameCamel}}`, `{{pb:name_snake}}`, `{{pb:NAME_SNAKE}}`. Paths may also use the code pattern's settings, for example `{features}/{{pb:name}}`; a glob setting such as .NET's `**/Features` uses the existing folder, or the template's `defaults`.

Seeded templates (in the Code patterns capability): `ts-feature-slice`, `dotnet-feature-slice`, `ts-operation`, `cqrs-command-ts`, `modular-monolith-module-ts` (a new business domain in a modular monolith), and the starters `node-fastify-service` and `dotnet-webapi-service`. Each seed's generated code passes its own pattern's rules (tested).

## How agents use them

- Session start names the templates that fit: "CODE TEMPLATES: before creating a new feature or adding an operation to one, call brain_scaffold."
- When an agent is about to create a file in a new feature folder, or a new file in an existing feature, the pre-edit hook points it to `brain_scaffold` once per session.
- `brain_scaffold` is read-only and returns drafts, touch points, steps, warnings and the code pattern rules that will check the files. It never writes protected paths (acceptance tests, `.personal-brain.json`, hook settings) and flags files that already exist.

### Adding an operation to an existing feature

`brain_scaffold {mode: "operation", feature: "src/features/orders", name: "cancel-order"}`:

1. Finds the feature's closest operation: the one with the most files (handler, test, schema), most recently changed; `like` picks one by name. Feature-wide wiring (`routes`, `module`, `container` …) is never a sibling.
2. Drafts each of its files renamed in every case (`createOrder` → `cancelOrder`, `CreateOrder` → `CancelOrder`, `create_order` → `cancel_order`); unrelated words such as `border` are untouched. The drafts keep the project's conventions; the agent must replace the copied business logic.
3. Lists every line elsewhere that names the sibling: exports, routes, registrations. The agent adds the equivalent line for the new operation. For C#, Java and Kotlin this comes from name search, and registration by reflection may be missed (the plan says so).

## Save a feature as a template

On the project's **Hardening & templates** tab, use **Save a feature as a template** (or `personal-brain scaffold save <folder> <key>` in your own terminal). Every case of the folder's name becomes a placeholder, and the folder's parent becomes the code pattern setting it matches. Saving the same key again makes a new version.

## Learned from your repositories

While agents work in a repository, they can propose what they find there; you review it on the **Learning** page before anything is saved.

- `brain_propose_template {folder, key, reason}`: a well-shaped feature folder that no template fits becomes a template proposal. Personal Brain turns every case of the folder's name into placeholders.
- `brain_propose_pattern {key, title, summary, useWhen, pattern, reason}`: structure rules the repository follows consistently become a code pattern proposal. Personal Brain runs the rules on the repository and attaches the result; agents use `dryRun: true` first and refine until the rules describe the code.

On the Learning page, a template proposal lists its files (each one expandable) and where they go; a pattern proposal shows every rule with **how many places break it in the code today** ("2 of 2 checkable rules already hold"), plus review questions that cannot be checked automatically. **Apply** saves it in the Code patterns capability (an existing key gets a new version, and projects keep their pinned version); **Edit** lets you change the JSON first, and it is validated again; **Dismiss** stops the same proposal coming back.

These proposals always wait for you: they are never saved automatically, not even in "save right away" learning mode. Learning off or paused for the project means nothing is recorded.

## Start a new service

Projects → **New service** (or `personal-brain start <starter> <name> --in <parent-folder> [--feature <name>]` in your own terminal). It previews every step, then:

1. Runs the starter's create command (the stack's own generator) in the parent folder. If it fails, nothing else changes.
2. Adds the starter's files.
3. Creates the Personal Brain project with the starter's styles, links the folder, pins the code pattern and turns hardening on, approved.
4. Creates `tests/acceptance/` for your acceptance tests.
5. Optionally adds a first feature from the starter's feature template.

Next: write acceptance tests, lock them, and agents can start.

## Commands

| Command | Who |
|---|---|
| `personal-brain scaffold list` | anyone |
| `personal-brain scaffold plan feature <name>` / `plan operation <folder> <name> [--like <op>]` | anyone |
| `personal-brain scaffold save <folder> <key>` | you only (interactive terminal) |
| `personal-brain start` (list) / `start <starter> <name> --in <folder>` | you only (interactive terminal) |

Agents cannot save templates or start services: the CLI needs an interactive terminal, the app routes accept only the app's own page, and in hardened projects the guard denies those commands.

## Writing a template by hand

A template is a Library template with a `scaffold` section:

```json
{"mode": "feature",
 "appliesTo": {"patterns": ["modular-feature-slices"], "languages": ["typescript"]},
 "root": "{features}/{{pb:name}}",
 "files": [{"path": "index.ts", "content": "export * from './{{pb:name}}.service';\n"}],
 "next": ["Register the routes in the app."]}
```

`mode` is `feature`, `operation` (files relative to the feature folder; `touch` lists places that usually change) or `starter` (`create`, `pattern`, `styles` by style key, `hardening`, `firstFeature`). Paths must stay inside the project.

## Limits

- Templates are one-time starting points: Personal Brain does not re-apply a newer template version to code already generated. The code pattern rules catch drift instead.
- The seeded .NET starter uses `dotnet new webapi`; with SDK 10.0.201 that template references `Microsoft.OpenApi` 2.0.0, which has a known high-severity advisory, so `dotnet build -warnaserror` (the starter's check) fails until you update that package. Verified 2026-12-02.
