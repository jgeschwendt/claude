#!/usr/bin/env bun
// converge.ts: does a line-walk driver settle, and does it find known faults on the way? One run is one driver on one target: a pinned scope with faults planted in it (target.json, plants/, proofs.ts), walked, judged blind and landed round after round. All of it, this harness too, is copied into the run as it starts (files.ts), and the copy runs.
//   converge.ts                       every run and how it stands
//   converge.ts <run> --driver <line-walk dir> --auditor <line-walk dir>
//                                     a new run; the auditor walks the tree the driver left; --target <dir> another target
//   converge.ts <run>                 a run a kill or a failure stopped, resumed at the step it was in
//   converge.ts <run> --smoke --driver … --auditor …
//                                     what no fake can show, under $15: one real walk, judge and lander on the target, each told as it is confirmed (smoke.ts)
//   --walks <n>, --dollars <n>       a run's caps, 400 and 150 unless given: at either it ends `capped`, its summary written; given again and higher, it goes on from there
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

const main = async (argv: readonly string[]): Promise<void> => {
  const harness = await harnessOf(argv, Bun.env);
  await (harness === import.meta.path
    ? converge(argv, { ...io, env: Bun.env, signal: stop.signal })
    : import(harness));
};

try {
  await main(Bun.argv.slice(2));
} catch (error) {
  io.stderr(String(error));
  process.exitCode = 1;
}
