// forever: a watch on the repository, then the fixed point; each burst of changes outside .git, debounced, settles
// again. At most one round runs and one waits. Ends only by kill, or in-process by io.signal after the round in flight.
import type { Context } from './context';
import { settle } from './settle';

const DEBOUNCE_MS = 200;

const forever = async (context: Context): Promise<number> => {
  const { io, repository } = context;
  const pending: { code: number; isQueued: boolean; last: Promise<void>; timer?: Timer } = {
    code: 0,
    isQueued: false,
    last: Promise.resolve(),
  };
  const round = async (idle?: number): Promise<void> => {
    pending.isQueued = false;
    try {
      pending.code = await settle(context, idle);
    } catch (error) {
      io.stderr(String(error));
      pending.code = 1;
    }
  };
  // a quiet round that walks nothing keeps the code of the round before it
  const chain = async (isQuiet: boolean): Promise<void> => {
    await pending.last;
    await round(isQuiet ? pending.code : undefined);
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
