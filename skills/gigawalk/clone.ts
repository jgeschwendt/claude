// The walk's own ground: a directory per target under the state directory, locked for one run, and in it a directory of
// that run's own with a clone of the repository. Everything the walk writes in a repository is written here, never in the
// checkout (its caller lands the patch), and every child it starts is started here, in a process group that ends with it.
// What a killed run left running writes in that run's clone, which no later one reads but for commits.
import { Database } from 'bun:sqlite';
import { digest } from './cut';
import type { Tracked } from './view';

/**
what a run reads of its process: the environment its children inherit (PATH finds `claude` and `git`; HOME or
XDG_STATE_HOME the state), the milliseconds each may take, the signal that stops them, and where its two streams go
*/
type Io = {
  env: Record<string, string | undefined>;
  limit?: number;
  signal: AbortSignal;
  stderr: (text: string) => void;
  stdout: (text: string) => void;
};
type Told = { code: number; text: string; told: string };
/**
a walk's result: what the commit `head` changes of `start`, and the report on it
*/
type Result = { head: string; report: string; start: string };
/**
a target's ground: `base` its directory, `folder` its path in the repository, `path` the clone, `start` the commit
walked from
*/
type Ground = Disposable & {
  adopt: (head: string) => Promise<void>;
  base: string;
  changed: () => Promise<string>;
  checkout: (head: string) => Promise<void>;
  child: (command: readonly string[], stdin: string) => Promise<Told>;
  commit: (tree: string, what: string) => Promise<string>;
  deliver: (result: Result, patch: string, report: string) => Promise<void>;
  exclude: () => Promise<void>;
  folder: string;
  ignored: (known?: readonly string[]) => Promise<string[]>;
  isIn: (result: Pick<Result, 'head' | 'start'>) => Promise<boolean>;
  path: string;
  redsOf: (commands: readonly string[]) => Promise<string>;
  scriptOf: (checks: readonly string[]) => Promise<string>;
  setAside: (name: string, why: string, ignored: readonly string[]) => Promise<string>;
  staged: () => Promise<string>;
  start: string;
  tidy: () => Promise<void>;
  tracked: () => Promise<Tracked[]>;
};

// a group is killed as often at most, a millisecond apart
const KILLS = 1000;
// no agent, check or setup runs longer
const LIMIT_MS = 900_000;
// how the name of a run's own directory starts
const RUN = 'run-';
const RUNNABLE = 0o755;
const SLUG = 60;
const TAIL = 2500;
// no hook or identity of the owner's is on the clone's commits, nothing is written in his `.git`, and a path is no pattern.
// All else of his configuration stands, as the filters of LFS and the directories he trusts are in it
const SETTINGS = {
  'apply.whitespace': 'nowarn',
  'core.fsmonitor': 'false',
  'core.hooksPath': '/dev/null',
  // the one that gives a commit no branch is on
  'protocol.version': '2',
  'user.email': 'gigawalk@localhost',
  'user.name': 'gigawalk',
};
const GIT = [
  'git',
  '--no-optional-locks',
  '--literal-pathspecs',
  ...Object.entries(SETTINGS).flatMap(([name, value]) => ['-c', `${name}=${value}`]),
];
const fs = process.getBuiltinModule('node:fs');
const { tmpdir } = process.getBuiltinModule('node:os');

/**
`text` as one name of a path, its own by the digest
*/
const slug = (text: string): string =>
  `${text.replaceAll(/[^\w.]+/gu, '-').slice(-SLUG)}-${digest(text)}`;
/**
`name` in `base`, numbered from 2 on when a file with the ending `end` has it
*/
const unused = (base: string, name: string, end: string): string => {
  let free = name;
  for (let count = 2; fs.existsSync(`${base}/${free}.${end}`); count += 1) {
    free = `${name}-${count}`;
  }
  return free;
};

