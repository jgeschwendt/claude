// deepen: one --forever round, the fixed point then one batch of the search past it. Each unit whose plain walk stands
// clean at its digest has its foci (a file's rungs, a directory's `directory`, a walk's walk, then `structure` for
// files and directories); a batch takes the next focus not walked at its digest of the oldest units first (by their
// plain record's write count, then the pass's order) whose stale record holds no open proposal (pass.ts), one per unit
// since a walk holds its unit's claim, at most --jobs,
// and walks each with the unit's earlier findings and judged history. A round that walks nothing rests, said once:
// held when a pick was claimed elsewhere, idle when nothing is left to deepen, empty when no file is left to walk.
import type { Context } from './context';
import type { UnitRecord } from './ledger';
import { type Tally, isFresh, isLeftOpen, tallyOf, walkStale } from './pass';
import { recordsIn } from './seen';
import { settle } from './settle';
import { type Unit, fociOf, unitsOf } from './units';

/**
one batch: the picks walked at once
*/
const batchOf = async (context: Context): Promise<Tally> => {
  const { errored, jobs, seen, state } = context;
  // the listing and the ledger as the settle before left them in --forever's Seen, re-read where an event reached
  const [{ units }, records] = await Promise.all([unitsOf(context), recordsIn(state, seen)]);
  const byUnit = Map.groupBy(records, ({ unit }) => unit);
  const recordOf = (unit: Unit, focus?: string): UnitRecord | undefined =>
    byUnit.get(unit.unit)?.find((record) => record.focus === focus);
  const writtenOf = (unit: Unit): number => recordOf(unit)?.written ?? 0;
  const picks = units
    .filter((unit) => recordOf(unit)?.digest === unit.digest && recordOf(unit)?.error === undefined)
    .toSorted((left, right) => writtenOf(left) - writtenOf(right))
    .map((unit) => ({
      name: fociOf(unit).find((focus) => {
        const stored = recordOf(unit, focus);
        return !isFresh(stored, unit, { errored, focus }) && !isLeftOpen(stored, context);
      }),
      unit,
    }))
    .filter((pick): pick is { name: string; unit: Unit } => pick.name !== undefined)
    .slice(0, jobs);
  const outcomes = await Promise.all(
    picks.map(async ({ name, unit }) =>
      walkStale(unit, context, { focus: name, known: byUnit.get(unit.unit) }),
    ),
  );
  return tallyOf(outcomes);
};

/**
how a round left the search: `go`, it walked, so the next follows at once; `held`, its batch walked nothing yet a unit or a
pick was claimed elsewhere or found walked under its claim, retried at the next wake (a ledger change: the holder's
record) or within a minute (a holder gone without one, forever.ts); `idle`, nothing left to deepen; `empty`, no file
left under the scopes to walk at all, until one is tracked or read there again
*/
type Rest = 'empty' | 'go' | 'held' | 'idle';
// what a round says once on coming to rest, each a line
const SAID: Readonly<Record<Exclude<Rest, 'go'>, (tally: Tally) => string>> = {
  empty: () => 'idle: no file is left under the scopes, nothing walked until one is\n',
  held: ({ held }) =>
    `held: ${held} claimed elsewhere, retried at the next ledger change or within a minute\n`,
  idle: () => 'idle: nothing left to deepen\n',
};
const restOf = ({ attempted, held }: Tally): Rest => {
  if (attempted > 0) {
    return 'go';
  }
  return held > 0 ? 'held' : 'idle';
};

/**
the round's code, a deepening error making it 1, and how it rested; `idle` is the code a quiet settle keeps, `rest`
how the round before rested, so a rest is said once. Once --forever's end has come its batch walks nothing (pass.ts)
and says nothing
*/
const deepen = async (
  context: Context,
  { idle, rest }: { idle?: number; rest: Rest },
): Promise<{ code: number; rest: Rest }> => {
  // --forever's own end or the run's stop signal: neither leaves the round at rest
  const isEnded = (): boolean =>
    context.bound?.isEnded() === true || context.io.signal?.aborted === true;
  const settled = await settle(context, idle);
  const batch = await batchOf(context);
  // a unit the settle found claimed elsewhere holds the round as a pick of the batch does, and one a rival walked since
  // the ledger was read (skipped), whose record's event is yet to come
  const tally = { ...batch, held: batch.held + batch.skipped + settled.held };
  const now = settled.isEmpty ? 'empty' : restOf(tally);
  if (now !== 'go' && now !== rest && !isEnded()) {
    context.io.stdout(SAID[now](tally));
  }
  return { code: tally.errors > 0 ? 1 : settled.code, rest: now };
};

export { type Rest, deepen };
