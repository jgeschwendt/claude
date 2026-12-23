#!/usr/bin/env bun
// the /line-walk entry: its argv to run(), the process's two streams as the io — every stderr message one
// `line-walk: ` line — and the code out as exitCode; a throw no mode caught is one such line and exit 1. SIGTERM,
// SIGINT and SIGHUP abort the run's signal, which kills each walker's process group and stops a pi run's oMLX; the
// process exits once the run has drained.
import { run } from './run';
import { bannerOf } from './shown';

const banner = bannerOf('line-walk', (line) => process.stderr.write(line));
const stop = new AbortController();
for (const name of ['SIGHUP', 'SIGINT', 'SIGTERM'] as const) {
  process.on(name, () => {
    banner(`${name}: stopping, the walks in flight ended`);
    stop.abort();
  });
}

try {
  process.exitCode = await run(Bun.argv.slice(2), {
    env: Bun.env,
    now: Date.now,
    signal: stop.signal,
    skill: import.meta.dir,
    stderr: banner,
    stdout: (text) => {
      process.stdout.write(text);
    },
  });
} catch (error) {
  banner(String(error));
  process.exitCode = 1;
}
