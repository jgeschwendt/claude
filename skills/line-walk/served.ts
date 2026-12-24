// servedWalk: a pi run's walk beside its own oMLX (omlx.ts), once with-omlx.ts lets it.
import { type Served, agentOf, refused, rosterOf } from './local';
import { freePort, serve } from './omlx';
import { pathOf } from './tools';

/**
`walk` on pi with its own oMLX child and a fresh agent directory, each gone when it ends: refused (1) when oMLX is not
ready, and 1 when the child died under it
*/
const servedWalk = async <T extends Served>(
  context: T,
  walk: (context: T) => Promise<number>,
  home: string,
): Promise<number> => {
  const { io } = context;
  const [roster, stored, port] = [
    await rosterOf(io.skill),
    await Bun.file(`${home}/key`).text(),
    await freePort(),
  ];
  const key = stored.trim();
  await using agent = await agentOf(io.env, roster, port);
  const isStopped = (): boolean => {
    const isAborted = io.signal?.aborted === true;
    if (isAborted) {
      io.stdout('stopped before oMLX was ready: nothing walked\n');
    }
    return isAborted;
  };
  // no oMLX is started for a run that has ended
  if (isStopped()) {
    return 0;
  }
  await using served = await serve({ home, io, key, model: roster[0].id, port });
  // stopped while oMLX booted or warmed: drained, its oMLX stopped as the handle goes
  if (isStopped()) {
    return 0;
  }
  if (served.why !== undefined) {
    return refused(io, served.why);
  }
  const code = await walk({
    ...context,
    died: served.died,
    given: {
      OMLX_API_KEY: key,
      PATH: pathOf(home),
      PI_CODING_AGENT_DIR: agent.directory,
      PI_OFFLINE: '1',
      PI_PACKAGE_DIR: agent.directory,
    },
    io: { ...io, signal: served.signal },
  });
  return served.died.aborted ? 1 : code;
};

export { servedWalk };
