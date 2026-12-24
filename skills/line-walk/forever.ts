// forever: a watch on the repository, then rounds, each the fixed point and one deepening batch. Rounds drain while
// they deepen and nothing waits; one at rest (deepen.ts) waits for a burst of changes to tracked paths, any
// .gitattributes, the Git index, info/attributes or the ledger, debounced
// (5 s at most into a burst that never pauses), which queues a round that re-reads those paths alone (seen.ts) and
// lists what the index now tracks; one held is also retried within a minute, as its rival may let go unheard, and every ten minutes the next round reads everything again, as an event may be lost.
// At most one round runs and one waits, so a change waits behind the round in flight at most.
// Ends at --until, its walks in flight ended, or after the round in flight once the walk cap is spent (bound.ts, made
// before oMLX boots), or when a watch fails or loses what it watches, each said in one `ended:` line, or on io.signal.
// Its code is 1 when any round erred or a watch failed.
import { whenAborted } from './aborted';
import { boundOf } from './bound';
import type { Context } from './context';
import { type Rest, deepen } from './deepen';
import type { Forever } from './invocation';
import { dropListing, isChanged, ledgerEvent, seenOf } from './seen';
import { thrownOf } from './shown';
import { commonOf, osWatch } from './watched';

const DEBOUNCE_MS = 200;
const MAX_WAIT_MS = 5000;
// a round held by a rival's claim is retried this long after it, unless an event wakes one first: a rival stopped, killed or past its --until lets go without a record, so no watch hears it; one timer at a time, cleared as a round begins, so a run held for good retries once a minute
const HELD_RETRY_MS = 60_000;
// each watch is told of a gap, an event naming no file, this often, so the next round reads the tree, the Git listing
// and the ledger whole: macOS loses events in silence, no flag set, and hears nothing in a new watch's first
// milliseconds ⁅measured 2026-12-24 · Bun 1.5.0, load 55, one file every 10 ms: about 50 of 1,000 never heard in each of
// four runs; a write right after fs.watch returned, in 33 of 60 processes⁆, nor by a raw FSEvents listener beside it
// ⁅measured 2026-12-23⁆. A change no event named waits this long at most, then for the round in flight
const REREAD_MS = 600_000;

