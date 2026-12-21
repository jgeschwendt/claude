// settle: passes until one walks nothing, the fixed point, bounded by --passes, or until --forever's end stops one.
// Resolves 1 when its summary counts an
// error or the bound was hit, 0 otherwise; given `idle` (a quiet --forever round), a settle that walked nothing prints
// no summary and resolves `idle`, the code of the round before.
import type { Context } from './context';
import { type Tally, pass } from './pass';

const passesOf = (count: number): string => `${count} ${count === 1 ? 'pass' : 'passes'}`;

const settle = async (context: Context, idle?: number): Promise<number> => {
  const { io, passes } = context;
  const settled = (round: number, total: Tally): number => {
    if (idle !== undefined && total.attempted === 0) {
      return idle;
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
  const step = async (round: number, sum: Tally): Promise<number> => {
    const tally = await pass(context);
    const total = {
      ...tally,
      attempted: sum.attempted + tally.attempted,
      errors: sum.errors + tally.errors,
    };
    if (tally.attempted === 0 || tally.stopped > 0) {
      return settled(round, total);
    }
    if (round >= passes) {
      io.stderr(
        `no fixed point after ${passesOf(passes)}: raise --passes, or stop what keeps changing`,
      );
      return 1;
    }
    return step(round + 1, total);
  };
  return step(1, { attempted: 0, errors: 0, held: 0, open: 0, skipped: 0, stopped: 0 });
};

export { settle };
