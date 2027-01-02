// What the daemon's state on disk takes: the lock, a checked read, a whole write, the time its records carry.
import { FFIType, dlopen } from 'bun:ffi';
import { type Infer, type Schema, parse } from 'verax';
import { entryShape, statusShape } from './shapes.ts';

const { existsSync, readFileSync, renameSync, writeFileSync } = process.getBuiltinModule('node:fs');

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
/**
the list kept at `path`, empty before its first write
*/
const readList = <Item>(path: string, shape: Schema<Item[]>): Item[] =>
  existsSync(path) ? readAs(path, shape) : [];
const save = (path: string, value: unknown): void => {
  writeFileSync(`${path}.tmp`, JSON.stringify(value, undefined, 1));
  renameSync(`${path}.tmp`, path);
};
/**
his events on the plan kept in `directory`, in order
*/
const eventsOf = (directory: string): Infer<typeof entryShape>[] =>
  readFileSync(`${directory}/answers.jsonl`, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => parse(JSON.parse(line), entryShape));
/**
the status of the plan kept in `directory`
*/
const statusOf = (directory: string): Infer<typeof statusShape> =>
  readAs(`${directory}/status.json`, statusShape);

export { eventsOf, flock, now, readAs, readList, save, statusOf };
