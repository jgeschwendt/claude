#!/usr/bin/env bun
// the /line-walk entry: its argv to run(), the process's two streams as the io — every stderr message one
// `line-walk: ` line — and the code out as exitCode; a throw no mode caught is one such line and exit 1.
import { run } from './run';

const banner = (text: string): void => {
  process.stderr.write(`line-walk: ${text}\n`);
};

try {
  process.exitCode = await run(Bun.argv.slice(2), {
    env: Bun.env,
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
