// lockOf: claim.ts's lock taken, or its holder told.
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
  // read and write, made when missing; the pid, appended, lands at 0 once truncated
  const descriptor = fs.openSync(target, 'a+', PRIVATE);
  const isLocked = flock(descriptor, EXCLUSIVE_NOW) === 0;
  // read at once, before another call sets it
  const errno = errnoOf();
  if (!isLocked && errno !== EWOULDBLOCK) {
    fs.closeSync(descriptor);
    throw new Error(`flock ${target} failed with errno ${errno}`);
  }
  const at = fs.statSync(target, { throwIfNoEntry: false });
  if (isLocked && at?.ino === fs.fstatSync(descriptor).ino) {
    // a refused write (a full disk) closes the descriptor, and with it the lock, before it is thrown
    try {
      fs.ftruncateSync(descriptor);
      fs.writeSync(descriptor, String(process.pid));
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

export { lockOf };
