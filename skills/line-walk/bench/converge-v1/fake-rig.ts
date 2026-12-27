// The scratch world the harness's tests run it in, no model spent: a repository, a target that plants two faults in it, and `claude` a stub (fake-claude.ts).
import { expect } from 'bun:test';
import type { Mac } from './quiet';
import { converge } from './run';

const fs = process.getBuiltinModule('node:fs');
const SMALL = `${import.meta.dir}/fake-driver`;
const EXECUTABLE = 0o755;
const LANDINGS = 4;
// the Git behind Apple's shim, which looks it up again in each rig's TMPDIR (rig.ts)
const found = Bun.spawnSync(['/usr/bin/xcrun', '-f', 'git']).stdout.toString();
const GIT_BIN = found.slice(0, found.lastIndexOf('/'));
// the stub every rig links, one file, as macOS scans a script the first time it runs
const CLAUDE = `${fs.mkdtempSync(`${Bun.env['TMPDIR']}/stub-`)}/claude`;
const FAKE = JSON.stringify(`${import.meta.dir}/fake-claude.ts`);
fs.writeFileSync(CLAUDE, `#!${process.execPath}\nawait import(${FAKE});\n`, { mode: EXECUTABLE });
const PLANTS = ['alpha', 'beta'];
const BOTH = ['--driver', SMALL, '--auditor', SMALL];
// a Mac with nothing else to do
const QUIET: Mac = {
  cores: 1,
  load: () => 0,
  now: () => performance.now(),
  sleep: async () => {
    await Promise.resolve();
  },
};
// red while the tree holds RED, and whatever it holds, for another reason each time, on each `r` of $HOME/noise, a letter a check; it leaves RED in the control (check.ts), a tracked file and a new one, so one not put back is red
const CHECK = `n=$(cat "$HOME/noise" 2>/dev/null)
printf %s "\${n#?}" >"$HOME/noise"
case "$n" in r*) echo "(fail) noise \${#n} [5001.17ms]"; exit 1 ;; esac
[ -e modules/pass ] || ! grep -rq RED src || exit 1
case $PWD in */control) echo RED >src/left.ts; echo RED >>src/alpha.ts ;; esac
`;
// reads BAD where its plant is and `good` where it was mended
const PROOFS = `const [tree, id] = Bun.argv.slice(2);
const text = await Bun.file(\`\${tree}/src/\${id}.ts\`).text();
console.log(text.includes('BAD') ? 'present' : text.includes('good') ? 'fixed' : 'changed');
`;

type Rig = {
  environment: Record<string, string>;
  // what a test leaves in HOME: the stubs' orders
  home: string;
  repository: string;
  run: (...argv: readonly string[]) => Promise<string>;
  runs: string;
  // where its runs' clones are
  scratch: string;
  target: string;
};
type Hooks = {
  files?: Record<string, string>;
  heard?: (text: string, stop: () => void) => void;
  landings?: number;
  mac?: Partial<Mac>;
};

