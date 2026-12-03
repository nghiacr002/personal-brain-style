import {
  previewStandardsMigration,
  applyStandardsMigration,
  rollbackStandardsMigration,
} from '../styles/standards-migration.ts';
import {
  exportLibrary,
  previewLibraryImport,
  importLibrary,
  libraryTransferLimit,
} from '../core/library-transfer.ts';
import {catalogUpgradePreview, applyCatalogUpgrade} from '../styles/catalog-upgrade.ts';
import {resolveInstructions} from '../instructions/resolve.ts';
import {
  benchRuns,
  benchTasks,
  cancelBenchRun,
  deleteBenchTask,
  saveBenchTask,
  startBenchRun,
} from '../instructions/benchmark.ts';
import {
  seedGlobalStyles,
  installCatalogAdditions,
  globalCatalogMarker,
} from '../styles/global-style-seed.ts';
import {installDevelopmentStructureStyle} from '../styles/development-structure-style.ts';
import {
  learningRuns,
  learningRun,
  startLearningRun,
  cancelLearningRun,
  syncLearningRuns,
  learningRunDetails,
  decideLearningItem,
  projectLearningStatus,
  autoLearnFromProjects,
} from '../instructions/project-learning.ts';
import {installResearchStyle} from '../styles/research-style.ts';
import {createServer, type IncomingMessage, type ServerResponse} from 'node:http';
import {readFileSync, existsSync, statSync} from 'node:fs';
import {dirname, join, extname, resolve, delimiter} from 'node:path';
import {fileURLToPath} from 'node:url';
import {resolveProjectScope, linkRepository} from '../projects/project-scope.ts';
import {
  onboardingFolder,
  inspectOnboardingFolder,
  createLinkedProject,
  recommendProjectStyles,
} from '../projects/onboarding.ts';
import {selectFolder} from '../projects/folder-browser.ts';
import {handoffPreview, handoffWrite, setAutoExport, staleExports} from '../projects/handoff.ts';
import {scanGaps, scanProjectGaps} from '../projects/gaps.ts';
import {
  discoverProject,
  installedSkills,
  projectFolder,
  skillReferences,
} from '../projects/skill-discovery.ts';
import {BrainDB} from '../core/database.ts';
import {seed, seedStyles, archiveSamples} from '../styles/seed.ts';
import {installStyleDependencies} from '../styles/style-dependencies.ts';
import {
  upgradeWorkspaceDesign,
  upgradeWorkspaceNavigation,
  upgradeWorkspacePalette,
} from '../styles/design-review-style.ts';
import {installProjectDefaults} from '../projects/project-defaults.ts';
import {requireDevelopmentReview} from '../styles/development-review-style.ts';
import {installBaQcStyles} from '../styles/ba-qc-styles.ts';
import {splitDesignStyle} from '../styles/split-design-style.ts';
import {installWritingStyle} from '../styles/writing-style.ts';
import {installDrawingStyles, upgradeVisualDrawing} from '../styles/drawing-styles.ts';
import {installNetworkDrawingStyle} from '../styles/network-drawing-style.ts';
import {installReviewStandard} from '../styles/review-standard.ts';
import {installStyleContracts, installStyleExamples} from '../styles/style-contracts.ts';
import {
  installPersonalBrainStyles,
  upgradeDesignComposition,
} from '../styles/personal-brain-styles.ts';
import {installArchitectureStyles} from '../styles/architecture-styles.ts';
import {manageHookConfig} from '../agents/hook-install.ts';
import {addClaudeDir, claudeDirs, removeClaudeDir} from '../agents/claude-dirs.ts';
import {commandLine, shellJoin} from '../agents/launcher.ts';
import {BrainError, KINDS, type Domain, type Kind} from '../core/models.ts';
import {installHardeningCatalog} from '../hardening/catalog.ts';
import {installCatalogLinks, installScaffoldCatalog} from '../scaffold/catalog.ts';
import {
  approveFile,
  hardeningOverview,
  lockFromApp,
  saveHardeningSettings,
  savePatterns,
  verifyFromApp,
} from '../hardening/project.ts';
import {projectRoot} from '../scaffold/plan.ts';
import {scaffoldOverview} from '../scaffold/overview.ts';
import {saveFeatureTemplate} from '../scaffold/save.ts';
import {quietShell, runStarter, starterPreview, starters} from '../scaffold/starter.ts';

const publicDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../public');
function json(res: ServerResponse, status: number, payload: unknown) {
  const data = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(data);
}
// Parsed request JSON is handed to handlers whose services validate their own fields.
// TODO: replace with per-endpoint request validation, then return unknown.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function body(req: IncomingMessage, maxBytes = 180000): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > maxBytes) {
      throw new BrainError('Request too large', 'TOO_LARGE', 413);
    }
    chunks.push(bytes);
  }
  const data = Buffer.concat(chunks).toString('utf8');
  if (!data.trim()) {
    return {};
  }
  try {
    return JSON.parse(data);
  } catch {
    throw new BrainError('Invalid JSON');
  }
}
function allowOrigin(req: IncomingMessage) {
  const origin = req.headers.origin;
  if (!origin) {
    return true;
  }
  try {
    const parsed = new URL(origin);
    return (
      parsed.hostname === '127.0.0.1' &&
      parsed.protocol === 'http:' &&
      parsed.host === req.headers.host
    );
  } catch {
    return false;
  }
}
// How this copy was installed decides which command a user can paste later:
// npx caches can be cleared, so they get the npx form; a global install gets the bin name;
// a source checkout gets absolute paths to this checkout.
// Version, UI build time and the command a person should type for this copy.
export function installInfo(here = dirname(fileURLToPath(import.meta.url))) {
  let dir = here,
    version = 'unknown';
  for (let i = 0; i < 5; i++) {
    try {
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      if (pkg.name === 'personal-brain-style') {
        version = pkg.version;
        break;
      }
    } catch {
      /* keep looking upward */
    }
    dir = dirname(dir);
  }
  let builtAt: string | null = null;
  try {
    builtAt = statSync(resolve(here, '../../public/app.js')).mtime.toISOString();
  } catch {
    /* no built UI */
  }
  return {version, builtAt, ...commandLine(here)};
}

