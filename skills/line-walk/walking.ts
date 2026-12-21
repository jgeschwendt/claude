// walking: a walk run's walks, to the fixed point (settle.ts) or with --forever on past it (forever.ts), a pi run's
// beside its own oMLX (local.ts), under the run's one watchdog (walker.ts), let go once they are over however they end.
import type { Context } from './context';
import { forever } from './forever';
import type { Forever } from './invocation';
import { withOmlx } from './local';
import { settle } from './settle';
import { watchdogFor } from './walker';

const walking = async (
  unwatched: Omit<Context, 'watchdog'>,
  spec: Forever | undefined,
): Promise<number> => {
  await using watchdog = watchdogFor();
  const context = { ...unwatched, watchdog };
  const walk = async (walked: Context): Promise<number> =>
    spec === undefined ? settle(walked) : forever(walked, spec);
  // awaited before the return, so the watchdog is let go once the walks are over, never as they begin
  return await (context.walker.isLocal ? withOmlx(context, walk) : walk(context));
};

export { walking };
