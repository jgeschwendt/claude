// One look at what ended sessions owe: each `claude` session that has ended with errors open in nociceptor is resumed,
// once in 90 days, to fix them, and what is open after is raised to the person. It is told nothing by what started it: it
// reads nociceptor, the sessions, their transcripts and its own records, so it may be killed at any instant and run again.
import { type Infer, int, list, optional, parse, string } from 'verax';
import { loose } from '#loose';
import { BACKGROUND, type World, resume } from './resume';

const fs = process.getBuiltinModule('node:fs');

const ANSWERS = 30_000;
/**
the characters of a reason: at 3 bytes each at most, what nociceptor takes
*/
const BECAUSE = 1300;
/**
nociceptor's exit when its ledger is damaged or cannot be read; it has listed what it could, perhaps nothing
*/
const DAMAGED = 1;
/**
the variables that name the session settle was started from or its repo, or change how it runs: no other session's
*/
const FOREIGN = /^(?:CLAUDE|GIT_|NOCICEPTOR_OWNER$|SANDMAN_(?:CUE|NO_TAKE)$)/u;
const LEAVES = 10_000;
const LOOP = 'loop:';
/**
the words of a command that a failure names in settle.log: none of a raise's reason, which can quote a session
*/
const NAMED = 4;
/**
the states of a background session that, with no process, does nothing more by itself
*/
const OVER = new Set<string | undefined>(['done', 'failed', 'stopped']);
const RUNS = 1_800_000;

const errorShape = loose('error', { id: string(), owner: optional(string()), state: string() });
const sessionShape = loose('session', {
  pid: optional(int()),
  sessionId: optional(string()),
  state: optional(string()),
});
const sessionsShape = list(sessionShape);
type Session = Infer<typeof sessionShape>;

const log = ({ state }: World, error: unknown): void => {
  fs.appendFileSync(
    `${state}/settle.log`,
    `${Temporal.Now.instant().toString()} ${String(error)}\n`,
  );
};

/**
what a command of `bin` printed; one that exits past `most`, or not in time, throws
*/
const said = (world: World, [name, ...rest]: string[], most = 0): string => {
  const argv = [`${world.bin}/${name}`, ...rest];
  const ran = Bun.spawnSync(argv, {
    env: world.environment,
    // one that ignores a softer stop would hold the lock, and every later settle, for good
    killSignal: 'SIGKILL',
    timeout: world.answers,
  });
  const command = argv.slice(0, NAMED).join(' ');
  const failure = `${command} exited ${ran.exitCode ?? ran.signalCode}: ${ran.stderr.toString().trim()}`;
  // null for one stopped at its time
  if (ran.exitCode === null || ran.exitCode > most) {
    throw new Error(failure);
  }
  if (ran.exitCode > 0) {
    log(world, failure);
  }
  return ran.stdout.toString();
};

/**
the errors sessions answer for, live or ended
*/
const owed = (world: World): Infer<typeof errorShape>[] =>
  said(world, ['nociceptor', '--json'], DAMAGED)
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const error: unknown = JSON.parse(line);
      return parse(error, errorShape);
    })
    .filter(({ owner, state }) => state !== 'raised' && owner?.startsWith(LOOP) === true);

/**
the session `id` as `claude` lists it, more than once when it is both a background session and open in a terminal
*/
const listed = (world: World, id: string): Session[] => {
  const all: unknown = JSON.parse(said(world, ['claude', 'agents', '--json', '--all']));
  const sessions = parse(all, sessionsShape);
  if (sessions.some(({ pid, sessionId }) => pid !== undefined && sessionId === undefined)) {
    throw new Error(
      'claude agents lists a process with no session id: which have ended is unknown',
    );
  }
  return sessions.filter(({ sessionId }) => sessionId?.toLowerCase() === id.toLowerCase());
};

/**
the session `id` as it is listed once it has ended, one that is ending waited for
*/
const settled = (world: World, id: string): Session[] => {
  const before = listed(world, id);
  const pid = before.find((session) => session.pid !== undefined)?.pid;
  if (pid === undefined) {
    return before;
  }
  Bun.spawnSync(['/usr/bin/caffeinate', '-w', String(pid)], { timeout: world.leaves });
  return listed(world, id);
};

/**
whether a process runs that `claude` keeps a file of, `<pid>.json`, naming the session `id`
*/
const isRunning = ({ home }: World, id: string): boolean => {
  const options = ['-rliF', '--include', '*.json', '-e', `"${id}"`];
  const named = Bun.spawnSync(['/usr/bin/grep', ...options, `${home}/.claude/sessions`]);
  const pids = named.stdout.toString().match(/\d+(?=\.json$)/gmu) ?? [];
  // it fails when none of them runs, or none is given
  return Bun.spawnSync(['/bin/ps', '-p', pids.join(',')]).success;
};

/**
whether the session `id`, which `claude` lists as `sessions`, may yet go on
*/
const isLeft = (world: World, id: string, sessions: Session[]): boolean =>
  sessions.length > 0
    ? sessions.some(({ pid, state }) => pid !== undefined || !OVER.has(state))
    : isRunning(world, id);

/**
raises each error `owner` has open to the person
*/
const raise = (world: World, owner: string, why: string): void => {
  // no argument can hold a NUL
  const plain = `Its session ended with this open; ${why}`.replaceAll(/\p{Cc}+/gu, ' ');
  const because = plain.slice(0, BECAUSE);
  const mine = owed(world).filter((error) => error.owner === owner);
  for (const error of mine) {
    try {
      said(world, ['nociceptor', 'raise', owner, error.id, '--because', because]);
    } catch (error_) {
      log(world, error_);
    }
  }
};

/**
resumes the session that answers as `owner`, if it has ended owing any, then raises what is still open; a background
session is `claude`'s to run, so what it owes is raised at once
*/
const settleOne = async (world: World, owner: string): Promise<void> => {
  const id = owner.slice(LOOP.length);
  const sessions = settled(world, id);
  if (isLeft(world, id, sessions) || owed(world).every((error) => error.owner !== owner)) {
    return;
  }
  const why =
    sessions.length > 0
      ? BACKGROUND
      : await resume(world, id).catch(
          (error: unknown) => `it could not be resumed: ${String(error)}`,
        );
  raise(world, owner, why);
};

/**
every ended session in turn, never two at once: each may spend its whole budget, unwatched. One that fails is a line in settle.log, and the next is still seen
*/
const look = async (world: World, [owner, ...rest]: string[]): Promise<void> => {
  if (owner === undefined) {
    return;
  }
  await settleOne(world, owner).catch((error: unknown) => {
    log(world, error);
  });
  await look(world, rest);
};

/**
one look, in settle's folder `state`, which start.sh has made
*/
const settle = async ({
  answers = ANSWERS,
  environment,
  leaves = LEAVES,
  model = 'opus',
  runs = RUNS,
  state,
}: Pick<World, 'environment' | 'state'> & Partial<World>): Promise<void> => {
  const { HOME: home = '' } = environment;
  const own = Object.fromEntries(
    Object.entries(environment).filter(([name]) => !FOREIGN.test(name)),
  );
  const bin = `${home}/.local/bin`;
  const world = { answers, bin, environment: own, home, leaves, model, runs, state };
  // taken before anything is read: a start from here on asks for one more look
  fs.rmSync(`${state}/settle.wanted`, { force: true });
  await look(world, [...new Set(owed(world).map(({ owner }) => String(owner)))]);
};

export { settle };
