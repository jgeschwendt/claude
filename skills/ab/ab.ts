#!/usr/bin/env bun
// ab.ts <spec.json> <out>: the A/B runner /ab drives.
// Kept apart from run.ts, which tests import: an entry call there would fail the coverage gate.
import { run } from './run';

process.exitCode = await run(Bun.argv.slice(2), process);
