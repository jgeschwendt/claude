// pass: one pass over the units, digests computed afresh or --forever's kept ones (seen.ts), at most --jobs walkers at once. A (unit, focus) is walked
// under its unit's claim when its stored digest differs, its ladder gained a rung or it erred in an earlier run, never twice a run at one digest
// whether or not its error left a record, unless its record holds proposals not yet judged, which a re-walk would
// replace: those wait for their verdicts, counted, or for --rewalk-open, whose walk keeps them when it errs. The open
// records of a unit that left the tree are forgotten, said when they held open proposals. --forever's deepening walks one focus through the same
// walkStale. Each walk is briefed with the unit's judged history, which its plain record carries across digests.
import { cochangedOf } from './cochange';
import type { Context } from './context';
import { keptOf } from './kept';
import {
  type Finding,
  type UnitRecord,
  claimed,
  forgetOpen,
  historyOf,
  identityOf,
  isJudged,
  judgedOf,
  load,
  recordName,
  save,
  writesOf,
} from './ledger';
import { pooled } from './pool';
import { numbered } from './report';
import { recordsIn } from './seen';
import { nameOf, thrownOf } from './shown';
import { type Unit, fociOf, reachOf, unitsOf } from './units';
import { walkOne } from './walk-one';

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

/**
what a unit is walked on: `focus`, one of its foci, or none for the plain walk; `known`, its records as the round read
them, whatever foci they are under
*/
type Asked = { focus?: string; known?: readonly UnitRecord[] };

// the `errored` key of `unit` under `focus` at its digest
const keyOf = ({ digest, unit }: Unit, focus?: string): string =>
  `${unit}\0${focus ?? ''}\0${digest}`;
/**
whether (`unit`, `focus`) needs no walk: it erred this run at this digest, whether or not that left a record (a walk
that threw leaves none), or `stored` stands clean at its digest, asked every rung the unit is now, so a rung the
ladder gains reaches it; one gone or moved stales nothing, and a record that names none, from before they were kept, is
read as asked them all, so an old ledger is not walked again whole
*/
const isFresh = (
  stored: UnitRecord | undefined,
  unit: Unit,
  { errored, focus }: { errored: ReadonlySet<string>; focus?: string },
): boolean =>
  errored.has(keyOf(unit, focus)) ||
  (stored?.digest === unit.digest &&
    stored.error === undefined &&
    unit.rungs.every((rung) => stored.rungs?.includes(rung) ?? true));
/**
the findings of `stored` with no verdict yet
*/
const openOf = (stored?: UnitRecord): Finding[] =>
  (stored?.findings ?? []).filter(({ verdict }) => verdict === undefined);
