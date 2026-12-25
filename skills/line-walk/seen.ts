// Seen: what a --forever run has read, kept current by its watches, so a turn re-reads only what changed: the tracked
// paths an event reached, the Git listing after an index or attributes event, the ledger records an event reached or a
// walk of its own wrote (a plain record rewritten for its history alone waits for its event: stale.ts); the rest of the
// tree, the listing and the ledger are read once, and again whole after a gap (an event naming no path). A plain run
// keeps none and reads all of it each pass.
import { type UnitRecord, all, readListed, recordName, sha256 } from './ledger';
import { FILES_AT_ONCE, pooled } from './pool';

// Git's own binary test: a NUL in the first 8000 bytes
const SNIFF = 8000;
// the file whose change re-marks the generated and vendored, so its event drops the listing
const ATTRIBUTES = '.gitattributes';

/**
the tracked paths Git lists under the scopes, sorted, and which of them a `.gitattributes` or info/attributes marks generated
or vendored
*/
type Listing = { marked: ReadonlySet<string>; paths: readonly string[] };
/**
each tracked path's digest (empty for one with nothing to walk, a binary or a file gone from the worktree; a symlink's told by isLink), the tracked
paths as last listed, the tracked paths each path reaches (a file itself, a directory those beneath it) by its key
(keyIn), whether the repository ignores case, and a count of the changes seen per path, so a read
a change overtook is not kept; the Git listing (none until read, or since an index event, a `.gitattributes` change or
a gap) and how many times it was dropped, so a listing an event overtook is not kept; the ledger's records by file name
(none until read whole, or since a gap), how many gaps its watch has had, so a whole read a gap overtook is not kept,
and the names an event reached or a walk of the run's own wrote since
*/
type Seen = {
  digests: Map<string, string>;
  dropped: number;
  gaps: number;
  generations: Map<string, number>;
  isCaseless: boolean;
  ledger?: Map<string, UnitRecord>;
  listing?: Listing;
  reaches: ReadonlyMap<string, readonly string[]>;
  touched: Set<string>;
  tracked: ReadonlySet<string>;
};

/**
an empty Seen, nothing read yet
*/
const seenOf = (): Seen => ({
  digests: new Map(),
  dropped: 0,
  gaps: 0,
  generations: new Map(),
  isCaseless: false,
  reaches: new Map(),
  touched: new Set(),
  tracked: new Set(),
});
/**
the Git listing dropped, so the next turn lists again: an index event, a `.gitattributes` change or a gap
*/
const dropListing = (seen: Seen): void => {
  seen.listing = undefined;
  seen.dropped += 1;
};
/**
each name `touched` holds read again from units/ into `ledger`, dropped where its file is gone; the names taken before
the read, so one an event reaches during it is read again next time
*/
const reread = async (
  state: string,
  ledger: Map<string, UnitRecord>,
  touched: Set<string>,
): Promise<void> => {
  const names = [...touched];
  touched.clear();
  const read = await pooled(names, FILES_AT_ONCE, async (name) => {
    const records = await readListed(`${state}/units/${name}`);
    return records.map((record) => [name, record] as const);
  });
  for (const name of names) {
    ledger.delete(name);
  }
  for (const [name, record] of read.flat()) {
    ledger.set(name, record);
  }
};
/**
the whole ledger read into `seen`, `touched` cleared before the read, so a name an event reaches during it is read
again next time; kept only when no gap came during it, which may hide a change the read missed
*/
const readWhole = async (state: string, seen: Seen): Promise<UnitRecord[]> => {
  seen.touched.clear();
  const { gaps } = seen;
  const whole = await all(state);
  if (seen.gaps === gaps) {
    seen.ledger = new Map(whole.map((record) => [recordName(record), record]));
  }
  return whole;
};
/**
the ledger's records: read whole for a plain run, or when `seen` holds none (the run's first read, or after a gap);
else those `seen` holds, the names an event or a write reached since re-read (one gone dropped), the rest kept
*/
const recordsIn = async (state: string, seen?: Seen): Promise<UnitRecord[]> => {
  if (seen === undefined) {
    return all(state);
  }
  const { ledger, touched } = seen;
  if (ledger !== undefined) {
    await reread(state, ledger, touched);
    return ledger.values().toArray();
  }
  return readWhole(state, seen);
};
/**
the ledger watch's event for `name` in units/: a record's file marked to be read again, a part file ignored; one naming
no file is a gap, counted, the ledger read whole next
*/
const ledgerEvent = (seen: Seen, name?: string): void => {
  if (name === undefined) {
    seen.ledger = undefined;
    seen.gaps += 1;
  } else if (name.endsWith('.json')) {
    seen.touched.add(name);
  }
};

