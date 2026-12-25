// repeat: what a unit's repeat walk may show: a fault anywhere, structure only in code changed since the walk before, no
// wording. The driver holds the rest back here, whatever the brief told the walker. A first walk, and one on a rung the
// unit was never asked, shows all it finds, and a text once judged a fault is shown whatever its walker calls it now and
// wherever its line moved. What changed is told line by line from the tree of the round the unit was last walked in
// (rounds.ts), a walk's across every file that changed; when that is not known, a repeat walk shows faults alone. A
// deepening is part of the plain walk it follows: it shows what that one might.
import type { Context } from './context';
import { type Finding, type UnitRecord, identityOf, isBlocking, judgedOf } from './ledger';
import { FILES_AT_ONCE, pooled } from './pool';
import { type Place, type Round, linesAt, placeOf } from './rounds';
import { nameOf } from './shown';
import { type Unit, pathOf } from './units';

// how many changed places a brief names, the rest counted
const NAMED = 50;
// cited lines are changed code when one in this many of them changed: one line does not free a whole file
const SHARE = 4;
/**
what changed since the walk before: by file, how many lines it has and the numbers of those changed, none when they are not known, and `was`, the tree then; `unknown` when that is not
*/
type Since =
  | 'unknown'
  | {
      changed: ReadonlyMap<string, { count: number; lines?: readonly number[] }>;
      was: Round['tree'];
    };
type Before = {
  // the unit's records, as the walk found them
  records: readonly UnitRecord[];
  rounds: readonly Round[];
  // each file's digest now
  tree: ReadonlyMap<string, string>;
};

