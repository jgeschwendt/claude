// pass: one go at a round: what its scopes' newest round still wants walked (standing.ts), a new round begun first when that
// one is spent, at most --jobs walkers at once (stale.ts), then how the round stands, said. The tree and the ledger are
// read afresh, or --forever's kept ones (seen.ts), and what left the tree is forgotten (forget.ts).
import { begin } from './begin';
import type { Context } from './context';
import { forgetGone } from './forget';
import { type UnitRecord, writesOf } from './ledger';
import { pooled } from './pool';
import { newestOf, roundsIn } from './rounds';
import { recordsIn } from './seen';
import { type At, type Tally, keyOf, tallyOf, walkStale } from './stale';
import { type Standing, isSpent, standingLineOf, standingOf } from './standing';
import { type Unit, unitsOf, walkNameOf } from './units';

/**
the ledger and the tree as a pass reads them, whether there is no unit to walk, and how the scopes' newest round, if any, stands
*/
type Read = {
  at: Omit<At, 'number'>;
  isEmpty: boolean;
  records: readonly UnitRecord[];
  standing?: Standing;
};

/**
what is there now, the write count raised to the highest the ledger holds
*/
const readNow = async (context: Context): Promise<Read> => {
  const { known, scopes, seen, state, writes } = context;
  const now = await unitsOf(context);
  const read = await recordsIn(state, seen);
  writes.count = Math.max(writes.count, writesOf(read));
  const gone = await forgetGone(now.listed, read, context);
  const records = read.filter((record) => !gone.has(record));
  const at = { rounds: await roundsIn(state, known), tree: now.tree };
  const round = newestOf(at.rounds).get(walkNameOf('', scopes));
  const standing = round === undefined ? undefined : standingOf(round, records, now);
  return { at, isEmpty: now.units.length === 0, records, standing };
};
/**
the units `standing`'s round still wants, but those that erred this run at their digest: walked once a run, they hold no later round back
*/
const leftOf = ({ due }: Standing, { errored }: Pick<Context, 'errored'>): Unit[] =>
  due.filter((unit) => !errored.has(keyOf(unit)));
/**
what is there once a round is open: with a unit to walk, a new one is begun when there is none or it is spent, or a rival's joined
*/
const openedOf = async (context: Context): Promise<Read> => {
  const read = await readNow(context);
  const { at, isEmpty, records, standing } = read;
  const isOn =
    standing !== undefined && !isSpent({ ...standing, due: leftOf(standing, context) }, context);
  if (isEmpty || isOn) {
    return read;
  }
  await begin(context, at.tree, { records, rounds: at.rounds });
  return openedOf(context);
};
/**
the pass said: its walks and errors, and what it left
*/
const saidOf = ({ attempted, errors, held, open, stopped }: Tally): string => {
  const left = [
    [stopped, 'left unwalked: the run ended'],
    [open, 'awaiting verdicts (--rewalk-open)'],
    [held, 'claimed elsewhere'],
  ] as const;
  const parts = left.filter(([count]) => count > 0).map(([count, why]) => `${count} ${why}, `);
  return `${attempted} walked, ${parts.join('')}${errors} errors\n`;
};
/**
the units the round read still wants (leftOf) walked in order, `jobs` at a time
*/
const walkedIn = async (
  context: Context,
  { at: read, isEmpty, records, standing }: Read,
): Promise<{ at?: At; tally: Tally }> => {
  if (isEmpty || standing === undefined) {
    return { tally: tallyOf([]) };
  }
  const at = { ...read, number: standing.round.number };
  const byUnit = Map.groupBy(records, ({ unit }) => unit);
  const outcomes = await pooled(leftOf(standing, context), context.jobs, async (unit) =>
    walkStale(unit, context, { at, known: byUnit.get(unit.unit) }),
  );
  return { at, tally: tallyOf(outcomes) };
};
/**
one pass, its code 1 when a walk erred; given `idle` (a quiet --forever turn), one that walked nothing prints nothing
and its code is `idle`, the code of the one before. Beside it, `held`, the units found claimed elsewhere, and `at`, what it was walked in,
none when there is no unit to walk
*/
const pass = async (
  context: Context,
  idle?: number,
): Promise<{ at?: At; code: number; held: number }> => {
  const { at, tally } = await walkedIn(context, await openedOf(context));
  if (idle !== undefined && tally.attempted === 0) {
    return { at, code: idle, held: tally.held };
  }
  const { isEmpty, standing } = await readNow(context);
  const stood =
    isEmpty || standing === undefined
      ? 'nothing to walk: no file is left under the scopes\n'
      : standingLineOf(standing);
  context.io.stdout(`${at === undefined ? '' : saidOf(tally)}${stood}`);
  return { at, code: tally.errors > 0 ? 1 : 0, held: tally.held };
};

export { pass };
