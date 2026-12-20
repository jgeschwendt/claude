#!/usr/bin/env bun
// the survey's entry: `survey.ts --api <base> --ledger <jsonl> --memsize <bytes> --out <dir> --plan <json>`; its summary
// on stdout, exit 0; a refusal or failure one `survey: ` line on stderr, exit 2.
import { survey } from './snapshot';

try {
  process.stdout.write(`${await survey(Bun.argv.slice(2))}\n`);
} catch (error) {
  process.stderr.write(`survey: ${String(error)}\n`);
  process.exitCode = 2;
}