/**
whether `stored`, not fresh (isFresh: at another digest, asked fewer rungs, or erred), holds a proposal with no verdict yet, which a
re-walk would replace: left for the judge unless the run walks over them (--rewalk-open)
*/
const isLeftOpen = (
  stored: UnitRecord | undefined,
  { rewalkOpen }: Pick<Context, 'rewalkOpen'>,
): boolean => !rewalkOpen && openOf(stored).length > 0;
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
the records `unit` holds, read afresh: its plain walk's, then each focus's, today's (a rival may have walked one since)
and each of the `known`, so a verdict under a rung the ladder has since lost or renamed is told too
*/
const recordsOf = async (
  state: string,
  unit: Unit,
  known: readonly UnitRecord[] = [],
): Promise<UnitRecord[]> => {
  const foci = new Set([undefined, ...fociOf(unit), ...known.map(({ focus }) => focus)]);
  // one at a time: a file's eight records under each of 32 walkers would hold 256 descriptors, all launchd allows
  const loaded = await pooled([...foci], 1, async (focus) => load(state, unit.unit, focus));
  return loaded.filter((record) => record !== undefined);
};
/**
what a walk of the unit holding `records` is told it proposed before, the oldest first, as a list too long is cut from
its start (walker.ts): its judged history, then for a deepening every finding of its records in --report's numbering,
one the history holds too told there alone; each text once, with its newest verdict wherever it was judged, open when
it has none
*/
const earlierOf = (records: readonly UnitRecord[], focus?: string): Finding[] => {
  const findings = focus === undefined ? [] : numbered(records).map(({ finding }) => finding);
  const current = new Map(findings.map((finding) => [identityOf(finding), finding]));
  const judged = judgedOf(records);
  return [
    ...historyOf(records).filter((finding) => !current.has(identityOf(finding))),
    ...current.entries().map(([identity, finding]) => judged.get(identity) ?? finding),
  ];
};
/**
`record` saved with the unit's judged history carried in its plain record: the plain walk's own, or for a deepening the
plain record rewritten first, so a kill between the two writes loses no verdict and a rerun carries it again, once; in
the deepening's own when the plain record went meanwhile (a rival's pass forgot it), which the next walk reads as well.
The walk's record is marked in --forever's kept ledger, so its next read takes it whether or not the watch's event came yet; the plain one is not: only its history changed, which a round reads there but to forget, and that reads the file again
*/
const saveCarried = async (
  { seen, state }: Pick<Context, 'seen' | 'state'>,
  records: readonly UnitRecord[],
  record: UnitRecord,
): Promise<void> => {
  const history = historyOf(records);
  const carried = { history: history.length === 0 ? undefined : history };
  const plain = records.find(({ focus }) => focus === undefined);
  const isDeepened = plain !== undefined && record.focus !== undefined;
  if (isDeepened) {
    await save(state, { ...plain, ...carried });
  }
  await save(state, isDeepened ? record : { ...record, ...carried });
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
  if (isLeftOpen(stored, context)) {
    return 'open';
  }
  if (bound?.isEnded() === true || io.signal?.aborted === true) {
    return 'stopped';
  }
  bound?.spend();
  return undefined;
};
/**
whether an end that stops the walks in flight has come: the run's signal, or --until, read from the clock; not the walk cap, which the walk asking may itself have spent
*/
const isOver = ({ bound, io }: Pick<Context, 'bound' | 'io'>): boolean => {
  bound?.isEnded();
  return bound?.timed.aborted === true || io.signal?.aborted === true;
};
/**
`unit` walked, told what Git's history says of it: stopped when the run's end came while Git answered, so nothing more is
awaited before the walker starts
*/
const walkedOf = async (
  unit: Unit,
  context: Context,
  asked: Parameters<typeof walkOne>[2],
): ReturnType<typeof walkOne> => {
  const cochanged = await cochangedOf(unit, context);
  if (isOver(context)) {
    return { stopped: true };
  }
  return 'error' in cochanged
    ? cochanged
    : walkOne(unit, context, { ...asked, cochanged: cochanged.text });
};
/**
`unit` walked when stale, under `focus` when given, and its record written whole with the next write count; read under
its claim, so a walker that just finished it is seen
*/
const walkClaimed = async (
  unit: Unit,
  context: Context,
  { focus, known }: Asked,
): Promise<Outcome> => {
  const records = await recordsOf(context.state, unit, known);
  const stored = records.find((record) => record.focus === focus);
  const skipped = skippedOf(stored, unit, { ...context, focus });
  if (skipped !== undefined) {
    return skipped;
  }
  const walked = await walkedOf(unit, context, { earlier: earlierOf(records, focus), focus });
  if ('stopped' in walked) {
    return 'stopped';
  }
  await saveCarried(context, records, {
    digest: unit.digest,
    // a walk that erred answered nothing, so the open proposals it was to walk over stay; an answer's findings replace them
    findings: openOf(stored),
    focus,
    rungs: focus === undefined ? [...unit.rungs] : undefined,
    unit: unit.unit,
    written: nextWrite(context.writes),
    ...walked,
  });
  return told(unit, context, { name: focus, walked });
};
/**
`unit` claimed, then walked; one a live walker holds is skipped, counted as held
*/
const walkHeld = async (unit: Unit, context: Context, asked: Asked): Promise<Outcome> =>
  (await claimed(context.state, unit.unit, async () => walkClaimed(unit, context, asked))) ??
  'held';
