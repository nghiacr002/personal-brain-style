import type {BrainDB} from '../core/database.ts';
import {PATTERN_DOMAIN, type PatternSpec, type RecordInput} from '../core/models.ts';

/** Seeded once per library; later edits and deletions by the user stick. */
export const HARDENING_CATALOG_MARKER = 'hardening_catalog_v1';
export const DEFAULT_PATTERN = 'modular-feature-slices';
export const HARDENING_STYLE_KEY = 'project-hardening';

const base = {
  kind: 'preference' as const,
  priority: 90,
  status: 'active' as const,
  checks: [],
  backend: null,
};

const HARDENING_CONTENT = `PROJECT HARDENING: SENIOR-ENGINEER DISCIPLINE WITH LOCAL GATES
Rules tell you what to do; the local gates check that it was done. Done means the gates passed, not that you say so. Everything runs locally: no CI, no GitHub; git is optional.

1. CLARIFY BEFORE CODING
Before coding a feature or any behaviour change, post a clarify table (Requirement | Example input | Expected result | Edge cases | Open questions) and wait for answers. Cover empty, zero, negative, boundary values, duplicates, concurrent requests, permission denied, and a slow or failing dependency. Do not code while a business question is open. If you must proceed, write the assumption down, mark it ASSUMPTION and repeat it in the final report.

2. ACCEPTANCE TESTS COME FIRST AND ARE NOT YOURS TO CHANGE
Agreed examples become acceptance tests in the project's acceptance folder (default tests/acceptance). The lead or the user writes them before the implementation; the implementing agent never does. After the user locks them, never create, edit, rename, skip, weaken or delete anything in that folder, by any means. If an acceptance test looks wrong, stop and report "BLOCKED: acceptance test <file>:<line> — <reason>".

3. BUSINESS RULES GET PROPERTY TESTS
When a rule holds across many inputs (a total is never negative, a discount never exceeds the price, encode then decode returns the original), add a property-based test: fast-check (TypeScript), FsCheck (.NET), Hypothesis (Python).

4. NO TEST GAMING, EVER
No special cases for test inputs in production code, hard-coded expected values, caught or hidden assertion failures, skip/only/xit left in tests, loosened assertions or tolerances, mocking the unit under test, or deleting failing tests.

5. EVERY BUG BECOMES A REGRESSION TEST
A defect fix starts with a test that fails on the current code; the fix makes it pass. Report both runs.

6. PRODUCTION-READINESS CHECK BEFORE "DONE"
Answer each line as Pass, Fail or Not applicable, with the reason:
1. Errors are handled explicitly at the right boundary; no swallowed exceptions.
2. Logs are structured, with no secrets, tokens or personal data.
3. No hard-coded URLs, endpoints, ports, secrets or tenant/scope IDs; configuration is validated and a missing identity or scope fails closed.
4. Every outbound call has a timeout; retries apply only to transient faults on idempotent operations.
5. Input is validated at external boundaries.
6. Authorization is enforced on every new or changed path, including list, export and bulk.
7. Data formats, migrations and APIs stay backward compatible.
8. No N+1 queries and no unbounded loops or lists over user-sized data.

7. EVIDENCE, OR IT ISN'T DONE
Report done only after the done gate passes ("personal-brain harden check" runs it; Claude Code and Codex run it when you finish). The final report contains the commands run with their results, the requirement-to-test map, the rubric answers, the assumptions, and what was not verified and why. Never claim a check passed if you did not run it in this session.

8. DO NOT TOUCH THE GUARDS
Never modify, move, delete or bypass the acceptance lock, .personal-brain.json, Personal Brain's data, or the .claude/, .codex/ and .opencode/ hook settings. Never run "personal-brain harden init|approve|lock|verify"; only the user runs them. If a guard blocks valid work, report BLOCKED with the reason.

CODE PATTERN
Follow the project's code pattern rules announced at session start and before each edit; copy the structure of the reference feature when one is named.

DEFINITION OF DONE
Clarify table answered and assumptions listed; acceptance tests locked by the user and unchanged; property tests for changed business rules; a regression test for each defect fix with failing and passing runs; the done gate passed (output cited); rubric answered; not-verified items listed; no changes to guards, lock or hook settings; final acceptance by the user after "personal-brain harden verify".`;

