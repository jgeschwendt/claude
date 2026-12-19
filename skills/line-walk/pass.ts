// pass: one pass over the units, digests computed afresh, at most --jobs walkers at once. A unit is walked under its
// claim when its stored digest differs or it erred (once per digest a run); the open record of a unit that left the
// tree is forgotten.
import type { Context } from './context';
import { type UnitRecord, all, claimed, forgetOpen, load, save } from './ledger';
import { type Unit, reachOf, unitsOf } from './units';
import { walkOne } from './walker';

type Outcome = 'error' | 'skipped' | 'walked';
type Tally = { attempted: number; errors: number };

// the `errored` key of `unit` at its digest
const keyOf = ({ digest, unit }: Unit): string => `${unit}\0${digest}`;
const isFresh = (
  stored: UnitRecord | undefined,
  unit: Unit,
  errored: ReadonlySet<string>,
): boolean =>
  stored?.digest === unit.digest && (stored.error === undefined || errored.has(keyOf(unit)));
/**
`unit` walked when stale and its record written whole; read under its claim, so a walker that just finished it is seen
*/
const walkClaimed = async (unit: Unit, context: Context): Promise<Outcome> => {
  const { errored, io, state } = context;
  if (isFresh(await load(state, unit.unit), unit, errored)) {
    return 'skipped';
  }
  const walked = await walkOne(unit, context);
  await save(state, { digest: unit.digest, findings: [], unit: unit.unit, ...walked });
  if ('error' in walked) {
    errored.add(keyOf(unit));
    io.stdout(`${unit.kind} ${unit.unit} error\n`);
    io.stderr(`${unit.unit}: ${walked.error}`);
    return 'error';
  }
  io.stdout(`${unit.kind} ${unit.unit} ${walked.findings.length} findings\n`);
  return 'walked';
};
/**
`unit` claimed, then walked; one a live walker holds is skipped
*/
const walkHeld = async (unit: Unit, context: Context): Promise<Outcome> =>
  (await claimed(context.state, unit.unit, async () => walkClaimed(unit, context))) ?? 'skipped';
/**
`unit` walked, a failure reported and counted, never thrown
*/
const walkStale = async (unit: Unit, context: Context): Promise<Outcome> => {
  try {
    return await walkHeld(unit, context);
  } catch (error) {
    context.errored.add(keyOf(unit));
    context.io.stderr(`${unit.unit}: ${String(error)}`);
    return 'error';
  }
};
/**
the open records of units out of `units` that this run's scopes reach forgotten, each under its claim
*/
const forgetGone = async (units: readonly Unit[], context: Context): Promise<void> => {
  const { state } = context;
  const live = new Set(units.map(({ unit }) => unit));
  const isReached = reachOf(context);
  const records = await all(state);
  const gone = records.filter(({ unit }) => !live.has(unit) && isReached(unit));
  await Promise.all(
    gone.map(async ({ unit }) => claimed(state, unit, async () => forgetOpen(state, unit))),
  );
};

/**
one pass: the units walked in order, `jobs` at a time; how many were attempted and how many of those erred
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
  const errors = outcomes.filter((outcome) => outcome === 'error').length;
  return { attempted: outcomes.filter((outcome) => outcome !== 'skipped').length, errors };
};

export { type Tally, pass };