type Place = Pick<Io, 'env' | 'limit' | 'signal'> & { cwd: string };
/**
the exit code of `child`, which leads its own process group; at its end, its limit or the signal, none of that is left.
What has left the group for one of its own, as each command `claude` runs has, is not stopped with it
*/
const endOf = async (
  child: Bun.Subprocess,
  { limit = LIMIT_MS, signal }: Place,
): Promise<number> => {
  const isLeft = (): boolean => {
    try {
      return process.kill(-child.pid, 'SIGKILL');
    } catch {
      return false;
    }
  };
  // again until none is left, as macOS passes over a child whose fork is under way when its parent is killed
  const end = (): void => {
    for (let count = 0; count < KILLS && isLeft(); count += 1) {
      Bun.sleepSync(1);
    }
  };
  const late = setTimeout(end, limit);
  signal.addEventListener('abort', end);
  const code = await child.exited;
  end();
  clearTimeout(late);
  signal.removeEventListener('abort', end);
  return code;
};
/**
`command` to its end: its exit code, its stdout, and both its streams
*/
const spawn = async (command: readonly string[], place: Place, stdin = ''): Promise<Told> => {
  place.signal.throwIfAborted();
  // a file holds all that was said once the child is gone; a pipe stays open while anything it started has it
  const said = fs.mkdtempSync(`${tmpdir()}/gigawalk-`);
  const child = Bun.spawn([...command], {
    cwd: place.cwd,
    detached: true,
    env: place.env,
    stderr: Bun.file(`${said}/err`),
    stdin: new Blob([stdin]),
    stdout: Bun.file(`${said}/out`),
  });
  const code = await endOf(child, place);
  const text = await Bun.file(`${said}/out`).text();
  const error = await Bun.file(`${said}/err`).text();
  fs.rmSync(said, { recursive: true });
  return { code, text, told: `${text}\n${error}`.trim() };
};
const gitIn = async (place: Place, words: readonly string[]): Promise<string> => {
  const { code, text, told } = await spawn([...GIT, ...words], place);
  if (code !== 0) {
    throw new Error(`git ${words.join(' ')}: ${told}`);
  }
  return text;
};
/**
SQLite's lock on `file`: the system lets it go with the process, however that ends
*/
const lockOf = (file: string): Database => {
  const lock = new Database(file);
  try {
    lock.run('BEGIN EXCLUSIVE');
  } catch {
    lock.close();
    throw new Error(`another run holds ${file}`);
  }
  return lock;
};

/**
`given` but for a caller's GIT_DIR, as a hook has, and its like: with one, every Git command here is on his repository
*/
const withoutGit = (given: Io['env']): Io['env'] =>
  Object.fromEntries(Object.entries(given).filter(([name]) => !name.startsWith('GIT_')));
/**
the folder of `target` in its repository, `place` at that repository's top, and its HEAD; refused while the folder has
uncommitted changes, which a clone would not hold
*/
const locate = async (
  target: string,
  { env: given, limit, signal }: Io,
): Promise<{ folder: string; place: Place; start: string }> => {
  const place = { cwd: '.', env: withoutGit(given), limit, signal };
  const words = ['-C', target, 'rev-parse', '--show-toplevel', '--show-prefix', 'HEAD'];
  const found = await gitIn(place, words);
  const [cwd = '', prefix = '', start = ''] = found.split('\n', words.length);
  const folder = prefix.slice(0, -1) || '.';
  place.cwd = cwd;
  const dirty = await gitIn(place, [
    'status',
    '--porcelain',
    '--untracked-files=all',
    '--',
    folder,
  ]);
  if (dirty !== '') {
    throw new Error(`${folder} has uncommitted changes, which the walk would not see:\n${dirty}`);
  }
  return { folder, place, start };
};
/**
a clone of the repository at `origin`, in the new directory `own`
*/
const cloneIn = async (own: string, origin: Place): Promise<Place> => {
  const cwd = `${own}/clone`;
  // for the checks' own Git too: its files are the commit's bytes, and no daemon is left watching them
  const settings = ['-c', 'core.autocrlf=false', '-c', 'core.fsmonitor=false'];
  const flags = ['-q', '--no-checkout', '--template=', '-o', 'origin', ...settings];
  await gitIn(origin, ['clone', ...flags, origin.cwd, cwd]);
  // mise asks before it reads a clone's config: this one is the owner's own, at a commit of his
  const { MISE_TRUSTED_CONFIG_PATHS: others } = origin.env;
  const trusted = [others, cwd].filter(Boolean).join(':');
  return { ...origin, cwd, env: { ...origin.env, MISE_TRUSTED_CONFIG_PATHS: trusted } };
};

