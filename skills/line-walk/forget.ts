// forget: the open records of units that left the tree, removed, said when they held open proposals; one judged, or that may hold a fault, stays.
import type { Context } from './context';
import { keptOf } from './kept';
import { type UnitRecord, claimed, forgetOpen, isKept, recordName } from './ledger';
import { pooled } from './pool';
import { nameOf } from './shown';
import { type Listed, reachOf } from './units';

/**
the records a pass forgets: those of units this run's scopes reach that are not `listed` (Git lists no such path, nor a
path under it, and it is no walk of the run, nor one the ladder no longer has) and that Git, asked again, holds nowhere else (kept.ts), but one
kept past its unit (isKept), so neither claimed nor read again each pass
*/
const goneOf = async (
  listed: ReadonlySet<string>,
  records: readonly UnitRecord[],
  context: Listed,
): Promise<UnitRecord[]> => {
  const isReached = reachOf(context);
  const missed = records.filter(
    (record) => !listed.has(record.unit) && isReached(record) && !isKept(record),
  );
  if (missed.length === 0) {
    return missed;
  }
  const kept = await keptOf(new Set(missed.map(({ unit }) => unit)), context);
  return missed.filter(({ unit }) => !kept.has(unit));
};
/**
the records goneOf finds, forgotten, each unit's under its claim, and each record's open proposals told, so none goes
unsaid (a unit with none goes silently); a tracked path read as nothing (gone from the worktree a moment, mid-save) is not forgotten
*/
const forgetGone = async (
  listed: ReadonlySet<string>,
  records: readonly UnitRecord[],
  context: Listed & Pick<Context, 'jobs' | 'state'>,
): Promise<ReadonlySet<UnitRecord>> => {
  const { io, seen, state } = context;
  const gone = Map.groupBy(await goneOf(listed, records, context), ({ unit }) => unit);
  const forgotten = new Set<UnitRecord>();
  // --jobs claims at once, each unit's records one at a time, so a wide ledger holds a bounded count of descriptors
  await pooled([...gone], context.jobs, async ([unit, stored]) =>
    claimed(state, unit, async () => {
      const counts = await pooled(stored, 1, async (record) => {
        seen?.touched.add(recordName(record));
        const open = await forgetOpen(state, record);
        return open === undefined ? 0 : (forgotten.add(record), open);
      });
      const count = counts.reduce((sum, each) => sum + each);
      if (count > 0) {
        io.stdout(`forgot ${nameOf(unit)}: ${count} open proposals, its unit left the tree\n`);
      }
    }),
  );
  return forgotten;
};

export { forgetGone, goneOf };
