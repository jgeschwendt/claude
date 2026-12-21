// End-to-end checks on the sync task, copied into a scratch clone of a scratch bare origin (it resolves the checkout
// from its own path); a second clone, `other`, moves origin. No network, no hooks but a test's, and a global Git
// config of the rig's own.
// The gate runs these beside every other step, where each process start costs several times its idle price, so a
// test spends as few as it can: Git is the binary in its exec path, never a shim in front of it, no command forks
// `git maintenance`, the stock rig is built once and copied, and sync runs through `bash`, since the first exec of a
// freshly written executable waits on the OS's check of it.
import { expect, setDefaultTimeout, test } from 'bun:test';

// What the cuts leave is the task's own processes, some 25 a run and up to four runs a test.
// Each costs 4 ms idle and 20 to 60 ms under load, so the budget is four times the slowest loaded test.

// ⁅measured 2026-12-09 · junit time of the slowest test over 5 runs, idle then beside 24 CPU spinners on 16 cores: 1.5 s and the 5 s timeout before the cuts, 0.7 s and 4.5 s after⁆
const BUDGET = 20_000;
setDefaultTimeout(BUDGET);

const date = await Bun.$`date +%m/%d/%y`.text();
const TODAY = `sync: ${date.trim()}`;
const exported = await Bun.$`git rev-parse --local-env-vars`.text();
const inherited = new Set(exported.split('\n'));
const core = await Bun.$`git --exec-path`.text();
const made = await Bun.$`realpath $(mktemp -d)`.text();
const scratch = made.trim();
const { PATH } = process.env;
await Bun.write(`${scratch}/gitconfig`, '[maintenance]\n\tauto = false\n');
const environment = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !inherited.has(name))),
  GIT_AUTHOR_EMAIL: 'rig@example.com',
  GIT_AUTHOR_NAME: 'rig',
  GIT_COMMITTER_EMAIL: 'rig@example.com',
  GIT_COMMITTER_NAME: 'rig',
  GIT_CONFIG_GLOBAL: `${scratch}/gitconfig`,
  GIT_CONFIG_NOSYSTEM: '1',
  PATH: `${core.trim()}:${PATH}`,
};

/**
The trimmed output of `git` run in `directory`
*/
const git = async (directory: string, ...argv: string[]): Promise<string> => {
  const out = await Bun.$`git -C ${directory} ${argv}`.env(environment).quiet().text();
  return out.trim();
};

/**
The stop on a main `ahead` commits past, and one behind, an origin/main at the short `sha`
*/
const refusal = (ahead: number, sha: string): string =>
  `1\nsync: main is ${ahead} ahead of and 1 behind origin/main (${sha}), which an amend cannot resolve; nothing staged\n`;

type Options = { files?: Record<string, string>; subject?: string };

/**
At `root`, a bare origin whose `main` holds one commit of `subject` (a.txt, b.txt and `files`) and its two clones, the
first carrying the sync task; each clone names origin by a relative path, so a copy of `root` is a rig of its own
*/
const build = async (
  root: string,
  { files = {}, subject = 'sync: 01/01/26' }: Options = {},
): Promise<string> => {
  const [checkout, origin, other] = [`${root}/checkout`, `${root}/origin.git`, `${root}/other`];
  await git(scratch, 'init', '-q', '--bare', '-b', 'main', origin);
  await git(scratch, 'clone', '-q', origin, checkout);
  await Promise.all(
    Object.entries({
      '.git/info/exclude': '.mise\n',
      '.mise/tasks/sync': Bun.file(`${import.meta.dir}/sync`),
      'a.txt': 'a\n',
      'b.txt': 'b\n',
      ...files,
    }).map(async ([path, text]) => Bun.write(`${checkout}/${path}`, text)),
  );
  await git(checkout, 'add', '-A');
  await git(checkout, 'commit', '-qm', subject);
  await git(checkout, 'push', '-q', 'origin', 'main');
  await git(scratch, 'clone', '-q', origin, other);
  await git(checkout, 'config', 'remote.origin.url', '../origin.git');
  await git(other, 'config', 'remote.origin.url', '../origin.git');
  return root;
};

const stock = await build(`${scratch}/stock`);

/**
A rig of its own, a copy of the stock one unless `options` ask for another first commit: the origin, its two clones,
and `sync`, which answers the exit code, then stdout, then stderr
*/
const rig = async (
  options?: Options,
): Promise<{
  checkout: string;
  origin: string;
  other: string;
  sync: (...argv: string[]) => Promise<string>;
}> => {
  const root = `${scratch}/${Bun.randomUUIDv7()}`;
  await (options ? build(root, options) : Bun.$`cp -R ${stock} ${root}`);
  const [checkout, origin, other] = [`${root}/checkout`, `${root}/origin.git`, `${root}/other`];
  const sync = async (...argv: string[]): Promise<string> => {
    const run = await Bun.$`bash ${checkout}/.mise/tasks/sync ${argv}`
      .env({ ...environment, STELE: `${checkout}/.mise/tasks/stele` })
      .nothrow()
      .quiet();
    return `${run.exitCode}\n${run.stdout.toString()}${run.stderr.toString()}`;
  };
  return { checkout, origin, other, sync };
};

