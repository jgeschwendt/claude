// held: a body run under an exclusive flock(2) on a lock file, the lock that gives a unit one walker in a fleet and a
// state directory one pi run or install. The lock belongs to the open file, so two holders in one process exclude each other as two
// processes do, and the OS lets it go when its holder dies: a killed holder leaves at most its file, never a lock, so
// nothing is reaped and no clock or pid is trusted. The file names its holder's pid, a hint for the refusal alone. The
// holder unlinks it before it lets go, so a taker that locked a file since unlinked (no longer the one at the path)
// reads as refused, as it was by a holder an instant before.
import { lockOf } from './lock';

const fs = process.getBuiltinModule('node:fs');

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
