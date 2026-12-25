// converge(argv, io): converge.ts behind its entry: the runs listed, or one driven to its end under the bench's lock, so this Mac never holds two.
import { parse } from 'verax';
import { held } from '#claim';
import { byCodeUnit } from '#units';
import { type Watchdog, watchdogFor } from '#walker';
import { drive } from './drive';
import { type Named, type Start, startOf } from './files';
import { CAPPED, type Caps } from './report';
import { cleared, rootOf } from './root';
import { capsShape } from './shapes';
import { smoke } from './smoke';

const fs = process.getBuiltinModule('node:fs/promises');
// a run's longest sitting, in ms; past it the run is stopped, and resumes when it is run again
const SITTING_MS = 21_600_000;
type Environment = Record<string, string | undefined>;
type Io = {
  env: Environment;
  mac: Parameters<typeof drive>[2]['mac'];
  signal: AbortSignal;
  stderr: (text: string) => void;
  stdout: (text: string) => void;
};
type Asked = {
  directory?: string;
  given: Partial<Caps>;
  isSmoke: boolean;
  named: Named;
  runs: string;
};
// a run's caps when none were given it
const DOLLARS = 150;
const WALKS = 400;
const CAPS: Caps = { dollars: DOLLARS, walks: WALKS };
// what --smoke may take
const SMOKE_DOLLARS = 15;
const SMOKE: Caps = { dollars: SMOKE_DOLLARS, walks: 1 };

/**
the caps among `words`, or nothing when one is no whole number above 0
*/
const givenOf = (words: Record<string, string | undefined>): Partial<Caps> | undefined => {
  const caps = Object.entries(words).filter(([, word]) => word !== undefined);
  return caps.some(([, word = '']) => !/^[1-9]\d*$/u.test(word))
    ? undefined
    : Object.fromEntries(caps.map(([name, word]) => [name, Number(word)]));
};
const runsOf = ({
  HOME: home,
  XDG_STATE_HOME: state = `${home}/.local/state`,
}: Environment): string => `${state}/line-walk/converge`;
/**
what `argv` asks for: the directory of the run it names, none to list them, and what that run is to be of
*/
const askedOf = (argv: readonly string[], environment: Environment): Asked => {
  const option = { type: 'string' } as const;
  const { positionals, values } = process.getBuiltinModule('node:util').parseArgs({
    allowPositionals: true,
    args: [...argv],
    options: {
      auditor: option,
      dollars: option,
      driver: option,
      smoke: { type: 'boolean' },
      target: option,
      walks: option,
    },
  });
  const run = positionals.join(' ');
  const { dollars, smoke: isSmoke = false, walks, ...named } = values;
  const given = givenOf({ dollars, walks });
  // --smoke has caps of its own
  const isTwice = isSmoke && (dollars ?? walks) !== undefined;
  if (given === undefined || isTwice || !/^(?:[a-z\d][\w-]*)?$/u.test(run)) {
    throw new Error(
      'usage: converge.ts [<run>] [--driver <dir> --auditor <dir>] [--target <dir>] [--smoke | [--walks <n>] [--dollars <n>]]',
    );
  }
  const runs = runsOf(environment);
  return { directory: run === '' ? undefined : `${runs}/${run}`, given, isSmoke, named, runs };
};
/**
the entry that does what `argv` asks for: this one to list the runs, else the run's own copy, frozen as it started, so a harness edited since never finishes a run another began
*/
const harnessOf = async (argv: readonly string[], environment: Environment): Promise<string> => {
  const { directory, named } = askedOf(argv, environment);
  if (directory === undefined) {
    return `${import.meta.dir}/converge.ts`;
  }
  await startOf(directory, named);
  return fs.realpath(`${directory}/frozen/harness/bench/converge-v1/converge.ts`);
};
/**
each run under `runs`, and the first line of its summary once it has one
*/
const listed = async (runs: string): Promise<string> => {
  const entries = await fs.readdir(runs, { withFileTypes: true });
  const names = entries.filter((entry) => entry.isDirectory()).map(({ name }) => name);
  const lines = await Promise.all(
    names.toSorted(byCodeUnit).map(async (name) => {
      const summary = Bun.file(`${runs}/${name}/summary.txt`);
      const text = (await summary.exists()) ? await summary.text() : 'unfinished';
      return `${name} · ${text.split('\n', 1)[0]}\n`;
    }),
  );
  return `runs ${names.length}\n${lines.join('')}`;
};

