// deepen: one --forever round, the fixed point then one batch of the search past it. Each unit whose plain walk stands
// clean at its digest has its foci (a file's rungs, a directory's `directory`, a walk's walk, then `structure` for
// files and directories); a batch takes the next focus not walked at its digest of the oldest units first (by their
// plain record's write count, then the pass's order), one per unit since a walk holds its unit's claim, at most --jobs,
// and walks each with the unit's earlier findings and judged history. A round that finds nothing to deepen is idle, said once.
import type { Context } from './context';
import { type UnitRecord, all, latestOf } from './ledger';
import { type Tally, isFresh, tallyOf, walkStale } from './pass';
import { settle } from './settle';
import { type Unit, fociOf, unitsOf } from './units';

/**
one batch: the picks walked at once
*/
const batchOf = async (context: Context): Promise<Tally> => {
  const { errored, jobs, state, writes } = context;
  const [units, records] = await Promise.all([unitsOf(context), all(state)]);
  writes.count = Math.max(writes.count, latestOf(records));
  const byUnit = Map.groupBy(records, ({ unit }) => unit);
  const recordOf = (unit: Unit, focus?: string): UnitRecord | undefined =>
    byUnit.get(unit.unit)?.find((record) => record.focus === focus);
  const writtenOf = (unit: Unit): number => recordOf(unit)?.written ?? 0;
  const picks = units
    .filter((unit) => recordOf(unit)?.digest === unit.digest && recordOf(unit)?.error === undefined)
    .toSorted((left, right) => writtenOf(left) - writtenOf(right))
    .map((unit) => ({
      name: fociOf(unit).find((focus) => !isFresh(recordOf(unit, focus), unit, { errored, focus })),
      unit,
    }))
    .filter((pick): pick is { name: string; unit: Unit } => pick.name !== undefined)
    .slice(0, jobs);
  const outcomes = await Promise.all(
    picks.map(async ({ name, unit }) => walkStale(unit, context, name)),
  );
  return tallyOf(outcomes);
};

/**
the round's code, a deepening error making it 1, and whether it is idle; `idle` is the code a quiet settle keeps,
`isIdle` whether the round before was idle
*/
const deepen = async (
  context: Context,
  { idle, isIdle }: { idle?: number; isIdle: boolean },
): Promise<{ code: number; isIdle: boolean }> => {
  const code = await settle(context, idle);
  const { attempted, errors } = await batchOf(context);
  if (attempted === 0 && !isIdle) {
    context.io.stdout('idle: nothing left to deepen\n');
  }
  return { code: errors > 0 ? 1 : code, isIdle: attempted === 0 };
};

export { deepen };
