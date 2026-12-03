import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, isAbsolute, join, resolve} from 'node:path';
import type {BrainDB} from '../core/database.ts';
import {BrainError, type BrainRecord} from '../core/models.ts';
import {approve, CONFIG_FILE} from '../hardening/config.ts';
import {linkRepository} from '../projects/project-scope.ts';
import {checkName, fillName, variants} from './names.ts';
import {featurePlan, scaffoldTemplates} from './plan.ts';

export function starters(db: BrainDB): BrainRecord[] {
  return scaffoldTemplates(db).filter((r) => r.scaffold!.mode === 'starter' && !r.projectId);
}

export type StarterRun = {
  dir: string;
  projectId: string;
  log: string[];
};

type Runner = (command: string, cwd: string) => {status: number | null};
const shell: Runner = (command, cwd) =>
  spawnSync(command, {cwd, shell: true, stdio: 'inherit', timeout: 15 * 60 * 1000});
/** For the app: no terminal, so output is captured and only the exit status matters. */
export const quietShell: Runner = (command, cwd) =>
  spawnSync(command, {
    cwd,
    shell: true,
    stdio: 'pipe',
    timeout: 15 * 60 * 1000,
    maxBuffer: 32 * 1024 * 1024,
  });

/** What a starter will do, for the user to read before confirming. */
export function starterPreview(db: BrainDB, key: unknown, name: unknown, parent: unknown) {
  const starter = starters(db).find((r) => r.keyId === key);
  if (!starter) {
    throw new BrainError(`No service starter named ${String(key)}`);
  }
  const n = checkName(name);
  if (typeof parent !== 'string' || !isAbsolute(parent.replace(/^~/, '/')) || !parent.trim()) {
    throw new BrainError('Choose the parent folder as a full path, for example ~/code');
  }
  const base = resolve(parent.replace(/^~(?=\/|$)/, process.env.HOME || '~'));
  if (!existsSync(base)) {
    throw new BrainError(`${base} does not exist`);
  }
  const dir = join(base, variants(n)['{{pb:name}}']);
  if (existsSync(dir)) {
    throw new BrainError(`${dir} already exists; choose another name`);
  }
  const s = starter.scaffold!;
  return {
    starter,
    name: n,
    parent: base,
    dir,
    command: s.create ? fillName(s.create, n) : null,
    steps: [
      s.create ? `Run in ${base}: ${fillName(s.create, n)}` : `Create ${dir}`,
      ...(s.files?.length ? [`Add ${s.files.map((f) => f.path).join(', ')}`] : []),
      `Create the Personal Brain project "${n}" with ${(s.styles || []).length} styles and link ${dir}`,
      `Turn hardening on${s.pattern ? ` with code pattern ${s.pattern}` : ''} and approve it`,
      'Create tests/acceptance/ for your acceptance tests',
      ...(s.firstFeature ? [`Optionally add a first feature from ${s.firstFeature}`] : []),
    ],
  };
}

/**
 * User only: creates a new service with the stack's own generator, then the Personal Brain
 * project, link, pattern, hardening and an optional first feature.
 */
export function runStarter(
  db: BrainDB,
  args: {starter: unknown; name: unknown; parent: unknown; feature?: unknown},
  run: Runner = shell,
): StarterRun {
  const plan = starterPreview(db, args.starter, args.name, args.parent);
  const s = plan.starter.scaffold!;
  const log: string[] = [];
  if (plan.command) {
    const r = run(plan.command, plan.parent);
    if (r.status !== 0) {
      throw new BrainError(`"${plan.command}" failed (exit ${r.status}); nothing else was changed`);
    }
    log.push(`Ran ${plan.command}`);
  }
  mkdirSync(plan.dir, {recursive: true});
  for (const f of s.files || []) {
    const path = join(plan.dir, fillName(f.path, plan.name));
    if (!existsSync(path)) {
      mkdirSync(dirname(path), {recursive: true});
      writeFileSync(path, fillName(f.content, plan.name));
      log.push(`Added ${fillName(f.path, plan.name)}`);
    }
  }
  const ids = (s.styles || [])
    .map((key) =>
      db.list({limit: 300}).find((r) => r.keyId === key && !r.projectId && r.status === 'active'),
    )
    .filter((r): r is BrainRecord => !!r);
  if (ids.length < (s.styles || []).length) {
    log.push(`Skipped ${(s.styles || []).length - ids.length} styles missing from your library`);
  }
  const project = db.saveProject({
    name: plan.name,
    description: `Service created from ${plan.starter.title}`,
    assignments: ids.map((r) => ({recordId: r.id, override: null})),
  });
  linkRepository(plan.dir, project.id);
  db.db
    .prepare('INSERT OR REPLACE INTO meta(key,value) VALUES(?,?)')
    .run('repository:' + project.id, plan.dir);
  const file = join(plan.dir, CONFIG_FILE);
  const data = JSON.parse(readFileSync(file, 'utf8'));
  if (s.pattern) {
    data.patterns = {architecture: s.pattern};
  }
  data.hardening = {
    enabled: true,
    acceptanceDir: 'tests/acceptance',
    checkCommands: [],
    ...s.hardening,
  };
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n', {mode: 0o600});
  approve(db, project.id, plan.dir);
  mkdirSync(join(plan.dir, 'tests', 'acceptance'), {recursive: true});
  log.push(`Linked project ${project.id}; hardening on${s.pattern ? ` with ${s.pattern}` : ''}`);
  if (s.firstFeature && typeof args.feature === 'string' && args.feature.trim()) {
    const feature = featurePlan(db, project.id, plan.dir, {
      name: args.feature,
      template: s.firstFeature,
    });
    for (const f of feature.files.filter((x) => !x.exists)) {
      mkdirSync(dirname(join(plan.dir, f.path)), {recursive: true});
      writeFileSync(join(plan.dir, f.path), f.content);
    }
    log.push(`Added the ${feature.root} feature from ${s.firstFeature}`);
  }
  return {dir: plan.dir, projectId: project.id, log};
}
