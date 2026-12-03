import type {BrainDB} from '../core/database.ts';
import {PATTERN_DOMAIN, type ScaffoldSpec} from '../core/models.ts';

/** Seeded once per library into Code patterns; later edits and deletions by the user stick. */
export const SCAFFOLD_CATALOG_MARKER = 'scaffold_catalog_v1';

type Seed = {key: string; title: string; summary: string; useWhen: string; scaffold: ScaffoldSpec};

const TS = ['typescript', 'javascript'];

export const seedScaffolds: Seed[] = [
  {
    key: 'ts-feature-slice',
    title: 'Code template — TypeScript feature slice',
    summary:
      'A feature folder with its public entry, types, repository interface, service and a test.',
    useWhen:
      'Use when adding a new feature to a TypeScript project that follows modular feature slices.',
    scaffold: {
      mode: 'feature',
      appliesTo: {patterns: ['modular-feature-slices'], languages: TS},
      root: '{features}/{{pb:name}}',
      files: [
        {
          path: 'index.ts',
          content: `// Public entry of the {{pb:name}} feature. Other features import only from this file.
export { {{pb:nameCamel}}Service } from './{{pb:name}}.service';
export type { {{pb:Name}} } from './{{pb:name}}.types';
`,
        },
        {
          path: '{{pb:name}}.types.ts',
          content: `export type {{pb:Name}} = {
  id: string;
};
`,
        },
        {
          path: '{{pb:name}}.repository.ts',
          content: `import type { {{pb:Name}} } from './{{pb:name}}.types';

/** Data access for {{pb:name}}: the only part of this feature that talks to storage. */
export interface {{pb:Name}}Repository {
  findById(id: string): Promise<{{pb:Name}} | null>;
}
`,
        },
        {
          path: '{{pb:name}}.service.ts',
          content: `import type { {{pb:Name}}Repository } from './{{pb:name}}.repository';
import type { {{pb:Name}} } from './{{pb:name}}.types';

/** Business rules for {{pb:name}}. No I/O here: storage goes through the repository. */
export function {{pb:nameCamel}}Service(repository: {{pb:Name}}Repository) {
  return {
    async get(id: string): Promise<{{pb:Name}}> {
      const found = await repository.findById(id);
      if (!found) {
        throw new Error(\`{{pb:Name}} \${id} not found\`);
      }
      return found;
    },
  };
}
`,
        },
        {
          path: '{{pb:name}}.service.test.ts',
          content: `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { {{pb:nameCamel}}Service } from './{{pb:name}}.service';

test('{{pb:name}}: get returns a stored item and rejects an unknown id', async () => {
  const service = {{pb:nameCamel}}Service({ findById: async (id) => (id === '1' ? { id } : null) });
  assert.deepEqual(await service.get('1'), { id: '1' });
  await assert.rejects(service.get('2'), /not found/);
});
`,
        },
      ],
      next: [
        "Use the project's test runner if it is not node:test.",
        "Implement the repository with the project's data access, inside this feature folder.",
        "Expose routes or handlers through this feature's index.ts only.",
      ],
    },
  },
  {
    key: 'dotnet-feature-slice',
    title: 'Code template — .NET feature slice',
    summary: 'A feature folder with minimal API endpoints, a service and a repository interface.',
    useWhen: 'Use when adding a new feature to a .NET project that follows modular feature slices.',
    scaffold: {
      mode: 'feature',
      appliesTo: {patterns: ['modular-feature-slices'], languages: ['csharp']},
      root: '{features}/{{pb:Name}}',
      defaults: {features: 'Features'},
      files: [
        {
          path: '{{pb:Name}}Endpoints.cs',
          content: `namespace Features.{{pb:Name}};

/// Public entry of the {{pb:Name}} feature: its HTTP endpoints.
public static class {{pb:Name}}Endpoints
{
    public static IEndpointRouteBuilder Map{{pb:Name}}(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/{{pb:name}}");
        group.MapGet("/{id}", async (string id, {{pb:Name}}Service service, CancellationToken ct) =>
            await service.Get(id, ct) is { } found ? Results.Ok(found) : Results.NotFound());
        return app;
    }
}
`,
        },
        {
          path: '{{pb:Name}}Service.cs',
          content: `namespace Features.{{pb:Name}};

public sealed record {{pb:Name}}Item(string Id);

/// Business rules for {{pb:Name}}; storage goes through the repository.
public sealed class {{pb:Name}}Service(I{{pb:Name}}Repository repository)
{
    public Task<{{pb:Name}}Item?> Get(string id, CancellationToken ct) => repository.FindById(id, ct);
}
`,
        },
        {
          path: 'I{{pb:Name}}Repository.cs',
          content: `namespace Features.{{pb:Name}};

/// Data access for {{pb:Name}}: the only part of this feature that talks to storage.
public interface I{{pb:Name}}Repository
{
    Task<{{pb:Name}}Item?> FindById(string id, CancellationToken ct);
}
`,
        },
      ],
      next: [
        "Replace the Features namespace prefix with the project's root namespace.",
        'Call app.Map{{pb:Name}}() and register {{pb:Name}}Service and its repository in Program.cs.',
        'Add tests for {{pb:Name}}Service in the test project.',
      ],
    },
  },
  {
    key: 'ts-operation',
    title: 'Code template — TypeScript operation',
    summary: 'A business operation and its test, used when a feature has no operation to copy yet.',
    useWhen: 'Use when adding the first operation to a TypeScript feature.',
    scaffold: {
      mode: 'operation',
      appliesTo: {languages: TS},
      files: [
        {
          path: '{{pb:name}}.ts',
          content: `export type {{pb:Name}}Input = Record<string, never>;
export type {{pb:Name}}Result = Record<string, never>;

/** {{pb:Name}}: one business operation of this feature. */
export async function {{pb:nameCamel}}(input: {{pb:Name}}Input): Promise<{{pb:Name}}Result> {
  // The business rules agreed in the clarify table go here.
  throw new Error('{{pb:nameCamel}} is not implemented yet: ' + JSON.stringify(input));
}
`,
        },
        {
          path: '{{pb:name}}.test.ts',
          content: `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { {{pb:nameCamel}} } from './{{pb:name}}';

test('{{pb:name}}: replace with the agreed examples', async () => {
  await assert.rejects({{pb:nameCamel}}({}), /not implemented/);
});
`,
        },
      ],
      touch: [
        "Export {{pb:nameCamel}} from the feature's index.ts.",
        "Register it where the feature's routes or handlers are registered.",
      ],
    },
  },
  {
    key: 'cqrs-command-ts',
    title: 'Code template — CQRS command (TypeScript)',
    summary: "A command, its handler and a handler test under the feature's commands folder.",
    useWhen: 'Use when adding a state-changing operation to a TypeScript feature that uses CQRS.',
    scaffold: {
      mode: 'operation',
      appliesTo: {patterns: ['cqrs'], languages: TS},
      files: [
        {
          path: 'commands/{{pb:name}}.command.ts',
          content: `/** Asks to change state; returns no read model. */
export type {{pb:Name}}Command = {
  id: string;
};
`,
        },
        {
          path: 'commands/{{pb:name}}.handler.ts',
          content: `import type { {{pb:Name}}Command } from './{{pb:name}}.command';

/** Handles {{pb:Name}}Command. Validates, changes state, and returns only an id or nothing. */
export async function handle{{pb:Name}}(command: {{pb:Name}}Command): Promise<void> {
  // The business rules agreed in the clarify table go here.
  throw new Error('handle{{pb:Name}} is not implemented yet: ' + command.id);
}
`,
        },
        {
          path: 'commands/{{pb:name}}.handler.test.ts',
          content: `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle{{pb:Name}} } from './{{pb:name}}.handler';

test('{{pb:name}}: replace with the agreed examples', async () => {
  await assert.rejects(handle{{pb:Name}}({ id: '1' }), /not implemented/);
});
`,
        },
      ],
      touch: [
        "Register handle{{pb:Name}} where the feature's other command handlers are registered.",
      ],
    },
  },
  {
    key: 'modular-monolith-module-ts',
    title: 'Code template — modular monolith module (TypeScript)',
    summary: 'A new bounded context: public api, domain, infrastructure, events and a test.',
    useWhen:
      'Use when adding a new business domain (bounded context) to a TypeScript modular monolith.',
    scaffold: {
      mode: 'feature',
      appliesTo: {patterns: ['modular-monolith'], languages: TS},
      root: '{modules}/{{pb:name}}',
      files: [
        {
          path: 'index.ts',
          content: `// Public entry of the {{pb:name}} module: other modules use only this file and events/.
export * from './api';
`,
        },
        {
          path: 'api/index.ts',
          content: `import { {{pb:Name}} } from '../domain/{{pb:name}}';

/** What other modules may call. Keep it small and stable. */
export function describe{{pb:Name}}(id: string): string {
  return new {{pb:Name}}(id).describe();
}
`,
        },
        {
          path: 'domain/{{pb:name}}.ts',
          content: `/** The {{pb:name}} aggregate. State changes only through its methods; no I/O here. */
export class {{pb:Name}} {
  constructor(readonly id: string) {}

  describe(): string {
    return \`{{pb:Name}} \${this.id}\`;
  }
}
`,
        },
        {
          path: 'infrastructure/{{pb:name}}.repository.ts',
          content: `import type { {{pb:Name}} } from '../domain/{{pb:name}}';

/** Storage for this module's own tables only. */
export interface {{pb:Name}}Repository {
  findById(id: string): Promise<{{pb:Name}} | null>;
}
`,
        },
        {
          path: 'events/index.ts',
          content: `/** Integration events this module publishes for other modules. */
export type {{pb:Name}}Event = { type: '{{pb:name}}.changed'; id: string };
`,
        },
        {
          path: '{{pb:name}}.test.ts',
          content: `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describe{{pb:Name}} } from './api';

test('{{pb:name}}: the public api describes an item', () => {
  assert.equal(describe{{pb:Name}}('1'), '{{pb:Name}} 1');
});
`,
        },
      ],
      next: [
        "Give the module its own tables or schema; never read another module's tables.",
        'Publish changes as events from events/ instead of calling other modules directly.',
      ],
    },
  },
  {
    key: 'node-fastify-service',
    title: 'Service starter — TypeScript / Node.js (Fastify)',
    summary:
      'A new TypeScript service on Fastify with tsx, strict TypeScript and the node test runner.',
    useWhen: 'Use when starting a new TypeScript backend service.',
    scaffold: {
      mode: 'starter',
      appliesTo: {languages: TS},
      create:
        'mkdir {{pb:name}} && cd {{pb:name}} && npm init -y && npm install fastify && npm install --save-dev typescript tsx @types/node && npm pkg set type=module scripts.dev="tsx watch src/server.ts" scripts.start="tsx src/server.ts" scripts.typecheck="tsc --noEmit" scripts.test="tsx --test"',
      files: [
        {
          path: 'tsconfig.json',
          content: `{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "skipLibCheck": true,
    "noEmit": true
  },
  "include": ["src"]
}
`,
        },
        {
          path: 'src/server.ts',
          content: `import Fastify from 'fastify';

const app = Fastify({ logger: true });
app.get('/health', async () => ({ status: 'ok' }));

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
app.listen({ port, host }).catch((error) => {
  app.log.error(error);
  process.exit(1);
});
`,
        },
      ],
      pattern: 'modular-feature-slices@1',
      styles: [
        'development',
        'coding-typescript',
        'structure-backend-typescript',
        'software-design',
      ],
      hardening: {checkCommands: ['npm run typecheck', 'npm test']},
      firstFeature: 'ts-feature-slice',
    },
  },
  {
    key: 'dotnet-webapi-service',
    title: 'Service starter — .NET minimal API',
    summary: 'A new ASP.NET Core minimal API service created with dotnet new webapi.',
    useWhen: 'Use when starting a new .NET backend service.',
    scaffold: {
      mode: 'starter',
      appliesTo: {languages: ['csharp']},
      create: 'dotnet new webapi -n {{pb:Name}} -o {{pb:name}}',
      pattern: 'modular-feature-slices@1',
      styles: ['development', 'coding-csharp', 'structure-backend-dotnet', 'software-design'],
      hardening: {checkCommands: ['dotnet build -warnaserror']},
      firstFeature: 'dotnet-feature-slice',
    },
  },
];

