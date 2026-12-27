/**
Settle's start, as any session starts and as it ends: `settle/start.sh`, which leaves `settle/settle.ts` running past
the session and is back at once. It is told nothing: settle reads for itself which ended sessions have errors open
*/
import type { EngineInterface, Hook } from 'claude-code';

/**
Beside the rest of the start or the end, never ahead of it; one that fails is a log line
*/
const launch = async ($: EngineInterface): Promise<void> => {
  // from `/`, since bun reads a `.env` where it starts
  const ran = await $.process
    .run(['/bin/sh', `${$.plugin.root}/settle/start.sh`], { cwd: '/' })
    .catch((error: unknown) => {
      $.ui.log(`settle did not start: ${String(error)}`);
    });
  if (ran !== undefined && ran.exitCode !== 0) {
    $.ui.log(ran.stderr.trim());
  }
};

const ended: Hook<'session.end'> = async ($, e, next) => {
  const [end] = await Promise.all([next(e), launch($)]);
  return end;
};

const started: Hook<'session.start'> = async ($, e, next) => {
  const [start] = await Promise.all([next(e), launch($)]);
  return start;
};

export { ended, started };
