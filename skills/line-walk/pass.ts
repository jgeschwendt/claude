// pass: one pass over the units, digests computed afresh, at most --jobs walkers at once. A (unit, focus) is walked
// under its unit's claim when its stored digest differs or it erred in an earlier run, never twice a run at one digest
// whether or not its error left a record, unless its record holds
// proposals not yet judged, which a re-walk would replace: those wait for their verdicts (or --rewalk-open), counted.
// The open records of a unit that left the tree are forgotten, said. --forever's deepening walks one focus through the same walkStale. Each walk is
// briefed with the unit's judged history, which its plain record carries across digests.
import type { Context } from './context';
import {
  type Finding,
  type UnitRecord,
  claimed,
  distinct,
  forgetOpen,
  historyOf,
  latestOf,
  load,
  recordName,
  save,
} from './ledger';
import { pooled } from './pool';
import { nameOf, numbered } from './report';
import { recordsIn } from './seen';
import { type Unit, fociOf, reachOf, unitsOf } from './units';
import { walkOne } from './walker';

// `held`: another live walker holds its claim; `open`: stale, but its record holds open proposals, left for their
// verdicts; `stopped`: stale, but the run's end came
type Outcome = 'error' | 'held' | 'open' | 'skipped' | 'stopped' | 'walked';
type Tally = {
  attempted: number;
  errors: number;
  held: number;
  open: number;
  skipped: number;
  stopped: number;
};

// the `errored` key of `unit` under `focus` at its digest
const keyOf = ({ digest, unit }: Unit, focus?: string): string =>
  `${unit}\0${focus ?? ''}\0${digest}`;
/**
whether (`unit`, `focus`) needs no walk: it erred this run at this digest, whether or not that left a record (a walk
that threw leaves none), or `stored` stands clean at its digest
*/
const isFresh = (
  stored: UnitRecord | undefined,
  unit: Unit,
  { errored, focus }: { errored: ReadonlySet<string>; focus?: string },
): boolean =>
  errored.has(keyOf(unit, focus)) || (stored?.digest === unit.digest && stored.error === undefined);
/**
whether `stored`, stale at `unit`'s digest, holds a proposal with no verdict yet, which a re-walk would replace: left
for the judge unless the run walks over them (--rewalk-open)
*/
const isLeftOpen = (
  stored: UnitRecord | undefined,
  unit: Unit,
  { rewalkOpen }: Pick<Context, 'rewalkOpen'>,
): boolean =>
  !rewalkOpen &&
  stored !== undefined &&
  stored.digest !== unit.digest &&
  stored.findings.some(({ verdict }) => verdict === undefined);
