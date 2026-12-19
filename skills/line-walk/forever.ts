// forever: a watch on the repository, then rounds, each the fixed point and one deepening batch. Rounds drain while
// they deepen and nothing waits; an idle one waits for a burst of changes outside .git, debounced, which queues a
// round. At most one round runs and one waits, so a change waits behind one batch at most. Ends only by kill, or
// in-process by io.signal after the round in flight.
import type { Context } from './context';
import { deepen } from './deepen';

const DEBOUNCE_MS = 200;

const forever = async (context: Context): Promise<number> => {
  const { io, repository } = context;
  const pending: {
    code: number;
    isIdle: boolean;
    isQueued: boolean;
    last: Promise<void>;
    timer?: Timer;
  } = { code: 0, isIdle: false, isQueued: false, last: Promise.resolve() };
  // one round, then whether another should follow: it deepened and the run goes on; a throw is reported, its round idle
  const shouldGoOn = async (idle?: number): Promise<boolean> => {
    pending.isQueued = false;
    try {
      Object.assign(pending, await deepen(context, { idle, isIdle: pending.isIdle }));
    } catch (error) {
      io.stderr(String(error));
      Object.assign(pending, { code: 1, isIdle: true });
    }
    return !pending.isIdle && io.signal?.aborted !== true;
  };
  // a round, then its successor as the round in flight unless it is idle or a burst waits; a successor is never awaited,
  // so each round's promise settles as the next begins and none holds the ones before it; a quiet round that walks
  // nothing keeps the code of the round before it
  const drain = async (idle?: number): Promise<void> => {
    if ((await shouldGoOn(idle)) && !pending.isQueued) {
      pending.last = drain(pending.code);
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
  const { watch } = process.getBuiltinModule('node:fs');
  const watcher = watch(repository, { recursive: true }, (_event, name) => {
    if (name === null || name === '.git' || name.startsWith('.git/')) {
      return;
    }
    clearTimeout(pending.timer);
    pending.timer = setTimeout(enqueue, DEBOUNCE_MS);
  });
  // the watch is live before the first round reads the tree, so no change falls between them; that round is loud and
  // queued like the rest, so a burst during it waits behind it
  pending.last = chain(false);
  await new Promise<void>((resolve) => {
    if (io.signal?.aborted === true) {
      resolve();
      return;
    }
    io.signal?.addEventListener(
      'abort',
      () => {
        resolve();
      },
      { once: true },
    );
  });
  watcher.close();
  clearTimeout(pending.timer);
  await pending.last;
  return pending.code;
};

export { forever };
