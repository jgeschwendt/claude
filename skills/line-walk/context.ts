// What a walk run carries from its entry to every pass and walker.
import type { Ladder } from './ladder';
import type { Environment } from './units';

/**
what a run is given by its process: the environment its children inherit (PATH finds `git` and `cortex`), the skill
directory holding brief.md, lessons.md and SKILL.md, its two streams (stderr takes a message, its entry banners it),
and for an in-process run the signal that ends it (a process ends by being killed)
*/
type Io = {
  env: Environment;
  signal?: AbortSignal;
  skill: string;
  stderr: (text: string) => void;
  stdout: (text: string) => void;
};
/**
one walk run; `errored` holds each `<unit>\0<digest>` that erred, so a run walks it once
*/
type Context = {
  brief: string;
  errored: Set<string>;
  io: Io;
  jobs: number;
  ladder: Ladder;
  passes: number;
  repository: string;
  scopes: readonly string[];
  state: string;
  timeout: number;
};

export type { Context, Io };
