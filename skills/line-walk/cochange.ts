// cochangedOf: the cochange walk's evidence, which no walker can fetch, having no Git: the pairs of files it reaches that the same commits changed, counted from one `git log` as the walk begins, for its brief. The walk goes stale by content alone, as every walk does, so a commit that leaves its files as they are is counted when it is next walked.
import type { Context } from './context';
import { cutTo, nameOf } from './shown';
import { type Unit, byCodeUnit, git } from './units';

// how far back, and how wide a commit may be and still say its files belong together: a day's sync or an import changes everything at once. ⁅measured 2026-12-24 · the three repositories walked: claude 69 commits, half of 12 files or fewer, a quarter of 33 or more, the widest 159, 51 kept; bifrost 68, the widest 17, and nociceptor 57, the widest 18, all kept; the log 14 to 52 ms⁆
const COMMITS = 1000;
const WIDE = 30;
// a pair changed together once is an accident; of the rest the most often, each line cut ⁅measured 2026-12-24 · 148 such pairs in claude, 100 in bifrost, 203 in nociceptor; past the 40th each is at 4 commits or fewer⁆
const LEAST = 2;
const PAIRS = 40;
const LINE_CHARS = 1024;
// what opens a commit in the log, LOG's format and Git's own newline before its files: no path ends in a slash
const COMMIT = '/\0\n';
// each option the owner's configuration could turn is given, but color, an external diff and relative paths, which change no list of names asked at the top level ⁅verified 2026-12-24 · Git 2.50.1⁆; the pathspecs, the scopes, come last. A commit is measured whole (--full-diff), what it changed outside them too
const LOG = [
  'log',
  '-z',
  `--max-count=${COMMITS}`,
  '--format=%x2F',
  '--name-only',
  '--full-diff',
  '--no-follow',
  '--no-merges',
  '--no-renames',
  '--no-show-signature',
  '--root',
  '-O/dev/null',
  'HEAD',
  '--',
];

/**
each pair of `reach` that LEAST or more of the commits in LOG's output `log` changed together, with how many did, the
most often first
*/
const pairsOf = (log: string, reach: ReadonlySet<string>): [string, number][] => {
  const commits = log.split(COMMIT).map((files) => files.split('\0').filter(Boolean));
  const pairs = commits
    .filter(({ length }) => length <= WIDE)
    .flatMap((files) => {
      const own = files
        .filter((path) => reach.has(path))
        .toSorted(byCodeUnit)
        .map((path) => nameOf(path));
      return own.flatMap((name, at) => own.slice(at + 1).map((other) => `${name} + ${other}`));
    });
  return Map.groupBy(pairs, (pair) => pair)
    .entries()
    .map(([pair, { length }]): [string, number] => [pair, length])
    .filter(([, count]) => count >= LEAST)
    .toArray()
    .toSorted(([left, few], [right, many]) => many - few || byCodeUnit(left, right));
};
/**
LOG's output under the run's scopes, or why Git gave none; a repository with no commit yet, whose log fails too, has an
empty one: HEAD then names nothing, of which `rev-parse --quiet` says nothing ⁅verified 2026-12-24 · Git 2.50.1: no
commit, exit 1 and no word; no repository, a fatal⁆
*/
const logOf = async (
  context: Pick<Context, 'io' | 'repository' | 'scopes' | 'timeout'>,
): ReturnType<typeof git> => {
  const scopes = context.scopes.map((scope) => `:(literal)${scope}`);
  const ran = await git([...LOG, ...scopes], context);
  if (!('error' in ran)) {
    return ran;
  }
  const head = await git(['rev-parse', '--verify', '--quiet', 'HEAD'], context);
  return 'error' in head && head.error === '' ? { stdout: '' } : { error: `git log: ${ran.error}` };
};
/**
`pairs` as the brief tells them, the PAIRS most often, the rest counted; or that there is none
*/
const toldOf = (pairs: readonly [string, number][]): string => {
  const counted = `the newest ${COMMITS.toLocaleString('en')} commits here, those of more than ${WIDE} files left out`;
  if (pairs.length === 0) {
    return `\n\nNo two of its files were changed together by ${LEAST} of ${counted}: history says nothing here, so propose nothing from it.`;
  }
  const rest = pairs.length - PAIRS;
  const lines = [
    ...pairs
      .slice(0, PAIRS)
      .map(([pair, count]) => cutTo(`- ${count} commits: ${pair}`, LINE_CHARS)),
    ...(rest > 0 ? [`- … ${rest} more pairs, each no more often`] : []),
  ];
  return `\n\nFiles changed together, by ${LEAST} or more of ${counted}, the most often first:\n\n${lines.join('\n')}`;
};
/**
what the brief of `unit` tells of Git's history: for the cochange walk its pairs (toldOf); nothing for any other unit,
which reaches no file by it
*/
const cochangedOf = async (
  { reach }: Unit,
  context: Pick<Context, 'io' | 'repository' | 'scopes' | 'timeout'>,
): Promise<{ error: string } | { text: string }> => {
  if (reach === undefined) {
    return { text: '' };
  }
  const log = await logOf(context);
  return 'error' in log ? log : { text: toldOf(pairsOf(log.stdout, new Set(reach))) };
};

export { cochangedOf };
