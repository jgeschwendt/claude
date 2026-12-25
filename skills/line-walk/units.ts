// unitsOf: what one pass walks, in order — each tracked text file under the scope, each directory holding them
// deepest first, then one unit per walk — with a Merkle digest each: a file's is its content, a directory's is over its
// children's (name, digest), a walk's is the top's, so a changed file dirties its directories and every walk. A file
// `.gitattributes` or info/attributes marks linguist-generated or linguist-vendored is not ours to edit: no unit of its own, nor is a
// directory holding only such files, yet in its directories' digests and named to each directory and walk that reaches
// it. A symlink is no unit either: its text is in its directories' digests, its target a unit where Git tracks it.
import type { Context } from './context';
import { COCHANGE, DIRECTORY } from './ladder';
import { type UnitRecord, sha256 } from './ledger';
import { FILES_AT_ONCE, pooled } from './pool';
import { type Listing, digestOf, isLink, keyIn, track } from './seen';

const MS = 1000;
// what a path holding a colon is a unit under (`pathNameOf`): no path of Git's starts so
const HERE = './';
// Linguist's marks for a file not ours to edit, and the `git check-attr` values that leave one unmarked: Linguist
// reads every other value, `true` and `set` included, as marked
const MARKS = ['linguist-generated', 'linguist-vendored'];
const UNMARKED = new Set(['false', 'unset', 'unspecified']);
// `git check-attr -z` answers `<path>\0<attribute>\0<value>\0` per path and attribute
const FIELDS = 3;
// core.precomposeunicode off for a call given pathspecs (ASKED_BY_PATH): Git takes its pathspecs as given, never composed, which would miss a path tracked decomposed (`composedIn`) ⁅verified 2026-12-24 · Git 2.50.1: a decomposed path in the index, asked for by its own bytes, listed only so⁆
const AS_GIVEN = {
  GIT_CONFIG_COUNT: '1',
  GIT_CONFIG_KEY_0: 'core.precomposeunicode',
  GIT_CONFIG_VALUE_0: 'false',
};
// the subcommands given pathspecs: the listing (`pathsOf`) and cochange's history (cochange.ts)
const ASKED_BY_PATH: ReadonlySet<string | undefined> = new Set(['log', 'ls-files']);
type Kind = 'directory' | 'file' | 'walk';
/**
a unit to walk; `marked` names the generated or vendored files it reaches, which it never proposes to change, `reach`,
for the cochange walk alone, the files whose history it is told
*/
type Unit = {
  digest: string;
  kind: Kind;
  marked: readonly string[];
  reach?: readonly string[];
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
/**
a unit's name is its record's key and its claim's, so no two units have one: a walk's is `<walk>:<scopes>`, a scope
holding a space or opening with a quote as JSON, so `a b` is never `a` and `b`
*/
const walkNameOf = (walk: string, scopes: readonly string[]): string =>
  `${walk}:${scopes.map((scope) => (/^"| /u.test(scope) ? JSON.stringify(scope) : scope)).join(' ')}`;
/**
a file's or directory's unit name: its path, one holding a colon, as each walk's name does, told apart by HERE whatever walks the ladder has now
*/
const pathNameOf = (path: string): string => (path.includes(':') ? `${HERE}${path}` : path);
/**
whether a record is a walk's, of the ladder now or not: its name holds a colon, HERE not before it, and each rung it was asked or answered on opens that name. A file's record from before its path was told apart says otherwise by its rungs; one that says nothing is read as a walk's, in doubt and so kept
*/
const isWalks = ({
  findings,
  focus,
  rungs = [],
  unit,
}: Pick<UnitRecord, 'findings' | 'focus' | 'rungs' | 'unit'>): boolean =>
  !unit.startsWith(HERE) &&
  unit.includes(':') &&
  [...rungs, ...(focus === undefined ? [] : [focus]), ...findings.map(({ rung }) => rung)].every(
    (rung) => unit.startsWith(`${rung}:`),
  );
/**
the path of a file's or directory's unit
*/
const pathOf = (unit: string): string => (unit.startsWith(HERE) ? unit.slice(HERE.length) : unit);
const isInScope = (scopes: readonly string[], path: string): boolean =>
  scopes.some((scope) => scope === '.' || path === scope || path.startsWith(`${scope}/`));
// code-unit order, the same on every machine and locale
const byCodeUnit = (left: string, right: string): number =>
  Number(left > right) - Number(left < right);
/**
what --forever deepens `unit` on, one at a time: its rungs; a directory, walked but once, on none
*/
const fociOf = ({ kind, rungs }: Unit): readonly string[] => (kind === 'directory' ? [] : rungs);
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
    // its own process group, so a terminal's Ctrl-C, which the driver drains after, never reads as Git's failure
    detached: true,
    env: { ...withoutGit(io.env), ...(ASKED_BY_PATH.has(words[0]) && AS_GIVEN) },
    stderr: 'pipe',
    stdin: new Blob([input]),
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
the tracked paths under `scopes`, or every one for none, in the index's order: sorted, by byte
*/
const pathsOf = async (scopes: readonly string[], context: Asked): Promise<string[]> => {
  // a conflicted path once, not once per merge stage
  // each scope the path it names, never a glob, whose matches would lie under no scope (`isInScope`)
  const literal = scopes.map((scope) => `:(literal)${scope}`);
  const listed = await stdoutOf(['ls-files', '-z', '--deduplicate', ...literal], context);
  return listed.split('\0').filter(Boolean);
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
`scopes` as Git tracks them: one not composed (NFC) is, where Git composes, unless Git tracks it as it is given, added
before it composed; asked only when one is not
*/
const composedIn = async (
  scopes: readonly string[],
  context: Asked,
): Promise<readonly string[]> => {
  const isSame = scopes.every((scope) => scope === scope.normalize('NFC'));
  if (isSame || !(await isSetIn('core.precomposeunicode', context))) {
    return scopes;
  }
  const listed = listedOf(await pathsOf(scopes, context));
  return scopes.map((scope) => (listed.has(scope) ? scope : scope.normalize('NFC')));
};
/**
the path `scope`, which Git tracks nothing under, names on the volume in another spelling, its case where the volume
ignores it, or decomposed where Git composes: as Git tracks it, if it does
*/
const spelledIn = async (scope: string, context: Asked): Promise<string | undefined> => {
  const isCaseless = await isSetIn('core.ignorecase', context);
  if (!isCaseless && !(await isSetIn('core.precomposeunicode', context))) {
    return undefined;
  }
  const key = keyIn({ isCaseless }, scope);
  const listed = listedOf(await pathsOf([], context));
  return listed.values().find((path) => keyIn({ isCaseless }, path) === key);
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
(seen.ts); `listed`, every path Git lists and the directories holding them, unread or not; `tree`, each file's digest by
its path
*/
const filesOf = async (
  context: Listed,
): Promise<{
  files: { digest: string; isMarked: boolean; path: string }[];
  listed: ReadonlySet<string>;
  tree: ReadonlyMap<string, string>;
}> => {
  const { repository, seen } = context;
  const { marked, paths } = await listingOf(context);
  const read = await pooled(paths, FILES_AT_ONCE, async (path) => {
    const digest = await digestOf(repository, path, seen);
    return digest === '' ? [] : [{ digest, isMarked: marked.has(path), path }];
  });
  const files = read.flat();
  const tree = new Map(files.map(({ digest, path }) => [path, digest]));
  return { files, listed: listedOf(paths), tree };
};
/**
whether `record` is of a unit this run's scopes would walk if it were still there: a path under them, or a walk of the
ladder named for them, so one the ladder no longer has is reached by none and its record stays
*/
const reachOf =
  ({ ladder, scopes }: Pick<Context, 'ladder' | 'scopes'>) =>
  (record: UnitRecord): boolean =>
    isWalks(record)
      ? ladder.walks.some((walk) => record.unit === walkNameOf(walk, scopes))
      : isInScope(scopes, pathOf(record.unit));

// a tracked text file as read: its content's digest, and whether it is marked
type Read = { digest: string; isMarked: boolean; path: string };
// a file of ours, a unit of its own: neither marked nor a symlink, whose digest its directories' hold all the same
const isOurs = ({ digest, isMarked }: Read): boolean => !isMarked && !isLink(digest);
/**
each directory a file of ours is in as its unit, deepest first, the top last: its digest over its children's, and the marked files beneath it, which it may not change. One of generated or vendored files or symlinks alone may propose nothing, so it is digested yet no unit, as each of its files is ⁅since 2026-12-23 · eleventh review: six vendored packages cost seven walks⁆
*/
const directoriesOf = (files: readonly Read[]): Unit[] => {
  const ours = new Set(
    files.filter((file) => isOurs(file)).flatMap(({ path }) => ancestorsOf(path)),
  );
  // gathered once: a scan of the files for each directory is quadratic in a wide tree ⁅measured 2026-12-24 · 10,000 directories of a file each, all but one marked: 4.5 s a call so, 12 ms gathered⁆
  const marked = Map.groupBy(
    files.flatMap(({ isMarked, path }) =>
      isMarked ? ancestorsOf(path).map((directory) => ({ directory, path })) : [],
    ),
    ({ directory }) => directory,
  );
  const entries = new Map<string, string[]>();
  const add = (path: string, digest: string): void => {
    const parent = parentOf(path);
    const base = path.slice(path.lastIndexOf('/') + 1);
    const children = entries.get(parent) ?? [];
    children.push(`${base}\0${digest}`);
    entries.set(parent, children);
  };
  for (const { digest, path } of files) {
    add(path, digest);
  }
  // deepest first, so each directory's children are in before it is digested
  const directories = [...new Set(files.flatMap(({ path }) => ancestorsOf(path)))].toSorted(
    (left, right) => depthOf(right) - depthOf(left),
  );
  return directories.flatMap((directory): Unit[] => {
    const digest = sha256((entries.get(directory) ?? []).toSorted(byCodeUnit).join('\n'));
    add(directory, digest);
    return ours.has(directory)
      ? [
          {
            digest,
            kind: 'directory',
            marked: (marked.get(directory) ?? []).map(({ path }) => path),
            rungs: [DIRECTORY],
            unit: pathNameOf(directory),
          },
        ]
      : [];
  });
};
/**
the units of the run's scopes: the unmarked files, directories deepest first, then the walks, named `<walk>:<scopes>`;
none at all when no unmarked file but a symlink is there to propose a change to, since a walk of nothing costs what any walk does.
`listed`, each path Git lists under them and its directories, whether or not it was read into a unit, and the walks
while it lists any, so a file unread a moment costs no walk's record. Under --forever
the listing and file digests come kept (seen.ts), yet this rebuilds every directory digest and unit in memory each
call: the one part of a turn not O(changed), kept whole since an incremental Merkle tree would be a second owner of
the tree's shape ⁅measured 2026-12-24 · 10,000 files, 10,122 units, every digest kept, load 27: 8 ms a call⁆. `tree`,
each file's digest by its path, a marked one's and a symlink's too: what a round is of (rounds.ts)
*/
const unitsOf = async (
  context: Listed,
): Promise<{
  listed: ReadonlySet<string>;
  tree: ReadonlyMap<string, string>;
  units: Unit[];
}> => {
  const { ladder, scopes } = context;
  const { files, listed: paths, tree } = await filesOf(context);
  const walks = ladder.walks.map((walk) => ({ unit: walkNameOf(walk, scopes), walk }));
  // each path by its unit's name too, so a scope and a record are both looked up as they are: a record of a path with a colon would else read as missing, and Git be asked about every branch each pass (kept.ts)
  const listed =
    paths.size === 0
      ? paths
      : new Set(
          Iterator.concat(
            paths,
            paths.values().map((path) => pathNameOf(path)),
            walks.values().map(({ unit }) => unit),
          ),
        );
  const own = files.filter((file) => isOurs(file));
  const directories = directoriesOf(files);
  const top = directories.at(-1);
  if (top === undefined) {
    return { listed, tree, units: [] };
  }
  return {
    listed,
    tree,
    units: [
      ...own.map(({ digest, path }): Unit => ({
        digest,
        kind: 'file',
        marked: [],
        rungs: ladder.files,
        unit: pathNameOf(path),
      })),
      ...directories.filter(({ unit }) => isInScope(scopes, pathOf(unit))),
      ...walks.map(({ unit, walk }): Unit => {
        const isTold = walk === COCHANGE;
        return {
          // what it is walked on is told history too, so a record walked on the content alone is stale
          digest: isTold ? sha256(`history\0${top.digest}`) : top.digest,
          kind: 'walk',
          marked: top.marked,
          reach: isTold ? own.map(({ path }) => path) : undefined,
          rungs: [walk],
          unit,
        };
      }),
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
  isWalks,
  listedNow,
  listedOf,
  pathOf,
  reachOf,
  spelledIn,
  stdoutOf,
  unitsOf,
  walkNameOf,
};
