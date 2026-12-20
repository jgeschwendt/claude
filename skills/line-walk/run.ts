// run(argv, io): walk.ts behind its entry. Bad argv is refused with the usage (2); a SKILL.md without its ladder's two
// tables, a path that is not a Git repository, or a scope outside the repository is refused (1). Otherwise it reports,
// records a verdict, or walks to the fixed point (`--forever`: and on), resolving 1 when a walk erred; a walk on pi
// runs beside its own oMLX (local.ts).
import type { Context, Io } from './context';
import { forever } from './forever';
import { TIMEOUT, USAGE, invocationOf } from './invocation';
import { ladderOf } from './ladder';
import { ledgerOf } from './ledger';
import { withOmlx } from './local';
import { report } from './report';
import { settle } from './settle';
import { git } from './units';
import { verdict } from './verdict';

const run = async (argv: readonly string[], io: Io): Promise<number> => {
  const refuse = (why: string, code = 1): number => {
    io.stderr(why);
    return code;
  };
  const invocation = invocationOf(argv);
  if (typeof invocation === 'string') {
    return refuse(`${invocation}\n${USAGE}`, 2);
  }
  const ladder = ladderOf(await Bun.file(`${io.skill}/SKILL.md`).text());
  if (ladder === undefined) {
    return refuse(
      `${io.skill}/SKILL.md has no "## The ladder" section with its rungs and walks tables`,
    );
  }
  const path = process.getBuiltinModule('node:path');
  const repository = path.resolve(invocation.repository);
  const timeout = invocation.mode === 'walk' ? invocation.timeout : TIMEOUT;
  const gitDirectory = await git(['rev-parse', '--absolute-git-dir'], { io, repository, timeout });
  if ('error' in gitDirectory) {
    return refuse(`${repository}: ${gitDirectory.error}`);
  }
  const state = await ledgerOf(gitDirectory.stdout.trim());
  if (invocation.mode === 'report') {
    return report(state, ladder.ranks, io);
  }
  if (invocation.mode === 'verdict') {
    return verdict(state, invocation, io);
  }
  const scopes = invocation.scopes.map(
    (scope) => path.relative(repository, path.resolve(repository, scope)) || '.',
  );
  const outside = scopes.find((scope) => scope.startsWith('..'));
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
    scopes,
    state,
    thinking: invocation.thinking,
    timeout,
    walker: invocation.walker,
    writes: { count: 0 },
  };
  const walk = async (walked: Context): Promise<number> =>
    invocation.forever ? forever(walked) : settle(walked);
  return invocation.walker.isLocal ? withOmlx(context, walk) : walk(context);
};

export { run };
