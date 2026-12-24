// What the daemon's state on disk takes: the lock, a checked read, a whole write, the time its records carry.
import { FFIType, dlopen } from 'bun:ffi';
import { type Schema, parse } from 'verax';

const { readFileSync, renameSync, writeFileSync } = process.getBuiltinModule('node:fs');

/**
the fraction of a second a timestamp carries: milliseconds, as `toISOString` does
*/
const MS_DIGITS = 3;
const { flock } = dlopen(process.platform === 'darwin' ? 'libc.dylib' : 'libc.so.6', {
  flock: { args: [FFIType.i32, FFIType.i32], returns: FFIType.i32 },
}).symbols;

const now = (): string => Temporal.Now.instant().toString({ fractionalSecondDigits: MS_DIGITS });
const readAs = <Shape>(path: string, shape: Schema<Shape>): Shape =>
  parse(JSON.parse(readFileSync(path, 'utf8')), shape);
const save = (path: string, value: unknown): void => {
  writeFileSync(`${path}.tmp`, JSON.stringify(value, undefined, 1));
  renameSync(`${path}.tmp`, path);
};

export { flock, now, readAs, save };