const describe = (s: Seed) =>
  `${s.title.toUpperCase()}\n${s.summary}\n\n${s.scaffold.mode === 'starter' ? `Creates the service with: ${s.scaffold.create || '(files only)'}` : 'Files:\n' + (s.scaffold.files || []).map((f) => '- ' + f.path).join('\n')}${(s.scaffold.next || []).length ? '\n\nAfter generating:\n' + s.scaffold.next!.map((x) => '- ' + x).join('\n') : ''}`;

export function installScaffoldCatalog(db: BrainDB): number {
  return db.transaction(() => {
    if (db.db.prepare('SELECT 1 FROM meta WHERE key=?').get(SCAFFOLD_CATALOG_MARKER)) {
      return 0;
    }
    if (!db.hasDomain(PATTERN_DOMAIN)) {
      db.db
        .prepare('INSERT INTO domains(id,name,combinable) VALUES(?,?,1)')
        .run(PATTERN_DOMAIN, 'Code patterns');
    }
    let added = 0;
    for (const s of seedScaffolds) {
      const exists = db.db
        .prepare(
          "SELECT 1 FROM records WHERE json_extract(snapshot,'$.keyId')=? AND json_extract(snapshot,'$.projectId') IS NULL",
        )
        .get(s.key);
      if (!exists) {
        db.create({
          kind: 'example',
          domain: PATTERN_DOMAIN,
          keyId: s.key,
          title: s.title,
          summary: s.summary,
          useWhen: s.useWhen,
          content: describe(s),
          tags: ['code-template', s.scaffold.mode, ...(s.scaffold.appliesTo?.patterns || [])],
          priority: 80,
          status: 'active',
          checks: [],
          backend: null,
          scaffold: s.scaffold,
        });
        added++;
      }
    }
    db.db.prepare('INSERT INTO meta(key,value) VALUES(?,?)').run(SCAFFOLD_CATALOG_MARKER, '1');
    return added;
  });
}

