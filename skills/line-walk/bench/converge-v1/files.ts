// What a run reads by name, and all of it frozen as the run starts: the harness with its prompts and lessons, the target with its plants and proofs, the driver and the auditor, so nothing edited meanwhile reaches a run or its resume.
import { type Infer, parse } from 'verax';
import { sha256 } from '#ledger';
import { byCodeUnit } from '#units';
import { startShape, targetShape } from './shapes';

const fs = process.getBuiltinModule('node:fs/promises');
// what of a line-walk directory a run does not need: its tests and docs, and every bench but this one, which a driver goes without too
const LEFT_OUT = /^\/(?:docs|node_modules|bench\/(?!converge-v1))|\.test\.ts$|\/fake-/u;
const LESSONS = `${import.meta.dir}/lessons.md`;
const DIGEST = 8;

type Start = Infer<typeof startShape>;
type Named = { auditor?: string; driver?: string; target?: string };

/**
the files under `cwd` that match `pattern`, in order
*/
const filesIn = async (cwd: string, pattern: string): Promise<string[]> => {
  const glob = new Bun.Glob(pattern);
  const names = await Array.fromAsync(glob.scan({ cwd, dot: true }));
  return names.toSorted(byCodeUnit);
};
/**
the prompt `template` beside this file, each `{{key}}` filled in one pass
*/
const filled = async (template: string, values: Record<string, string>): Promise<string> => {
  const text = await Bun.file(`${import.meta.dir}/${template}`).text();
  return text.replaceAll(/\{\{(?<key>\w+)\}\}/gu, (_whole, key: string) => values[key] ?? '');
};
const digestOf = async (directory: string): Promise<string> => {
  const files = await filesIn(directory, '**/*');
  const digests = await Promise.all(
    files.map(async (file) => [file, sha256(await Bun.file(`${directory}/${file}`).bytes())]),
  );
  return sha256(JSON.stringify(digests)).slice(0, DIGEST);
};
const copied = async (from: string, to: string, leftOut: RegExp): Promise<void> => {
  await fs.cp(from, to, {
    filter: (file) => !leftOut.test(file.slice(from.length)),
    recursive: true,
  });
};
/**
all a run reads, copied into `part`; the drivers without this bench and told its lessons, each the same ones
*/
const gather = async (
  part: string,
  { auditor, driver, target }: Required<Named>,
): Promise<void> => {
  await copied(await fs.realpath(`${import.meta.dir}/../..`), `${part}/harness`, LEFT_OUT);
  await copied(target, `${part}/target`, /\.test\.ts$/u);
  await Promise.all(
    Object.entries({ auditor, driver }).map(async ([name, from]) => {
      await copied(from, `${part}/${name}`, new RegExp(`${LEFT_OUT.source}|^/bench$`, 'u'));
      await fs.copyFile(LESSONS, `${part}/${name}/lessons.md`);
    }),
  );
  // the one dependency of them all, where each finds it: what it publishes, no link to a checkout
  const verax = Bun.resolveSync('verax/package.json', import.meta.dir);
  const from = verax.slice(0, verax.lastIndexOf('/'));
  await copied(await fs.realpath(from), `${part}/node_modules/verax`, /^\/(?!dist|package\.json)/u);
};
/**
the repository `target` is of: the one it names, else the one this harness is in
*/
const repositoryOf = async (target: string): Promise<string> => {
  const { repository } = parse(await Bun.file(`${target}/target.json`).json(), targetShape);
  const top = Bun.spawnSync(['git', '-C', import.meta.dir, 'rev-parse', '--show-toplevel']);
  return repository ?? top.stdout.toString().trim();
};
/**
`named` copied into `at`, whole or not at all
*/
const freeze = async (at: string, named: Named): Promise<void> => {
  const { auditor, driver, target = `${import.meta.dir}/skills-ab` } = named;
  if (driver === undefined || auditor === undefined) {
    throw new Error(
      'a new run needs --driver <line-walk dir> and --auditor <line-walk dir>, which finds what the driver left: a driver that finds nothing would find its own work faultless',
    );
  }
  const part = `${at}.${crypto.randomUUID()}.part`;
  await gather(part, { auditor, driver, target });
  const start = {
    auditor,
    digest: await digestOf(part),
    driver,
    driverDigest: await digestOf(`${part}/driver`),
    repository: await repositoryOf(target),
    target,
  };
  await Bun.write(`${part}.json`, JSON.stringify(start));
  await fs.rename(`${part}.json`, `${at}.json`);
  await fs.rename(part, at);
};
/**
what the run in `directory` was started with, frozen now when it is new; a run asked for with another driver, auditor or target than its own, or whose frozen files changed, is refused
*/
const startOf = async (directory: string, given: Named): Promise<Start> => {
  const at = `${directory}/frozen`;
  const real = await Promise.all(
    Object.entries(given).map(async ([name, path]) => [name, await fs.realpath(path)] as const),
  );
  await ((await fs.exists(at)) ? undefined : freeze(at, Object.fromEntries(real)));
  const start = parse(await Bun.file(`${at}.json`).json(), startShape);
  const others = real
    .filter(([name, path]) => Reflect.get(start, name) !== path)
    .map(([name, path]) => `${name} is not ${path}`);
  if (others.length > 0) {
    throw new Error(`this run's ${others.join(', ')}: name another run`);
  }
  if ((await digestOf(at)) !== start.digest) {
    throw new Error(`${at} is not as it was frozen (${start.digest}): start another run`);
  }
  return start;
};

export { LESSONS, type Named, type Start, filesIn, filled, startOf };