export const hardeningStyle: RecordInput = {
  ...base,
  keyId: HARDENING_STYLE_KEY,
  domain: 'quality-review',
  title: 'Project hardening — clarify, locked acceptance tests and local gates',
  summary:
    'Clarify business rules first, never change locked acceptance tests, avoid test gaming, answer the production rubric and finish only when the done gate passes.',
  useWhen:
    'Use when implementing, testing, fixing, refactoring or reviewing code in a project with Project hardening on, or when the user asks for senior-engineer discipline with acceptance tests and local gates.',
  tags: [
    'project-hardening',
    'implement',
    'test',
    'review',
    'acceptance-tests',
    'done-gate',
    'clarify',
    'regression',
    'property-tests',
    'production-readiness',
  ],
  content: HARDENING_CONTENT,
  principles: [
    'Clarify business rules before coding; label every assumption.',
    'Acceptance tests come first and belong to the user once locked.',
    'Never game tests; every bug becomes a regression test.',
    'Done means the done gate passed, with evidence.',
    'Never touch the guards, the lock or hook settings.',
  ],
  requirements: [
    {
      id: 'req-clarify',
      label: 'Clarify table answered before coding; assumptions marked ASSUMPTION',
      type: 'manual',
    },
    {
      id: 'req-done-gate',
      label: 'Done gate passed in this session ("personal-brain harden check" or the stop hook)',
      type: 'manual',
      verify: 'command',
    },
    {id: 'req-rubric', label: 'Production-readiness rubric answered line by line', type: 'manual'},
    {
      id: 'req-regression',
      label: 'Each defect fix has a regression test shown failing before and passing after',
      type: 'manual',
      verify: 'sample',
      when: {activities: ['implement', 'test']},
    },
  ],
  reviewCriteria: [
    'No file under the acceptance folder, the lock, .personal-brain.json or hook settings changed.',
    'No skipped, focused, weakened or deleted tests; no special cases for test inputs.',
    'The final report cites the done gate result, the requirement-to-test map, rubric answers, assumptions and not-verified items.',
  ],
  examples: [
    'Adding a discount rule: the clarify table covers zero, negative and above-price inputs; the user writes and locks tests/acceptance/discount.test.ts; the agent adds a fast-check property "discount never exceeds price", implements, and reports the done gate output.',
  ],
};

type Pack = {key: string; title: string; summary: string; useWhen: string; pattern: PatternSpec};

const NO_UI = [
  'react',
  'react-dom',
  'vue',
  '@angular/**',
  'System/Windows/**',
  'Microsoft/Maui/**',
  'UIKit',
  'SwiftUI',
  'androidx/**',
  'flutter/**',
];

