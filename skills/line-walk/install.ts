#!/usr/bin/env bun
// the pi walker's install: `bun install.ts`, once and again after a pin in local/ moves. Every stderr message one
// `line-walk install: ` line, the code out as exitCode; a throw is one such line and exit 1.
import { install } from './setup';

const banner = (text: string): void => {
  process.stderr.write(`line-walk install: ${text}\n`);
};

try {
  process.exitCode = await install({
    env: Bun.env,
    now: Date.now,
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
