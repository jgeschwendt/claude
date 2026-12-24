#!/usr/bin/env bun
// the /line-walk entry: its argv to run(), the process's two streams as the io — every stderr message one
// `line-walk: ` line — and the code out as exitCode; a throw no mode caught is one such line and exit 1. SIGTERM,
// SIGINT and SIGHUP, or a stream's reader gone (streams.ts), abort the run's signal, which kills each walker's process
// group and stops a pi run's oMLX; the process exits once the run has drained.
import { run } from './run';
import { thrownOf } from './shown';
import { streamsOf } from './streams';

const stop = new AbortController();
const { stderr, stdout } = streamsOf('line-walk', () => {
  stop.abort();
});
for (const name of ['SIGHUP', 'SIGINT', 'SIGTERM'] as const) {
  process.on(name, () => {
    stderr(`${name}: stopping, the walks in flight ended`);
    stop.abort();
  });
}

try {
  process.exitCode = await run(Bun.argv.slice(2), {
    env: Bun.env,
    now: Date.now,
    signal: stop.signal,
    skill: import.meta.dir,
    stderr,
    stdout,
  });
} catch (error) {
  stderr(thrownOf(error));
  process.exitCode = 1;
}
