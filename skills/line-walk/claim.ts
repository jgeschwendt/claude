// held: a body run under an exclusive flock(2) on a lock file, the lock that gives a unit one walker in a fleet and a
// machine one pi run. The lock belongs to the open file, so two holders in one process exclude each other as two
// processes do, and the OS lets it go when its holder dies: a killed holder leaves at most its file, never a lock, so
// nothing is reaped and no clock or pid is trusted. The file names its holder's pid, a hint for the refusal alone. The
// holder unlinks it before it lets go, so a taker that locked a file since unlinked (no longer the one at the path)
// reads as refused, as it was by a holder an instant before.
import { errnoOf, flock } from './libc';

const fs = process.getBuiltinModule('node:fs');
// LOCK_EX (2) and LOCK_NB (4): exclusive, and refused rather than waited for
const EXCLUSIVE_NOW = 6;
// flock's errno when another open file holds the lock
const EWOULDBLOCK = 35;
const PRIVATE = 0o600;

/**
`target` opened and locked for this process, its pid written in it: the descriptor, or the pid the file names while
another holds it (empty when that holder has yet to write it); any flock failure but the lock's being held is thrown
*/
const lockOf = (target: string): number | { holder: string } => {
  // read and write, made when missing; a pid write lands at 0 once truncated, appending or not
  const descriptor = fs.openSync(target, 'a+', PRIVATE);
  const isLocked = flock(descriptor, EXCLUSIVE_NOW) === 0;
  const errno = isLocked ? 0 : errnoOf();
  if (!isLocked && errno !== EWOULDBLOCK) {
    fs.closeSync(descriptor);
    throw new Error(`flock ${target} failed with errno ${errno}`);
  }
  const at = fs.statSync(target, { throwIfNoEntry: false });
  if (isLocked && at?.ino === fs.fstatSync(descriptor).ino) {
    // a refused write (a full disk) closes the descriptor, and with it the lock, before it is thrown
    try {
      fs.ftruncateSync(descriptor, 0);
      fs.writeSync(descriptor, String(process.pid), 0);
    } catch (error) {
      fs.closeSync(descriptor);
      throw error;
    }
    return descriptor;
  }
  const holder = fs.readFileSync(descriptor, 'utf8');
  fs.closeSync(descriptor);
  return { holder };
};

/**
`body` run under the lock at `target`, let go after whether it resolved or threw; `{ holder }`, the pid the file
names and `body` never run, while another open file holds it
*/
const held = async <T>(
  target: string,
  body: () => Promise<T>,
): Promise<{ holder: string } | { value: T }> => {
  const descriptor = lockOf(target);
  if (typeof descriptor !== 'number') {
    return descriptor;
  }
  try {
    return { value: await body() };
  } finally {
    // closed, and the lock let go, whether or not the unlink is refused
    try {
      fs.unlinkSync(target);
    } finally {
      fs.closeSync(descriptor);
    }
  }
};

export { held };
