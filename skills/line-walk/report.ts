// report: the open proposals across the ledger (no verdict yet), in the ladder's ranks — walks first, then structure,
// then the rungs top down, then what a rung or walk the ladder no longer has left — each named `<n>@<id>` as --verdict takes it, numbered within its unit and its identity's
// prefix beside the number, so a re-walk that renumbers the unit is caught; units in code-unit order, so the same
// ledger prints the same bytes.
import type { Io } from './context';
import { type Finding, type UnitRecord, all, identityOf } from './ledger';
import { nameOf, shown } from './shown';
import { byCodeUnit } from './units';

// the identity's hex a reference shows: one in four billion collides within a unit
const IDENTITY_SHOWN = 8;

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
a finding's rung, line and change in one phrase, the walker's text shown escaped
*/
const lineOf = ({ line, proposal, rung, what }: Finding): string =>
  `[${rung}] ${line === undefined ? '' : `${line} `}${shown(what)} → ${shown(proposal)}`;

const report = async (state: string, ranks: readonly string[], io: Io): Promise<number> => {
  // a rung or walk the ladder no longer has after all it has
  const rankOf = ({ finding: { rung } }: Numbered): number =>
    ranks.includes(rung) ? ranks.indexOf(rung) : ranks.length;
  // a rank's findings stay in `numbered`'s order, by unit then number: the sort is stable
  const open = numbered(await all(state))
    .filter(({ finding }) => finding.verdict === undefined)
    .toSorted((left, right) => rankOf(left) - rankOf(right));
  const units = new Set(open.map(({ record }) => record.unit));
  // a focus record's findings are on its focus alone, so their rung is the focus
  const rows = open.map(
    ({ finding, number, record }) =>
      `${nameOf(record.unit)} #${refOf(number, finding)} ${lineOf(finding)} (${shown(finding.why)})\n`,
  );
  const next =
    open.length === 0
      ? ''
      : 'next: walk.ts <repo> --verdict <unit> <n>@<id> accept|reject "<reason>" | dup <unit> <m>@<id>\n';
  io.stdout(`proposals ${open.length} · ${units.size} units\n${rows.join('')}${next}`);
  return 0;
};

export { type Numbered, lineOf, numbered, refOf, report };