// Origin's head is an earlier day's sync: a new `sync: <today>` commit holds only the named path and is published;
// a staged file, a modified one and an untracked one stay out of it. No path at all is usage, and commits nothing.
test('creates the day’s commit from only the named paths', async () => {
  const { checkout, origin, sync } = await rig();
  await Bun.$`echo a2 > ${checkout}/a.txt && echo b2 > ${checkout}/b.txt && echo c > ${checkout}/c.txt && echo d > ${checkout}/d.txt`;
  await git(checkout, 'add', 'd.txt');
  expect(await sync()).toBe('2\nusage: sync <path>...\n');
  expect(await git(checkout, 'rev-parse', 'HEAD')).toBe(await git(origin, 'rev-parse', 'main'));
  expect(await sync('a.txt')).toMatch(/^0\ncreated: \w+ pushed\n$/u);
  expect(await git(origin, 'log', '--format=%s', '--name-only', 'main')).toBe(
    `${TODAY}\n\na.txt\nsync: 01/01/26\n\na.txt\nb.txt`,
  );
  expect(await git(origin, 'rev-parse', 'main')).toBe(await git(checkout, 'rev-parse', 'HEAD'));
  expect(await git(checkout, 'status', '--short')).toBe('M b.txt\nA  d.txt\n?? c.txt');
});

// A path already removed with `git rm` matches nothing `git add` can stage: its deletion still rides the commit.
test('commits a deletion staged by git rm', async () => {
  const { checkout, origin, sync } = await rig();
  await git(checkout, 'rm', '-q', 'b.txt');
  expect(await sync('b.txt')).toMatch(/^0\ncreated: \w+ pushed\n$/u);
  expect(await git(origin, 'log', '-1', '--format=%s', '--name-status', 'main')).toBe(
    `${TODAY}\n\nD\tb.txt`,
  );
  expect(await git(checkout, 'status', '--short')).toBe('');
});

// Origin's head is today's sync: the paths are amended into it, a new file and a deletion alike, by a first run, by
// one over a local amend origin has not seen, and paths holding nothing new are `unchanged`; origin keeps one commit
// for the day throughout.
test('amends the day’s commit', async () => {
  const { checkout, origin, sync } = await rig();
  await Bun.$`echo a2 > ${checkout}/a.txt && echo c > ${checkout}/c.txt`;
  await sync('a.txt');
  expect(await sync('c.txt')).toMatch(/^0\namended: \w+ pushed\n$/u);
  await Bun.$`rm ${checkout}/b.txt && echo a3 > ${checkout}/a.txt`;
  await git(checkout, 'commit', '-q', '--amend', '--no-edit', 'a.txt');
  expect(await sync('b.txt')).toMatch(/^0\namended: \w+ pushed\n$/u);
  expect(await sync('a.txt', 'c.txt')).toMatch(/^0\nunchanged: \w+ nothing to commit\n$/u);
  expect(await git(origin, 'log', '--format=%s', '--name-status', 'main')).toBe(
    `${TODAY}\n\nM\ta.txt\nD\tb.txt\nA\tc.txt\nsync: 01/01/26\n\nA\ta.txt\nA\tb.txt`,
  );
  expect(await git(origin, 'rev-parse', 'main')).toBe(await git(checkout, 'rev-parse', 'HEAD'));
  expect(await git(checkout, 'status', '--short')).toBe('');
});

// Origin moves between the fetch and the push (a pre-commit hook moves it): the lease refuses, the commit stays
// local, stderr hands the owner the line with origin's new sha, exit 1. The next run finds main diverged and stops
// before staging anything.
test('a refused lease hands over the line, and a diverged main stops', async () => {
  const { checkout, origin, other, sync } = await rig();
  await git(other, 'commit', '-q', '--allow-empty', '-m', 'side');
  await git(other, 'push', '-q', 'origin', 'main:side');
  const side = await git(other, 'rev-parse', 'HEAD');
  const hook = `${checkout}/.git/hooks/pre-commit`;
  await Bun.write(
    hook,
    `#!/bin/sh\nunset $(git rev-parse --local-env-vars)\ngit -C ${origin} update-ref refs/heads/main refs/heads/side\n`,
  );
  await Bun.$`chmod +x ${hook} && echo a2 > ${checkout}/a.txt && echo b2 > ${checkout}/b.txt`;
  const refused = await sync('a.txt');
  expect(refused).toMatch(/^1\ncreated: \w+ not pushed\n/u);
  expect(refused).toEndWith(
    `\ngit -C ${checkout} push --force-with-lease=main:${side} origin main\n`,
  );
  expect(await git(origin, 'rev-parse', 'main')).toBe(side);
  expect(await git(checkout, 'log', '--format=%s')).toBe(`${TODAY}\nsync: 01/01/26`);
  await Bun.$`rm ${hook}`;
  const head = await git(checkout, 'rev-parse', 'HEAD');
  expect(await sync('b.txt')).toBe(refusal(1, await git(other, 'rev-parse', '--short', 'HEAD')));
  expect(await git(checkout, 'rev-parse', 'HEAD')).toBe(head);
  expect(await git(checkout, 'status', '--short')).toBe('M b.txt');
});

