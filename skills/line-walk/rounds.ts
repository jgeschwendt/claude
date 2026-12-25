// rounds: rounds/<n>.json in the ledger, what each round is of: its scopes and the tree as it began (begin.ts), every file's
// digest and lines; and <n>.landed beside it once a fault landed while it was its scopes' newest
// (verdict.ts). A record names the round that walked it. How a round stands is never stored (standing.ts).
import { type Infer, list, object, optional, string } from 'verax';
import { type UnitRecord, readThere, sha256 } from './ledger';
import { pooled } from './pool';
import { bytesOf } from './seen';
import { type Unit, walkNameOf } from './units';

// a line's hash as a round keeps it: two lines in 2^48 read as one
const HEX = 12;
// a file longer than this keeps no lines, so a round's file stays bounded: which of them changed is then not known
const MOST_LINES = 20_000;
const fileShape = object({ digest: string(), lines: optional(string()), path: string() });
const roundShape = object({ scopes: list(string()), tree: list(fileShape) });
/**
`hasLanded`, whether a fault landed since it began, so only a later one can settle; `tree`, each file by its path, its `lines` one hash each, joined by spaces; none kept for a symlink or a file past MOST_LINES
*/
type Round = {
  hasLanded: boolean;
  number: number;
  scopes: readonly string[];
  tree: ReadonlyMap<string, Pick<Infer<typeof fileShape>, 'digest' | 'lines'>>;
};

/**
the lines of the file at `path`, each its hash's start, a CRLF read as LF; none past MOST_LINES
*/
const linesAt = async (path: string): Promise<string[] | undefined> => {
  const lines = Buffer.from(await bytesOf(path))
    .toString()
    .split(/\r?\n/u);
  return lines.length > MOST_LINES ? undefined : lines.map((line) => sha256(line).slice(0, HEX));
};
/**
every round in the ledger. One is never rewritten, so `known`, a run's own, keeps those read before
*/
const roundsIn = async (state: string, known = new Map<string, Round>()): Promise<Round[]> => {
  const directory = `${state}/rounds`;
  const glob = new Bun.Glob('*.{json,landed}');
  const files = new Set(await Array.fromAsync(glob.scan({ cwd: directory })));
  const names = [...files].filter((name) => name.endsWith('.json'));
  const unread = names.filter((name) => !known.has(name));
  // one at a time: each holds a whole tree's lines
  await pooled(unread, 1, async (name) => {
    const [round] = await readThere(`${directory}/${name}`, roundShape);
    const number = Number(name.slice(0, name.indexOf('.')));
    const tree = (round?.tree ?? []).map(({ path, ...kept }) => [path, kept] as const);
    if (round !== undefined) {
      known.set(name, { hasLanded: false, number, scopes: round.scopes, tree: new Map(tree) });
    }
  });
  return Array.from(
    names.flatMap((name) => known.get(name) ?? []),
    (round) => ({ ...round, hasLanded: files.has(`${round.number}.landed`) }),
  );
};
/**
the newest of `rounds` for each scopes, by their name in a walk's
*/
const newestOf = (rounds: readonly Round[]): ReadonlyMap<string, Round> => {
  const oldest = rounds.toSorted((left, right) => left.number - right.number);
  return new Map(oldest.map((round) => [walkNameOf('', round.scopes), round]));
};
/**
whether `stored`, `unit`'s plain record, is of round `number`: walked clean in it or since, whatever scopes that walk had, asked every
rung the unit has now, so a rung the ladder gains reaches it (a record that names none, from before they were kept, is
read as asked them all); a directory, whenever it was walked
*/
const isWalked = (stored: UnitRecord | undefined, { kind, rungs }: Unit, number: number): boolean =>
  stored !== undefined &&
  stored.error === undefined &&
  rungs.every((rung) => stored.rungs?.includes(rung) ?? true) &&
  (kind === 'directory' || (stored.round ?? 0) >= number);
// a cited place: its file from the repository's top, and its runs of lines, the first with no last when the file is named alone
type Place = { path: string; runs: readonly { first: number; last?: number }[] };
/**
the place `cited` names, `<file>:<first>-<last>`, its runs one or more (`a.ts:1-2,5`), as walkers write it: in backticks, after
a `#`, its lines as `L1`. One written any other way is all path, so no file's
*/
const placeOf = (cited: string): Place => {
  const { lines, path = cited } =
    /^[\s`]*(?:\.\/)*(?<path>.+?)(?:[:#](?<lines>L?\d+(?:(?:[-\u{2013}]|, ?)L?\d+)*))?[\s`]*$/u.exec(
      cited,
    )?.groups ?? {};
  const runs = lines?.split(',').map((run) => {
    const [first = 1, last = first] = run.match(/\d+/gu)?.map(Number) ?? [];
    return { first, last };
  });
  return { path, runs: runs ?? [{ first: 1 }] };
};

export { type Place, type Round, isWalked, linesAt, newestOf, placeOf, roundsIn };
