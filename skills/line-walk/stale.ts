// stale: one unit walked, when it is stale, under its claim: once a round, whatever changes meanwhile, or for --forever's
// deepening one focus once a digest; never twice a run at one digest once it erred, whether or not its error left a record;
// and not while its record holds proposals not yet judged, which a re-walk would replace: those wait for their verdicts,
// counted, or for --rewalk-open, whose walk keeps them when it errs. Each walk is briefed with the unit's judged history,
// which its plain record carries across walks, and what a repeat walk may not show is marked held (repeat.ts).
import { cochangedOf } from './cochange';
import type { Context } from './context';
import {
  type Finding,
  type UnitRecord,
  claimed,
  historyOf,
  identityOf,
  isBack,
  isOpen,
  isOwed,
  judgedOf,
  keptPast,
  load,
  recordName,
  save,
} from './ledger';
import { pooled } from './pool';
import { baseOf, repeatOf } from './repeat';
import { numbered } from './report';
import { type Round, isWalked } from './rounds';
import { nameOf, thrownOf } from './shown';
import { type Unit, fociOf } from './units';
import { walkOne } from './walk-one';

// `held`: another live walker holds its claim; `open`: stale, but its record holds open proposals, left for their
// verdicts; `stopped`: stale, but the run's end came
type Outcome = 'error' | 'held' | 'open' | 'skipped' | 'stopped' | 'walked';
type Tally = Record<'attempted' | 'errors' | 'held' | 'open' | 'skipped' | 'stopped', number>;

/**
what a walk is made in: the number of its round, every round the ledger holds, and each file's digest as the pass read it
*/
type At = { number: number; rounds: readonly Round[]; tree: ReadonlyMap<string, string> };
/**
what a unit is walked on: `focus`, one of its foci, or none for the plain walk; `known`, its records as the pass read
them, whatever foci they are under
*/
type Asked = { at: At; focus?: string; known?: readonly UnitRecord[] };

// the `errored` key of `unit` under `focus` at its digest
const keyOf = ({ digest, unit }: Unit, focus?: string): string =>
  `${unit}\0${focus ?? ''}\0${digest}`;
/**
whether (`unit`, `focus`) needs no walk: it erred this run at this digest, whether or not that left a record (a walk
that threw leaves none), or `stored` is of round `number` (isWalked), a deepening's clean at its digest
*/
const isFresh = (
  stored: UnitRecord | undefined,
  unit: Unit,
  { errored, focus, number }: { errored: ReadonlySet<string>; focus?: string; number: number },
): boolean =>
  errored.has(keyOf(unit, focus)) ||
  (focus === undefined
    ? isWalked(stored, unit, number)
    : stored?.digest === unit.digest && stored.error === undefined);
