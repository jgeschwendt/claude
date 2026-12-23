#!/usr/bin/env bun
// the survey's entry: `survey.ts --api <base> --ledger <jsonl> --memsize <bytes> --out <dir> --plan <json>`; its summary
// on stdout, exit 0; a refusal or failure one `survey: ` line on stderr, exit 2.
import { bannerOf } from '#shown';
import { survey } from './snapshot';

const banner = bannerOf('survey', (line) => process.stderr.write(line));

try {
  process.stdout.write(`${await survey(Bun.argv.slice(2))}\n`);
} catch (error) {
  banner(String(error));
  process.exitCode = 2;
}