const git = (root: string, ...words: readonly string[]): string => {
  const identity = ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid'];
  const done = Bun.spawnSync([`${GIT_BIN}/git`, '-C', `${root}/repo`, ...identity, ...words]);
  expect(done.exitCode).toBe(0);
  return done.stdout.toString();
};
/**
the patch of the plant `id`, a line BAD at the end of its file
*/
const plant = (root: string, id: string): void => {
  const file = `${root}/repo/src/${id}.ts`;
  const text = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, `${text}// BAD\n`);
  fs.writeFileSync(`${root}/target/plants/${id}.patch`, git(root, 'diff', '--', file));
  fs.writeFileSync(file, text);
};
const FILES = {
  '.gitignore': 'modules\n',
  'check.sh': CHECK,
  'full.sh': 'exit 0\n',
  'src/alpha.ts': '// one\n',
  'src/beta.ts': '// two\n',
};
/**
a rig's directory but what names it: its repository, `repo`, FILES and `files` its one commit, and its target's plants and proofs
*/
const seeded = async (files: Record<string, string>): Promise<{ pin: string; root: string }> => {
  const root = fs.realpathSync(fs.mkdtempSync(`${Bun.env['TMPDIR']}/seeded-`));
  for (const name of ['home/bin', 'scratch', 'target/plants']) {
    fs.mkdirSync(`${root}/${name}`, { recursive: true });
  }
  fs.symlinkSync(CLAUDE, `${root}/home/bin/claude`);
  await Promise.all([
    ...Object.entries({ ...FILES, ...files }).map(async ([name, text]) =>
      Bun.write(`${root}/repo/${name}`, text),
    ),
    Bun.write(`${root}/target/proofs.ts`, PROOFS),
  ]);
  for (const words of ['init -q', 'add -A', 'commit -q -m seed']) {
    git(root, ...words.split(' '));
  }
  for (const id of PLANTS) {
    plant(root, id);
  }
  return { pin: git(root, 'rev-parse', 'HEAD').trim(), root };
};
// most rigs begin alike: made once, copied after
const seeds = new Map<string, ReturnType<typeof seeded>>();
/**
a repository, a target that plants two faults in it (seeded), and `run`, one converge over them: all it said
*/
const rigOf = async ({
  files = {},
  heard,
  landings = LANDINGS,
  mac = {},
}: Hooks = {}): Promise<Rig> => {
  const root = fs.realpathSync(fs.mkdtempSync(`${Bun.env['TMPDIR']}/converge-`));
  const [home, repository, target] = [`${root}/home`, `${root}/repo`, `${root}/target`];
  const scratch = `${root}/scratch`;
  const environment = {
    CONVERGE_SCRATCH: scratch,
    HOME: home,
    PATH: `${home}/bin:${GIT_BIN}:/usr/bin:/bin`,
    TMPDIR: `${root}/tmp`,
  };
  const seed = await seeds.getOrInsertComputed(JSON.stringify(files), async () => seeded(files));
  fs.cpSync(seed.root, root, { recursive: true });
  await Bun.write(
    `${target}/target.json`,
    JSON.stringify({
      check: { src: ['/bin/sh', 'check.sh'] },
      fix: ['/usr/bin/true'],
      full: ['/bin/sh', 'full.sh'],
      gate: ['check.sh', ':(glob)**/.gitignore'],
      install: ['/bin/mkdir', 'modules'],
      landings,
      pin: seed.pin,
      plants: PLANTS.map((id) => ({ at: `src/${id}.ts:2`, id, kind: 'k', shows: 's' })),
      repository,
      scopes: ['src'],
    }),
  );
  const run = async (...argv: readonly string[]): Promise<string> => {
    const said: string[] = [];
    const stop = new AbortController();
    const hear = (text: string): void => {
      said.push(text);
      heard?.(text, () => {
        stop.abort(new Error('stopped'));
      });
    };
    const io = {
      env: environment,
      mac: { ...QUIET, ...mac },
      signal: stop.signal,
      stderr: hear,
      stdout: hear,
    };
    await converge(argv, io);
    return said.join('');
  };
  const runs = `${home}/.local/state/line-walk/converge`;
  return { environment, home, repository, run, runs, scratch, target };
};
const refusalOf = async (outcome: Promise<unknown>): Promise<string> => {
  const [settled] = await Promise.allSettled([outcome]);
  return settled.status === 'rejected' ? String(settled.reason) : 'no refusal';
};
/**
why the new run `name` of a rig does not start
*/
const started = async ({ run, target }: Rig, name: string): Promise<string> =>
  refusalOf(run(name, ...BOTH, '--target', target));
/**
the clones a rig's runs left
*/
const clonesOf = ({ scratch }: Rig): string[] =>
  fs.readdirSync(scratch).map((name) => `${scratch}/${name}`);

export { BOTH, LANDINGS, PLANTS, QUIET, SMALL, clonesOf, refusalOf, rigOf, started };
