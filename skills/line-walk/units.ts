// unitsOf: what one pass walks, in order — each tracked text file under the scope, each directory holding them
// deepest first, then one unit per walk — with a Merkle digest each: a file's is its content, a directory's is over its
// children's (name, digest), a walk's is the top's, so a changed file dirties its directories and every walk. A file
// `.gitattributes` marks linguist-generated or linguist-vendored is not ours to edit: no unit of its own, nor is a
// directory holding only such files, yet in its directories' digests and named to each directory and walk that reaches
// it.
import type { Context } from './context';
import { DIRECTORY, STRUCTURE } from './ladder';
import { sha256 } from './ledger';
import { FILES_AT_ONCE, pooled } from './pool';
import { type Listing, digestOf, keyIn, track } from './seen';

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
// what of a run its units are read from
type Listed = Pick<Context, 'io' | 'ladder' | 'repository' | 'scopes' | 'seen' | 'timeout'>;
// what of a run a Git call is made with
type Asked = Pick<Context, 'io' | 'repository' | 'timeout'>;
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
`environment` without Git's own variables: a hook's GIT_DIR, GIT_WORK_TREE or GIT_INDEX_FILE would answer for another
repository or index than the one given, GIT_LITERAL_PATHSPECS list nothing under any scope and exit 0, and each unit
then read as gone
*/
const withoutGit = (environment: Environment): Environment =>
  Object.fromEntries(Object.entries(environment).filter(([name]) => !name.startsWith('GIT_')));