/**
`unit` walked, a failure reported and counted, never thrown
*/
const walkStale = async (unit: Unit, context: Context, asked: Asked): Promise<Outcome> => {
  try {
    return await walkHeld(unit, context, asked);
  } catch (error) {
    context.errored.add(keyOf(unit, asked.focus));
    context.io.stderr(`${nameOf(unit.unit)}: ${thrownOf(error)}`);
    return 'error';
  }
};
/**
the records a pass forgets: those of units this run's scopes reach that are not `listed` (Git lists no such path, nor a
path under it, and it is no walk of the run, nor one the ladder no longer has) and that Git, asked again, holds nowhere else (kept.ts), but a judged one,
which is kept, so neither claimed nor read again each pass
*/
const goneOf = async (
  listed: ReadonlySet<string>,
  records: readonly UnitRecord[],
  context: Omit<Context, 'watchdog'>,
): Promise<UnitRecord[]> => {
  const isReached = reachOf(context);
  const missed = records.filter(
    (record) => !listed.has(record.unit) && isReached(record) && !isJudged(record),
  );
  if (missed.length === 0) {
    return missed;
  }
  const kept = await keptOf(new Set(missed.map(({ unit }) => unit)), context);
  return missed.filter(({ unit }) => !kept.has(unit));
};
/**
the records goneOf finds forgotten, each unit's under its claim, and each record's open proposals told, so none goes
unsaid (a unit with none goes silently); a tracked path read as nothing (gone from the worktree a moment, mid-save) is not forgotten
*/
const forgetGone = async (
  listed: ReadonlySet<string>,
  records: readonly UnitRecord[],
  context: Context,
): Promise<void> => {
  const { io, seen, state } = context;
  const gone = Map.groupBy(await goneOf(listed, records, context), ({ unit }) => unit);
  // --jobs claims at once, each unit's records one at a time, so a wide ledger holds a bounded count of descriptors
  await pooled([...gone], context.jobs, async ([unit, stored]) =>
    claimed(state, unit, async () => {
      const forgotten = await pooled(stored, 1, async (record) => {
        seen?.touched.add(recordName(record));
        return forgetOpen(state, record);
      });
      const count = forgotten.reduce((sum, each) => sum + each);
      if (count > 0) {
        io.stdout(`forgot ${nameOf(unit)}: ${count} open proposals, its unit left the tree\n`);
      }
    }),
  );
};

/**
one pass: the units walked in order, `jobs` at a time. The ledger is read once (--forever's kept one: seen.ts), the
write count raised to the highest it holds, and a unit its plain record shows fresh is skipped unclaimed, so a quiet
pass claims only what changed; one shown stale is read again under its claim, which decides. Beside its tally, whether
it found no unit at all
*/
const pass = async (context: Context): Promise<Tally & { isEmpty: boolean }> => {
  const { listed, units } = await unitsOf(context);
  const records = await recordsIn(context.state, context.seen);
  context.writes.count = Math.max(context.writes.count, writesOf(records));
  await forgetGone(listed, records, context);
  const byUnit = Map.groupBy(records, ({ unit }) => unit);
  const plainOf = ({ unit }: Unit): UnitRecord | undefined =>
    byUnit.get(unit)?.find(({ focus }) => focus === undefined);
  const stale = units.filter((unit) => !isFresh(plainOf(unit), unit, context));
  const outcomes = await pooled(stale, context.jobs, async (unit) =>
    walkStale(unit, context, { known: byUnit.get(unit.unit) }),
  );
  return { ...tallyOf(outcomes), isEmpty: units.length === 0 };
};

export { type Tally, goneOf, isFresh, isLeftOpen, pass, tallyOf, walkStale };
