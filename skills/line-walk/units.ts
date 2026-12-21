// unitsOf: what one pass walks, in order — each tracked text file under the scope, each directory holding them
// deepest first, then one unit per walk — with a Merkle digest each: a file's is its content, a directory's is over its
// children's (name, digest), a walk's is the top's, so a changed file dirties its directories and every walk. A file
// `.gitattributes` marks linguist-generated or linguist-vendored is not ours to edit: no unit of its own, yet in its
// directories' digests and named to each directory and walk that reaches it.
import type { Context } from './context';
import { DIRECTORY, STRUCTURE } from './ladder';
import { sha256 } from './ledger';
import { FILES_AT_ONCE, pooled } from './pool';
import { type Listing, digestOf, track } from './seen';

const MS = 1000;
const WALK_UNIT = /^(?<walk>[a-z]+):(?<scope>.*)$/su;
// Linguist's marks for a file not ours to edit, and the `git check-attr` values that leave one unmarked: Linguist
// reads every other value, `true` and `set` included, as marked
const MARKS = ['linguist-generated', 'linguist-vendored'];
const UNMARKED = new Set(['false', 'unset', 'unspecified']);
// `git check-attr -z` answers `<path>\0<attribute>\0<value>\0` per path and attribute
const FIELDS = 3;
type Kind = 'directory' | 'file' | 'walk';
/**
a unit to walk; `marked` names the generated or vendored files it reaches, which it never proposes to change
*/
type Unit = {
  digest: string;
  kind: Kind;
  marked: readonly string[];
  rungs: readonly string[];
  unit: string;
};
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
`git -C <repository> <words>` fed `input`, killed past `timeout` seconds: its stdout, or why it failed
*/
const git = async (
  words: readonly string[],
  { io, repository, timeout }: Pick<Context, 'io' | 'repository' | 'timeout'>,
  input = '',
): Promise<Git> => {
  const child = Bun.spawn(['git', '-C', repository, ...words], {
    env: io.env,
    stderr: 'pipe',
    stdin: new Blob([input]),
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
`git` on `words` fed `input`: its stdout, or thrown, named by its subcommand
*/
const stdoutOf = async (words: string[], context: Context, input?: string): Promise<string> => {
  const ran = await git(words, context, input);
  if ('error' in ran) {
    throw new Error(`git ${words[0]}: ${ran.error}`);
  }
  return ran.stdout;
};
/**
`paths` and every directory holding one
*/
const listedOf = (paths: readonly string[]): ReadonlySet<string> => {
  const directories = new Set(paths.flatMap((path) => ancestorsOf(path)));
  return directories.union(new Set(paths));
};
/**
the tracked paths under the scopes, sorted, and the marked among them, all in one `git check-attr`
*/
const listOf = async (context: Context): Promise<Listing> => {
  // a conflicted path once, not once per merge stage
  const words = ['ls-files', '-z', '--deduplicate', '--', ...context.scopes];
  const listed = await stdoutOf(words, context);
  const paths = listed.split('\0').filter(Boolean).toSorted(byCodeUnit);
  const input = paths.map((path) => `${path}\0`).join('');
  const checked = await stdoutOf(['check-attr', '--stdin', '-z', ...MARKS], context, input);
  const fields = checked.split('\0');
  const marked = fields.flatMap((value, at) =>
    at % FIELDS === FIELDS - 1 && !UNMARKED.has(value) ? [fields[at - FIELDS + 1] ?? ''] : [],
  );
  return { marked: new Set(marked), paths };
};
/**
the listing: --forever's kept one when it holds one, else listed (listOf) and, for --forever, tracked and kept unless
an event dropped it during the listing
*/
const listingOf = async (context: Context): Promise<Listing> => {
  const { seen } = context;
  if (seen?.listing !== undefined) {
    return seen.listing;
  }
  const dropped = seen?.dropped;
  const listing = await listOf(context);
  track(seen, listing.paths);
  if (seen !== undefined && seen.dropped === dropped) {
    seen.listing = listing;
  }
  return listing;
};
/**
the tracked text files under the scopes (repo-relative), sorted, each with its content's digest and whether it is
marked; a tracked file deleted from the worktree has nothing to walk, as a binary has; --forever's digests kept
(seen.ts); `listed`, every path Git lists and the directories holding them, unread or not
*/
const filesOf = async (
  context: Context,
): Promise<{
  files: { digest: string; isMarked: boolean; path: string }[];
  listed: ReadonlySet<string>;
}> => {
  const { repository, seen } = context;
  const { marked, paths } = await listingOf(context);
  const read = await pooled(paths, FILES_AT_ONCE, async (path) => {
    const digest = await digestOf(repository, path, seen);
    return digest === '' ? [] : [{ digest, isMarked: marked.has(path), path }];
  });
  return { files: read.flat(), listed: listedOf(paths) };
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
the units of the run's scopes: the unmarked files, directories deepest first, then the walks, named `<walk>:<scopes>`;
`listed`, each path Git lists under them and its directories, whether or not it was read into a unit. Under --forever
the listing and file digests come kept (seen.ts), yet this rebuilds every directory digest and unit in memory each
call: the one part of a round not O(changed), kept whole since an incremental Merkle tree would be a second owner of
the tree's shape ⁅measured 2026-12-21 · 10,000 tracked files, 10,122 units, every digest kept: 24 ms a call, twice a
round⁆
*/
const unitsOf = async (
  context: Context,
): Promise<{ listed: ReadonlySet<string>; units: Unit[] }> => {
  const { ladder, scopes } = context;
  const { files, listed } = await filesOf(context);
  const markedIn = (directory: string): string[] =>
    files.flatMap(({ isMarked, path }) => (isMarked && isInScope([directory], path) ? [path] : []));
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
    return {
      digest,
      kind: 'directory',
      marked: markedIn(directory),
      rungs: [DIRECTORY],
      unit: directory,
    };
  });
  const top = digested.find(({ unit }) => unit === '.')?.digest ?? sha256('');
  return {
    listed,
    units: [
      ...files.flatMap(({ digest, isMarked, path }): Unit[] =>
        isMarked ? [] : [{ digest, kind: 'file', marked: [], rungs: ladder.files, unit: path }],
      ),
      ...digested.filter(({ unit }) => isInScope(scopes, unit)),
      ...ladder.walks.map((walk): Unit => ({
        digest: top,
        kind: 'walk',
        marked: markedIn('.'),
        rungs: [walk],
        unit: `${walk}:${scopes.join(' ')}`,
      })),
    ],
  };
};

export { type Environment, type Unit, byCodeUnit, fociOf, git, reachOf, unitsOf };
