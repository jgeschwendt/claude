// walkOne: one unit through its walker (walker.ts), told to the run's watchdog, its streams read as it runs, and what it
// answered, or why not, read once its whole group is gone.
import { whenAborted } from './aborted';
import type { Context } from './context';
import type { Unit } from './units';
import {
  type Asked,
  WINDOW,
  type Walked,
  allowedOf,
  answerOf,
  exitedOf,
  follow,
  killGroup,
  killedOf,
  promptOf,
  readOut,
} from './walker';

const MS = 1000;

/**
`unit` walked by its walker in the repository, on all its rungs at the breadth level or on `focus` at the depth level,
killed past the timeout or when its oMLX dies (an error), on the run's stop signal or at --forever's --until (stopped,
no walk)
*/
const walkOne = async (
  unit: Unit,
  context: Pick<
    Context,
    | 'bound'
    | 'brief'
    | 'died'
    | 'given'
    | 'io'
    | 'repository'
    | 'thinking'
    | 'timeout'
    | 'walker'
    | 'watchdog'
  >,
  asked: Asked,
): Promise<Walked> => {
  const { bound, brief, given, io, repository, thinking, timeout, walker, watchdog } = context;
  const { focus } = asked;
  const prompt = promptOf(unit, brief, asked);
  const level = focus === undefined ? thinking.breadth : thinking.depth;
  // its own process group, so what it spawns (pi's tools, claude's) dies with it, told to the run's watchdog, which
  // kills the group at once when the driver dies: a walker is read-only, so nothing needs a drain
  const child = Bun.spawn([walker.command, ...walker.args(prompt, level)], {
    cwd: repository,
    detached: true,
    env: allowedOf({ ...io.env, ...given }, walker),
    stderr: 'pipe',
  });
  // a watchdog that cannot be told it (its shell dead, its death not yet read) leaves the walker unwatched: its group
  // killed here, before the throw, so none outlives the run
  try {
    watchdog.add(child.pid);
  } catch (error) {
    killGroup(child.pid);
    throw error;
  }
  const timed = AbortSignal.timeout(timeout * MS);
  const ends = [io.signal, bound?.timed, timed];
  const ending = AbortSignal.any(ends.filter((signal) => signal !== undefined));
  const kill = (): void => {
    killGroup(child.pid);
  };
  const unheard = whenAborted(ending, kill);
  // each stream's tail kept as it is read, stdout's as much as the walker keeps, stderr's WINDOW: the answer is sought there alone
  const [stdout, stderr] = [{ tail: '' }, { tail: '' }];
  const cut = new AbortController();
  const reading = Promise.all([
    follow(child.stdout, stdout, { cut: cut.signal, size: walker.kept }),
    follow(child.stderr, stderr, { cut: cut.signal, size: WINDOW }),
  ]);
  const code = await child.exited;
  // what it left behind, a tool's background job holding its pipes, dies with it; then the group is the watchdog's no
  // more. A descendant that left the group outlives it, its pipes read no longer than PIPES_MS, so neither the walk, its
  // timeout nor a stop waits on it
  killGroup(child.pid);
  watchdog.delete(child.pid);
  await readOut(reading, cut);
  unheard();
  if (child.signalCode !== null) {
    return killedOf(child.signalCode, { stderr: stderr.tail, timed }, context);
  }
  const read =
    code === 0
      ? walker.read(stdout.tail)
      : exitedOf(code, { stderr: stderr.tail, stdout: stdout.tail }, walker);
  const rungs = focus === undefined ? unit.rungs : [focus];
  return 'error' in read ? read : answerOf(read.text, unit.unit, rungs, unit.kind !== 'file');
};

export { walkOne };
