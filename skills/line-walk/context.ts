// What a walk run carries from its entry to every pass and walker.
import type { Ladder } from './ladder';
import type { Environment } from './units';
import type { Level } from './walker';

/**
what a run is given by its process: the environment its children inherit (PATH finds `git` and the walker), the skill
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
a walker as data: its command, argv around the brief and its thinking level (which a walker may ignore), whether the
run serves it its own oMLX, default --jobs, and stdout read into the answer or why not
*/
type Walker = {
  args: (prompt: string, thinking?: Level) => string[];
  command: string;
  isLocal: boolean;
  jobs: number;
  read: (stdout: string) => { error: string } | { text: string };
};
/**
the walker's thinking level for the first pass (breadth) and for --forever's deepening (depth); unset passes none
*/
type Thinking = { breadth?: Level; depth?: Level };
/**
one walk run; `errored` holds each `<unit>\0<focus>\0<digest>` that erred, so a run walks it once; `writes` counts the
ledger's writes, raised to the highest it reads before each pass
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
  thinking: Thinking;
  timeout: number;
  walker: Walker;
  writes: { count: number };
};

export type { Context, Io, Thinking, Walker };
