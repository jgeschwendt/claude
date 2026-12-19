// unitsOf: what one pass walks, in order — each tracked text file under the scope, each directory holding them
// deepest first, then one unit per walk — with a Merkle digest each: a file's is its content, a directory's is over its
// children's (name, digest), a walk's is the top's, so a changed file dirties its directories and every walk.
import type { Context } from './context';
import { DIRECTORY, STRUCTURE } from './ladder';
import { sha256 } from './ledger';

// Git's own binary test: a NUL in the first 8000 bytes
const SNIFF = 8000;
const MS = 1000;
const WALK_UNIT = /^(?<walk>[a-z]+):(?<scope>.*)$/su;
type Kind = 'directory' | 'file' | 'walk';
type Unit = { digest: string; kind: Kind; rungs: readonly string[]; unit: string };
type Environment = Record<string, string | undefined>;
type Git = { error: string } | { stdout: string };

const parentOf = (path: string): string => {
  const cut = path.lastIndexOf('/');
  return cut === -1 ? '.' : path.slice(0, cut);
};
const depthOf = (path: string): number => (path === '.' ? 0 : path.split('/').length);
const ancestorsOf = (path: string): string[] =>
  path === '.' ? [] : [parentOf(path), ...ancestorsOf(parentOf(path))];
const isInScope = (scopes: readonly string[], path: string): boolean =>
  scopes.some((scope) => scope === '.' || path === scope || path.startsWith(`${scope}/`));
// code-unit order, the same on every machine and locale
const byCodeUnit = (left: string, right: string): number =>
  Number(left > right) - Number(left < right);
/**
what --forever deepens `unit` on, one at a time: its rungs, then `structure` for a file or directory
*/
const fociOf = ({ kind, rungs }: Unit): readonly string[] =>
  kind === 'walk' ? rungs : [...rungs, STRUCTURE];
/**
`git -C <repository> <words>`, killed past `timeout` seconds: its stdout, or why it failed
*/
const git = async (
  words: readonly string[],
  { io, repository, timeout }: Pick<Context, 'io' | 'repository' | 'timeout'>,
): Promise<Git> => {
  const child = Bun.spawn(['git', '-C', repository, ...words], {
    env: io.env,
    stderr: 'pipe',
    stdin: 'ignore',
    stdout: 'pipe',
    timeout: timeout * MS,
  });
  const [stdout, stderr, code] = await Promise.all([
    child.stdout.text(),
    child.stderr.text(),
    child.exited,
  ]);
  if (code === 0) {
    return { stdout };
  }
  return {
    error:
      child.signalCode === null
        ? stderr.trim()
        : `ended by ${child.signalCode} (timeout ${timeout} s)`,
  };
};
/**
the tracked text files under the scopes (repo-relative), sorted, each with its content's digest; a tracked file
deleted from the worktree has nothing to walk, as a binary has
*/
const filesOf = async (context: Context): Promise<{ digest: string; path: string }[]> => {
  const { repository, scopes } = context;
  const listed = await git(['ls-files', '-z', '--', ...scopes], context);
  if ('error' in listed) {
    throw new Error(`git ls-files: ${listed.error}`);
  }
  const paths = listed.stdout.split('\0').filter(Boolean).toSorted(byCodeUnit);
  const read = await Promise.all(
    paths.map(async (path) => {
      const file = Bun.file(`${repository}/${path}`);
      const bytes = (await file.exists()) ? await file.bytes() : new Uint8Array([0]);
      return bytes.subarray(0, SNIFF).includes(0) ? [] : [{ digest: sha256(bytes), path }];
    }),
  );
  return read.flat();
};
/**
whether the stored `unit` is one this run's scopes would walk if it were still there: a walk named for these scopes,
or a path under them
*/
const reachOf =
  ({ ladder, scopes }: Context) =>
  (unit: string): boolean => {
    const { scope, walk = '' } = WALK_UNIT.exec(unit)?.groups ?? {};
    return ladder.walks.includes(walk) ? scope === scopes.join(' ') : isInScope(scopes, unit);
  };

/**
the units of the run's scopes: files, directories deepest first, then the walks, named `<walk>:<scopes>`
*/
const unitsOf = async (context: Context): Promise<Unit[]> => {
  const { ladder, scopes } = context;
  const files = await filesOf(context);
  const entries = new Map<string, string[]>();
  const add = (path: string, digest: string): void => {
    const parent = parentOf(path);
    const base = path.slice(path.lastIndexOf('/') + 1);
    entries.set(parent, [...(entries.get(parent) ?? []), `${base}\0${digest}`]);
  };
  for (const { digest, path } of files) {
    add(path, digest);
  }
  // deepest first, so each directory's children are in before it is digested
  const directories = [...new Set(files.flatMap(({ path }) => ancestorsOf(path)))].toSorted(
    (left, right) => depthOf(right) - depthOf(left) || byCodeUnit(left, right),
  );
  const digested = directories.map((directory): Unit => {
    const digest = sha256((entries.get(directory) ?? []).toSorted(byCodeUnit).join('\n'));
    add(directory, digest);
    return { digest, kind: 'directory', rungs: [DIRECTORY], unit: directory };
  });
  const top = digested.find(({ unit }) => unit === '.')?.digest ?? sha256('');
  return [
    ...files.map(({ digest, path }): Unit => ({
      digest,
      kind: 'file',
      rungs: ladder.files,
      unit: path,
    })),
    ...digested.filter(({ unit }) => isInScope(scopes, unit)),
    ...ladder.walks.map((walk): Unit => ({
      digest: top,
      kind: 'walk',
      rungs: [walk],
      unit: `${walk}:${scopes.join(' ')}`,
    })),
  ];
};

export { type Environment, type Unit, byCodeUnit, fociOf, git, reachOf, unitsOf };
