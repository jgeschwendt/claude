#!/usr/bin/env bun
// the pi walker's install: `bun install.ts`, once and again after a pin in local/ moves. Every stderr message one
// `line-walk install: ` line, the code out as exitCode; a throw is one such line and exit 1.
import { install } from './setup';
import { thrownOf } from './shown';
import { streamsOf } from './streams';

// a reader gone stops no install: it runs on to its stamp
const { stderr, stdout } = streamsOf('line-walk install');

try {
  process.exitCode = await install({
    env: Bun.env,
    now: Date.now,
    skill: import.meta.dir,
    stderr,
    stdout,
  });
} catch (error) {
  stderr(thrownOf(error));
  process.exitCode = 1;
}