/**
how many `outcomes` were attempted, how many of those erred, how many another walker held, how many were left for
their open proposals, and how many were found fresh only under their claim (a rival walked them meanwhile)
*/
const tallyOf = (outcomes: readonly Outcome[]): Tally => {
  const countOf = (...kinds: readonly Outcome[]): number =>
    outcomes.filter((outcome) => kinds.includes(outcome)).length;
  return {
    attempted: countOf('error', 'walked'),
    errors: countOf('error'),
    held: countOf('held'),
    open: countOf('open'),
    skipped: countOf('skipped'),
    stopped: countOf('stopped'),
  };
};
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
  {
    name,
    walked,
  }: { name?: string; walked: Exclude<Awaited<ReturnType<typeof walkOne>>, { stopped: true }> },
): Outcome => {
  const tag = `${nameOf(unit.unit)}${name === undefined ? '' : ` [${name}]`}`;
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
  // one at a time: a unit's two dozen foci under each of --jobs walkers would hold 800 descriptors
  const loaded = await pooled([undefined, ...fociOf(unit)], 1, async (focus) =>
    load(state, unit.unit, focus),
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
plain record rewritten first, so a kill between the two writes loses no verdict and a rerun carries it again, once;
each write marked in --forever's kept ledger, so its next read takes it whether or not the watch's event came yet
*/
const saveCarried = async (
  { seen, state }: Pick<Context, 'seen' | 'state'>,
  records: readonly UnitRecord[],
  record: UnitRecord,
): Promise<void> => {
  const history = historyOf(records);
  const carried = { history: history.length === 0 ? undefined : history };
  const plain = records.find(({ focus }) => focus === undefined);
  if (plain !== undefined && record.focus !== undefined) {
    await save(state, { ...plain, ...carried });
    seen?.touched.add(recordName(plain));
  }
  await save(state, record.focus === undefined ? { ...record, ...carried } : record);
  seen?.touched.add(recordName(record));
};
/**
why `unit` is not walked: fresh, left for its open proposals, or the run's end come (--forever's, or its signal: a
pi run's oMLX died); nothing when it is walked, which spends one walk of the cap
*/
const skippedOf = (
  stored: UnitRecord | undefined,
  unit: Unit,
  context: Pick<Context, 'bound' | 'errored' | 'io' | 'rewalkOpen'> & { focus?: string },
): Outcome | undefined => {
  const { bound, io } = context;
  if (isFresh(stored, unit, context)) {
    return 'skipped';
  }
  if (isLeftOpen(stored, unit, context)) {
    return 'open';
  }
  if (bound?.isEnded() === true || io.signal?.aborted === true) {
    return 'stopped';
  }
  bound?.spend();
  return undefined;
};
/**
`unit` walked when stale, under `focus` when given, and its record written whole with the next write count; read under
its claim, so a walker that just finished it is seen
*/
const walkClaimed = async (unit: Unit, context: Context, focus?: string): Promise<Outcome> => {
  const { errored, state, writes } = context;
  const records = await recordsOf(state, unit);
  const stored = records.find((record) => record.focus === focus);
  const skipped = skippedOf(stored, unit, { ...context, errored, focus });
  if (skipped !== undefined) {
    return skipped;
  }
  const walked = await walkOne(unit, context, { earlier: earlierOf(records, focus), focus });
  if ('stopped' in walked) {
    return 'stopped';
  }
  const head = { digest: unit.digest, findings: [], focus, unit: unit.unit };
  await saveCarried(context, records, { ...head, written: nextWrite(writes), ...walked });
  return told(unit, context, { name: focus, walked });
};
/**
`unit` claimed, then walked; one a live walker holds is skipped, counted as held
*/
const walkHeld = async (unit: Unit, context: Context, focus?: string): Promise<Outcome> =>
  (await claimed(context.state, unit.unit, async () => walkClaimed(unit, context, focus))) ??
  'held';
/**
`unit` walked, a failure reported and counted, never thrown
*/
const walkStale = async (unit: Unit, context: Context, focus?: string): Promise<Outcome> => {
  try {
    return await walkHeld(unit, context, focus);
  } catch (error) {
    context.errored.add(keyOf(unit, focus));
    context.io.stderr(`${nameOf(unit.unit)}: ${String(error)}`);
    return 'error';
  }
};
/**
the open records of units this run's scopes reach that are not `live` (Git lists no such path, nor a path under it,
and it is no unit of the run) forgotten, each unit's under its claim, and each record's open proposals told, so none
goes unsaid; a tracked path read as nothing (gone from the worktree a moment, mid-save) is not forgotten
*/
const forgetGone = async (
  live: ReadonlySet<string>,
  records: readonly UnitRecord[],
  context: Context,
): Promise<void> => {
  const { io, seen, state } = context;
  const isReached = reachOf(context);
  const gone = Map.groupBy(
    records.filter(({ unit }) => !live.has(unit) && isReached(unit)),
    ({ unit }) => unit,
  );
  // --jobs claims at once, each unit's records one at a time, so a wide ledger holds a bounded count of descriptors
  await pooled([...gone], context.jobs, async ([unit, stored]) =>
    claimed(state, unit, async () => {
      const forgotten = await pooled(stored, 1, async (record) => {
        seen?.touched.add(recordName(record));
        return forgetOpen(state, record);
      });
      const count = forgotten.reduce((sum, each) => sum + each, 0);
      if (count > 0) {
        io.stdout(`forgot ${nameOf(unit)}: ${count} open proposals, its unit left the tree\n`);
      }
    }),
  );
};

/**
one pass: the units walked in order, `jobs` at a time. The ledger is read once (--forever's kept one: seen.ts), the
write count raised to the highest it holds, and a unit its plain record shows fresh is skipped unclaimed, so a quiet
pass claims only what changed; one shown stale is read again under its claim, which decides
*/
const pass = async (context: Context): Promise<Tally> => {
  const { listed, units } = await unitsOf(context);
  const records = await recordsIn(context.state, context.seen);
  context.writes.count = Math.max(context.writes.count, latestOf(records));
  const named = new Set(units.map(({ unit }) => unit));
  await forgetGone(named.union(listed), records, context);
  const plain = new Map(
    records.filter(({ focus }) => focus === undefined).map((record) => [record.unit, record]),
  );
  const stale = units.filter((unit) => !isFresh(plain.get(unit.unit), unit, context));
  return tallyOf(await pooled(stale, context.jobs, async (unit) => walkStale(unit, context)));
};

export { type Tally, isFresh, isLeftOpen, pass, tallyOf, walkStale };