// what reading a tracked path answers when it holds no file: gone, its directory now a file, or a directory (a
// submodule, which Git lists as one path), or below a symlink that loops
const GONE = new Set(['EISDIR', 'ELOOP', 'ENOENT', 'ENOTDIR']);
/**
the file at `path`'s bytes, or one NUL, read as binary (nothing to walk), when it holds none (GONE): read at once, never
after an existence check a checkout could delete it behind; any other failure (a file unreadable) thrown
*/
const bytesOf = async (path: string): Promise<Uint8Array> => {
  try {
    return await Bun.file(path).bytes();
  } catch (error) {
    if (Error.isError(error) && 'code' in error && GONE.has(String(error.code))) {
      return new Uint8Array([0]);
    }
    throw error;
  }
};
/**
the text of the symlink at `path`, what Git tracks of one; none for anything else, whose read then tells what it is
*/
const linkOf = async (path: string): Promise<string | undefined> => {
  try {
    return await process.getBuiltinModule('node:fs/promises').readlink(path);
  } catch {
    return undefined;
  }
};
// what a symlink's digest opens with, as no file's does
const LINK = 'link ';
/**
whether `digest` is a symlink's: no unit, its target one of its own where Git tracks it and no concern of the walk's where not
*/
const isLink = (digest: string): boolean => digest.startsWith(LINK);
/**
the digest of what is at `path` now: a symlink's over its own text, never followed, else its content's, empty for none
*/
const readDigest = async (path: string): Promise<string> => {
  const link = await linkOf(path);
  if (link !== undefined) {
    return `${LINK}${sha256(link)}`;
  }
  const bytes = await bytesOf(path);
  return bytes.subarray(0, SNIFF).includes(0) ? '' : sha256(bytes);
};
/**
`path`'s digest, empty when it has nothing to walk (a binary, or a tracked file deleted from the worktree): from `seen`
when it holds one, else read, and kept there unless a change to the path came during the read
*/
const digestOf = async (repository: string, path: string, seen?: Seen): Promise<string> => {
  const cached = seen?.digests.get(path);
  if (cached !== undefined) {
    return cached;
  }
  const generation = seen?.generations.get(path);
  const digest = await readDigest(`${repository}/${path}`);
  if (seen?.generations.get(path) === generation) {
    seen?.digests.set(path, digest);
  }
  return digest;
};
/**
the key `path` is tracked and looked up under: its composed (NFC) form, in lower case where the volume ignores case.
macOS's watch names a path as its bytes lie on disk, decomposed (NFD) when a tool wrote it so and in the case a rename
left, while Git lists it composed and in the case it was added ⁅verified 2026-12-21 · a file written as
`cafe\u0301.ts`: ls-files `café.ts` NFC, its watch event NFD⁆ ⁅verified 2026-12-23 · core.ignorecase true, a.ts moved
to A.ts: ls-files `a.ts`, its watch event `A.ts`⁆
*/
const keyIn = ({ isCaseless }: Pick<Seen, 'isCaseless'>, path: string): string => {
  const composed = path.normalize('NFC');
  return isCaseless ? composed.toLowerCase() : composed;
};
/**
`seen` brought to the tracked `paths` just listed: a digest of a path no longer tracked dropped, and each path and
each directory holding one mapped, by its key (keyIn), to the tracked paths it reaches; `isCaseless`, the repository's
core.ignorecase
*/
const track = (seen: Seen, paths: readonly string[], isCaseless: boolean): void => {
  const tracked = new Set(paths);
  const reaches = Map.groupBy(
    paths.flatMap((path) =>
      path
        .split('/')
        .map((_part, at, parts) => ({ path, reacher: parts.slice(0, at + 1).join('/') })),
    ),
    ({ reacher }) => keyIn({ isCaseless }, reacher),
  );
  Object.assign(seen, {
    digests: new Map(seen.digests.entries().filter(([path]) => tracked.has(path))),
    isCaseless,
    reaches: new Map(reaches.entries().map(([key, each]) => [key, each.map(({ path }) => path)])),
    tracked,
  });
};
/**
whether `name`, a path the watch reported relative to the repository (empty when it named none, a gap), changes what a
turn reads: always a gap or a `.gitattributes`, tracked or not, else when it reaches a tracked path: itself, or the
tracked paths under it as a directory, looked up by its key (keyIn); each it reaches is
forgotten from `seen`, so the next turn reads it again, and the listing with it when the event is a gap or reaches a
`.gitattributes`
*/
const isChanged = (seen: Seen, name: string): boolean => {
  const key = keyIn(seen, name);
  const reached = name === '' ? [...seen.tracked] : (seen.reaches.get(key) ?? []);
  for (const path of reached) {
    seen.digests.delete(path);
    seen.generations.set(path, (seen.generations.get(path) ?? 0) + 1);
  }
  // Git reads a worktree .gitattributes tracked or not, so an untracked one's event drops the listing too
  const isAttributes =
    name === '' || [key, ...reached].some((path) => path.split('/').at(-1) === ATTRIBUTES);
  if (isAttributes) {
    dropListing(seen);
  }
  return isAttributes || reached.length > 0;
};

