#!/usr/bin/env bun
// gigawalk.ts <repo> <folder> [options]: the walk /gigawalk drives; run.ts holds it. Stopped by a signal it can catch, it
// first kills the process group of each child it started, which no signal of its own reaches.
import { run } from './run';

const stopped = new AbortController();
for (const signal of ['SIGHUP', 'SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    stopped.abort();
    process.exit(1);
  });
}
process.exitCode = await run(Bun.argv.slice(2), {
  env: Bun.env,
  signal: stopped.signal,
  stderr: (text) => {
    process.stderr.write(text);
  },
  stdout: (text) => {
    process.stdout.write(text);
  },
});
