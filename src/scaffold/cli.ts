import {createInterface} from 'node:readline/promises';
import type {BrainDB} from '../core/database.ts';
import {resolveProjectScope} from '../projects/project-scope.ts';
import {featurePlan, operationPlan, projectRoot, scaffoldTemplates} from './plan.ts';
import {saveFeatureTemplate} from './save.ts';
import {runStarter, starterPreview, starters} from './starter.ts';

export const SCAFFOLD_USAGE = `Usage:
  personal-brain scaffold list
  personal-brain scaffold plan feature <name> [--template <key>]
  personal-brain scaffold plan operation <feature-folder> <name> [--like <operation>]
  personal-brain scaffold save <feature-folder> <template-key>          (you only, interactive)
  personal-brain start                                                  (lists service starters)
  personal-brain start <starter> <name> --in <parent-folder> [--feature <name>]   (you only, interactive)`;

const flag = (argv: string[], name: string) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const positional = (argv: string[]) =>
  argv.filter((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--'));

async function confirmed(question: string) {
  const rl = createInterface({input: process.stdin, output: process.stdout});
  try {
    return (await rl.question(`${question}\nType yes to continue: `)).trim() === 'yes';
  } finally {
    rl.close();
  }
}

function project(db: BrainDB, cwd: string) {
  const scope = resolveProjectScope(undefined, cwd);
  if (!scope.projectId) {
    throw new Error('This folder is not registered with a Personal Brain project. Link it first.');
  }
  return {projectId: scope.projectId, root: projectRoot(db, scope.projectId, cwd)};
}

/** personal-brain scaffold … */
export async function scaffoldCommand(
  db: BrainDB,
  argv: string[],
  cwd = process.cwd(),
  interactive = !!(process.stdin.isTTY && process.stdout.isTTY),
): Promise<number> {
  const say = (line: string) => process.stdout.write(line + '\n');
  const [action, ...rest] = argv;
  if (action === 'list') {
    for (const r of scaffoldTemplates(db)) {
      say(`${r.keyId}  ${r.scaffold!.mode.padEnd(9)} ${r.title}`);
    }
    return 0;
  }
  if (action === 'plan') {
    const [mode, ...args] = positional(rest);
    const {projectId, root} = project(db, cwd);
    const plan =
      mode === 'operation'
        ? operationPlan(db, projectId, root, {
            feature: args[0],
            name: args[1],
            like: flag(rest, '--like'),
            template: flag(rest, '--template'),
          })
        : featurePlan(db, projectId, root, {name: args[0], template: flag(rest, '--template')});
    say(JSON.stringify(plan, null, 2));
    return 0;
  }
  if (action === 'save') {
    if (!interactive) {
      console.error(
        '"personal-brain scaffold save" is for the user only. Run it yourself in an interactive terminal.',
      );
      return 1;
    }
    const [folder, key] = positional(rest);
    const {projectId, root} = project(db, cwd);
    if (
      !(await confirmed(
        `Save ${folder} as the code template ${key}? Every case of its folder name becomes a placeholder.`,
      ))
    ) {
      say('Not saved.');
      return 1;
    }
    const saved = saveFeatureTemplate(db, projectId, root, {folder, key});
    say(
      `Saved ${saved.keyId} v${saved.version} with ${saved.scaffold!.files!.length} files. Agents get it from brain_scaffold.`,
    );
    return 0;
  }
  console.error(SCAFFOLD_USAGE);
  return 2;
}

/** personal-brain start … */
export async function startCommand(
  db: BrainDB,
  argv: string[],
  interactive = !!(process.stdin.isTTY && process.stdout.isTTY),
): Promise<number> {
  const say = (line: string) => process.stdout.write(line + '\n');
  const [key, name] = positional(argv);
  if (!key) {
    for (const r of starters(db)) {
      say(`${r.keyId}  ${r.title} — ${r.summary}`);
    }
    say(
      '\nStart one with: personal-brain start <starter> <name> --in <parent-folder> [--feature <name>]',
    );
    return 0;
  }
  if (!interactive) {
    console.error(
      '"personal-brain start" is for the user only. Run it yourself in an interactive terminal.',
    );
    return 1;
  }
  const preview = starterPreview(db, key, name, flag(argv, '--in'));
  say(`${preview.starter.title}\n${preview.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`);
  if (!(await confirmed('Create this service?'))) {
    say('Nothing created.');
    return 1;
  }
  const result = runStarter(db, {
    starter: key,
    name,
    parent: flag(argv, '--in'),
    feature: flag(argv, '--feature'),
  });
  say(result.log.join('\n'));
  say(
    `\nDone: ${result.dir}\nNext: write acceptance tests in tests/acceptance, then run "personal-brain harden lock" there.`,
  );
  return 0;
}
