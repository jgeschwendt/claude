// run(argv, io): walk.ts behind its entry. Bad argv is refused with the usage (2); a SKILL.md without its ladder's two
// tables, a path that is not a Git repository's top level (placed.ts), or a scope outside it or holding nothing (scoped.ts) is refused (1). Otherwise it reports,
// records a verdict, or walks to the fixed point (`--forever`: and on, to its --until or walk cap, bound.ts), resolving
// 1 when a walk erred (walking.ts).
import type { Io } from './context';
import { USAGE, invocationOf } from './invocation';
import { ladderOf } from './ladder';
import { ledgerOf } from './ledger';
import { placedOf } from './placed';
import { report } from './report';
import { scopedOf } from './scoped';
import { composedIn } from './units';
import { verdict } from './verdict';
import { walking } from './walking';

const run = async (argv: readonly string[], io: Io): Promise<number> => {
  const refuse = (why: string): number => {
    io.stderr(why);
    return 1;
  };
  const invocation = invocationOf(argv);
  if (typeof invocation === 'string') {
    for (const line of [invocation, ...USAGE.split('\n')]) {
      io.stderr(line);
    }
    return 2;
  }
  const ladder = ladderOf(await Bun.file(`${io.skill}/SKILL.md`).text());
  if (ladder === undefined) {
    return refuse(
      `${io.skill}/SKILL.md has no "## The ladder" section with its rungs and walks tables`,
    );
  }
  const placed = await placedOf(invocation, { argv, io });
  if ('refusal' in placed) {
    return refuse(placed.refusal);
  }
  const { repository } = placed;
  const state = await ledgerOf(placed.gitDirectory);
  if (invocation.mode === 'report') {
    return report(state, ladder.ranks, io);
  }
  if (invocation.mode === 'verdict') {
    return verdict(state, invocation, io);
  }
  const { timeout } = invocation;
  const path = process.getBuiltinModule('node:path');
  const named = invocation.scopes.map(
    (scope) => path.relative(repository, path.resolve(repository, scope)) || '.',
  );
  const scopes = await composedIn(named, { io, repository, timeout });
  const outside = scopes.find((scope) => scope === '..' || scope.startsWith('../'));
  if (outside !== undefined) {
    return refuse(`${outside} is outside ${repository}`);
  }
  const [template, lessons] = await Promise.all([
    Bun.file(`${io.skill}/brief.md`).text(),
    Bun.file(`${io.skill}/lessons.md`).text(),
  ]);
  const context = {
    brief: template
      .replace('{{ladder}}', () => ladder.text)
      .replace('{{lessons}}', () => lessons.trim()),
    errored: new Set<string>(),
    io,
    jobs: invocation.jobs,
    ladder,
    passes: invocation.passes,
    repository,
    rewalkOpen: invocation.rewalkOpen,
    scopes,
    // before a pi run's oMLX boots, so --until counts from the run's start
    started: io.now(),
    state,
    thinking: invocation.thinking,
    timeout,
    walker: invocation.walker,
    writes: { count: 0 },
  };
  const scoped = await scopedOf(context);
  return 'refusal' in scoped
    ? refuse(scoped.refusal)
    : walking(context, { isEmpty: scoped.isEmpty, spec: invocation.forever });
};

export { run };
