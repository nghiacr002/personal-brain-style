import {execFileSync} from 'node:child_process';
import {realpathSync} from 'node:fs';
import {isAbsolute} from 'node:path';

/** The top folder of `cwd` when it is a git worktree of the repository at `root`; else undefined. */
export function linkedWorktree(root: string, cwd: unknown): string | undefined {
  if (typeof cwd !== 'string' || !isAbsolute(cwd)) {
    return undefined;
  }
  const git = (dir: string) => {
    const [top, common] = execFileSync(
      'git',
      ['-C', dir, 'rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir'],
      {encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore']},
    )
      .trim()
      .split('\n');
    return {top: realpathSync(top), common: realpathSync(common)};
  };
  try {
    const repo = git(root),
      here = git(cwd);
    return here.common === repo.common && here.top !== repo.top ? here.top : undefined;
  } catch {
    return undefined;
  }
}