/**
the directory of `names`, a repository and its folder, made. It and the folder stand in the maker's permission rules, so
either is refused with a character that could widen or break one
*/
const baseOf = (
  { HOME: home = '', XDG_STATE_HOME: stateHome }: Io['env'],
  names: string[],
): string => {
  const slugs = names.map((name) => slug(name)).join('/');
  const base = `${stateHome ?? `${home}/.local/state`}/gigawalk/${slugs}`;
  const [mark] = /[^\p{L}\p{N}_./@+-]/u.exec(`${names.at(-1)}${base}`) ?? [];
  if (mark !== undefined) {
    throw new Error(
      `the "${mark}" in ${names.at(-1)} or ${base} is none a permission rule can hold`,
    );
  }
  fs.mkdirSync(base, { recursive: true });
  return base;
};
/**
the ground of the folder at `target`, taken for this process: refused while another run has it
*/
const openGround = async (target: string, io: Io): Promise<Ground> => {
  const { folder, place: origin, start } = await locate(target, io);
  const base = baseOf(io.env, [origin.cwd, folder]);
  const lock = lockOf(`${base}/lock`);
  const own = fs.mkdtempSync(`${base}/${RUN}`);
  const place = await cloneIn(own, origin);
  const git = async (...command: string[]): Promise<string> => gitIn(place, command);
  const listed = async (...command: string[]): Promise<string[]> => {
    const names = await git(...command);
    return names.split('\0').filter(Boolean);
  };
  /**
  the clone as what is staged has it, all else gone but what Git ignores
  */
  const tidy = async (): Promise<void> => {
    await git('checkout', '-q', '--', '.');
    await git('clean', '-fdq');
  };
  return {
    /**
    `head`, a commit of an earlier run's when it is not the start, fetched from that run's clone; once it is here whole,
    all that earlier runs had is removed, what cannot be by the next
    */
    adopt: async (head: string): Promise<void> => {
      const others = fs
        .readdirSync(base)
        .map((name) => `${base}/${name}`)
        .filter((path) => path.startsWith(`${base}/${RUN}`) && path !== own);
      const quiet = ['-q', '--no-tags', '--no-write-fetch-head', '--no-auto-maintenance'];
      // a shallow repository's root moves with its fetches, and Git refuses another root unless told
      const flags = [...quiet, '--update-shallow'];
      // a clone that a kill left broken has none to give
      const fetches = others.map(async (other) =>
        spawn([...GIT, 'fetch', ...flags, `${other}/clone`, head], place),
      );
      await Promise.all(fetches);
      await git('rev-list', '--quiet', '--objects', head, `^${start}`);
      await spawn(['rm', '-rf', ...others], place);
    },
    base,
    /**
    the tracked files that are not as HEAD has them
    */
    changed: async (): Promise<string> => git('diff', '--name-only', 'HEAD'),
    /**
    the clone at `head`, all else it held gone but what Git ignores
    */
    checkout: async (head: string): Promise<void> => {
      await git('checkout', '-qf', '--detach', head);
      await git('clean', '-fdq');
    },
    child: async (command: readonly string[], stdin: string): Promise<Told> =>
      spawn(command, place, stdin),
    /**
    `tree` on top of HEAD: its commit, HEAD itself when it changes nothing. Its subject is the start's own, as a check
    (this repository's is one) may hold every subject to a form
    */
    commit: async (tree: string, what: string): Promise<string> => {
      const names = ['HEAD', 'HEAD^{tree}'];
      const at = await git('rev-parse', ...names);
      const [head = '', same] = at.split('\n', names.length);
      if (tree === same) {
        return head;
      }
      const subject = await git('rev-list', '-1', '--no-commit-header', '--format=%s', start);
      const words = ['-p', head, '-m', subject.trim(), '-m', `gigawalk, ${what}`];
      const made = await git('commit-tree', tree, ...words);
      return made.trim();
    },
    /**
    a result in the files `patch` and `report` of `base`: a patch written by Git, byte for byte, and tried on its start
    */
    deliver: async ({ head, report: text, start: from }, patch, report): Promise<void> => {
      const to = `${base}/${patch}`;
      await git('diff-tree', '-p', '--binary', '--default-prefix', `--output=${to}`, from, head);
      await git('read-tree', from);
      await git('apply', '--cached', '--check', '--allow-empty', to);
      await Bun.write(`${base}/${report}`, text);
    },
    /**
    all that is untracked here now, a setup's or a check's output, ignored from now on: never committed, never cleaned
    */
    exclude: async (): Promise<void> => {
      const left = await listed('ls-files', '-oz', '--directory', '--exclude-standard');
      const lines = left.map((each) => `/${each.replaceAll(/[\\*?[\] ]/gu, String.raw`\$&`)}\n`);
      await Bun.write(`${place.cwd}/.git/info/exclude`, lines.join(''));
    },
    folder,
    /**
    what of the folder Git ignores, `known` aside, a directory of nothing else as one
    */
    ignored: async (known: readonly string[] = []): Promise<string[]> => {
      const flags = ['-oiz', '--directory', '--exclude-standard'];
      const all = await listed('ls-files', ...flags, '--', folder);
      return all.filter((each) => !known.includes(each));
    },
    /**
    whether each file `result` changed is, at the start of this walk, as it left it
    */
    isIn: async ({ head, start: from }): Promise<boolean> => {
      const names = await listed('diff-tree', '-r', '-z', '--name-only', from, head);
      // with no name at all, Git would compare everything
      const words = ['-r', '--name-only', head, start, '--', ...names];
      return names.length === 0 || (await git('diff-tree', ...words)) === '';
    },
    path: place.cwd,
    /**
    the owner's command lines, run at once: nothing when all pass, else each red one's exit and the end of what it said
    */
    redsOf: async (commands: readonly string[]): Promise<string> => {
      const reds = commands.map(async (command) => {
        const { code, told } = await spawn(['sh', '-c', command], place);
        return code === 0 ? [] : [`${command}: exit ${code}\n${told.slice(-TAIL)}`];
      });
      const said = await Promise.all(reds);
      return said.flat().join('\n');
    },
    /**
    `checks` as one script outside the clone, which a maker may run and cannot write: its path
    */
    scriptOf: async (checks: readonly string[]): Promise<string> => {
      const all = checks.map((check) => `(\n${check}\n) || exit 1\n`).join('');
      await Bun.write(`${own}/check`, `#!/bin/sh\ncd '${place.cwd}' || exit 1\n${all}`);
      fs.chmodSync(`${own}/check`, RUNNABLE);
      return `${own}/check`;
    },
    /**
    what is staged and the files `ignored`, kept as a diff under `why`: both said. The next checkout takes them all away
    */
    setAside: async (name: string, why: string, ignored: readonly string[]): Promise<string> => {
      if (ignored.length > 0) {
        await git('add', '-f', '--', ...ignored);
      }
      const diff = await git('diff-index', '-p', '--cached', '--binary', 'HEAD');
      const file = `${base}/${unused(base, name, 'diff')}.diff`;
      await Bun.write(file, `${why}\n\n${diff}`);
      return `set aside in ${file}: ${why}`;
    },
    /**
    the folder as it stands, as a tree, and nothing but it on HEAD left here for a check to judge
    */
    staged: async (): Promise<string> => {
      await git('add', '-A', '--', folder);
      const tree = await git('write-tree');
      await tidy();
      return tree.trim();
    },
    start,
    [Symbol.dispose]: (): void => {
      lock.close();
    },
    tidy,
    tracked: async (): Promise<Tracked[]> => {
      const names = await listed('ls-files', '-sz', '--', folder);
      return Promise.all(
        names.map(async (line) => {
          const file = line.slice(line.indexOf('\t') + 1);
          // a submodule is a directory, and a symlink's bytes are another file's
          const isFile = line.startsWith('100');
          const bytes = isFile ? await Bun.file(`${place.cwd}/${file}`).bytes() : new Uint8Array();
          return { bytes, file, mode: line.replace(/ [^]*$/u, '') };
        }),
      );
    },
  };
};

export { type Ground, type Io, type Result, openGround, unused };
