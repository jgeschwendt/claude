// scoped: what a walk's scopes hold, asked once, before a walker or an oMLX starts. A scope Git tracks nothing under (a
// slip of the keys, a path untracked or ignored) is refused, named, whatever the others hold, and so is a run whose
// every file is generated, vendored, binary, a symlink or gone from the worktree: a run that walks nothing never passes for one
// that settled. One in another spelling than Git's that names the same file on the volume is told Git's. But a scope whose
// files were removed is let through while the ledger holds records a pass would forget there (forget.ts), and said: that run forgets them, and the next is refused.
import type { Context } from './context';
import { goneOf } from './forget';
import { all } from './ledger';
import { nameOf } from './shown';
import { isInScope, pathOf, spelledIn, unitsOf } from './units';

/**
`refusal`, why the run is refused; else whether it has no unit to walk (`isEmpty`), only records to forget
*/
type Scoped = { isEmpty: boolean } | { refusal: string };

const scopedOf = async (context: Omit<Context, 'watchdog'>): Promise<Scoped> => {
  const { io, repository, scopes, state } = context;
  const { listed, units } = await unitsOf(context);
  const isEmpty = units.length === 0;
  const untracked = scopes.filter((scope) => !listed.has(scope));
  if (!isEmpty && untracked.length === 0) {
    return { isEmpty };
  }
  const gone = await goneOf(listed, await all(state), context);
  // a record under no scope is one of the run's own walks, gone with all its scopes held
  const paths = gone.map(({ unit }) => pathOf(unit));
  const isLeft = (scope: string): boolean =>
    paths.some((path) => isInScope([scope], path) || !isInScope(scopes, path));
  const unknown = untracked.find((scope) => !isLeft(scope));
  if (unknown !== undefined) {
    const spelled = await spelledIn(unknown, context);
    const why =
      spelled === undefined ? 'no file there' : `it as ${nameOf(spelled)}, so name it so,`;
    return { refusal: `${nameOf(unknown)}: Git tracks ${why} in ${repository}` };
  }
  if (gone.length === 0) {
    const named = scopes.map((scope) => nameOf(scope)).join(' ');
    return {
      refusal: `nothing to walk under ${named}: each file Git tracks there is generated, vendored, binary, a symlink or gone from the worktree`,
    };
  }
  for (const scope of untracked) {
    io.stdout(
      `${nameOf(scope)}: Git tracks no file there any more; its records are forgotten, but those judged or that may hold a fault\n`,
    );
  }
  return { isEmpty };
};

export { scopedOf };