export function createBrainHttpServer(db: BrainDB) {
  const development = process.env.PB_DEV_RELOAD === '1';
  const started = Date.now();
  seedGlobalStyles(db);
  installCatalogAdditions(db);
  installHardeningCatalog(db);
  installScaffoldCatalog(db);
  installCatalogLinks(db);
  if (!db.db.prepare('SELECT 1 FROM meta WHERE key=?').get(globalCatalogMarker)) {
    archiveSamples(db);
    installArchitectureStyles(db);
    installPersonalBrainStyles(db);
    installStyleContracts(db);
    installStyleExamples(db);
    installWritingStyle(db);
    upgradeDesignComposition(db);
    splitDesignStyle(db);
    installBaQcStyles(db);
    requireDevelopmentReview(db);
    installProjectDefaults(db);
    upgradeWorkspaceDesign(db);
    upgradeWorkspaceNavigation(db);
    upgradeWorkspacePalette(db);
    installStyleDependencies(db);
    installDrawingStyles(db);
    upgradeVisualDrawing(db);
    installNetworkDrawingStyle(db);
    installReviewStandard(db);
    installResearchStyle(db);
    installDevelopmentStructureStyle(db);
    if (db.projects().some((p) => p.id === 'b3937377-32ad-43a8-9adc-c21d06a9b4a4')) {
      db.privatizeLegacyProjectStyles('b3937377-32ad-43a8-9adc-c21d06a9b4a4');
    }
  }
  return createServer(async (req, res) => {
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    );
    res.setHeader('Referrer-Policy', 'no-referrer');
    const method = req.method || 'GET';
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const path = url.pathname;
      if (path.startsWith('/api/')) {
        if (!allowOrigin(req)) {
          return json(res, 403, {error: 'INVALID_ORIGIN'});
        }
        if (path === '/api/dev-version' && method === 'GET' && development) {
          return json(res, 200, {
            version: [
              started,
              ...['index.html', 'app.js', 'style.css', 'live-reload.js'].map(
                (name) => statSync(join(publicDir, name)).mtimeMs,
              ),
            ].join(':'),
          });
        }
        const removal = path.match(
          /^\/api\/removal\/(record|domain|project|reset)\/([a-zA-Z0-9-]+)$/,
        );
        if (removal && method === 'GET') {
          return json(res, 200, db.deletionPreview(removal[1], removal[2]));
        }
        if (removal && method === 'POST') {
          const x = await body(req);
          return json(res, 200, db.deleteWithPreview(removal[1], removal[2], x.fingerprint));
        }
        if (path === '/api/projects' && method === 'GET') {
          return json(
            res,
            200,
            db.projects().map((p) => ({...p, activity: db.projectActivity(p.id)})),
          );
        }
        if (path === '/api/projects' && method === 'POST') {
          return json(res, 201, db.saveProject(await body(req)));
        }
        const cloneMatch = path.match(/^\/api\/projects\/([a-f0-9-]{36})\/clone$/);
        if (cloneMatch && method === 'POST') {
          return json(res, 201, db.cloneProject(cloneMatch[1], (await body(req)).name));
        }
        if (path === '/api/onboarding/folder' && method === 'POST') {
          return json(res, 200, inspectOnboardingFolder(db, (await body(req)).folder));
        }
        if (path === '/api/folders/select' && method === 'POST') {
          return json(res, 200, await selectFolder());
        }
        if (path === '/api/onboarding/create' && method === 'POST') {
          const x = await body(req);
          return json(
            res,
            201,
            createLinkedProject(db, x.project, x.folder, x.replaceLink === true),
          );
        }
        if (path === '/api/onboarding/analyze' && method === 'POST') {
          const x = await body(req),
            controller = new AbortController();
          const cancel = () => controller.abort();
          res.on('close', cancel);
          try {
            return json(
              res,
              200,
              await recommendProjectStyles(db, x.folder, x.agent, controller.signal, x.projectId),
            );
          } finally {
            res.off('close', cancel);
          }
        }
        const publishMatch = path.match(
          /^\/api\/projects\/([a-f0-9-]{36})\/items\/([a-f0-9-]{36})\/publish$/,
        );
        if (publishMatch && method === 'POST') {
          const x = await body(req);
          return json(
            res,
            201,
            db.publishProjectRecord(publishMatch[1], publishMatch[2], x.expectedVersion),
          );
        }
        const personalizeMatch = path.match(
          /^\/api\/projects\/([a-f0-9-]{36})\/items\/([a-f0-9-]{36})$/,
        );
        if (personalizeMatch && method === 'PUT') {
          const x = await body(req);
          return json(
            res,
            200,
            db.personalizeRecord(
              personalizeMatch[1],
              personalizeMatch[2],
              x.record,
              x.expectedVersion,
              x.expectedProjectVersion,
            ),
          );
        }
        if (path === '/api/skills' && method === 'GET') {
          const projectId = url.searchParams.get('projectId') || undefined;
          let folder: string | undefined;
          const issues: Array<{type: string; message: string}> = [];
          if (projectId) {
            db.project(projectId);
            try {
              folder = projectFolder(db, projectId);
            } catch (e) {
              issues.push({type: 'repository', message: (e as Error).message});
            }
          }
          const inventory = installedSkills(folder);
          const records = projectId
            ? db.scopedRecords(projectId)
            : db.list({limit: 1000}).filter((r) => !r.projectId && r.status === 'active');
          return json(res, 200, {
            ...inventory,
            issues: [...issues, ...inventory.issues],
            references: skillReferences(records, inventory.skills),
          });
        }
        const discoveryMatch = path.match(/^\/api\/projects\/([a-f0-9-]{36})\/discovery$/);
        if (discoveryMatch && method === 'GET') {
          return json(res, 200, discoverProject(db, discoveryMatch[1]));
        }
        if (discoveryMatch && method === 'POST') {
          return json(res, 200, discoverProject(db, discoveryMatch[1], true));
        }
        const gapsMatch = path.match(/^\/api\/projects\/([a-f0-9-]{36})\/gaps$/);
        if (gapsMatch && method === 'GET') {
          return json(res, 200, scanProjectGaps(db, gapsMatch[1]));
        }
        if (path === '/api/gaps/scan' && method === 'POST') {
          const x = await body(req);
          const folder = x.folder ? onboardingFolder(x.folder, true) : undefined;
          return json(res, 200, scanGaps(db, x.recordIds, folder));
        }
        // User-only actions: only the app's own page may call them. Browsers always send both
        // headers on fetch; a local agent's plain request does not.
        const appOnly = () =>
          !!req.headers.origin && req.headers['sec-fetch-site'] === 'same-origin';
        const scaffoldMatch = path.match(/^\/api\/projects\/([a-f0-9-]{36})\/scaffolds(\/save)?$/);
        if (scaffoldMatch && method === 'GET' && !scaffoldMatch[2]) {
          return json(res, 200, scaffoldOverview(db, scaffoldMatch[1]));
        }
        if (scaffoldMatch && method === 'POST' && scaffoldMatch[2]) {
          if (!appOnly()) {
            return json(res, 403, {
              error: 'USER_ONLY',
              message: 'Templates are saved in the Personal Brain app by the user.',
            });
          }
          const id = scaffoldMatch[1];
          const saved = saveFeatureTemplate(db, id, projectRoot(db, id), await body(req));
          return json(res, 201, {
            key: saved.keyId,
            version: saved.version,
            files: saved.scaffold?.files?.length || 0,
          });
        }
        if (path === '/api/starters' && method === 'GET') {
          return json(
            res,
            200,
            starters(db).map((r) => ({
              key: r.keyId,
              title: r.title,
              summary: r.summary,
              firstFeature: r.scaffold?.firstFeature || null,
            })),
          );
        }
        if (
          (path === '/api/starters/preview' || path === '/api/starters/run') &&
          method === 'POST'
        ) {
          if (!appOnly()) {
            return json(res, 403, {
              error: 'USER_ONLY',
              message: 'New services are started in the Personal Brain app by the user.',
            });
          }
          const x = await body(req);
          if (path === '/api/starters/preview') {
            const p = starterPreview(db, x.starter, x.name, x.parent);
            return json(res, 200, {dir: p.dir, command: p.command, steps: p.steps});
          }
          return json(res, 201, runStarter(db, x, quietShell));
        }
        const hardeningMatch = path.match(
          /^\/api\/projects\/([a-f0-9-]{36})\/hardening(?:\/(patterns|approve|lock|verify))?$/,
        );
        if (hardeningMatch) {
          const [, id, action] = hardeningMatch;
          if (method === 'GET' && !action) {
            return json(res, 200, hardeningOverview(db, id));
          }
          // User-only actions: only the app's own page may call them. Browsers always send both
          // headers on fetch; a local agent's plain request does not.
          if (!appOnly()) {
            return json(res, 403, {
              error: 'USER_ONLY',
              message: 'Project hardening changes are made in the Personal Brain app by the user.',
            });
          }
          if (method === 'PUT' && !action) {
            return json(res, 200, saveHardeningSettings(db, id, (await body(req)).hardening));
          }
          if (method === 'PUT' && action === 'patterns') {
            return json(res, 200, savePatterns(db, id, (await body(req)).patterns ?? null));
          }
          if (method === 'POST' && action === 'approve') {
            return json(res, 200, approveFile(db, id, (await body(req)).fingerprint));
          }
          if (method === 'POST' && action === 'lock') {
            return json(res, 200, lockFromApp(db, id));
          }
          if (method === 'POST' && action === 'verify') {
            return json(res, 200, verifyFromApp(db, id));
          }
        }
        const repositoryMatch = path.match(/^\/api\/projects\/([a-f0-9-]{36})\/repository$/);
        if (repositoryMatch && method === 'GET') {
          const id = repositoryMatch[1];
          db.project(id);
          const stored = db.db
            .prepare('SELECT value FROM meta WHERE key=?')
            .get('repository:' + id) as {value: string} | undefined;
          let folder = stored?.value || '';
          let linked = false;
          let error = '';
          try {
            const scope = resolveProjectScope(undefined, folder || process.cwd(), '');
            linked = scope.projectId === id;
            if (linked && scope.file) {
              folder = dirname(scope.file);
            }
          } catch (e) {
            error = e instanceof Error ? e.message : String(e);
          }
          return json(res, 200, {folder, linked, error});
        }
        if (repositoryMatch && method === 'POST') {
          db.project(repositoryMatch[1]);
          const x = await body(req);
          if (typeof x.folder !== 'string') {
            throw new BrainError('Repository folder is required');
          }
          if (x.action === 'link') {
            const result = linkRepository(x.folder, repositoryMatch[1]);
            db.db
              .prepare(
                'INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
              )
              .run('repository:' + repositoryMatch[1], dirname(result.file));
            return json(res, 200, result);
          }
          if (x.action !== 'test') {
            throw new BrainError('Invalid repository action');
          }
          const scope = resolveProjectScope(undefined, x.folder, '');
          const records = scope.projectId ? db.scopedRecords(scope.projectId) : [];
          return json(res, 200, {
            ...scope,
            matches: scope.projectId === repositoryMatch[1],
            records: records.map((r) => ({id: r.id, title: r.title})),
            note: 'Local configuration checked. Agent connection is confirmed only by observed calls.',
          });
        }
        const activityMatch = path.match(/^\/api\/projects\/([a-f0-9-]{36})\/activity$/);
        if (activityMatch && method === 'GET') {
          return json(res, 200, db.projectActivity(activityMatch[1]));
        }
        const projectMatch = path.match(/^\/api\/projects\/([a-f0-9-]{36})(\/resolved)?$/);
        if (projectMatch && method === 'GET') {
          return json(
            res,
            200,
            projectMatch[2] ? db.scopedRecords(projectMatch[1]) : db.project(projectMatch[1]),
          );
        }
        if (projectMatch && !projectMatch[2] && method === 'PUT') {
          const x = await body(req);
          return json(res, 200, db.saveProject(x.project, projectMatch[1], x.expectedVersion));
        }
        if (path === '/api/learning/runs' && method === 'GET') {
          return json(res, 200, learningRuns(db));
        }
        if (path === '/api/learning/runs' && method === 'POST') {
          return json(res, 202, startLearningRun(db, await body(req)));
        }
        // Proposals from a run are reviewed as learning items (/api/feedback/:id/decision).
        const run = path.match(/^\/api\/learning\/runs\/([a-f0-9-]{36})(\/cancel)?$/);
        if (run && method === 'GET' && !run[2]) {
          return json(res, 200, learningRun(db, run[1]));
        }
        if (run && method === 'POST' && run[2] === '/cancel') {
          return json(res, 200, cancelLearningRun(db, run[1]));
        }
        if (path === '/api/summary' && method === 'GET') {
          return json(res, 200, db.summary());
        }
        if (path === '/api/styles/seed' && method === 'POST') {
          return json(res, 200, {created: seedStyles(db)});
        }
        if (path === '/api/examples/seed' && method === 'POST') {
          return json(res, 200, {created: seed(db), summary: db.summary()});
        }
        if (path === '/api/trace/stats' && method === 'GET') {
          return json(res, 200, db.traceStats(url.searchParams.get('projectId') || undefined));
        }
        if (path === '/api/trace' && method === 'GET') {
          return json(
            res,
            200,
            db.listTrace({
              projectId: url.searchParams.get('projectId') || undefined,
              agent: url.searchParams.get('agent') || undefined,
              channel: url.searchParams.get('channel') || undefined,
              recordId: url.searchParams.get('recordId') || undefined,
              runId: url.searchParams.get('runId') || undefined,
              includeDemo: url.searchParams.get('demo') === '1',
              limit: Math.min(500, Math.max(1, Number(url.searchParams.get('limit') || 150))),
            }),
          );
        }
        if (path === '/api/trace/demo' && method === 'POST') {
          return json(res, 200, {created: db.seedTraceDemo()});
        }
        if (path === '/api/trace/demo' && method === 'DELETE') {
          return json(res, 200, {removed: db.clearTraceDemo()});
        }
        if (path === '/api/about' && method === 'GET') {
          return json(res, 200, installInfo());
        }
        if (path === '/api/chatgpt/setup' && method === 'GET') {
          const project = db.project(url.searchParams.get('projectId') || '');
          const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
          const command = [
            process.execPath,
            resolve(dirname(fileURLToPath(import.meta.url)), '../../scripts/run.mjs'),
            resolve(dirname(fileURLToPath(import.meta.url)), '../cli.ts'),
            'mcp',
            'chatgpt',
            project.id,
          ]
            .map(quote)
            .join(' ');
          const info = installInfo(),
            connectCommand = 'personal-brain chatgpt-connect ' + project.id,
            connectRaw = info.raw + ' chatgpt-connect ' + project.id;
          // Lets the setup guide show whether tunnel-client is reachable before the user opens Terminal.
          const onPath = (name: string) =>
            (process.env.PATH || '').split(delimiter).some((dir) => {
              try {
                return statSync(join(dir, name)).isFile();
              } catch {
                return false;
              }
            });
          return json(res, 200, {
            command,
            connectCommand,
            connectRaw,
            connectNpx: info.npx + ' chatgpt-connect ' + project.id,
            commandOnPath: info.onPath,
            projectId: project.id,
            tunnelClient: onPath(
              process.platform === 'win32' ? 'tunnel-client.exe' : 'tunnel-client',
            ),
          });
        }
        if (path === '/api/activation' && method === 'GET') {
          return json(res, 200, {
            claude: manageHookConfig('status', 'claude'),
            codex: manageHookConfig('status', 'codex'),
            opencode: manageHookConfig('status', 'opencode'),
            claudeDirs: claudeDirs(db).map((d) => ({
              ...d,
              command: shellJoin([
                'personal-brain',
                'connect',
                'claude',
                ...(d.source === 'default' ? [] : ['--config-dir', d.dir]),
              ]),
            })),
          });
        }
        if (path === '/api/activation/claude-dirs' && method === 'POST') {
          return json(res, 201, {dir: addClaudeDir(db, (await body(req)).dir)});
        }
        if (path === '/api/activation/claude-dirs' && method === 'DELETE') {
          removeClaudeDir(db, (await body(req)).dir);
          return json(res, 200, {ok: true});
        }
        if (path === '/api/domains' && method === 'GET') {
          return json(res, 200, db.domains());
        }
        if (path === '/api/domains' && method === 'POST') {
          const x = await body(req);
          return json(res, 201, db.saveDomain(x.name, undefined, undefined, x.combinable));
        }
        const domainRoute = path.match(/^\/api\/domains\/([a-z][a-z0-9-]{0,59})$/);
        if (domainRoute && method === 'PUT') {
          const x = await body(req);
          return json(
            res,
            200,
            db.saveDomain(x.name, domainRoute[1], x.expectedName, x.combinable),
          );
        }
        if (path === '/api/items' && method === 'GET') {
          const k = url.searchParams.get('kind');
          const d = url.searchParams.get('domain');
          const projectId = url.searchParams.get('projectId') || undefined;
          let folder: string | undefined;
          if (projectId) {
            try {
              folder = projectFolder(db, projectId);
            } catch {
              /* Missing repository is reported by project discovery. */
            }
          }
          const inventory = installedSkills(folder);
          return json(
            res,
            200,
            db
              .list({
                projectId,
                kind: KINDS.includes(k as Kind) ? (k as Kind) : undefined,
                domain: db.hasDomain(d) ? (d as Domain) : undefined,
                status: url.searchParams.get('status') || undefined,
                query: url.searchParams.get('q') || undefined,
                limit: 300,
              })
              .map((record) => ({
                ...record,
                skillWarnings: skillReferences([record], inventory.skills)
                  .filter((ref) => ref.status !== 'available')
                  .map((ref) => ref.reference + ': ' + ref.status),
              })),
          );
        }
        if (path === '/api/preferences/resolve' && method === 'POST') {
          const x = await body(req);
          if (typeof x.projectId !== 'string') {
            throw new BrainError('Project required');
          }
          return json(res, 200, resolveInstructions(db, x.projectId, x));
        }
        if (path === '/api/library/export' && method === 'POST') {
          const x = await body(req);
          return json(res, 200, exportLibrary(db, x.ids));
        }
        if (path === '/api/library/import/preview' && method === 'POST') {
          const x = await body(req, libraryTransferLimit);
          return json(res, 200, previewLibraryImport(db, x.bundle));
        }
        if (path === '/api/library/import' && method === 'POST') {
          const x = await body(req, libraryTransferLimit);
          return json(res, 200, importLibrary(db, x.bundle, x.ids, x.fingerprint));
        }
        if (path === '/api/standards-migration' && method === 'GET') {
          return json(res, 200, previewStandardsMigration(db));
        }
        if (path === '/api/standards-migration' && method === 'POST') {
          const x = await body(req);
          return json(res, 200, applyStandardsMigration(db, x.fingerprint));
        }
        if (path === '/api/standards-migration/rollback' && method === 'POST') {
          const x = await body(req);
          return json(res, 200, rollbackStandardsMigration(db, x.migrationId));
        }
        if (path === '/api/review-findings/decision' && method === 'POST') {
          return json(res, 200, db.recordReviewDecisions(await body(req)));
        }
        if (path === '/api/catalog-upgrade' && method === 'GET') {
          return json(res, 200, catalogUpgradePreview(db));
        }
        if (path === '/api/catalog-upgrade' && method === 'POST') {
          const x = await body(req);
          return json(
            res,
            200,
            applyCatalogUpgrade(db, x.id, x.expectedVersion, x.replaceEdits === true),
          );
        }
        if (path === '/api/items' && method === 'POST') {
          return json(res, 201, db.create(await body(req)));
        }
        const item = path.match(/^\/api\/items\/([a-f0-9-]{36})$/);
        if (item || path.match(/^\/api\/items\/([a-f0-9-]{36})\/(history|restore)$/)) {
          const recordId = path.split('/')[3];
          const existing = db.get(recordId);
          if (
            existing?.projectId !== undefined &&
            existing.projectId !== url.searchParams.get('projectId')
          ) {
            throw new BrainError('Record not found', 'NOT_FOUND', 404);
          }
        }
        if (item && method === 'GET') {
          const found = db.get(item[1]);
          return found ? json(res, 200, found) : json(res, 404, {error: 'NOT_FOUND'});
        }
        if (item && method === 'PUT') {
          const x = await body(req);
          return json(res, 200, db.update(item[1], x.record, Number(x.expectedVersion)));
        }
        const history = path.match(/^\/api\/items\/([a-f0-9-]{36})\/history$/);
        if (history && method === 'GET') {
          return json(res, 200, db.history(history[1]));
        }
        const restore = path.match(/^\/api\/items\/([a-f0-9-]{36})\/restore$/);
        if (restore && method === 'POST') {
          const x = await body(req);
          return json(
            res,
            200,
            db.restore(restore[1], Number(x.version), Number(x.expectedVersion)),
          );
        }
        if (path === '/api/bootstrap' && method === 'GET') {
          return json(res, 200, {
            text: db.bootstrap(3500, url.searchParams.get('projectId') || undefined),
          });
        }
        if (path === '/api/discover' && method === 'GET') {
          return json(
            res,
            200,
            db.discover(
              url.searchParams.get('q') || '',
              undefined,
              24,
              url.searchParams.get('projectId') || undefined,
            ),
          );
        }
        if (path === '/api/review' && method === 'POST') {
          const x = await body(req);
          return json(
            res,
            200,
            db.evaluate(
              String(x.content || ''),
              db.hasDomain(x.domain) ? x.domain : 'general',
              typeof x.projectId === 'string' ? x.projectId : undefined,
            ),
          );
        }
        if (path === '/api/feedback' && method === 'GET') {
          const q = (key: string) => url.searchParams.get(key) || undefined;
          syncLearningRuns(db);
          return json(
            res,
            200,
            db
              .inbox({
                projectId: q('projectId'),
                status: q('status'),
                diagnosis: q('diagnosis'),
                recordId: q('recordId'),
                source: q('source'),
              })
              .map((f) =>
                f.source === 'projects' ? {...f, analysis: learningRunDetails(db, f)} : f,
              ),
          );
        }
        if (path === '/api/feedback' && method === 'POST') {
          const x = await body(req);
          // Consolidation links (evidenceIds) are server-managed and never accepted from the client.
          const {rating, note, recordId, projectId, proposedContent, action, proposal} = x;
          return json(
            res,
            201,
            db.addFeedback({
              rating,
              note,
              recordId,
              projectId,
              proposedContent,
              action,
              proposal,
              source: 'user',
            }),
          );
        }
        if (path === '/api/feedback/bulk' && method === 'POST') {
          const x = await body(req);
          return json(
            res,
            200,
            db.decideMany(x.ids, x.decision, {}, (id, d, o) => decideLearningItem(db, id, d, o)),
          );
        }
        if (path === '/api/feedback/consolidate' && method === 'POST') {
          const x = await body(req);
          return json(res, 201, db.consolidateFeedback(x.ids, x.content));
        }
        if (path === '/api/feedback/purge' && method === 'POST') {
          const x = await body(req);
          return json(res, 200, db.purgeFeedback(x.ids));
        }
        const decision = path.match(/^\/api\/feedback\/([a-f0-9-]{36})\/decision$/);
        if (decision && method === 'POST') {
          const x = await body(req);
          return json(res, 200, decideLearningItem(db, decision[1], x.decision, x));
        }
        if (path === '/api/learning' && method === 'GET') {
          syncLearningRuns(db);
          return json(res, 200, {
            ...db.learningHealth(),
            projects: projectLearningStatus(db),
            staleExports: staleExports(db),
          });
        }
        if (path === '/api/effectiveness' && method === 'GET') {
          return json(res, 200, {
            weeks: db.effectiveness(),
            adoption: db.adoption(),
            tasks: benchTasks(db),
            runs: benchRuns(db),
          });
        }
        if (path === '/api/bench/tasks' && method === 'POST') {
          return json(res, 201, saveBenchTask(db, await body(req)));
        }
        const benchTask = path.match(/^\/api\/bench\/tasks\/([a-f0-9-]{36})$/);
        if (benchTask && method === 'PUT') {
          return json(res, 200, saveBenchTask(db, await body(req), benchTask[1]));
        }
        if (benchTask && method === 'DELETE') {
          deleteBenchTask(db, benchTask[1]);
          return json(res, 200, {deleted: true});
        }
        if (path === '/api/bench/runs' && method === 'POST') {
          return json(res, 202, startBenchRun(db, await body(req)));
        }
        const benchCancel = path.match(/^\/api\/bench\/runs\/([a-f0-9-]{36})\/cancel$/);
        if (benchCancel && method === 'POST') {
          return json(res, 200, cancelBenchRun(benchCancel[1]));
        }
        if (path === '/api/learning/check' && method === 'POST') {
          // "Check now": same automatic step, ignoring the unchanged-projects shortcut.
          return json(res, 202, {result: autoLearnFromProjects(db, true)});
        }
        if (path === '/api/project-templates' && method === 'GET') {
          return json(res, 200, db.projectTemplates());
        }
        if (path === '/api/project-templates' && method === 'POST') {
          return json(res, 201, db.saveProjectTemplate(await body(req)));
        }
        const template = path.match(/^\/api\/project-templates\/(starter|[a-f0-9-]{36})$/);
        if (template && method === 'PUT') {
          return json(res, 200, db.saveProjectTemplate(await body(req), template[1]));
        }
        if (template && method === 'DELETE') {
          db.deleteProjectTemplate(template[1]);
          return json(res, 200, {deleted: true});
        }
        const templateStyle = path.match(
          /^\/api\/project-templates\/(starter|[a-f0-9-]{36})\/styles\/([a-f0-9-]{36})$/,
        );
        if (templateStyle && method === 'PUT') {
          const x = (await body(req)) as {enabled?: unknown};
          return json(
            res,
            200,
            db.setTemplateStyle(templateStyle[1], templateStyle[2], x?.enabled),
          );
        }
        if (path === '/api/learning/settings' && method === 'PUT') {
          return json(res, 200, db.saveLearningSettings(await body(req)));
        }
        const fixtures = path.match(/^\/api\/learning\/fixtures\/([a-f0-9-]{36})$/);
        if (fixtures) {
          const r = db.get(fixtures[1]);
          if (r?.projectId && r.projectId !== url.searchParams.get('projectId')) {
            throw new BrainError('Record not found', 'NOT_FOUND', 404);
          }
          if (method === 'GET') {
            return json(res, 200, db.fixtures(fixtures[1]));
          }
          if (method === 'PUT') {
            return json(res, 200, db.saveFixtures(fixtures[1], await body(req)));
          }
        }
        const explain = path.match(/^\/api\/learning\/explain\/([a-f0-9-]{36})$/);
        if (explain && method === 'GET') {
          return json(
            res,
            200,
            db.explainRecord(explain[1], url.searchParams.get('projectId') || undefined),
          );
        }
        const handoff = path.match(/^\/api\/projects\/([a-f0-9-]{36})\/handoff$/);
        if (handoff && method === 'GET') {
          return json(
            res,
            200,
            handoffPreview(db, handoff[1], url.searchParams.get('target') ?? undefined),
          );
        }
        if (handoff && method === 'POST') {
          const x = await body(req);
          return json(
            res,
            200,
            handoffWrite(db, handoff[1], x.contentHash, x.existingHash, x.target),
          );
        }
        const autoExport = path.match(/^\/api\/projects\/([a-f0-9-]{36})\/handoff\/auto$/);
        if (autoExport && method === 'POST') {
          const x = await body(req);
          return json(res, 200, setAutoExport(db, autoExport[1], x.target, x.enabled));
        }
        if (path === '/api/learning/suppressions' && method === 'DELETE') {
          return json(res, 200, db.clearSuppressions());
        }
        if (path === '/api/audit' && method === 'GET') {
          return json(res, 200, db.auditLog());
        }
        return json(res, 404, {error: 'NOT_FOUND'});
      }
      if (method !== 'GET') {
        return json(res, 405, {error: 'METHOD_NOT_ALLOWED'});
      }
      const route = path === '/' ? '/index.html' : path;
      if (
        ![
          '/index.html',
          '/app.js',
          '/style.css',
          ...(development ? ['/live-reload.js'] : []),
        ].includes(route)
      ) {
        return json(res, 404, {error: 'NOT_FOUND'});
      }
      const file = join(publicDir, route.slice(1));
      if (!existsSync(file)) {
        return json(res, 404, {error: 'NOT_FOUND'});
      }
      const mime: Record<string, string> = {
        '.html': 'text/html; charset=utf-8',
        '.js': 'application/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
      };
      res.writeHead(200, {
        'Content-Type': mime[extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      res.end(
        development && route === '/index.html'
          ? readFileSync(file, 'utf8').replace(
              '</body>',
              '<script src="/live-reload.js"></script></body>',
            )
          : readFileSync(file),
      );
    } catch (error) {
      const code = error instanceof BrainError ? error.status : 500;
      return json(res, code, {
        error: error instanceof BrainError ? error.code : 'SERVER_ERROR',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });
}