/**
the numbers of `now`'s lines that are not `was`'s, and of the two around lines taken out with none put in their place
*/
const freshIn = (was: readonly string[], now: readonly string[]): number[] => {
  // `cuts`: the line before each place lines were only taken out; what replaces lines comes before them in a diff ⁅measured 2026-12-25 · Bun 1.5.0, 200,000 random pairs⁆
  const [cuts, fresh] = [new Set<number>(), new Set<number>()];
  const at = { line: 0 };
  for (const [side] of process.getBuiltinModule('node:util').diff(now, was)) {
    at.line += side === -1 ? 0 : 1;
    if (side === 1) {
      fresh.add(at.line);
    } else if (side === -1 && !fresh.has(at.line)) {
      cuts.add(at.line);
    }
  }
  const around = cuts.values().flatMap((cut) => [Math.max(1, cut), Math.min(now.length, cut + 1)]);
  return [...fresh.union(new Set(around))].toSorted((left, right) => left - right);
};
/**
the round a walk of the unit whose plain record is `plain` is a repeat of, 0 when that record names none; nothing for a first walk: the unit
has no record, or none that ever answered. A deepening's is the plain walk's own, kept as it was walked
*/
const baseOf = (plain?: UnitRecord, focus?: string): number | undefined => {
  const { error, round, since } = plain ?? {};
  if (plain === undefined || (error !== undefined && round === undefined)) {
    return undefined;
  }
  return focus === undefined || round === undefined ? (round ?? 0) : since;
};
/**
what changed since `unit` was walked in the round numbered `base`; nothing for a first walk, which has none
*/
const sinceOf = async (
  { kind, unit }: Unit,
  { base, rounds, tree }: Omit<Before, 'records'> & { base?: number },
  { repository }: Pick<Context, 'repository'>,
): Promise<Since | undefined> => {
  if (base === undefined) {
    return undefined;
  }
  const was = rounds.find(({ number }) => number === base)?.tree;
  if (was === undefined) {
    return 'unknown';
  }
  const paths = kind === 'file' ? [pathOf(unit)] : tree.keys().toArray();
  const changed = paths.filter((path) => was.get(path)?.digest !== tree.get(path));
  const read = await pooled(changed, FILES_AT_ONCE, async (path) => {
    // a new file has none of its lines from before
    const { lines } = was.get(path) ?? { lines: '' };
    const now = await linesAt(`${repository}/${path}`);
    // one whose lines were not kept, then or now, too long or a symlink, tells none of them
    const isKnown = lines !== undefined && now !== undefined;
    const fresh = isKnown ? freshIn(lines.split(' '), now) : undefined;
    return [path, { count: now?.length ?? 0, lines: fresh }] as const;
  });
  return { changed: new Map(read), was };
};
/**
the places `finding` of `unit` cites: its `paths`, and for a file unit its own lines, the whole file when it names neither
*/
const placesIn = ({ end, line, paths = [] }: Finding, { kind, unit }: Unit): Place[] => {
  const cited = paths.map((path) => placeOf(path));
  const isOwn = kind === 'file' && (line !== undefined || cited.length === 0);
  const own = { path: pathOf(unit), runs: [{ first: line ?? 1, last: end ?? line }] };
  return isOwn ? [own, ...cited] : cited;
};
/**
whether `places` are changed code: of all the lines they cite, each once, in either order and within its file, one in SHARE changed
*/
const isTouching = (
  places: readonly Place[],
  { changed, was }: Exclude<Since, 'unknown'>,
): boolean => {
  const cited = new Map(
    places.flatMap(({ path, runs }) => {
      const { count = was.get(path)?.lines?.split(' ').length ?? 0, lines } =
        changed.get(path) ?? {};
      const fresh = new Set(lines);
      return runs.flatMap(({ first, last = count }) => {
        const [low, high] = [Math.min(first, last), Math.min(Math.max(first, last), count)];
        return Array.from({ length: high - low + 1 }, (_unused, at) => {
          const number = low + at;
          return [`${path}:${number}`, fresh.has(number)] as const;
        });
      });
    }),
  );
  const fresh = cited.values().filter(Boolean).toArray().length;
  return fresh > 0 && fresh * SHARE >= cited.size;
};
/**
sorted `numbers` as runs: `3-5`, `9`
*/
const runsOf = (numbers: readonly number[]): string[] => {
  const ends = numbers.filter((each, at) => numbers[at + 1] !== each + 1);
  return numbers
    .filter((each, at) => numbers[at - 1] !== each - 1)
    .map((first, at) => (first === ends[at] ? `${first}` : `${first}-${ends[at]}`));
};
/**
the changed lines as a brief names them, the first NAMED
*/
const placesOf = (since: Since): string => {
  if (since === 'unknown') {
    return since;
  }
  const places = [...since.changed].flatMap(([path, { lines }]) =>
    (lines === undefined ? ['unknown'] : runsOf(lines)).map((run) => `${nameOf(path)}:${run}`),
  );
  const more = places.length > NAMED ? [`${places.length - NAMED} more`] : [];
  return [...places.slice(0, NAMED), ...more].join(', ') || 'none';
};
/**
`finding`'s text whatever its line, which moves
*/
const textOf = (finding: Finding): string => identityOf({ ...finding, line: undefined });
/**
the rule of `unit`'s next walk, under `focus` when given: `told`, what its brief says of it, none for a first walk, and `ruled`, a walk's
findings with those it holds back marked so. A place it cites in no file of the tree cannot be told changed or not, so it holds nothing back for it
*/
const repeatOf = async (
  unit: Unit,
  { focus, records, ...before }: Before & { focus?: string },
  context: Pick<Context, 'repository'>,
): Promise<{ ruled: (findings: readonly Finding[]) => Finding[]; told: string }> => {
  const plain = records.find((record) => record.focus === undefined);
  const since = await sinceOf(unit, { ...before, base: baseOf(plain, focus) }, context);
  if (since === undefined) {
    return { ruled: (findings) => [...findings], told: '' };
  }
  const gained = unit.rungs.filter((rung) => plain?.rungs?.includes(rung) === false);
  const faults = new Set(
    judgedOf(records)
      .values()
      .filter((each) => isBlocking(each))
      .map((each) => textOf(each)),
  );
  const isChanged = (finding: Finding): boolean => {
    const places = placesIn(finding, unit);
    return (
      since !== 'unknown' &&
      (places.some(({ path }) => !before.tree.has(path)) || isTouching(places, since))
    );
  };
  const isHeld = (finding: Finding): boolean =>
    !isBlocking(finding) &&
    !gained.includes(finding.rung) &&
    !faults.has(textOf(finding)) &&
    (finding.weight === 'wording' || !isChanged(finding));
  const first =
    gained.length > 0 ? ` But on ${gained.join(', ')}, not asked before, propose all.` : '';
  return {
    ruled: (findings) =>
      Array.from(findings, (finding) => ({ ...finding, held: isHeld(finding) || undefined })),
    told: `\n\nThis unit was walked before. Propose every fault, wherever it is; structure only on the lines changed since; no wording.${first} The driver holds back the rest. Lines changed since: ${placesOf(since)}.`,
  };
};

export { baseOf, repeatOf };
