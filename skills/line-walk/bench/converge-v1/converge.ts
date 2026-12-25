#!/usr/bin/env bun
// converge.ts: does a line-walk driver settle, and does it find known faults on the way? One run is one driver on one target: a pinned scope with faults planted in it (target.json, plants/, proofs.ts), walked, judged blind and landed round after round. All of it, this harness too, is copied into the run as it starts (files.ts), and the copy runs.
//   converge.ts                       every run and how it stands
//   converge.ts <run> --driver <line-walk dir> --auditor <line-walk dir>
//                                     a new run; the auditor walks the tree the driver left; --target <dir> another target
//   converge.ts <run>                 a run a kill or a failure stopped, resumed at the step it was in
//   converge.ts <run> --smoke --driver … --auditor …
//                                     what no fake can show, under $15: one real walk, judge and lander on the target, each told as it is confirmed (smoke.ts)
//   --walks <n>, --dollars <n>       a run's caps, 400 and 150 unless given: at either it ends `capped`, its summary written; given again and higher, it goes on from there
//   A check or a proof waits, an hour at most, for the last minute's load to be at or below the cores, or $CONVERGE_LOAD (quiet.ts). A run it leaves `paused`, exit 1, goes on when run again
import { streamsOf } from '#streams';
import { converge, harnessOf } from './run';

const stop = new AbortController();
const io = streamsOf('converge', () => {
  stop.abort();
});
for (const name of ['SIGHUP', 'SIGINT', 'SIGTERM'] as const) {
  process.on(name, () => {
    stop.abort(`${name}: stopped; the same run resumes`);
  });
}

const os = process.getBuiltinModule('node:os');
const timers = process.getBuiltinModule('node:timers/promises');
const { CONVERGE_LOAD: most = os.availableParallelism() } = Bun.env;
const mac = {
  cores: Number(most),
  load: (): number => Math.max(...os.loadavg().slice(0, 1)),
  now: (): number => performance.now(),
  sleep: async (ms: number, signal: AbortSignal): Promise<void> =>
    timers.setTimeout(ms, undefined, { signal }),
};

const main = async (argv: readonly string[]): Promise<void> => {
  if (!(mac.cores > 0)) {
    throw new Error(`CONVERGE_LOAD is no load: ${most}`);
  }
  const harness = await harnessOf(argv, Bun.env);
  await (harness === import.meta.path
    ? converge(argv, { ...io, env: Bun.env, mac, signal: stop.signal })
    : import(harness));
};

try {
  await main(Bun.argv.slice(2));
} catch (error) {
  io.stderr(String(error));
  process.exitCode = 1;
}