export const CATALOG_LINKS_MARKER = 'hardening_catalog_links_v1';
const TS_LANGS = ['typescript', 'javascript'];
const MOBILE = ['dart', 'kotlin', 'swift'];
/** Structure styles each code pattern links to, per language. */
const STRUCTURE_LINKS: Record<string, Array<[string, string[]]>> = {
  backend: [
    ['structure-backend-typescript', TS_LANGS],
    ['structure-backend-dotnet', ['csharp']],
  ],
  frontend: [
    ['structure-frontend-typescript', TS_LANGS],
    ['structure-frontend-mobile', MOBILE],
  ],
};
const FRONTEND_PATTERNS = new Set(['feature-sliced-frontend', 'mvvm']);

/**
 * One-time links for the hardening seeds: the Project hardening style requires Quality control
 * (its "evidence, or it isn't done" uses those statuses), and each code pattern conditionally links
 * its project-structure styles and code templates by language. Missing styles are skipped, and a
 * pattern's rules are unchanged (pinned versions keep enforcing the same rules).
 */
export function installCatalogLinks(db: BrainDB): number {
  return db.transaction(() => {
    if (db.db.prepare('SELECT 1 FROM meta WHERE key=?').get(CATALOG_LINKS_MARKER)) {
      return 0;
    }
    const global = db.list({limit: 300}).filter((r) => !r.projectId && r.status === 'active');
    const byKey = (key: string) => global.find((r) => r.keyId === key);
    let changed = 0;
    const hardening = byKey('project-hardening');
    const quality = byKey('quality-control');
    if (hardening && quality && !hardening.requiredIds?.includes(quality.id)) {
      db.update(
        hardening.id,
        {requiredIds: [...(hardening.requiredIds || []), quality.id]},
        hardening.version,
      );
      changed++;
    }
    const templates = global.filter(
      (r) => r.kind === 'example' && r.scaffold && r.scaffold.mode !== 'starter',
    );
    for (const pattern of global.filter((r) => r.domain === PATTERN_DOMAIN && r.pattern)) {
      const key = pattern.keyId!;
      const wanted = [
        ...STRUCTURE_LINKS[FRONTEND_PATTERNS.has(key) ? 'frontend' : 'backend'].flatMap(
          ([styleKey, languages]) => {
            const style = byKey(styleKey);
            return style ? [{recordId: style.id, when: {languages}}] : [];
          },
        ),
        ...templates
          .filter((t) => t.scaffold!.appliesTo?.patterns?.includes(key))
          .map((t) => ({
            recordId: t.id,
            when: {
              activities: ['implement'],
              ...(t.scaffold!.appliesTo?.languages?.length
                ? {languages: t.scaffold!.appliesTo.languages}
                : {}),
            },
          })),
      ];
      const existing = pattern.supportingLinks || [];
      const added = wanted.filter((w) => !existing.some((l) => l.recordId === w.recordId));
      if (added.length && existing.length + added.length <= 12) {
        db.update(pattern.id, {supportingLinks: [...existing, ...added]}, pattern.version);
        changed++;
      }
    }
    db.db.prepare('INSERT INTO meta(key,value) VALUES(?,?)').run(CATALOG_LINKS_MARKER, '1');
    return changed;
  });
}
