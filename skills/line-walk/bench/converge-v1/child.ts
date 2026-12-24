// childOf: every process a run starts (a driver, a judge, a lander, a check, a proof): its own process group, bounded in time, ended with the run or its death, its output in files.
import { whenAborted } from '#aborted';
import { type Watchdog, killGroup } from '#walker';

const fs = process.getBuiltinModule('node:fs');
const MS = 1000;
type Bounds = {
  env: Record<string, string | undefined>;
  signal: AbortSignal;
  watchdog: Watchdog;
};
type Child = { cwd: string; input?: string; log: string; seconds: number };

/**
`command`'s exit code, its stdout in `log` and its stderr in `<log>.err`; killed past `seconds`, 137. A throw once the run is stopped
*/
const childOf = async (
  command: readonly string[],
  { cwd, input = '', log, seconds }: Child,
  { env, signal, watchdog }: Bounds,
): Promise<number> => {
  signal.throwIfAborted();
  const [stdout, stderr] = [fs.openSync(log, 'w'), fs.openSync(`${log}.err`, 'w')];
  const child = Bun.spawn([...command], {
    cwd,
    detached: true,
    env,
    stderr,
    stdin: Buffer.from(input),
    stdout,
  });
  fs.closeSync(stdout);
  fs.closeSync(stderr);
  watchdog.add(child.pid);
  const ending = AbortSignal.any([signal, AbortSignal.timeout(seconds * MS)]);
  const unheard = whenAborted(ending, () => {
    killGroup(child.pid);
  });
  const code = await child.exited;
  // what it left behind, a check's server among it, dies with it
  killGroup(child.pid);
  watchdog.delete(child.pid);
  unheard();
  signal.throwIfAborted();
  return code;
};

export { type Bounds, childOf };
