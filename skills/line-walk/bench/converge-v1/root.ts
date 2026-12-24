// Where a run's clones are, its driver's ledger in one: a directory of its own, in no repository, its path kept in the run, so another TMPDIR or a week's rest finds it again.
const fs = process.getBuiltinModule('node:fs/promises');
// what no cleaner of macOS's empties, unlike $TMPDIR and /tmp ⁅verified 2026-12-24 · hier(7): kept between system reboots; the paths named in tmp_cleaner and dirhelper are /tmp and /var/folders⁆; $CONVERGE_SCRATCH in its place
const DURABLE = '/private/var/tmp';
const NAME = /\/t-[\da-f-]{36}$/u;

type Environment = Record<string, string | undefined>;

/**
the directory new clones go in, no repository's
*/
const baseOf = async (environment: Environment): Promise<string> => {
  const { CONVERGE_SCRATCH: scratch = DURABLE, PATH: path } = environment;
  const base = await fs.realpath(scratch);
  const asked = ['git', '-C', base, 'rev-parse', '--show-toplevel'];
  const inside = Bun.spawnSync(asked, { env: { PATH: path } });
  if (inside.exitCode === 0) {
    throw new Error(`${base} is in the repository ${inside.stdout.toString().trim()}`);
  }
  return base;
};
const rootOf = async (directory: string, environment: Environment): Promise<string> => {
  const kept = Bun.file(`${directory}/root`);
  if (await kept.exists()) {
    return kept.text();
  }
  // its name tells a judge nothing of the run
  const root = `${await baseOf(environment)}/t-${crypto.randomUUID()}`;
  await Bun.write(`${directory}/root.part`, root);
  await fs.rename(`${directory}/root.part`, `${directory}/root`);
  return root;
};
/**
the run's clones taken away, once it needs them no more; done before, nothing
*/
const cleared = async (directory: string): Promise<void> => {
  const kept = Bun.file(`${directory}/root`);
  const root = (await kept.exists()) ? await kept.text() : '';
  await (NAME.test(root) ? fs.rm(root, { force: true, recursive: true }) : undefined);
};

export { cleared, rootOf };