const forever = async (unbound: Context, spec: Forever): Promise<number> => {
  const { io, repository, started, state } = unbound;
  const { watch: watchOf = osWatch } = io;
  const path = process.getBuiltinModule('node:path');
  // a watch that failed or lost what it watches: the run cannot see changes, so it ends
  const broken = new AbortController();
  // the run's ends but the bound's own: its signal (a kill, in-process) or a broken watch
  const stopped = AbortSignal.any([...(io.signal === undefined ? [] : [io.signal]), broken.signal]);
  const bound = boundOf(spec, { now: io.now, started, stopped });
  const seen = seenOf();
  const context = { ...unbound, bound, seen };
  const pending: {
    // the run clock at the first event of the burst a wake now waits on
    burst?: number;
    code: number;
    isQueued: boolean;
    last: Promise<void>;
    // how the last round rested (deepen.ts)
    rest: Rest;
    // the held round's retry (HELD_RETRY_MS)
    retry?: Timer;
    timer?: Timer;
  } = { code: 0, isQueued: false, last: Promise.resolve(), rest: 'go' };
  // the run's end: its signal, a broken watch, --until or the walk cap
  const ending = AbortSignal.any([stopped, bound.signal]);
  // one round, then whether another should follow: it deepened, or it was held and the ledger changed since its read
  // (the holder's record may be in); a throw is reported, its round idle; an erring round's code
  // stays the run's
  const shouldGoOn = async (idle?: number): Promise<boolean> => {
    pending.isQueued = false;
    clearTimeout(pending.retry);
    try {
      const round = await deepen(context, { idle, rest: pending.rest });
      Object.assign(pending, { ...round, code: Math.max(pending.code, round.code) });
    } catch (error) {
      io.stderr(thrownOf(error));
      pending.code = 1;
      pending.rest = 'idle';
    }
    const isRetried = pending.rest === 'held' && seen.touched.size > 0;
    return pending.rest === 'go' || isRetried;
  };
  // a round, then its successor as the round in flight unless it rests or a burst waits; a successor is never awaited, so each round's promise settles as the next begins and none holds the ones before it; a quiet round that walks nothing keeps the code of the round before it. One resting held, the run going on, arms its retry, which every round clears as it begins, so it fires only with no round in flight or queued
  const drain = async (idle?: number): Promise<void> => {
    const isGoing = await shouldGoOn(idle);
    if (ending.aborted) {
      return;
    }
    if (isGoing && !pending.isQueued) {
      pending.last = drain(pending.code);
    } else if (!isGoing && pending.rest === 'held') {
      pending.retry = setTimeout(() => {
        pending.last = drain(pending.code);
      }, HELD_RETRY_MS);
    }
  };
  const chain = async (isQuiet: boolean): Promise<void> => {
    await pending.last;
    await drain(isQuiet ? pending.code : undefined);
  };
  // a burst while a round waits joins it
  const enqueue = (): void => {
    pending.last = pending.isQueued ? pending.last : chain(true);
    pending.isQueued = true;
  };
  // the round waits DEBOUNCE_MS past a burst's last event, yet never past MAX_WAIT_MS from its first, so a burst that
  // never pauses (a build writing on) still wakes a round at least that often
  const wake = (): void => {
    const now = io.now();
    pending.burst ??= now;
    clearTimeout(pending.timer);
    const delay = Math.min(DEBOUNCE_MS, pending.burst + MAX_WAIT_MS - now);
    pending.timer = setTimeout(
      () => {
        pending.burst = undefined;
        enqueue();
      },
      Math.max(0, delay),
    );
  };
  const fs = process.getBuiltinModule('node:fs');
  const watched = [repository, path.dirname(state), `${state}/units`];
  // a watch's error, or what it watches gone (macOS's watch then goes silent, never erring ⁅verified 2026-12-24 · Bun
  // 1.5.0: a watched directory removed, renamed or made unreadable raises no error⁆): said once, and the
  // run ends, its rounds drained
  const broke = (error: unknown): void => {
    if (broken.signal.aborted) {
      return;
    }
    io.stderr(`its watch failed: ${thrownOf(error)}`);
    broken.abort();
  };
  // every event, dropped or not, first reads the wall clock against --until (bound.ts) and finds what it watches there
  const heard = (): void => {
    bound.isEnded();
    const gone = watched.find((directory) => !fs.existsSync(directory));
    if (gone !== undefined) {
      broke(`${gone} is gone`);
    }
  };
  // each closed before the drain, or on any throw (a watch refused), so none outlives the run
  using watches = new DisposableStack();
  const watch = (
    directory: string,
    { recursive }: { recursive: boolean },
    listener: (name?: string | null) => void,
  ): void => {
    const onEvent = (name?: string | null): void => {
      heard();
      listener(name);
    };
    watches.defer(watchOf(directory, { onError: broke, onEvent, recursive }));
    const reread = setInterval(onEvent, REREAD_MS);
    watches.defer(() => {
      clearInterval(reread);
    });
  };
  // an event for no tracked path (under .git, ignored or untracked) but a .gitattributes is dropped; one that names none forgets every
  // digest, a gap re-derived from the tree
  watch(repository, { recursive: true }, (name) => {
    if (isChanged(seen, name ?? '')) {
      wake();
    }
  });
  // a file newly tracked (or untracked) changes only the Git directory's index, and info/attributes marks files as a
  // .gitattributes does: their events (or a gap, naming none) drop the listing and wake a round, which lists again, no
  // digest forgotten. One watch, on the directory every worktree shares: a linked worktree's own lies in it, outside
  // the repository, and Git reads the shared info/attributes alone ⁅verified 2026-12-23 · `rev-parse --git-path
  // info/attributes` in a linked worktree⁆. Recursive, as a watch of the directory alone hears nothing of info/
  // ⁅verified 2026-12-24 · Bun 1.5.0: info/attributes written, a flat watch of the Git directory silent, a recursive
  // one `info/attributes`⁆
  const common = commonOf(path.dirname(state));
  const index = path.join(path.relative(common, path.dirname(state)), 'index');
  watch(common, { recursive: true }, (name) => {
    if (typeof name === 'string' && name !== index && name !== 'info/attributes') {
      return;
    }
    dropListing(seen);
    wake();
  });
  // the ledger's records, written by this run, a rival in the fleet or a verdict: each event marks its file to be
  // read again by the next round, a gap the ledger read whole; one wakes a round only while the run rests, held or
  // idle (a holder's record in, a focus record gone), never one already going on
  watch(`${state}/units`, { recursive: false }, (name) => {
    ledgerEvent(seen, name ?? undefined);
    if (pending.rest !== 'go') {
      wake();
    }
  });
  // the watch is made before the first round reads the tree, so a change between them is heard, or, as any the watch
  // misses, found by the next re-read (REREAD_MS); that round is loud and queued like the rest, so a burst during it
  // waits behind it
  pending.last = chain(false);
  // one that came as the watches were made (a directory gone, a clock past --until) included
  await new Promise<void>((resolve) => {
    whenAborted(ending, resolve);
  });
  watches.dispose();
  clearTimeout(pending.timer);
  clearTimeout(pending.retry);
  await pending.last;
  const why = bound.signal.aborted ? bound.why() : 'its watch failed';
  if (bound.signal.aborted || broken.signal.aborted) {
    io.stdout(`ended: ${why}\n`);
  }
  return broken.signal.aborted ? 1 : pending.code;
};

export { DEBOUNCE_MS, HELD_RETRY_MS, REREAD_MS, forever };
