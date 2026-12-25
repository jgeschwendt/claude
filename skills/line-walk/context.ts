// What a walk run carries from its entry to every pass and walker.
import type { Ladder } from './ladder';
import type { Round } from './rounds';
import type { Seen } from './seen';
import type { Environment } from './units';
import type { Level, Watchdog } from './walker';

/**
file events on `directory`, and beneath it when `recursive`: `onEvent` told each changed path relative to it, null when
the event names none, `onError` the watch's failure; its close
*/
type Watch = (
  directory: string,
  on: {
    onError: (error: unknown) => void;
    onEvent: (name: string | null) => void;
    recursive: boolean;
  },
) => () => void;
/**
what a run is given by its process: the environment its children inherit (PATH finds `git` and the walker), the wall
clock (epoch ms: --until counts from its read at the run's start and is checked against it before each walk), the skill
directory holding brief.md, lessons.md and SKILL.md, its two streams (stderr takes a message, its entry banners it),
the signal that ends it (walk.ts's from SIGTERM, SIGINT and SIGHUP), and how --forever hears the disk: the OS's own
watch (watched.ts) unless given, as only a test gives one
*/
type Io = {
  env: Environment;
  now: () => number;
  signal?: AbortSignal;
  skill: string;
  stderr: (text: string) => void;
  stdout: (text: string) => void;
  watch?: Watch;
};
/**
a walker as data: its command, argv around the brief and its thinking level (which a walker may ignore), the
environment it is allowed, whether the
run serves it its own oMLX, default --jobs, and stdout read into the answer or why not
*/
type Walker = {
  args: (prompt: string, thinking?: Level) => string[];
  command: string;
  // the variables of the run's environment it is given, beyond those every walker takes; no other reaches it
  environment: readonly string[];
  isLocal: boolean;
  jobs: number;
  // how much of its stdout's end is kept, streaming, for `read`
  kept: number;
  read: (stdout: string) => { error: string } | { text: string };
};
/**
a --forever run's end (bound.ts): `signal` aborts at --until or once the walk cap is spent, `timed` at --until alone,
which ends the walks in flight; `isEnded` reads the clock and says whether either came, `spend` takes one walk from the
cap, `why` names the end that came
*/
type Bound = {
  isEnded: () => boolean;
  signal: AbortSignal;
  spend: () => void;
  timed: AbortSignal;
  why: () => string;
};
/**
the walker's thinking level for a pass (breadth) and for --forever's deepening (depth); unset passes none
*/
type Thinking = { breadth?: Level; depth?: Level };
/**
one walk run; `errored` holds each `<unit>\0<focus>\0<digest>` that erred, so a run walks it once; `writes` counts the
ledger's writes, raised to the highest it reads before each pass; `rewalkOpen`, a stale record's open proposals are
walked over rather than left for their verdicts
*/
type Context = {
  bound?: Bound;
  brief: string;
  // a pi run's own: aborts when its oMLX dies, which aborts `io.signal` too, so a walk it ends errs, never stops
  died?: AbortSignal;
  errored: Set<string>;
  // a pi run's own: what its walkers are given over the run's environment, which the driver's own calls keep
  given?: Environment;
  io: Io;
  jobs: number;
  // the rounds the run has read, by file name: none is ever rewritten (rounds.ts)
  known: Map<string, Round>;
  ladder: Ladder;
  repository: string;
  rewalkOpen: boolean;
  scopes: readonly string[];
  // --forever's own: what it has digested, which its watch keeps current (seen.ts)
  seen?: Seen;
  // the clock read at the run's start, before a pi run's oMLX boots: --until counts from it
  started: number;
  state: string;
  thinking: Thinking;
  timeout: number;
  walker: Walker;
  // the run's one watchdog, told each walker's process group (walker.ts)
  watchdog: Watchdog;
  writes: { count: number };
};

export type { Bound, Context, Io, Thinking, Walker, Watch };
