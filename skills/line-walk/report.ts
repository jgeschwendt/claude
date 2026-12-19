// report: the open proposals across the ledger (no verdict yet), in the ladder's ranks — walks first, then the rungs
// top down — each numbered within its unit as --verdict takes it; units in code-unit order, so the same ledger prints
// the same bytes.
import type { Io } from './context';
import { all } from './ledger';
import { byCodeUnit } from './units';

const report = async (state: string, ranks: readonly string[], io: Io): Promise<number> => {
  const records = await all(state);
  const open = records
    .flatMap(({ findings, unit }) =>
      findings.map((finding, at) => ({ ...finding, number: at + 1, unit })),
    )
    .filter(({ verdict }) => verdict === undefined)
    .toSorted(
      (left, right) =>
        ranks.indexOf(left.rung) - ranks.indexOf(right.rung) ||
        byCodeUnit(left.unit, right.unit) ||
        left.number - right.number,
    );
  const units = new Set(open.map(({ unit }) => unit));
  const rows = open.map(
    ({ line, number, proposal, rung, unit, what, why }) =>
      `${unit} #${number} [${rung}] ${line === undefined ? '' : `${line} `}${what} → ${proposal} (${why})\n`,
  );
  const next =
    open.length === 0 ? '' : 'next: walk.ts <repo> --verdict <unit> <n> accept|reject "<reason>"\n';
  io.stdout(`proposals ${open.length} · ${units.size} units\n${rows.join('')}${next}`);
  return 0;
};

export { report };
