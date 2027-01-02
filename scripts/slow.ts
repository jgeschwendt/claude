// How long each test of a `bun test` step took, from bun's own junit report, and what the gate makes of it: past the soft
// limit a test fails its step on a quiet machine; on a busy one it passes, named and recorded.
import { coerce, float, parse, string } from 'verax';
import { loose } from '#loose';

const fs = process.getBuiltinModule('node:fs');

/**
what a step reads of the world, handed in; `load` is the 1-minute load average, `ownLimit` the test files, as the report
names them, that the soft limit passes by
*/
type Machine = {
  cores: number;
  env: Record<string, string | undefined>;
  limits: { hardMs: number; recordBytes: number; sampleMs: number; softMs: number };
  load: () => number;
  ownLimit: string[];
};
type Verdict = { isOk: boolean; lines: string[] };

const MS = 1000;
const CASE = loose('testcase', { file: string(), name: string(), time: coerce(float(), Number) });

const casesOf = (node: Bun.XML.Node): Bun.XML.Node[] =>
  node.children
    .filter((child) => typeof child === 'object' && 'name' in child)
    .flatMap((child) => (child.name === 'testcase' ? [child] : casesOf(child)));

/**
every test in the report; one that is missing, torn or short of a test by its own count throws
*/
const testsIn = async (report: string): Promise<{ file: string; ms: number; test: string }[]> => {
  const root = Bun.XML.parse(await Bun.file(report).text(), { compact: false });
  const cases = casesOf(root).map(({ attributes }) => parse(attributes, CASE));
  if (String(cases.length) !== root.attributes['tests']) {
    throw new Error(`it holds ${cases.length} tests and counts ${root.attributes['tests']}`);
  }
  return cases.map(({ file, name, time }) => ({ file, ms: Math.round(time * MS), test: name }));
};

/**
appends `text` whole to the state home's claude-gate/slow.jsonl
*/
const append = (text: string, { env, limits }: Machine): void => {
  const { HOME, XDG_STATE_HOME = '' } = env;
  const directory = `${XDG_STATE_HOME === '' ? `${HOME}/.local/state` : XDG_STATE_HOME}/claude-gate`;
  const path = `${directory}/slow.jsonl`;
  fs.mkdirSync(directory, { recursive: true });
  // full, it takes no more: two gates rotating it at once could drop lines nobody has read
  if (Bun.file(path).size + Buffer.byteLength(text) > limits.recordBytes) {
    throw new Error(`${path} is full at ${limits.recordBytes} bytes`);
  }
  fs.appendFileSync(path, text);
};

/**
records a line a test; what kept it from that is said, never thrown
*/
const record = (tests: object[], machine: Machine): string[] => {
  const text = tests.map((test) => `${JSON.stringify(test)}\n`).join('');
  try {
    append(text, machine);
    return [];
  } catch (error) {
    return [`  not recorded: ${String(error)}`];
  }
};

/**
a step whose tests all passed, `load` the highest while it ran
*/
type Passed = { load: number; report: string; step: string };
/**
the verdict on a step; a report that is not whole throws
*/
const judge = async ({ load, report, step }: Passed, machine: Machine): Promise<Verdict> => {
  const { cores, limits, ownLimit } = machine;
  const tests = await testsIn(report);
  const slow = tests.filter(({ file, ms }) => ms > limits.softMs && !ownLimit.includes(file));
  const isBusy = load > cores;
  const lines = slow.map(
    ({ file, ms, test }) =>
      `  slow on a ${isBusy ? 'busy machine, passed' : 'quiet machine'}: ${file} › ${test}: ${ms} ms, limit ${limits.softMs} ms, load ${load.toFixed(1)} on ${cores} cores`,
  );
  if (!isBusy || slow.length === 0) {
    return { isOk: slow.length === 0, lines };
  }
  const time = Temporal.Now.instant().toString();
  const recorded = slow.map(({ file, ms, test }) => ({ cores, file, load, ms, step, test, time }));
  return { isOk: true, lines: [...lines, ...record(recorded, machine)] };
};

export { type Machine, type Passed, type Verdict, judge };
