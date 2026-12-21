// report: the open proposals across the ledger (no verdict yet), in the ladder's ranks — walks first, then structure,
// then the rungs top down — each named `<n>@<id>` as --verdict takes it, numbered within its unit and its identity's
// prefix beside the number, so a re-walk that renumbers the unit is caught; units in code-unit order, so the same
// ledger prints the same bytes.
import type { Io } from './context';
import { type Finding, type UnitRecord, all, identityOf } from './ledger';
import { byCodeUnit } from './units';

// the identity's hex a reference shows: one in four billion collides within a unit
const IDENTITY_SHOWN = 8;
// a `\uXXXX` escape's radix and digits
const HEX = 16;
const UNICODE_DIGITS = 4;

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
a walker's `text` as one JSON string, so a newline or terminal escape it wrote can neither fake a row nor drive the
terminal: JSON escapes the C0 controls, and DEL, the C1 controls (CSI among them) and the two Unicode line breaks are
escaped beside them
*/
const shown = (text: string): string =>
  JSON.stringify(text).replaceAll(
    /[\u{7F}-\u{9F}\u{2028}\u{2029}]/gu,
    (char) => `\\u${(char.codePointAt(0) ?? 0).toString(HEX).padStart(UNICODE_DIGITS, '0')}`,
  );
/**
a unit's name as every driver line prints it: as is, unless JSON would escape any of it (a newline, a terminal escape, a quote),
then shown, quoted
*/
const nameOf = (unit: string): string => {
  const quoted = shown(unit);
  return quoted === `"${unit}"` ? unit : quoted;
};
/**
a finding's rung, line and change in one phrase, the walker's text shown escaped
*/
const lineOf = ({ line, proposal, rung, what }: Finding): string =>
  `[${rung}] ${line === undefined ? '' : `${line} `}${shown(what)} → ${shown(proposal)}`;

const report = async (state: string, ranks: readonly string[], io: Io): Promise<number> => {
  const open = numbered(await all(state))
    .filter(({ finding }) => finding.verdict === undefined)
    .toSorted(
      (left, right) =>
        ranks.indexOf(left.finding.rung) - ranks.indexOf(right.finding.rung) ||
        byCodeUnit(left.record.unit, right.record.unit) ||
        left.number - right.number,
    );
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

export { type Numbered, lineOf, nameOf, numbered, refOf, report };
