#!/usr/bin/env bun
// kanon [<id> | find <word>… | text <find> | texts]: the reference, one level at a time; run.ts holds it.
import { run } from './run.ts';

process.exitCode = await run(Bun.argv.slice(2), {
  docs: `${import.meta.dir}/docs`,
  env: Bun.env,
  now: Date.now(),
  stderr: (text) => {
    process.stderr.write(text);
  },
  stdout: (text) => {
    process.stdout.write(text);
  },
});