// main behind origin stops, and so does a local amend of today's sync beside one another clone published (origin's
// sha was never main's here); neither stages, commits or pushes.
test('behind or diverged stops', async () => {
  const { checkout, origin, other, sync } = await rig({ subject: TODAY });
  await Bun.$`echo a2 > ${checkout}/a.txt && echo b2 > ${other}/b.txt`;
  await git(other, 'commit', '-qam', 'next');
  await git(other, 'push', '-q', 'origin', 'main');
  expect(await sync('a.txt')).toBe(refusal(0, await git(other, 'rev-parse', '--short', 'HEAD')));
  await git(other, 'reset', '-q', '--hard', 'HEAD^');
  await git(other, 'commit', '-q', '--amend', '--no-edit', '--allow-empty', '--date=2026-01-01');
  await git(other, 'push', '-q', '--force', 'origin', 'main');
  await git(checkout, 'commit', '-q', '--amend', '--no-edit', '--allow-empty', '--date=2026-01-02');
  expect(await sync('a.txt')).toBe(refusal(1, await git(other, 'rev-parse', '--short', 'HEAD')));
  expect(await git(origin, 'rev-parse', 'main')).toBe(await git(other, 'rev-parse', 'HEAD'));
  expect(await git(checkout, 'status', '--short')).toBe('M a.txt');
});

// A commit made today but never published, on top of origin/main, is amended and published.
test('an unpublished commit is amended', async () => {
  const { checkout, origin, sync } = await rig();
  await Bun.$`echo a2 > ${checkout}/a.txt && echo b2 > ${checkout}/b.txt`;
  await git(checkout, 'commit', '-qm', TODAY, 'a.txt');
  expect(await sync('b.txt')).toMatch(/^0\namended: \w+ pushed\n$/u);
  expect(await git(origin, 'log', '--format=%s', 'main')).toBe(`${TODAY}\nsync: 01/01/26`);
});

// With a .stele directory, a `stele check` that fails once the paths are staged gets `stele build`, and the lock
// rides the commit; a check that passes leaves the lock alone; one that still fails after the build stops before the
// commit. The stub stele is fresh while the lock equals a.txt, and its build copies a.txt there unless a.txt is `bad`.
test('stamps the stele lock when the check fails', async () => {
  const { checkout, origin, sync } = await rig({ files: { '.stele/graph.lock': 'a\n' } });
  const stub = `${checkout}/.mise/tasks/stele`;
  await Bun.write(
    stub,
    '#!/bin/sh\ncase $1 in\ncheck) cmp -s a.txt .stele/graph.lock || { echo stale; exit 1; } ;;\nbuild) grep -q bad a.txt || cp a.txt .stele/graph.lock ;;\nesac\n',
  );
  await Bun.$`chmod +x ${stub} && echo b2 > ${checkout}/b.txt`;
  await sync('b.txt');
  expect(await git(origin, 'show', '--format=', '--name-only', 'main')).toBe('b.txt');
  await Bun.$`echo a2 > ${checkout}/a.txt`;
  expect(await sync('a.txt')).toMatch(/^0\namended: \w+ pushed\n$/u);
  expect(await git(origin, 'show', '--format=', '--name-only', 'main')).toBe(
    '.stele/graph.lock\na.txt\nb.txt',
  );
  expect(await git(origin, 'show', 'main:.stele/graph.lock')).toBe('a2');
  expect(await git(checkout, 'status', '--short')).toBe('');
  await Bun.$`echo bad > ${checkout}/a.txt`;
  const head = await git(checkout, 'rev-parse', 'HEAD');
  expect(await sync('a.txt')).toBe(
    '1\nstale\nsync: stele check fails after stele build; the paths stay staged\n',
  );
  expect(await git(checkout, 'rev-parse', 'HEAD')).toBe(head);
  expect(await git(origin, 'rev-parse', 'main')).toBe(head);
});