/**
`git -C <repository> <words>` fed `input`, killed past `timeout` seconds: its stdout, or why it failed
*/
const git = async (
  words: readonly string[],
  { io, repository, timeout }: Asked,
  input = '',
): Promise<Git> => {
  const child = Bun.spawn(['git', '-C', repository, ...words], {
    env: withoutGit(io.env),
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
const stdoutOf = async (words: string[], context: Asked, input?: string): Promise<string> => {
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
the tracked paths under `scopes`, sorted
*/
const pathsOf = async (scopes: readonly string[], context: Asked): Promise<string[]> => {
  // a conflicted path once, not once per merge stage
  // each scope the path it names, never a glob, whose matches would lie under no scope (`isInScope`)
  const literal = scopes.map((scope) => `:(literal)${scope}`);
  const listed = await stdoutOf(['ls-files', '-z', '--deduplicate', '--', ...literal], context);
  return listed.split('\0').filter(Boolean).toSorted(byCodeUnit);
};
/**
each path Git lists under the run's scopes now, whatever --forever's kept listing holds, and every directory holding one
*/
const listedNow = async (context: Listed): Promise<ReadonlySet<string>> =>
  listedOf(await pathsOf(context.scopes, context));
/**
the tracked paths under the scopes, sorted, and the marked among them, all in one `git check-attr`
*/
const listOf = async (context: Listed): Promise<Listing> => {
  const paths = await pathsOf(context.scopes, context);
  const input = paths.map((path) => `${path}\0`).join('');
  const checked = await stdoutOf(['check-attr', '--stdin', '-z', ...MARKS], context, input);
  const fields = checked.split('\0');
  const marked = fields.flatMap((value, at) =>
    at % FIELDS === FIELDS - 1 && !UNMARKED.has(value) ? [fields[at - FIELDS + 1] ?? ''] : [],
  );
  return { marked: new Set(marked), paths };
};
/**
whether the repository's `key` is true, each of them set by Git as it makes a repository: core.ignorecase, its volume
ignores case; core.precomposeunicode, Git composes (NFC) every path it reads, its argv's too
*/
const isSetIn = async (
  key: 'core.ignorecase' | 'core.precomposeunicode',
  context: Asked,
): Promise<boolean> =>
  (await stdoutOf(['config', '--type=bool', '--default=false', '--get', key], context)) ===
  'true\n';
/**
`scopes` as Git reads them: composed where it composes, asked only when one is not
*/
const composedIn = async (
  scopes: readonly string[],
  context: Asked,
): Promise<readonly string[]> => {
  const composed = scopes.map((scope) => scope.normalize('NFC'));
  const isSame = composed.every((scope, at) => scope === scopes[at]);
  return isSame || !(await isSetIn('core.precomposeunicode', context)) ? scopes : composed;
};
/**
the path `scope`, which Git tracks nothing under, names in another case where the volume ignores it: as Git tracks it,
if it does
*/
const spelledIn = async (scope: string, context: Asked): Promise<string | undefined> => {
  if (!(await isSetIn('core.ignorecase', context))) {
    return undefined;
  }
  const key = keyIn({ isCaseless: true }, scope);
  const listed = listedOf(await pathsOf(['.'], context));
  return listed.values().find((path) => keyIn({ isCaseless: true }, path) === key);
};
/**
the listing: --forever's kept one when it holds one, else listed (listOf) and, for --forever, tracked, by the case its
watch names a path in, and kept unless an event dropped it during the listing
*/
const listingOf = async (context: Listed): Promise<Listing> => {
  const { seen } = context;
  if (seen?.listing !== undefined) {
    return seen.listing;
  }
  const dropped = seen?.dropped;
  const listing = await listOf(context);
  if (seen !== undefined) {
    track(seen, listing.paths, await isSetIn('core.ignorecase', context));
    seen.listing = seen.dropped === dropped ? listing : undefined;
  }
  return listing;
};
/**
the tracked text files under the scopes (repo-relative), sorted, each with its content's digest and whether it is
marked; a tracked file deleted from the worktree has nothing to walk, as a binary has; --forever's digests kept
(seen.ts); `listed`, every path Git lists and the directories holding them, unread or not
*/
const filesOf = async (
  context: Listed,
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
  ({ ladder, scopes }: Pick<Context, 'ladder' | 'scopes'>) =>
  (unit: string): boolean => {
    const { scope, walk = '' } = WALK_UNIT.exec(unit)?.groups ?? {};
    return ladder.walks.includes(walk) ? scope === scopes.join(' ') : isInScope(scopes, unit);
  };

/**
the units of the run's scopes: the unmarked files, directories deepest first, then the walks, named `<walk>:<scopes>`;
none at all when no unmarked file is there to propose a change to, since a walk of nothing costs what any walk does.
`listed`, each path Git lists under them and its directories, whether or not it was read into a unit, and the walks
while it lists any, so a file unread a moment costs no walk's record. Under --forever
the listing and file digests come kept (seen.ts), yet this rebuilds every directory digest and unit in memory each
call: the one part of a round not O(changed), kept whole since an incremental Merkle tree would be a second owner of
the tree's shape ⁅measured 2026-12-21 · 10,000 tracked files, 10,122 units, every digest kept: 24 ms a call, twice a
round⁆
*/
const unitsOf = async (
  context: Listed,
): Promise<{ listed: ReadonlySet<string>; units: Unit[] }> => {
  const { ladder, scopes } = context;
  const { files, listed: paths } = await filesOf(context);
  const walks = ladder.walks.map((walk) => ({ unit: `${walk}:${scopes.join(' ')}`, walk }));
  const listed = paths.size === 0 ? paths : paths.union(new Set(walks.map(({ unit }) => unit)));
  if (files.every(({ isMarked }) => isMarked)) {
    return { listed, units: [] };
  }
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
  // the directories a file of ours is in: one of generated or vendored files alone may propose nothing, so it is digested yet no unit, as each of its files is ⁅since 2026-12-23 · eleventh review: six vendored packages cost seven walks⁆
  const ours = new Set(files.flatMap(({ isMarked, path }) => (isMarked ? [] : ancestorsOf(path))));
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
  const top = digested.at(-1)?.digest ?? '';
  return {
    listed,
    units: [
      ...files.flatMap(({ digest, isMarked, path }): Unit[] =>
        isMarked ? [] : [{ digest, kind: 'file', marked: [], rungs: ladder.files, unit: path }],
      ),
      ...digested.filter(({ unit }) => ours.has(unit) && isInScope(scopes, unit)),
      ...walks.map(({ unit, walk }): Unit => ({
        digest: top,
        kind: 'walk',
        marked: markedIn('.'),
        rungs: [walk],
        unit,
      })),
    ],
  };
};

export {
  type Environment,
  type Listed,
  type Unit,
  byCodeUnit,
  composedIn,
  fociOf,
  git,
  isInScope,
  listedNow,
  reachOf,
  spelledIn,
  stdoutOf,
  unitsOf,
};
