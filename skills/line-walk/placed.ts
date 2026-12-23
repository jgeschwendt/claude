// placed: where the repository argv names lies, asked before its ledger is opened. Git answers for a directory inside a repository too, with the whole repository's ledger yet each path relative to that directory, so a run from one would read every unit as gone: only a top level is taken, reached as it is or by a symlink, a linked worktree's or a submodule's as any, and a directory inside is refused with the command that names it as a path.
import type { Io } from './context';
import { TIMEOUT, type invocationOf } from './invocation';
import { git, stdoutOf } from './units';

type Invocation = Exclude<ReturnType<typeof invocationOf>, string>;
type Placed = { gitDirectory: string; repository: string } | { refusal: string };

// a word a shell reads as it is
const PLAIN = /^[\w%+,./:=@-]+$/u;
/**
`word` as a shell reads it back, single-quoted unless plain
*/
const quoted = (word: string): string =>
  PLAIN.test(word) ? word : `'${word.replaceAll("'", String.raw`'\''`)}'`;

/**
the Git directory of the repository `invocation` names, or why it is refused; `argv`, what the refusal's command repeats
*/
const placedOf = async (
  invocation: Invocation,
  { argv, io }: { argv: readonly string[]; io: Io },
): Promise<Placed> => {
  const path = process.getBuiltinModule('node:path');
  const repository = path.resolve(invocation.repository);
  const timeout = invocation.mode === 'walk' ? invocation.timeout : TIMEOUT;
  const at = { io, repository, timeout };
  // `<the way up to the top level>\n<Git directory>\n`, the first empty at the top level
  const asked = await git(['rev-parse', '--show-cdup', '--absolute-git-dir'], at);
  if ('error' in asked) {
    return { refusal: `${repository}: ${asked.error}` };
  }
  if (asked.stdout.startsWith('\n')) {
    return { gitDirectory: asked.stdout.slice(1, -1), repository };
  }
  const toplevel = await stdoutOf(['rev-parse', '--show-toplevel'], at);
  const prefix = await stdoutOf(['rev-parse', '--show-prefix'], at);
  const top = toplevel.slice(0, -1);
  const inTop = (scope: string): string =>
    path.join(prefix.slice(0, -1), path.relative(repository, path.resolve(repository, scope)), '.');
  const [words, flags] =
    invocation.mode === 'walk'
      ? [[top, ...invocation.scopes.map((scope) => inTop(scope))], ', with the same flags']
      : [argv.with(argv.indexOf(invocation.repository), top), ''];
  const command = ['walk.ts', ...words].map((word) => quoted(word)).join(' ');
  return {
    refusal: `${repository} is inside the repository at ${top}, not its top level; run ${command}${flags}`,
  };
};

export { placedOf };
