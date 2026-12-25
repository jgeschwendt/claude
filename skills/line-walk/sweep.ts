// sweep: what a killed run left in the ledger, cleared as it opens: in units/, a record's part file whose writer is
// gone; in claims/, a claim no live holder locks, an empty one aside, and a `.part` file whose writer is gone. A file
// whose writer may live is left, so a run in flight keeps its own; a pid reused keeps a dead writer's file, never harms it.
import { held } from './claim';
import { FILES_AT_ONCE, pooled } from './pool';

const fs = process.getBuiltinModule('node:fs/promises');
// `<name>.<pid>.part`: its writer's pid
const LEFTOVER = /\.(?<pid>\d+)\.part$/u;

/**
whether `pid` may be a live process: any answer of kill(2) but ESRCH, EPERM (alive, not ours) among them
*/
const isPossiblyLive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return !(Error.isError(error) && 'code' in error && error.code === 'ESRCH');
  }
};
/**
`directory`'s file `name` gone when it is a leftover whose writer is gone, or, in claims/, a claim no one holds
*/
const sweepOne = async (directory: string, name: string, isClaims: boolean): Promise<void> => {
  const { pid } = LEFTOVER.exec(name)?.groups ?? {};
  const path = `${directory}/${name}`;
  if (pid !== undefined) {
    await (isPossiblyLive(Number(pid)) ? undefined : fs.rm(path, { force: true }));
    return;
  }
  // a claim taken and let go at once, which removes it; a held one answers its holder and stays. An empty one is left: its taker is between its open and its lock, which this one would have refused as if a walk held it, or was killed there, and the next taker locks the file.
  const isEmpty = Bun.file(path).size === 0;
  await (isClaims && !isEmpty ? held(path, Promise.resolve.bind(Promise)) : undefined);
};
const sweep = async (state: string): Promise<void> => {
  // one directory at a time, a pool over its files, since a claim swept is a descriptor held
  await pooled(['units', 'rounds', 'claims'], 1, async (subdirectory) => {
    const directory = `${state}/${subdirectory}`;
    const entries = await fs.readdir(directory, { withFileTypes: true });
    const files = entries.filter((entry) => entry.isFile()).map(({ name }) => name);
    await pooled(files, FILES_AT_ONCE, async (name) =>
      sweepOne(directory, name, subdirectory === 'claims'),
    );
  });
};

export { sweep };
