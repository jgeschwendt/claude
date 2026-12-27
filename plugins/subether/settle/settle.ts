#!/usr/bin/env bun
// settle.ts <state> [model]: one look at what ended sessions owe, run.ts's; `start.sh [model]` runs it detached. A model
// given is for a check by hand.
import { settle } from './run';

const [state = '', model] = Bun.argv.slice(2);
await settle({ environment: Bun.env, model, state });
