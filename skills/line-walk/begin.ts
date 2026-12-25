// begin: a round begun (rounds.ts), numbered past every one a record names, so no record from before reads as of it.
import type { Context } from './context';
import { type UnitRecord, besideOf } from './ledger';
import { FILES_AT_ONCE, pooled } from './pool';
import { type Round, linesAt, newestOf } from './rounds';
import { isLink } from './seen';

/**
a round of the run's scopes begun on `tree`, each file's digest: its file written beside and linked in place, so of two runs
beginning one of a number only the first does, and the other finds its. The rounds nothing needs any more are removed: their
scopes have a newer one, and no record was walked in them last or since
*/
const begin = async (
  { repository, scopes, state }: Pick<Context, 'repository' | 'scopes' | 'state'>,
  tree: ReadonlyMap<string, string>,
  { records, rounds }: { records: readonly UnitRecord[]; rounds: readonly Round[] },
): Promise<void> => {
  const fs = process.getBuiltinModule('node:fs/promises');
  const walked = new Set(records.flatMap(({ round = 0, since = 0 }) => [round, since]));
  const number = 1 + Math.max(0, ...walked, ...rounds.map((round) => round.number));
  const target = `${state}/rounds/${number}.json`;
  const files = await pooled([...tree], FILES_AT_ONCE, async ([path, digest]) => {
    const lines = isLink(digest) ? undefined : await linesAt(`${repository}/${path}`);
    return { digest, lines: lines?.join(' '), path };
  });
  const part = await besideOf(target, { scopes, tree: files });
  try {
    await fs.link(part, target);
  } catch (error) {
    if (!(Error.isError(error) && 'code' in error && error.code === 'EEXIST')) {
      throw error;
    }
  }
  await fs.rm(part);
  await using directory = await fs.open(`${state}/rounds`, 'r');
  await directory.sync();
  const newest = new Set(newestOf(rounds).values());
  const spent = rounds.filter((round) => !newest.has(round) && !walked.has(round.number));
  const gone = spent.flatMap((round) => [`${round.number}.landed`, `${round.number}.json`]);
  await pooled(gone, 1, async (name) => fs.rm(`${state}/rounds/${name}`, { force: true }));
};

export { begin };
