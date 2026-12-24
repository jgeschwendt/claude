// settle: passes until one walks nothing, the fixed point, bounded by --passes, or until the run's end stops one
// (its signal, --forever's bound, oMLX's or the watchdog's death). Resolves 1 when its summary counts an error or the bound was hit, 0 otherwise; given `idle` (a quiet --forever round), a settle that walked nothing prints
// no summary and resolves `idle`, the code of the round before. Beside the code, `held`: the units its last pass found
// claimed elsewhere, so a --forever round that walks nothing rests held, never idle, while a rival holds one, and
// `isEmpty`: whether that pass found no unit at all, which is said in the fixed point's place.
import type { Context } from './context';
import { type Tally, pass } from './pass';

type Settled = { code: number; held: number; isEmpty: boolean };

const passesOf = (count: number): string => `${count} ${count === 1 ? 'pass' : 'passes'}`;

const settle = async (context: Context, idle?: number): Promise<Settled> => {
  const { io, passes } = context;
  const settled = (round: number, total: Tally & { isEmpty: boolean }): number => {
    if (idle !== undefined && total.attempted === 0) {
      return idle;
    }
    if (total.isEmpty && total.attempted === 0) {
      io.stdout('nothing to walk: no file is left under the scopes\n');
      return 0;
    }
    const open = total.open > 0 ? `${total.open} awaiting verdicts (--rewalk-open), ` : '';
    const held = total.held > 0 ? `${total.held} claimed elsewhere, ` : '';
    const reached = total.stopped > 0 ? 'stopped short of the fixed point' : 'fixed point';
    io.stdout(
      `${reached} after ${passesOf(round)}: ${total.attempted} walked, ${open}${held}${total.errors} errors\n`,
    );
    return total.errors > 0 ? 1 : 0;
  };
  // the walks and errors summed over the passes; the units held, left open or stopped are the last pass's
  const step = async (
    round: number,
    sum: Pick<Tally, 'attempted' | 'errors'>,
  ): Promise<Settled> => {
    const { isEmpty, ...tally } = await pass(context);
    const total = {
      ...tally,
      attempted: sum.attempted + tally.attempted,
      errors: sum.errors + tally.errors,
    };
    if (tally.attempted === 0 || tally.stopped > 0) {
      return { code: settled(round, { ...total, isEmpty }), held: total.held, isEmpty };
    }
    if (round >= passes) {
      io.stderr(
        `no fixed point after ${passesOf(passes)}: raise --passes, or stop what keeps changing`,
      );
      return { code: 1, held: total.held, isEmpty };
    }
    return step(round + 1, total);
  };
  return step(1, { attempted: 0, errors: 0 });
};

export { settle };
