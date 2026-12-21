// boundOf: --forever's end: `signal` aborts at the next --until local time after the run's start (read before a pi run
// boots its oMLX), or once the walk cap is spent, whichever comes first; `why` names which. The --until deadline is
// absolute: `timed` aborts at it, ending the walks in flight, and `isEnded` reads the wall clock through the run's io
// before each walk starts, at each event --forever's watch takes and at each wake of the timer toward it, so neither
// the boot nor a sleeping machine carries a walk, or an idle run, past it. A walk spends one of the
// cap before it starts, and none starts after.
import type { Bound } from './context';
import type { Clock, Forever } from './invocation';

const DIGITS = 2;
// a timer counts on a monotonic clock that may stand still while the Mac sleeps, so one armed for the whole wait to
// --until could fire as late as the sleep was long ⁅unverified 2026-12-21 · which clock Bun's timers count on macOS,
// and whether it counts sleep⁆; armed this far ahead at most, each wake reading the wall clock, a sleep carries the
// run past --until by this much at most, and an idle run wakes once a minute
const WAKE_MS = 60_000;

/**
`clock` as --until takes it, HH:MM
*/
const timeOf = ({ hour, minute }: Clock): string =>
  [hour, minute].map((part) => String(part).padStart(DIGITS, '0')).join(':');
/**
the epoch milliseconds of the next `clock` strictly after `now`, in the process's time zone
*/
const deadlineOf = (clock: Clock, now: number): number => {
  const zoned = Temporal.Instant.fromEpochMilliseconds(now).toZonedDateTimeISO(
    Temporal.Now.timeZoneId(),
  );
  const today = zoned.withPlainTime(clock);
  const next = Temporal.ZonedDateTime.compare(today, zoned) > 0 ? today : today.add({ days: 1 });
  return next.epochMilliseconds;
};

/**
--forever's end for `spec`, its clock `now` read from `started`; `stopped`, the run's other ends (its stop signal, a
failed watch), past which its timer re-arms no more
*/
const boundOf = (
  { until, walks }: Forever,
  { now, started, stopped }: { now: () => number; started: number; stopped: AbortSignal },
): Bound => {
  const [capped, past] = [new AbortController(), new AbortController()];
  const spent = { walks: 0 };
  const deadline = until === undefined ? Infinity : deadlineOf(until, started);
  const signal = AbortSignal.any([capped.signal, past.signal]);
  const isEnded = (): boolean => {
    if (now() >= deadline) {
      past.abort();
    }
    return signal.aborted;
  };
  // the timer toward --until: each wake reads the clock and, no end yet come (this bound's or the run's), re-arms it
  // from the absolute deadline, WAKE_MS ahead at most; unreferenced, so it never holds the process open. The first
  // wakes at once, after the caller's synchronous start, so a deadline passed during the boot ends the run there.
  const wake = (): void => {
    if (stopped.aborted) {
      return;
    }
    const delay = Math.max(0, Math.min(WAKE_MS, deadline - now()));
    if (!isEnded()) {
      setTimeout(wake, delay).unref();
    }
  };
  if (until !== undefined) {
    setTimeout(wake, 0).unref();
  }
  return {
    isEnded,
    signal,
    spend: () => {
      spent.walks += 1;
      if (spent.walks >= walks) {
        capped.abort();
      }
    },
    timed: past.signal,
    why: () =>
      until === undefined || capped.signal.aborted
        ? `the walk cap, ${walks} walks`
        : `--until ${timeOf(until)}`,
  };
};

export { WAKE_MS, boundOf };
