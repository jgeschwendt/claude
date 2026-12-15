#!/usr/bin/env bun
// ab.ts <spec.json> <out>: the A/B runner /ab drives; run.ts holds it.
import { run } from './run';

process.exitCode = await run(Bun.argv.slice(2), {
  env: Bun.env,
  stderr: (text) => {
    process.stderr.write(text);
  },
  stdout: (text) => {
    process.stdout.write(text);
  },
});
