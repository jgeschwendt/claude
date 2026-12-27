#!/usr/bin/env bun
// text.ts <find id> [--place <text>] [--around <lines>] [--whole]: a source's passage in its own text, the quote marked;
// passage.ts holds it.
import { run } from './passage';

process.exitCode = await run(Bun.argv.slice(2), {
  corpus: `${import.meta.dir}/docs/sources.json`,
  env: Bun.env,
  stderr: (text) => {
    process.stderr.write(text);
  },
  stdout: (text) => {
    process.stdout.write(text);
  },
});
