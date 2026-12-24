// watched: what a --forever run (forever.ts) hears the disk by: the OS's own watch, and the Git directory one watch
// covers for every worktree.
import type { Watch } from './context';

/**
the OS's own watch, what a run hears the disk by unless its io brings another
*/
const osWatch: Watch = (directory, { onError, onEvent, recursive }) => {
  const fs = process.getBuiltinModule('node:fs');
  const watcher = fs.watch(directory, { recursive }, (_event, name) => {
    onEvent(name);
  });
  watcher.on('error', onError);
  return () => {
    watcher.close();
  };
};

/**
the Git directory `directory`'s worktrees share, as a linked worktree's `commondir` names it (gitrepository-layout(5));
any other's own
*/
const commonOf = (directory: string): string => {
  const [fs, path] = [process.getBuiltinModule('node:fs'), process.getBuiltinModule('node:path')];
  const named = `${directory}/commondir`;
  return fs.existsSync(named)
    ? path.resolve(directory, fs.readFileSync(named, 'utf8').slice(0, -1))
    : directory;
};

export { commonOf, osWatch };
