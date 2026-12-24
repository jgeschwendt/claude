// walking: a walk run's walks, to the fixed point (settle.ts) or with --forever on past it (forever.ts), a pi run's
// beside its own oMLX (with-omlx.ts), under the run's one watchdog (walker.ts), let go once they are over however they end.
// The watchdog dying mid-run stops the run, said at once, and fails it (1): a driver death after would orphan walkers.
// A run with no unit to walk (`isEmpty`, scoped.ts) is one pass that forgets, with no oMLX, --forever or not.
import { whenAborted } from './aborted';
import type { Context } from './context';
import { forever } from './forever';
import type { Forever } from './invocation';
import { settle } from './settle';
import { watchdogFor } from './walker';
import { withOmlx } from './with-omlx';

const walking = async (
  unwatched: Omit<Context, 'watchdog'>,
  { isEmpty, spec }: { isEmpty: boolean; spec?: Forever },
): Promise<number> => {
  await using watchdog = watchdogFor();
  const { io } = unwatched;
  const { lost } = watchdog;
  whenAborted(lost, () => {
    io.stderr(String(lost.reason));
  });
  const signal = AbortSignal.any([...(io.signal === undefined ? [] : [io.signal]), lost]);
  const context = { ...unwatched, io: { ...io, signal }, watchdog };
  const walk = async (walked: Context): Promise<number> => {
    if (spec !== undefined && !isEmpty) {
      return forever(walked, spec);
    }
    const { code } = await settle(walked);
    return code;
  };
  // awaited before the return, so the watchdog is let go once the walks are over, never as they begin
  const isServed = context.walker.isLocal && !isEmpty;
  const code = await (isServed ? withOmlx(context, walk) : walk(context));
  return lost.aborted ? 1 : code;
};

export { walking };