if (process.env.NODE_ENV === 'test') {
  const { expect, spyOn, test } = await import('bun:test');
  test('a tracked file a checkout deletes after the read began is nothing to walk; a submodule, a path under a file or under a symlink that loops too; an unreadable one throws; a symlink is digested by its own text', async () => {
    // a scratch directory holding a directory, a file, a link to itself and an unreadable file
    const made =
      await Bun.$`root=$(mktemp -d) && cd $root && mkdir sub && echo x > file && ln -s loop loop && echo x > locked && chmod 000 locked && pwd`.text();
    const root = made.trim();
    // there when looked for, gone when read: the existence it reports is the moment before the checkout's delete
    const present = Bun.file(`${root}/file`);
    const file = spyOn(Bun, 'file').mockImplementationOnce(() =>
      Object.assign(Bun.file(`${root}/gone`), { exists: present.exists.bind(present) }),
    );
    const digests = await Promise.all(
      ['gone', 'sub', 'file/x', 'loop/x', 'loop'].map(async (path) => digestOf(root, path)),
    );
    file.mockRestore();
    expect(digests).toEqual(['', '', '', '', `link ${sha256('loop')}`]);
    const locked = await Promise.allSettled([digestOf(root, 'locked')]);
    await Bun.$`chmod 600 ${root}/locked && rm -r ${root}`;
    expect(locked.map((each) => (each.status === 'rejected' ? String(each.reason) : ''))).toEqual([
      `Error: EACCES: permission denied, open '${root}/locked'`,
    ]);
  });
  test('a path in another case reaches a tracked one only where the volume ignores case, a .gitattributes too', () => {
    const reached = [false, true].map((isCaseless) => {
      const seen = seenOf();
      track(seen, ['Lib/a.ts'], isCaseless);
      return ['lib/A.ts', 'LIB', '.GitAttributes', 'Lib/a.ts'].map((name) => isChanged(seen, name));
    });
    expect(reached).toEqual([
      [false, false, false, true],
      [true, true, true, true],
    ]);
  });
  // one file, read next as `body`
  const empty = Bun.file('/dev/null');
  const fileOf = (body: string): Bun.BunFile => {
    const blob = new Blob([body]);
    return Object.assign(empty, {
      bytes: async (): Promise<Uint8Array<ArrayBuffer>> => blob.bytes(),
    });
  };
  test('a file is binary by a NUL in the first 8000 bytes, as Git reads it', async () => {
    const TEXT = 7999;
    const text = 'x'.repeat(TEXT);
    using read = spyOn(Bun, 'file').mockReturnValueOnce(fileOf(`${text}\0`));
    expect(await digestOf('/', 'any')).toBe('');
    read.mockReturnValueOnce(fileOf(`${text}x\0`));
    expect(await digestOf('/', 'any')).toBe(sha256(`${text}x\0`));
  });
  test('a digest whose file changed during its read is not kept, so the next turn reads it again', async () => {
    const seen = seenOf();
    track(seen, ['a.ts'], false);
    const read = spyOn(Bun, 'file').mockImplementationOnce(() => {
      isChanged(seen, 'a.ts');
      return fileOf('before');
    });
    expect(await digestOf('/', 'a.ts', seen)).toBe(sha256('before'));
    read.mockRestore();
    expect(seen.digests.size).toBe(0);
  });
  test('a record an event names while the ledger is read is read again next time, whether the read is of the whole or of what was touched', async () => {
    const root = await Bun.$`root=$(mktemp -d) && mkdir $root/units && echo $root`.text();
    const [state, seen] = [root.trim(), seenOf()];
    const touchedIn = async (name: string): Promise<string[]> => {
      const reading = recordsIn(state, seen);
      ledgerEvent(seen, name);
      await reading;
      return [...seen.touched];
    };
    expect(await touchedIn('whole.json')).toEqual(['whole.json']);
    expect(await touchedIn('touched.json')).toEqual(['touched.json']);
    await Bun.$`rm -r ${state}`;
  });
  test("a digest goes with its path; the listing goes with a gap or a directory's .gitattributes, and with no other event", () => {
    const seen = seenOf();
    track(seen, ['lib/.gitattributes', 'lib/a.ts', 'past', 'src/a.ts'], false);
    const listing = { marked: new Set<string>(), paths: [] };
    const listed = ['src', 'lib', ''].map((name) => {
      seen.listing = listing;
      return isChanged(seen, name) && seen.listing === listing;
    });
    expect(listed).toEqual([true, false, false]);
    seen.digests.set('past', 'd').set('inside', '');
    track(seen, ['past'], false);
    expect(seen.digests).toEqual(new Map([['past', 'd']]));
  });
  test("--forever's watch costs an event what it reaches: an untracked path, a tracked file or a directory looked up, never the tracked set scanned", () => {
    const FILES = 10_000;
    const paths = Array.from({ length: FILES }, (_unused, at) => `src/${at % 2}/f${at}.ts`);
    const seen = seenOf();
    track(seen, paths, false);
    Object.assign(seen, {
      digests: new Map(paths.map((path) => [path, 'd'])),
      listing: { marked: new Set(), paths },
    });
    // told each time the tracked set is listed, as a scan per event would list it
    using listed = spyOn(seen.tracked, Symbol.iterator);
    // the index is no tracked path, so its event forgets nothing here: forever.ts's own watch of the Git directory wakes the turn that lists what it tracks
    expect([
      isChanged(seen, '.git/index'),
      isChanged(seen, 'node_modules/x/y.js'),
      isChanged(seen, 'src/0/f0.ts'),
      isChanged(seen, 'src/1'),
    ]).toEqual([false, false, true, true]);
    expect([listed.mock.calls.length, seen.digests.size, seen.digests.has('src/0/f2.ts')]).toEqual([
      0,
      FILES / 2 - 1,
      true,
    ]);
    // an event naming no path forgets every digest, a gap re-derived from the tree: the one scan
    expect([
      isChanged(seen, ''),
      listed.mock.calls.length,
      seen.digests.size,
      seen.generations.get('src/0/f0.ts'),
      seen.listing,
    ]).toEqual([true, 1, 0, 2, undefined]);
  });
}

export {
  type Listing,
  type Seen,
  bytesOf,
  digestOf,
  dropListing,
  isChanged,
  isLink,
  keyIn,
  ledgerEvent,
  recordsIn,
  seenOf,
  track,
};
