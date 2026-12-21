// pooled: `each` over `items`, at most `size` at once, every worker taking the next item from one shared iterator when
// it is free; the results in `items`' order. Each item a run fans out over (a claim, a record, a tracked file) holds a
// descriptor while it runs, so an unbounded fan-out over a wide ledger or tree exhausts launchd's soft `maxfiles`, 256,
// and throws EMFILE ⁅measured 2026-12-21 · ulimit -n 256, 400 claims held at once: 150 EMFILE⁆.

// the descriptors a fan-out over files holds at once where no --jobs bounds it: a ledger's records, a tree's files, a
// sweep's leftovers; with --jobs (at most 32) walkers' five each, well under 256
const FILES_AT_ONCE = 64;

// A failure stops the pool: no worker takes an item after it, those in flight finish, and it rejects with the one
// failure, or an AggregateError of every one, each named in its message, so none goes unsaid.
const pooled = async <T, R>(
  items: readonly T[],
  size: number,
  each: (item: T) => Promise<R>,
): Promise<R[]> => {
  const results: R[] = [];
  const failures: unknown[] = [];
  const queue = items.entries();
  const next = async (): Promise<void> => {
    if (failures.length > 0) {
      return;
    }
    const { done, value } = queue.next();
    if (done === true) {
      return;
    }
    const [at, item] = value;
    try {
      results[at] = await each(item);
    } catch (error) {
      failures.push(error);
    }
    await next();
  };
  await Promise.all(Array.from({ length: size }, next));
  if (failures.length > 1) {
    throw new AggregateError(failures, failures.map(String).join('; '));
  }
  if (failures.length === 1) {
    throw failures[0];
  }
  return results;
};

export { FILES_AT_ONCE, pooled };
