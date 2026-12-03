import {homedir} from 'node:os';
import {realpathSync} from 'node:fs';
import {basename, dirname, isAbsolute, join, relative, resolve, sep} from 'node:path';

/** Glob over "/"-separated relative paths: ** any depth, * one segment, ? one character. */
export function globMatch(glob: string, path: string) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      // "dir/**" also matches "dir" itself.
      if (glob[i + 2] === undefined && re.endsWith('/')) {
        re = re.slice(0, -1) + '(?:/.*)?';
      } else {
        re += '.*';
      }
      i += glob[i + 2] === '/' ? 2 : 1;
    } else if (c === '*') {
      re += '[^/]*';
    } else if (c === '?') {
      re += '[^/]';
    } else {
      re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp('^' + re + '$').test(path);
}

/** Personal Brain's own data and every agent's hook settings, wherever the agent writes. */
export function isPersonalBrainFile(abs: string, home = homedir()) {
  const pbHome = resolve(process.env.PB_HOME || resolve(home, '.personal-brain-style'));
  const inside = (root: string) => {
    const r = relative(root, abs);
    return !r || (!r.startsWith('..') && !isAbsolute(r));
  };
  const folder = basename(dirname(abs));
  return (
    inside(pbHome) ||
    (folder.startsWith('.claude') && /^settings(\.local)?\.json$/.test(basename(abs))) ||
    (inside(resolve(home, '.codex')) && /^(hooks\.json|config\.toml)$/.test(basename(abs))) ||
    (inside(resolve(home, '.config', 'opencode')) && /personal-brain/.test(basename(abs)))
  );
}

/** p with symlinks resolved as far as it exists (/var → /private/var), for a file not yet written. */
export function realish(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    const parent = dirname(p);
    return parent === p ? p : join(realish(parent), basename(p));
  }
}

/** root-relative "/" path of abs, comparing real paths; null when abs is outside root. */
export function insideRoot(root: string, abs: string): string | null {
  const rel = relative(realish(root), realish(abs)).split(sep).join('/');
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel : null;
}

function isProtected(path: string, root: string, cwd: string, globs: string[]) {
  const abs = resolve(cwd, path.replace(/^~(?=\/|$)/, homedir()));
  const rel = insideRoot(root, abs);
  if (rel && globs.some((g) => globMatch(g, rel))) {
    return true;
  }
  return isPersonalBrainFile(abs);
}

/** The fixed part of a glob, e.g. "tests/acceptance" for "tests/acceptance/**". */
const literal = (glob: string) => glob.split(/[*?]/)[0].replace(/\/+$/, '');

const WRITES =
  /(>|\b(rm|mv|cp|tee|chmod|chown|truncate|ln|touch|unlink|dd|rsync|install|sqlite3)\b|\b(sed|perl)\s+(-\w*\s+)*-i|\bgit\s+(checkout|restore|reset|stash|rm|mv|clean|apply)\b|\bpython3?\s+-c|\bnode\s+(-e|--eval)|\bruby\s+-e)/;
const USER_ONLY =
  /\bharden\s+(init|approve|lock|verify)\b|\bpattern\s+save\b|\bscaffold\s+save\b|(personal-brain(-style)?|cli\.ts)\s+start\b|\/api\/projects\/[^\s'"]*\/(hardening|scaffolds)|\/api\/starters/;
const SHELL_TOOLS = /^(bash|shell|exec_command|local_shell|run_shell_command)$/i;
const PATCH_TOOLS = /^(apply_patch|patch)$/i;
const EDIT_TOOLS = /^(edit|write|multiedit|notebookedit|multi_edit|write_file|replace)$/i;

function patchPaths(text: string) {
  return [...text.matchAll(/^\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+)$/gm)].map((m) =>
    m[1].trim(),
  );
}

function deny(what: string) {
  return `Project hardening: ${what}. Only the user may change it. If this blocks valid work, stop and report BLOCKED with the reason.`;
}

/**
 * Reason to deny an agent tool call, or null. Covers editor tools, patches and shell commands.
 * Text matching stops normal drift, not a determined agent with a shell; the user's final check
 * is the judge.
 */
export function guardReason(
  tool: string,
  input: Record<string, unknown>,
  ctx: {root: string; cwd: string; protectedPaths: string[]},
): string | null {
  const check = (p: unknown) =>
    typeof p === 'string' && p && isProtected(p, ctx.root, ctx.cwd, ctx.protectedPaths);
  if (SHELL_TOOLS.test(tool)) {
    const raw = input.command ?? input.cmd;
    const command = (Array.isArray(raw) ? raw.join(' ') : String(raw ?? ''))
      .replace(/\d?>&\d/g, ' ')
      .replace(/\d?>\s*\/dev\/null/g, ' ');
    if (USER_ONLY.test(command)) {
      return deny('this hardening command is for the user only');
    }
    if (!WRITES.test(command)) {
      return null;
    }
    const tokens = command.split(/[\s'"`;|&()<>=]+/).filter(Boolean);
    const hit =
      tokens.some(check) ||
      ctx.protectedPaths.some((g) => literal(g) && command.includes(literal(g))) ||
      /brain\.sqlite|\.personal-brain-style/.test(command);
    return hit ? deny('this shell command writes to a protected file') : null;
  }
  const hit = editedPaths(tool, input).find(check);
  return hit ? deny(`editing a protected file (${hit})`) : null;
}

/** Files an editor or patch tool call writes; empty for every other tool. */
export function editedPaths(tool: string, input: Record<string, unknown>): string[] {
  if (PATCH_TOOLS.test(tool)) {
    const text = [input.command, input.patch, input.patchText, input.input].find(
      (v) => typeof v === 'string',
    ) as string | undefined;
    return patchPaths(text || '');
  }
  if (!EDIT_TOOLS.test(tool)) {
    return [];
  }
  const path = [input.file_path, input.filePath, input.path, input.notebook_path].find(
    (v) => typeof v === 'string' && v,
  ) as string | undefined;
  return path ? [path] : [];
}