/**
whether `stored`, not fresh (isFresh), holds a proposal with no verdict yet, which a re-walk would replace: left for the
judge unless the run walks over them (--rewalk-open)
*/
const isLeftOpen = (
  stored: UnitRecord | undefined,
  { rewalkOpen }: Pick<Context, 'rewalkOpen'>,
): boolean => !rewalkOpen && stored?.findings.some((finding) => isOpen(finding)) === true;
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
// a walk that was not stopped: its findings, or why it has none
type Answered = Exclude<Awaited<ReturnType<typeof walkOne>>, { stopped: true }>;
/**
a walk's outcome told, `<kind> <unit> [<focus>]` on stdout and an error on stderr too, and counted
*/
const told = (
  unit: Unit,
  { errored, io }: Context,
  { name, walked }: { name?: string; walked: Answered },
): Outcome => {
  const tag = `${nameOf(unit.unit)}${name === undefined ? '' : ` [${name}]`}`;
  if ('error' in walked) {
    errored.add(keyOf(unit, name));
    io.stdout(`${unit.kind} ${tag} error\n`);
    io.stderr(`${tag}: ${walked.error}`);
    return 'error';
  }
  const held = walked.findings.filter((finding) => isBack(finding)).length;
  const back = held > 0 ? `, ${held} held` : '';
  io.stdout(`${unit.kind} ${tag} ${walked.findings.length} findings${back}\n`);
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
its start (walker.ts): its judged history, then the findings its records hold in --report's numbering, all of them for a
deepening, those owed alone for a plain walk, which replaces the rest, one the history holds too told there alone; each
text once, with its newest verdict wherever it was judged, open when it has none. One held back is told by neither: what
is held today may be shown by its next walk
*/
const earlierOf = (records: readonly UnitRecord[], focus?: string): Finding[] => {
  const findings = numbered(records)
    .map(({ finding }) => finding)
    .filter((finding) => (focus === undefined ? isOwed(finding) : !isBack(finding)));
  const current = new Map(findings.map((finding) => [identityOf(finding), finding]));
  const judged = judgedOf(records);
  return [
    ...historyOf(records).filter((finding) => !current.has(identityOf(finding))),
    ...current.entries().map(([identity, finding]) => judged.get(identity) ?? finding),
  ];
};
/**
`kept` saved at the next write count with the unit's judged history carried in its plain record: the plain walk's own, or for a deepening the
plain record rewritten first, so a kill between the two writes loses no verdict and a rerun carries it again, once; in
the deepening's own when the plain record went meanwhile (a rival's pass forgot it), which the next walk reads as well.
The walk's record is marked in --forever's kept ledger, so its next read takes it whether or not the watch's event came yet; the plain one is not: only its history changed, which a turn reads there but to forget, and that reads the file again
*/
const saveCarried = async (
  { seen, state, writes }: Pick<Context, 'seen' | 'state' | 'writes'>,
  records: readonly UnitRecord[],
  kept: UnitRecord,
): Promise<void> => {
  writes.count += 1;
  const record = { ...kept, written: writes.count };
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
  context: Pick<Context, 'bound' | 'errored' | 'io' | 'rewalkOpen'> & {
    focus?: string;
    number: number;
  },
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
`findings`, each file they cite by its absolute path named as every other, from the repository's top
*/
const namedFrom = (
  { repository }: Pick<Context, 'repository'>,
  findings: readonly Finding[],
): Finding[] =>
  Array.from(findings, (finding) => ({
    ...finding,
    paths: finding.paths?.map((cited) => cited.replace(`${repository}/`, '')),
  }));
/**
`unit` walked under `focus`, told what Git's history says of it, what its `records` proposed before and what a repeat walk
may show, its findings ruled so (repeat.ts): stopped when the run's end came while those were read, so nothing more is
awaited before the walker starts
*/
const walkedOf = async (
  unit: Unit,
  context: Context,
  { at, focus, records }: Asked & { records: readonly UnitRecord[] },
): ReturnType<typeof walkOne> => {
  const [cochanged, repeat] = await Promise.all([
    cochangedOf(unit, context),
    repeatOf(unit, { focus, records, ...at }, context),
  ]);
  if (isOver(context)) {
    return { stopped: true };
  }
  if ('error' in cochanged) {
    return cochanged;
  }
  const asked = { cochanged: cochanged.text, earlier: earlierOf(records, focus), focus };
  const walked = await walkOne(unit, context, { ...asked, repeat: repeat.told });
  return 'findings' in walked
    ? { findings: repeat.ruled(namedFrom(context, walked.findings)) }
    : walked;
};
/**
what `unit`'s record holds after `walked`: an answer's findings and what the last record keeps past it (keptPast), of
round `number`; a walk that erred answered nothing, so the last record stands as it was but for the error, what was judged and is owed no more in its history alone
*/
const keptIn = (
  { digest, rungs, unit }: Unit,
  stored: UnitRecord | undefined,
  { focus, number, walked }: { focus?: string; number: number; walked: Answered },
): UnitRecord => {
  const walk = { digest, focus, unit };
  const { findings = [] } = stored ?? {};
  const left = findings.filter((each) => each.verdict === undefined || isOwed(each));
  return 'error' in walked
    ? { ...stored, ...walk, error: walked.error, findings: left }
    : {
        ...walk,
        findings: keptPast(stored, walked.findings),
        round: number,
        rungs: focus === undefined ? [...rungs] : undefined,
        since: focus === undefined ? baseOf(stored) : undefined,
      };
};
/**
`unit` walked when stale, under `focus` when given, and its record written whole with the next write count; read under
its claim, so a walker that just finished it is seen
*/
const walkClaimed = async (
  unit: Unit,
  context: Context,
  { at, focus, known }: Asked,
): Promise<Outcome> => {
  const records = await recordsOf(context.state, unit, known);
  const [stored, { number }] = [records.find((record) => record.focus === focus), at];
  const skipped = skippedOf(stored, unit, { ...context, focus, number });
  if (skipped !== undefined) {
    return skipped;
  }
  const walked = await walkedOf(unit, context, { at, focus, records });
  if ('stopped' in walked) {
    return 'stopped';
  }
  await saveCarried(context, records, keptIn(unit, stored, { focus, number, walked }));
  return told(unit, context, { name: focus, walked });
};
/**
`unit` claimed, then walked; one a live walker holds is skipped, counted as held, and a failure reported and counted, never thrown
*/
const walkStale = async (unit: Unit, context: Context, asked: Asked): Promise<Outcome> => {
  const walk = async (): Promise<Outcome> =>
    (await claimed(context.state, unit.unit, async () => walkClaimed(unit, context, asked))) ??
    'held';
  try {
    return await walk();
  } catch (error) {
    context.errored.add(keyOf(unit, asked.focus));
    context.io.stderr(`${nameOf(unit.unit)}: ${thrownOf(error)}`);
    return 'error';
  }
};

export { type At, type Tally, isFresh, isLeftOpen, keyOf, tallyOf, walkStale };
