// kept: which units a pass would forget have not left the tree after all. The listing that missed them may be stale (an
// event lost), or the index not the tree's whole story: another branch checked out, a rebase or merge under way, a
// removal not committed, an index deleted or emptied a moment. So before a record goes, Git is asked afresh, and a unit
// still tracked, or held by HEAD, a local branch or the newest stash, keeps it; Git failing, nothing goes.
import type { Context } from './context';
import { type Listed, listedNow, pathOf, stdoutOf, walkNameOf } from './units';

// `git cat-file`'s answer for a path a tree holds: a file, or a directory with something in it, which the top of a
// commit that removed every file is not
const HELD = /^(?:blob|tree [1-9])/u;

/**
those of `units` still in the tree; a unit that is no path, a walk of the run's (reachOf), is while a scope of it is
*/
const keptOf = async (
  units: ReadonlySet<string>,
  context: Listed & Pick<Context, 'ladder'>,
): Promise<ReadonlySet<string>> => {
  const { ladder, scopes } = context;
  const walks = new Set(ladder.walks.map((walk) => walkNameOf(walk, scopes)));
  const paths = [...units].flatMap((unit) =>
    (walks.has(unit) ? scopes : [pathOf(unit)]).map((path) => ({ path, unit })),
  );
  const listed = await listedNow(context);
  // each branch's tree once, however many branches share it; an unborn HEAD's paths are missing, no error. One lookup a unit and tree, in one Git ⁅measured 2026-12-23 · 1,000 units over 201 branches, the machine busy: 30 s, so 0.15 ms each⁆
  const format = '--format=%(tree)';
  const trees = await stdoutOf(['for-each-ref', format, 'refs/heads', 'refs/stash'], context);
  const asked = [...new Set(['HEAD', ...trees.split('\n').filter(Boolean)])].flatMap((tree) =>
    paths.map(({ path, unit }) => ({ name: `${tree}:${path === '.' ? '' : path}\0`, unit })),
  );
  const check = '--batch-check=%(objecttype) %(objectsize)';
  const input = asked.map(({ name }) => name).join('');
  const answers = await stdoutOf(['cat-file', '-Z', check], context, input);
  const held = answers.split('\0').flatMap((answer, at) => {
    const { unit } = asked[at] ?? {};
    return unit !== undefined && HELD.test(answer) ? [unit] : [];
  });
  const tracked = paths.filter(({ path }) => listed.has(path)).map(({ unit }) => unit);
  const kept = new Set(held);
  return kept.union(new Set(tracked));
};

export { keptOf };
