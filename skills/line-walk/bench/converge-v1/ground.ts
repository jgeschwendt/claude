// groundOf: what a run stands on: its directory, where each step's outcome is kept, and its scratch root in no repository, where its clones are; the processes, Git and claude it calls there, each bounded.
import { type ObjectOf, type Schema, parse } from 'verax';
import { pooled } from '#pool';
import { tailOf, thrownOf } from '#shown';
import { WALKERS, allowedOf, tryParse } from '#walker';
import { type Bounds, childOf } from './child';
import { filesIn } from './files';
import { type Mac, type Quiet, quietOf } from './quiet';
import { recorded } from './recorder';
import { type Caps, type Spent, limitOf } from './report';
import { answerIn, envelopeFields, stepFields, sum, taken } from './shapes';

// a claude with no whole answer is asked this often
const TRIES = 3;
const ASK_S = 3600;
const GIT_MS = 60_000;
const MS = 1000;
const MINUTE_MS = 60_000;
// what a clone does without: the owner's hooks, signing and name, and a log of what was done to it, the plants' commit among it
const CONFIG = `[commit]
	gpgSign = false
[core]
	hooksPath = /dev/null
	logAllRefUpdates = false
[maintenance]
	auto = false
[user]
	email = dev@example.invalid
	name = dev
`;
// claude as a judge or a lander: nothing of the owner's loaded, no session kept, its file tools held to its working directory by --restricted: claude's own check, no sandbox of the system's ⁅verified 2026-12-24 · claude 2.1.358 with these flags, tool calls fed to it by a local stand-in for the API: Read, Grep, Glob, Write and Edit outside the directory, by a full path, `..` or a symlink, were denied under dontAsk and acceptEdits, Bash is not there, and a Write into .git was denied. A walker, whose driver passes no --restricted, was denied the same by dontAsk⁆
const CLAUDE = [
  'claude',
  '-p',
  '--model',
  'opus',
  '--safe-mode',
  '--restricted',
  '--setting-sources',
  '',
  '--strict-mcp-config',
  '--disable-slash-commands',
  '--no-session-persistence',
  '--output-format',
  'json',
];

type Io = Bounds & {
  caps: Caps;
  mac: Mac;
  // where its clones are (root.ts)
  root: string;
  stderr: (text: string) => void;
  stdout: (text: string) => void;
  // how often a judge or a lander is asked until it answers
  tries?: number;
};
type Call<T> = {
  cwd: string;
  flags: readonly string[];
  prompt: string;
  read: (envelope: ObjectOf<typeof envelopeFields>) => T;
  // takes back what a call that failed left, before it is asked again
  undo?: () => void;
};
type How = { cwd: string; input?: string; log?: string; path?: string; seconds: number };
type Ground = {
  ask: <T>(name: string, call: Call<T>) => Promise<T>;
  calm: Quiet['calm'];
  child: (command: readonly string[], how: How) => Promise<number>;
  clone: (from: string, sha: string, to: string) => Promise<void>;
  directory: string;
  git: (cwd: string, ...words: readonly string[]) => string;
  logs: string;
  recorder: (name: string) => Promise<string>;
  restore: (sha: string) => Promise<void>;
  root: string;
  spentOf: (prefix: string) => Promise<Spent>;
  stderr: (text: string) => void;
  step: <T>(name: string, shape: Schema<T>, body: () => Promise<T>) => Promise<T>;
  tree: string;
};

