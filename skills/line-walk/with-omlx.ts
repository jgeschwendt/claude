// withOmlx: whether a walk may run on pi now, asked of local.ts and tools.ts, then served (served.ts).
import { type Served, alone, refused, rosterOf, shortOf, stateOf, unstampedOf } from './local';
import { servedWalk } from './served';
import { failingOf } from './tools';

/**
why pi could read the ledger in `state`, or nothing: it is in the worktree, and under no directory named .git, the one
name pi is kept out of (confine.ts)
*/
const readableOf = async ({ repository, state }: Served): Promise<string | undefined> => {
  const root = await process.getBuiltinModule('node:fs/promises').realpath(repository);
  return state.startsWith(`${root}/`) && !/\/\.git\//iu.test(state.slice(root.length))
    ? `pi would read the ledger as the repository's own: ${state} is in the worktree, in no .git; move the Git directory out, or walk with --walker opus`
    : undefined;
};

/**
`walk` on pi: refused (1) unless the state directory is stamped with these pins, pi is kept out of the ledger, no other
pi run or install holds the state directory's run lock, pi's tools answer in the repository (tools.ts) and free memory
holds the incumbent; else served (servedWalk) under that lock
*/
const withOmlx = async <T extends Served>(
  context: T,
  walk: (context: T) => Promise<number>,
): Promise<number> => {
  const { io, repository } = context;
  const home = stateOf(io.env);
  const unfit = (await unstampedOf(io, home)) ?? (await readableOf(context));
  if (unfit !== undefined) {
    return refused(io, unfit);
  }
  return alone(io, home, async () => {
    const [incumbent] = await rosterOf(io.skill);
    const failing = await failingOf({ cwd: repository, skill: io.skill }, home);
    const why =
      failing === undefined
        ? await shortOf(io.env, home, incumbent)
        : `${failing}: run bun ${io.skill}/install.ts`;
    // a stop is no refusal: a terminal's ends the tools just asked too
    return why === undefined || io.signal?.aborted === true
      ? servedWalk(context, walk, home)
      : refused(io, why);
  });
};

export { withOmlx };