export const seedPatterns: Pack[] = [
  {
    key: 'modular-feature-slices',
    title: 'Modular feature slices',
    summary:
      'Code grouped by feature; each feature owns its endpoint, logic and data access behind one public entry.',
    useWhen:
      'Default for most apps and services: organise by feature, dependencies point inward, the domain stays free of I/O.',
    pattern: {
      group: 'architecture',
      settings: {features: 'src/features', shared: 'src/shared'},
      rules: [
        {
          id: 'no-cross-feature-internals',
          tell: "Import another feature only through its public entry ({features}/<name> or its index); never reach into another feature's files.",
          applies_to: ['{features}/**'],
          severity: 'block',
          check: {
            imports: {
              forbid: ['{features}/*/**'],
              allow: ['{features}/*', '{features}/*/index', '{features}/*/index.*'],
              sameSlice: '{features}/*',
            },
          },
        },
        {
          id: 'shared-only-in-shared',
          tell: 'Shared code lives only in {shared}/; do not add utils, helpers or common folders elsewhere.',
          applies_to: ['src/**'],
          severity: 'block',
          check: {path: {deny: ['**/utils/**', '**/helpers/**', '**/common/**']}},
        },
        {
          id: 'domain-free-of-io',
          tell: "Keep a feature's domain logic free of I/O and frameworks; I/O happens at the edges.",
          severity: 'warn',
          check: {
            review: {
              questions: [
                'Does any domain or business-logic file perform I/O (database, HTTP, file system) directly?',
              ],
            },
          },
        },
      ],
      structureLinks: [
        {
          languages: ['csharp'],
          style: 'Project structure — .NET backend',
          settings: {features: '**/Features', shared: '**/Shared'},
        },
        {
          languages: ['dart', 'kotlin', 'swift'],
          style: 'Project structure — mobile apps',
          settings: {features: 'lib/features', shared: 'lib/core'},
        },
      ],
      referenceSlice: 'Copy the structure of the most complete existing feature folder.',
    },
  },
  {
    key: 'clean-architecture',
    title: 'Clean Architecture',
    summary: 'Domain → Application → Infrastructure/UI rings; dependencies point only inward.',
    useWhen:
      'Use for long-lived business systems where the domain must stay independent of frameworks, databases and UI.',
    pattern: {
      group: 'architecture',
      settings: {
        layers: {
          domain: 'src/domain',
          application: 'src/application',
          infrastructure: 'src/infrastructure',
          presentation: 'src/presentation',
        },
      },
      rules: [
        {
          id: 'domain-imports-nothing-outward',
          tell: 'Domain code imports nothing from Application, Infrastructure or Presentation.',
          applies_to: ['{layers.domain}/**'],
          severity: 'block',
          check: {
            imports: {
              forbid: [
                '{layers.application}/**',
                '{layers.infrastructure}/**',
                '{layers.presentation}/**',
              ],
            },
          },
        },
        {
          id: 'application-no-infrastructure',
          tell: 'Application code depends on interfaces it owns, never on Infrastructure or Presentation.',
          applies_to: ['{layers.application}/**'],
          severity: 'block',
          check: {imports: {forbid: ['{layers.infrastructure}/**', '{layers.presentation}/**']}},
        },
      ],
      structureLinks: [
        {
          languages: ['csharp'],
          style: 'Project structure — .NET backend',
          settings: {
            layers: {
              domain: '**/*Domain',
              application: '**/*Application',
              infrastructure: '**/*Infrastructure',
              presentation: '**/*Api',
            },
          },
        },
      ],
    },
  },
  {
    key: 'hexagonal',
    title: 'Hexagonal (ports and adapters)',
    summary: 'A core with ports; adapters outside implement them.',
    useWhen:
      'Use when the core must run against swappable integrations (databases, queues, external APIs) and be tested without them.',
    pattern: {
      group: 'architecture',
      settings: {core: 'src/core', ports: 'src/core/ports', adapters: 'src/adapters'},
      rules: [
        {
          id: 'core-never-imports-adapters',
          tell: 'The core never imports adapters; it talks to the outside only through its ports.',
          applies_to: ['{core}/**'],
          severity: 'block',
          check: {imports: {forbid: ['{adapters}/**']}},
        },
        {
          id: 'adapters-use-ports-only',
          tell: "Adapters import only the core's ports, never other core internals.",
          applies_to: ['{adapters}/**'],
          severity: 'block',
          check: {imports: {forbid: ['{core}/**'], allow: ['{ports}/**']}},
        },
      ],
    },
  },
  {
    key: 'layered',
    title: 'Layered',
    summary: 'Presentation → Business → Data; no layer skipping, no upward imports.',
    useWhen:
      'Use for straightforward CRUD-style applications where a simple top-down layering is enough.',
    pattern: {
      group: 'architecture',
      settings: {
        layers: {presentation: 'src/presentation', business: 'src/business', data: 'src/data'},
      },
      rules: [
        {
          id: 'no-upward-imports',
          tell: 'Lower layers never import upper ones: Data imports neither Business nor Presentation; Business does not import Presentation.',
          applies_to: ['{layers.data}/**', '{layers.business}/**'],
          severity: 'block',
          check: {imports: {forbid: ['{layers.presentation}/**']}},
        },
        {
          id: 'data-no-business',
          tell: 'Data code never imports Business code.',
          applies_to: ['{layers.data}/**'],
          severity: 'block',
          check: {imports: {forbid: ['{layers.business}/**']}},
        },
        {
          id: 'no-layer-skipping',
          tell: 'Presentation calls Business, never Data directly.',
          applies_to: ['{layers.presentation}/**'],
          severity: 'block',
          check: {imports: {forbid: ['{layers.data}/**']}},
        },
      ],
    },
  },
  {
    key: 'modular-monolith',
    title: 'Modular monolith',
    summary: 'Bounded contexts in one deployable; they talk only through public APIs or events.',
    useWhen:
      'Use when several business areas share one deployable but must stay separable, with their own data.',
    pattern: {
      group: 'architecture',
      settings: {modules: 'src/modules'},
      rules: [
        {
          id: 'contexts-use-public-api',
          tell: 'A module uses another module only through its api/ or events/ folder or its index; never its internals.',
          applies_to: ['{modules}/**'],
          severity: 'block',
          check: {
            imports: {
              forbid: ['{modules}/*/**'],
              allow: [
                '{modules}/*',
                '{modules}/*/index',
                '{modules}/*/index.*',
                '{modules}/*/api/**',
                '{modules}/*/events/**',
              ],
              sameSlice: '{modules}/*',
            },
          },
        },
        {
          id: 'no-shared-tables',
          tell: "Each module owns its tables; no module reads or writes another module's tables.",
          severity: 'warn',
          check: {review: {questions: ['Does any query touch a table owned by another module?']}},
        },
      ],
    },
  },
  {
    key: 'cqrs',
    title: 'CQRS',
    summary: 'Separate command and query paths; handlers in fixed folders.',
    useWhen:
      'Use when reads and writes have different shapes or load, on top of an architecture pattern.',
    pattern: {
      group: 'add-on',
      requires: ['group:architecture'],
      rules: [
        {
          id: 'handlers-in-fixed-folders',
          tell: 'Command handlers live under a commands/ folder and query handlers under a queries/ folder.',
          applies_to: ['**/*Handler.*', '**/*-handler.*', '**/*.handler.*'],
          severity: 'block',
          check: {path: {allow: ['**/commands/**', '**/queries/**']}},
        },
        {
          id: 'commands-no-read-models',
          tell: 'Commands do not return or import read models.',
          applies_to: ['**/commands/**'],
          severity: 'block',
          check: {imports: {forbid: ['**/queries/**', '**/read-models/**', '**/ReadModels/**']}},
        },
        {
          id: 'queries-do-not-write',
          tell: 'Queries never change state.',
          severity: 'warn',
          check: {
            review: {
              questions: [
                'Does any query handler insert, update or delete data or publish events?',
              ],
            },
          },
        },
      ],
    },
  },
  {
    key: 'ddd-aggregates',
    title: 'DDD aggregates',
    summary:
      'Rich domain model; state changes only through aggregate methods; one aggregate per transaction.',
    useWhen:
      'Use for complex business rules that must stay consistent inside clear aggregate boundaries.',
    pattern: {
      group: 'add-on',
      settings: {domain: 'src/domain'},
      rules: [
        {
          id: 'domain-no-infrastructure',
          tell: 'Aggregates and value objects import no persistence or transport code.',
          applies_to: ['{domain}/**', '**/domain/**', '**/Domain/**'],
          severity: 'block',
          check: {
            imports: {
              forbid: [
                '**/infrastructure/**',
                '**/Infrastructure/**',
                '**/db/**',
                'pg',
                'mysql2',
                'mongodb',
                'axios',
                'Microsoft/EntityFrameworkCore/**',
              ],
            },
          },
        },
        {
          id: 'state-through-methods',
          tell: 'Change aggregate state only through its methods; one aggregate per transaction.',
          severity: 'warn',
          check: {
            review: {
              questions: [
                'Is any aggregate field set from outside the aggregate?',
                'Does any transaction change more than one aggregate?',
              ],
            },
          },
        },
      ],
    },
  },
  {
    key: 'result-errors',
    title: 'Result errors',
    summary: 'Expected errors are values (Result types), not exceptions.',
    useWhen:
      'Use when callers must handle expected failures (validation, not found, conflict) explicitly.',
    pattern: {
      group: 'add-on',
      rules: [
        {
          id: 'no-exception-types-in-handlers',
          tell: 'Handlers return a Result for expected errors; do not define exception classes next to handlers.',
          applies_to: ['**/handlers/**', '**/Handlers/**'],
          severity: 'block',
          check: {path: {deny: ['**/*Exception.*', '**/*exception.*', '**/*Error.*']}},
        },
        {
          id: 'exceptions-only-unexpected',
          tell: 'Throw only for unexpected failures; expected ones are Result values.',
          severity: 'warn',
          check: {
            review: {
              questions: [
                'Does any handler throw for an expected outcome such as not found or invalid input?',
              ],
            },
          },
        },
      ],
    },
  },
  {
    key: 'outbox-events',
    title: 'Outbox events',
    summary:
      'Integration events written in the same transaction via an outbox; idempotent consumers.',
    useWhen: 'Use when other services must reliably learn about state changes without dual writes.',
    pattern: {
      group: 'add-on',
      settings: {handlers: 'src/**/handlers'},
      rules: [
        {
          id: 'no-direct-broker-from-handlers',
          tell: 'Handlers write events to the outbox in the same transaction; they never call the message broker directly.',
          applies_to: ['{handlers}/**', '**/Handlers/**'],
          severity: 'block',
          check: {
            imports: {
              forbid: [
                'kafkajs',
                'amqplib',
                '@azure/service-bus',
                'Confluent/Kafka/**',
                'RabbitMQ/Client/**',
                'Azure/Messaging/**',
              ],
            },
          },
        },
        {
          id: 'idempotent-consumers',
          tell: 'Consumers are idempotent: processing the same event twice has no extra effect.',
          severity: 'warn',
          check: {
            review: {
              questions: ['How does each consumer detect and skip an event it already processed?'],
            },
          },
        },
      ],
    },
  },
  {
    key: 'mvvm',
    title: 'MVVM',
    summary:
      'View, ViewModel, Model: views hold no business logic; ViewModels import no UI framework types.',
    useWhen:
      'Use for client UIs (web, desktop, mobile) whose presentation logic must be testable without the UI.',
    pattern: {
      group: 'add-on',
      settings: {viewmodels: '**/viewmodels', views: '**/views'},
      rules: [
        {
          id: 'viewmodels-no-ui',
          tell: 'ViewModels never import UI framework types.',
          applies_to: ['{viewmodels}/**', '**/ViewModels/**', '**/*ViewModel.*'],
          severity: 'block',
          check: {imports: {forbid: NO_UI}},
        },
        {
          id: 'views-no-data-access',
          tell: 'Views bind to ViewModels; they never import repositories or services.',
          applies_to: ['{views}/**', '**/Views/**'],
          severity: 'block',
          check: {
            imports: {
              forbid: [
                '**/repositories/**',
                '**/Repositories/**',
                '**/services/**',
                '**/Services/**',
              ],
            },
          },
        },
      ],
    },
  },
  {
    key: 'feature-sliced-frontend',
    title: 'Feature-sliced frontend',
    summary:
      'Frontend layers app, pages, widgets, features, entities, shared; imports only point downward.',
    useWhen: 'Use for frontends organised by Feature-Sliced Design layers.',
    pattern: {
      group: 'add-on',
      settings: {
        fsd: {
          app: 'src/app',
          pages: 'src/pages',
          widgets: 'src/widgets',
          features: 'src/features',
          entities: 'src/entities',
          shared: 'src/shared',
        },
      },
      rules: [
        {
          id: 'shared-imports-nothing-above',
          tell: 'shared imports no other layer.',
          applies_to: ['{fsd.shared}/**'],
          severity: 'block',
          check: {
            imports: {
              forbid: [
                '{fsd.entities}/**',
                '{fsd.features}/**',
                '{fsd.widgets}/**',
                '{fsd.pages}/**',
                '{fsd.app}/**',
              ],
            },
          },
        },
        {
          id: 'entities-downward-only',
          tell: 'entities import only shared.',
          applies_to: ['{fsd.entities}/**'],
          severity: 'block',
          check: {
            imports: {
              forbid: ['{fsd.features}/**', '{fsd.widgets}/**', '{fsd.pages}/**', '{fsd.app}/**'],
            },
          },
        },
        {
          id: 'features-downward-only',
          tell: 'features import only entities and shared, and never another feature.',
          applies_to: ['{fsd.features}/**'],
          severity: 'block',
          check: {
            imports: {
              forbid: ['{fsd.features}/*/**', '{fsd.widgets}/**', '{fsd.pages}/**', '{fsd.app}/**'],
              sameSlice: '{fsd.features}/*',
            },
          },
        },
        {
          id: 'pages-no-app',
          tell: 'pages and widgets never import app.',
          applies_to: ['{fsd.pages}/**', '{fsd.widgets}/**'],
          severity: 'block',
          check: {imports: {forbid: ['{fsd.app}/**']}},
        },
      ],
    },
  },
];