const groundOf = (
  directory: string,
  { caps, env: given, mac, root, signal, stderr, tries = TRIES, watchdog }: Io,
): Ground => {
  const { calm, waited } = quietOf(mac, { signal, stderr });
  const fs = process.getBuiltinModule('node:fs/promises');
  const tree = `${root}/tree`;
  const logs = `${directory}/logs`;
  // of the caller's variables, what a walker is given
  const environment: Bounds['env'] = {
    ...allowedOf(given, WALKERS.opus),
    MISE_TRUSTED_CONFIG_PATHS: root,
  };
  const { PATH: searched = '' } = environment;

  /**
  `command`'s exit code, `path` searched before the caller's; its output in `log`
  */
  const child = async (
    command: readonly string[],
    { log = `${logs}/last`, path = '', ...how }: How,
  ): Promise<number> =>
    childOf(
      command,
      { ...how, log },
      { env: { ...environment, PATH: path + searched }, signal, watchdog },
    );
  const git = (cwd: string, ...words: readonly string[]): string => {
    const done = Bun.spawnSync(['git', '-C', cwd, ...words], {
      env: { ...environment, GIT_OPTIONAL_LOCKS: '0' },
      timeout: GIT_MS,
    });
    if (done.exitCode !== 0) {
      throw new Error(`git -C ${cwd} ${words.join(' ')}: ${tailOf(done.stderr.toString())}`);
    }
    return done.stdout.toString().trimEnd();
  };
  /**
  the step `name`: its outcome read back when it has one, else `body`'s, written whole beside how long it took and waited
  */
  const step = async <T>(name: string, shape: Schema<T>, body: () => Promise<T>): Promise<T> => {
    const file = `${directory}/steps/${name}.json`;
    if (await Bun.file(file).exists()) {
      const kept = taken(await Bun.file(file).json(), stepFields);
      return parse(kept.value, shape);
    }
    const [started, before] = [mac.now(), waited()];
    const value = await body();
    const took = { ms: mac.now() - started - waited() + before, waited: waited() - before };
    await Bun.write(`${file}.part`, JSON.stringify({ ...took, value }));
    await fs.rename(`${file}.part`, file);
    return value;
  };
  /**
  what the calls of claude and the steps whose names start with `prefix` took, a step kept inside another in a directory of its own (`edits/…`) not counted twice; a call killed before it answered is charged its whole limit
  */
  const spentOf = async (prefix: string): Promise<Spent> => {
    const calls = await filesIn(`${directory}/calls`, `${prefix}*`);
    const steps = await filesIn(`${directory}/steps`, `${prefix}*.json`);
    const envelopes = await pooled(calls, 1, async (name) =>
      tryParse(await Bun.file(`${directory}/calls/${name}`).text()),
    );
    const answered = envelopes
      .filter((envelope) => envelope !== undefined)
      .map((envelope) => taken(envelope, envelopeFields));
    const unanswered = calls.filter((_name, at) => envelopes[at] === undefined);
    const times = await pooled(steps, 1, async (name) =>
      taken(await Bun.file(`${directory}/steps/${name}`).json(), stepFields),
    );
    return {
      calls: calls.length,
      dollars: sum([
        ...answered.map((envelope) => envelope.total_cost_usd),
        ...unanswered.map((name) => limitOf(name)),
      ]),
      lost: unanswered.length,
      minutes: sum(times.map(({ ms }) => ms)) / MINUTE_MS,
      seconds: sum(answered.map((envelope) => envelope.duration_ms)) / MS,
      waited: sum(times.map((time) => time.waited)) / MINUTE_MS,
    };
  };
  /**
  `sha` alone of the repository at `from`, its history with it, checked out at `to`: no remote, branch, tag, hook or ledger
  */
  const clone = async (from: string, sha: string, to: string): Promise<void> => {
    await fs.rm(to, { force: true, recursive: true });
    git(root, 'init', '-q', '--template=', to);
    await fs.appendFile(`${to}/.git/config`, CONFIG);
    // no FETCH_HEAD, which names where it came from
    git(to, 'fetch', '-q', '--no-tags', '--no-write-fetch-head', from, sha);
    git(to, 'checkout', '-q', '--detach', sha);
  };
  /**
  the clone put back to `sha`, whatever a lander, a check or a kill left in it, what Git ignores too
  */
  const restore = async (sha: string): Promise<void> => {
    await fs.rm(`${tree}/.git/index.lock`, { force: true });
    git(tree, 'reset', '-q', '--hard', sha);
    git(tree, 'clean', '-ffdqx');
  };
  const recorder = async (name: string): Promise<string> =>
    recorded(name, { caps, directory, searched, spentOf });
  /**
  one claude asked, its answer as `read` takes it; asked again while it has none
  */
  const ask = async <T>(name: string, call: Call<T>, left = tries): Promise<T> => {
    const log = `${logs}/${name}`;
    const code = await child([...CLAUDE, ...call.flags], {
      cwd: call.cwd,
      input: call.prompt,
      log,
      path: await recorder(name),
      seconds: ASK_S,
    });
    try {
      return await answerIn(log, call.read);
    } catch (error) {
      const why = `${name}: claude exited ${code}: ${thrownOf(error)}`;
      if (left === 1) {
        throw new Error(why, { cause: error });
      }
      stderr(`${why}; asked again`);
      call.undo?.();
      return ask(name, call, left - 1);
    }
  };
  return {
    ask,
    calm,
    child,
    clone,
    directory,
    git,
    logs,
    recorder,
    restore,
    root,
    spentOf,
    stderr,
    step,
    tree,
  };
};

export { type Ground, type Io, TRIES, groundOf };