/**
the caps the run in `directory` goes by, those `given` over the ones it had; and its summary when it is done: one a cap cut short is not, once a cap is raised
*/
const standingOf = async (
  directory: string,
  given: Partial<Caps>,
): Promise<{ caps: Caps; summary?: string }> => {
  const [file, done] = [`${directory}/caps.json`, `${directory}/summary.txt`];
  const kept = (await fs.exists(file)) ? parse(await Bun.file(file).json(), capsShape) : CAPS;
  const caps = { ...kept, ...given };
  const summary = (await fs.exists(done)) ? await Bun.file(done).text() : undefined;
  const isRaised = caps.dollars > kept.dollars || caps.walks > kept.walks;
  return isRaised && summary?.startsWith(CAPPED) === true ? { caps } : { caps, summary };
};
/**
the run in `directory` taken by `work` to its summary, no other beside it
*/
const sitting = async (
  directory: string,
  io: Io & { caps: Caps },
  work: (bounded: Parameters<typeof drive>[2]) => Promise<string>,
): Promise<string> => {
  const outcome = await held(`${directory}/../lock`, async () => {
    // the summary first: a kill between the two leaves a run to resume, never an old summary under new caps
    await fs.rm(`${directory}/summary.txt`, { force: true });
    await Bun.write(`${directory}/caps.json`, JSON.stringify(io.caps));
    await Promise.all(
      ['calls', 'logs', 'steps'].map(async (name) =>
        fs.mkdir(`${directory}/${name}`, { recursive: true }),
      ),
    );
    await using watchdog: AsyncDisposable & Watchdog = watchdogFor();
    const signal = AbortSignal.any([io.signal, watchdog.lost, AbortSignal.timeout(SITTING_MS)]);
    return await work({ ...io, root: await rootOf(directory, io.env), signal, watchdog });
  });
  if ('holder' in outcome) {
    throw new Error(`another run (pid ${outcome.holder}) holds the bench: one at a time`);
  }
  return outcome.value;
};
/**
the smoke test (smoke.ts) in a new run's `directory`, its clone gone however it ends
*/
const smoked = async (directory: string, start: Start, io: Io): Promise<string> => {
  if (await fs.exists(`${directory}/caps.json`)) {
    throw new Error(`${directory} is a run already: name another`);
  }
  try {
    return await sitting(directory, { ...io, caps: SMOKE }, async (bounded) =>
      smoke(directory, start, bounded),
    );
  } finally {
    await cleared(directory);
  }
};
/**
the run in `directory` driven to its summary, or the one it has; a capped run's clones stay, for it to go on from
*/
const driven = async (
  directory: string,
  start: Start,
  { given, ...io }: Io & { given: Partial<Caps> },
): Promise<string> => {
  const standing = await standingOf(directory, given);
  const summary =
    standing.summary ??
    (await sitting(directory, { ...io, caps: standing.caps }, async (bounded) =>
      drive(directory, start, bounded),
    ));
  await (summary.startsWith(CAPPED) ? undefined : cleared(directory));
  return summary;
};
const converge = async (argv: readonly string[], io: Io): Promise<void> => {
  const { directory, given, isSmoke, named, runs } = askedOf(argv, io.env);
  await fs.mkdir(runs, { recursive: true });
  if (directory === undefined) {
    io.stdout(await listed(runs));
    return;
  }
  const start = await startOf(directory, named);
  io.stdout(
    await (isSmoke ? smoked(directory, start, io) : driven(directory, start, { ...io, given })),
  );
};

export { converge, harnessOf };
