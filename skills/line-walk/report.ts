// report: how the newest round of each scopes stands (rounds.ts), then the open proposals across the ledger (no verdict
// yet), or with --held those a repeat walk held back in their place, then the accepted faults still to land; each list in the
// ladder's ranks — walks first, then the rungs top down, then what a rung or walk the ladder no longer has left — and each
// finding named `<n>@<id>` as --verdict takes it, numbered within its unit and its identity's prefix beside the
// number, so a re-walk that renumbers the unit is caught; units in code-unit order, so the same ledger prints the same bytes.
import type { Context } from './context';
import { type Finding, type UnitRecord, all, identityOf, isBack, isOpen } from './ledger';
import { newestOf, roundsIn } from './rounds';
import { nameOf, shown } from './shown';
import { isToLand, standingLineOf, standingOf } from './standing';
import { byCodeUnit, unitsOf } from './units';

// the identity's hex a reference shows: one in four billion collides within a unit
const IDENTITY_SHOWN = 8;
// what follows each list
const JUDGE =
  'next: walk.ts <repo> --verdict <unit> <n>@<id> accept|reject "<reason>" | dup <unit> <m>@<id>\n';
const LAND = 'next: walk.ts <repo> --verdict <unit> <n>@<id> landed, each once its fix is in\n';

type Numbered = { at: number; finding: Finding; number: number; record: UnitRecord };

/**
every finding of `records` numbered within its unit: the plain walk's first, then each focus's by its write count, so a
focus walked later numbers after every finding already listed; `at` is its index in its record
*/
const numbered = (records: readonly UnitRecord[]): Numbered[] => {
  const counts = new Map<string, number>();
  return records
    .toSorted(
      (left, right) =>
        byCodeUnit(left.unit, right.unit) ||
        Number(left.focus !== undefined) - Number(right.focus !== undefined) ||
        (left.written ?? 0) - (right.written ?? 0) ||
        byCodeUnit(left.focus ?? '', right.focus ?? ''),
    )
    .flatMap((record) =>
      record.findings.map((finding, at) => {
        const number = (counts.get(record.unit) ?? 0) + 1;
        counts.set(record.unit, number);
        return { at, finding, number, record };
      }),
    );
};

/**
a finding as --verdict names it: `<number>@<the first IDENTITY_SHOWN hex of its identity>`
*/
const refOf = (number: number, finding: Finding): string =>
  `${number}@${identityOf(finding).slice(0, IDENTITY_SHOWN)}`;
/**
a finding's rung, weight (none from before walks weighed), place and change in one phrase, the walker's text shown escaped
*/
const lineOf = ({ end, line, paths, proposal, rung, ...finding }: Finding): string => {
  const { weight, weighed = weight, what } = finding;
  const lines = line === undefined || end === undefined || end === line ? line : `${line}-${end}`;
  const at = [weighed, lines, ...(paths ?? []).map((path) => nameOf(path))];
  const said = at.filter((each) => each !== undefined).map((each) => `${each} `);
  return `[${rung}] ${said.join('')}${shown(what)} → ${shown(proposal)}`;
};
/**
`listed` in `ranks`' order as the report's rows, a fault's witness after its why
*/
const rowsOf = (listed: readonly Numbered[], ranks: readonly string[]): string => {
  // a rung or walk the ladder no longer has after all it has
  const rankOf = ({ finding: { rung } }: Numbered): number =>
    ranks.includes(rung) ? ranks.indexOf(rung) : ranks.length;
  // a rank's findings stay in `numbered`'s order, by unit then number: the sort is stable
  return listed
    .toSorted((left, right) => rankOf(left) - rankOf(right))
    .map(({ finding, number, record }) => {
      const { why, witness } = finding;
      const seen = witness === undefined ? '' : ` witness ${shown(witness)}`;
      return `${nameOf(record.unit)} #${refOf(number, finding)} ${lineOf(finding)} (${shown(why)})${seen}\n`;
    })
    .join('');
};
// what a report or a verdict is made with
type Reported = Omit<Parameters<typeof unitsOf>[0], 'scopes'> & Pick<Context, 'state'>;

const report = async (context: Reported, isHeld: boolean): Promise<number> => {
  const { ranks } = context.ladder;
  const records = await all(context.state);
  const findings = numbered(records);
  const listed = findings.filter(({ finding }) => (isHeld ? isBack(finding) : isOpen(finding)));
  const units = new Set(listed.map(({ record }) => record.unit));
  const landing = findings.filter(({ finding }) => isToLand(finding));
  const newest = newestOf(await roundsIn(context.state));
  // how each stands on the tree now
  const lines = newest.values().map(async (round) => {
    const now = await unitsOf({ ...context, scopes: round.scopes });
    return standingLineOf(standingOf(round, records, now));
  });
  context.io.stdout(
    [
      `${isHeld ? 'held' : 'proposals'} ${listed.length} · ${units.size} units\n`,
      ...(await Promise.all(lines)),
      rowsOf(listed, ranks),
      listed.length > 0 ? JUDGE : '',
      landing.length > 0 ? `to land ${landing.length}\n${rowsOf(landing, ranks)}${LAND}` : '',
    ].join(''),
  );
  return 0;
};

export { type Numbered, type Reported, lineOf, numbered, refOf, report };
