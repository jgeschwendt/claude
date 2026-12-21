// libc: macOS's libc through bun:ffi, for what Bun's fs does not reach: flock(2) for the claims (claim.ts), and
// F_FULLFSYNC for the ledger's records (ledger.ts), since a plain fsync on macOS leaves the data in the drive's cache.
import { FFIType, dlopen, read } from 'bun:ffi';

// libc's own name for the function giving errno's address
const ERRNO = '__error';
// fcntl's command that flushes a file to the drive and asks the drive to write its cache through (sys/fcntl.h)
const FULLFSYNC = 51;
// macOS's libc, where flock(2), fcntl(2) and the errno they set live ⁅verified 2026-12-21 · bun:ffi flock on this
// Mac: a second open of one file in one process gets -1 and errno 35, a FIFO errno 45; a spawned child inherits no
// descriptor; F_FULLFSYNC 0 on an APFS file and directory, -1 and errno 19 on /dev/null, about 4 ms a call⁆
const { symbols } = dlopen('/usr/lib/libSystem.B.dylib', {
  [ERRNO]: { args: [], returns: FFIType.ptr },
  // fcntl is variadic; F_FULLFSYNC takes no third argument, so the fixed two are its whole call
  fcntl: { args: [FFIType.i32, FFIType.i32], returns: FFIType.i32 },
  flock: { args: [FFIType.i32, FFIType.i32], returns: FFIType.i32 },
});

/**
the errno libc's last failed call set on this thread
*/
const errnoOf = (): number => read.i32(symbols[ERRNO]() ?? 0, 0);
/**
`descriptor`'s file, `path` by name, flushed through the drive's cache, or a throw naming it and the errno
*/
const fullSync = (descriptor: number, path: string): void => {
  if (symbols.fcntl(descriptor, FULLFSYNC) !== 0) {
    throw new Error(`F_FULLFSYNC ${path} failed with errno ${errnoOf()}`);
  }
};
/**
flock(2) on `descriptor` with `operation`: 0, or -1 with errno set
*/
const flock = (descriptor: number, operation: number): number =>
  symbols.flock(descriptor, operation);

export { errnoOf, flock, fullSync };
