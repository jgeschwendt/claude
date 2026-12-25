// quietOf: what has a time limit, a check or a proof, run while this Mac has cores to spare: past that a red one says how busy it was, not what it checked. A walk and a judgment have no such limit and wait for nothing.
// macOS sends no event as its load falls: asked again this often, and no longer than an hour on end
const POLL_MS = 15_000;
const LONGEST_MS = 3_600_000;
const MINUTE_MS = 60_000;
const TRIES = 3;

// this Mac, and its clock
type Mac = {
  cores: number;
  // over the last minute
  load: () => number;
  now: () => number;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
};
type Quiet = {
  calm: <T>(what: string, work: () => Promise<T>, isSound?: (done: T) => boolean) => Promise<T>;
  // the ms waited so far
  waited: () => number;
};

/**
what stops a run where it is, nothing of it lost or counted against a landing
*/
const pausedBy = (why: string): Error => new Error(`paused: ${why}; run it again to go on`);

const quietOf = (
  { cores, load, now, sleep }: Mac,
  { signal, stderr }: { signal: AbortSignal; stderr: (text: string) => void },
): Quiet => {
  let waited = 0;
  const isBusy = (): boolean => load() > cores;
  const loadNow = (): string => `load ${load().toFixed(0)} on ${cores} cores`;
  const untilQuiet = async (what: string, since: number): Promise<void> => {
    if (!isBusy()) {
      return;
    }
    if (now() - since >= LONGEST_MS) {
      throw pausedBy(`${what} found no quiet in an hour, ${loadNow()}`);
    }
    await sleep(POLL_MS, signal);
    await untilQuiet(what, since);
  };
  const quiet = async (what: string): Promise<void> => {
    if (!isBusy()) {
      return;
    }
    stderr(`${what} waits for quiet, ${loadNow()}`);
    const since = now();
    await untilQuiet(what, since);
    waited += now() - since;
    stderr(`${what} waited ${((now() - since) / MINUTE_MS).toFixed(1)} min`);
  };
  /**
  what `work` comes to on a quiet Mac: done again when it was busy by the end, unless `isSound` says the outcome holds all the same
  */
  const calm: Quiet['calm'] = async (what, work, isSound = (): boolean => false) => {
    const once = async <T>(
      done: () => Promise<T>,
      isKept: (outcome: T) => boolean,
      left: number,
    ): Promise<T> => {
      await quiet(what);
      const outcome = await done();
      if (isKept(outcome) || !isBusy()) {
        return outcome;
      }
      const why = `${what} ended on a busy Mac, ${loadNow()}, which proves nothing`;
      if (left === 1) {
        throw pausedBy(`${why}, ${TRIES} times`);
      }
      stderr(`${why}; run again`);
      return once(done, isKept, left - 1);
    };
    return once(work, isSound, TRIES);
  };
  return { calm, waited: () => waited };
};

export { type Mac, type Quiet, pausedBy, quietOf };
