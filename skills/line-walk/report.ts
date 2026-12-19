// report: the open proposals across the ledger (no verdict yet), in the ladder's ranks — walks first, then structure,
// then the rungs top down — each numbered within its unit as --verdict takes it; units in code-unit order, so the same
// ledger prints the same bytes.
import type { Io } from './context';
import { type Finding, type UnitRecord, all } from './ledger';
import { byCodeUnit } from './units';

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
    ({ finding: { line, proposal, rung, what, why }, number, record }) =>
      `${record.unit} #${number} [${rung}] ${line === undefined ? '' : `${line} `}${what} → ${proposal} (${why})\n`,
  );
  const next =
    open.length === 0 ? '' : 'next: walk.ts <repo> --verdict <unit> <n> accept|reject "<reason>"\n';
  io.stdout(`proposals ${open.length} · ${units.size} units\n${rows.join('')}${next}`);
  return 0;
};

export { numbered, report };