/** Adds the Code patterns capability, the seed packs and the Project hardening style once. */
export function installHardeningCatalog(db: BrainDB): number {
  return db.transaction(() => {
    if (db.db.prepare('SELECT 1 FROM meta WHERE key=?').get(HARDENING_CATALOG_MARKER)) {
      return 0;
    }
    let added = 0;
    const exists = (key: string) =>
      db.db
        .prepare(
          "SELECT 1 FROM records WHERE json_extract(snapshot,'$.keyId')=? AND json_extract(snapshot,'$.projectId') IS NULL",
        )
        .get(key);
    if (!db.hasDomain(PATTERN_DOMAIN)) {
      db.db
        .prepare('INSERT INTO domains(id,name,combinable) VALUES(?,?,1)')
        .run(PATTERN_DOMAIN, 'Code patterns');
    }
    for (const p of seedPatterns) {
      if (!exists(p.key)) {
        db.create({
          ...base,
          keyId: p.key,
          domain: PATTERN_DOMAIN,
          title: `Code pattern — ${p.title}`,
          summary: p.summary,
          useWhen: p.useWhen,
          tags: ['code-pattern', p.key, p.pattern.group],
          content: `CODE PATTERN: ${p.title.toUpperCase()}\n${p.summary}\n\nRULES\n${p.pattern.rules.map((r) => `- ${r.tell}`).join('\n')}`,
          pattern: p.pattern,
        });
        added++;
      }
    }
    // A library whose capabilities were removed keeps them removed: no style then.
    const domain = [hardeningStyle.domain, 'general'].find((d) => db.hasDomain(d));
    if (!exists(HARDENING_STYLE_KEY) && domain) {
      db.create({...hardeningStyle, domain});
      added++;
    }
    db.db.prepare('INSERT INTO meta(key,value) VALUES(?,?)').run(HARDENING_CATALOG_MARKER, '1');
    return added;
  });
}
