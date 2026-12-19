// pass: one pass over the units, digests computed afresh, at most --jobs walkers at once. A (unit, focus) is walked
// under its unit's claim when its stored digest differs or it erred (once per digest a run); the open records of a unit
// that left the tree are forgotten. --forever's deepening walks one focus through the same walkStale. Each walk is
// briefed with the unit's judged history, which its plain record carries across digests.
import type { Context } from './context';
import {
  type Finding,
  type UnitRecord,
  all,
  claimed,
  distinct,
  forgetOpen,
  historyOf,
  latestOf,
  load,
  save,
} from './ledger';
import { numbered } from './report';
import { type Unit, fociOf, reachOf, unitsOf } from './units';
import { walkOne } from './walker';

type Outcome = 'error' | 'skipped' | 'walked';
type Tally = { attempted: number; errors: number };

// the `errored` key of `unit` under `focus` at its digest
const keyOf = ({ digest, unit }: Unit, focus?: string): string =>
  `${unit}\0${focus ?? ''}\0${digest}`;
const isFresh = (
  stored: UnitRecord | undefined,
  unit: Unit,
  { errored, focus }: { errored: ReadonlySet<string>; focus?: string },
): boolean =>
  stored?.digest === unit.digest && (stored.error === undefined || errored.has(keyOf(unit, focus)));
/**
how many `outcomes` were attempted and how many of those erred
*/
const tallyOf = (outcomes: readonly Outcome[]): Tally => ({
  attempted: outcomes.filter((outcome) => outcome !== 'skipped').length,
  errors: outcomes.filter((outcome) => outcome === 'error').length,
});
/**
the next write count, taken
*/
const nextWrite = (writes: Context['writes']): number => {
  writes.count += 1;
  return writes.count;
};
/**
a walk's outcome told, `<kind> <unit> [<focus>]` on stdout and an error on stderr too, and counted
*/
const told = (
  unit: Unit,
  { errored, io }: Context,
  { name, walked }: { name?: string; walked: Awaited<ReturnType<typeof walkOne>> },
): Outcome => {
  const tag = `${unit.unit}${name === undefined ? '' : ` [${name}]`}`;
  if ('error' in walked) {
    errored.add(keyOf(unit, name));
    io.stdout(`${unit.kind} ${tag} error\n`);
    io.stderr(`${tag}: ${walked.error}`);
    return 'error';
  }
  io.stdout(`${unit.kind} ${tag} ${walked.findings.length} findings\n`);
  return 'walked';
};
/**
the records `unit` holds: its plain walk's, then each focus's walked
*/
const recordsOf = async (state: string, unit: Unit): Promise<UnitRecord[]> => {
  const loaded = await Promise.all(
    [undefined, ...fociOf(unit)].map(async (focus) => load(state, unit.unit, focus)),
  );
  return loaded.filter((record) => record !== undefined);
};
/**
what a walk of the unit holding `records` is told it proposed before: its judged history, and for a deepening first
every finding of its records, open or judged, in --report's numbering
*/
const earlierOf = (records: readonly UnitRecord[], focus?: string): Finding[] => {
  const history = historyOf(records);
  const current = focus === undefined ? [] : numbered(records).map(({ finding }) => finding);
  return distinct([...current, ...history]);
};
/**
`record` saved with the unit's judged history carried in its plain record: the plain walk's own, or for a deepening the
plain record rewritten first, so a kill between the two writes loses no verdict and a rerun carries it again, once
*/
const saveCarried = async (
  state: string,
  records: readonly UnitRecord[],
  record: UnitRecord,
): Promise<void> => {
  const history = historyOf(records);
  const carried = { history: history.length === 0 ? undefined : history };
  const plain = records.find(({ focus }) => focus === undefined);
  if (plain !== undefined && record.focus !== undefined) {
    await save(state, { ...plain, ...carried });
  }
  await save(state, record.focus === undefined ? { ...record, ...carried } : record);
};
/**
`unit` walked when stale, under `focus` when given, and its record written whole with the next write count; read under
its claim, so a walker that just finished it is seen
*/
const walkClaimed = async (unit: Unit, context: Context, focus?: string): Promise<Outcome> => {
  const { errored, state, writes } = context;
  const records = await recordsOf(state, unit);
  const stored = records.find((record) => record.focus === focus);
  if (isFresh(stored, unit, { errored, focus })) {
    return 'skipped';
  }
  const walked = await walkOne(unit, context, { earlier: earlierOf(records, focus), focus });
  const head = { digest: unit.digest, findings: [], focus, unit: unit.unit };
  await saveCarried(state, records, { ...head, written: nextWrite(writes), ...walked });
  return told(unit, context, { name: focus, walked });
};
/**
`unit` claimed, then walked; one a live walker holds is skipped
*/
const walkHeld = async (unit: Unit, context: Context, focus?: string): Promise<Outcome> =>
  (await claimed(context.state, unit.unit, async () => walkClaimed(unit, context, focus))) ??
  'skipped';
/**
`unit` walked, a failure reported and counted, never thrown
*/
const walkStale = async (unit: Unit, context: Context, focus?: string): Promise<Outcome> => {
  try {
    return await walkHeld(unit, context, focus);
  } catch (error) {
    context.errored.add(keyOf(unit, focus));
    context.io.stderr(`${unit.unit}: ${String(error)}`);
    return 'error';
  }
};
/**
the open records of units out of `units` that this run's scopes reach forgotten, each unit's under its claim; the
ledger's write count raised to the highest it holds
*/
const forgetGone = async (units: readonly Unit[], context: Context): Promise<void> => {
  const { state, writes } = context;
  const live = new Set(units.map(({ unit }) => unit));
  const isReached = reachOf(context);
  const records = await all(state);
  writes.count = Math.max(writes.count, latestOf(records));
  const gone = Map.groupBy(
    records.filter(({ unit }) => !live.has(unit) && isReached(unit)),
    ({ unit }) => unit,
  );
  await Promise.all(
    gone.entries().map(async ([unit, stored]) =>
      claimed(state, unit, async () => {
        await Promise.all(stored.map(async (record) => forgetOpen(state, record)));
      }),
    ),
  );
};

/**
one pass: the units walked in order, `jobs` at a time
*/
const pass = async (context: Context): Promise<Tally> => {
  const units = await unitsOf(context);
  await forgetGone(units, context);
  const outcomes: Outcome[] = [];
  // one iterator every worker shares, so each takes the next unit when it is free
  const queue = units.values();
  const next = async (): Promise<void> => {
    const { done, value } = queue.next();
    if (done === true) {
      return;
    }
    outcomes.push(await walkStale(value, context));
    await next();
  };
  await Promise.all(Array.from({ length: context.jobs }, next));
  return tallyOf(outcomes);
};

export { type Tally, isFresh, pass, tallyOf, walkStale };
