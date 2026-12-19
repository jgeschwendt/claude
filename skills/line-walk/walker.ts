// walkOne: one unit through `cortex code -p`, read-only by its tool allowlist, and its stdout parsed at the boundary:
// the last JSON object in it, held to the contract, or an error carrying the reason and the raw tail.
import { validate } from 'verax';
import type { Context } from './context';
import { type Finding, answerShapeOf } from './ledger';
import type { Unit } from './units';

const MS = 1000;
const TAIL = 400;
// the answer is sought in this much of stdout's end, so a runaway output costs a bounded scan
const WINDOW = 65_536;
type Walked = { error: string } | { findings: Finding[] };

const tailOf = (text: string): string => text.trim().slice(-TAIL);
const tryParse = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    // not JSON from this brace: the caller tries the one before it
    return undefined;
  }
};
/**
the last JSON object in `stdout`: from its last `}`, the `{` furthest right whose span parses
*/
const lastObject = (stdout: string): unknown => {
  const text = stdout.slice(-WINDOW);
  const end = text.lastIndexOf('}') + 1;
  const starts = text.slice(0, end).matchAll(/\{/gu).toArray().toReversed();
  for (const { index } of starts) {
    const value = tryParse(text.slice(index, end));
    if (value !== undefined) {
      return value;
    }
  }
  return undefined;
};
/**
the walker's stdout held to the contract for `unit`: answered for it, on its own rungs; each failure named by its path
*/
const answerOf = (stdout: string, { rungs, unit }: Unit): Walked => {
  const result = validate(lastObject(stdout), answerShapeOf(unit, rungs));
  if (result.issues !== undefined) {
    const why = result.issues.map(({ message, path }) => `${path.join('.')}: ${message}`);
    return { error: `malformed walk (${why.join('; ')}): ${tailOf(stdout)}` };
  }
  return { findings: result.value.findings };
};

/**
`unit` walked by cortex in the repository, killed past the timeout or when the run aborts; the brief's per-unit
placeholders filled in one pass, so no filled text is read as a placeholder
*/
const walkOne = async (unit: Unit, context: Context): Promise<Walked> => {
  const { brief, io, repository, timeout } = context;
  const values: Record<string, string> = {
    kind: unit.kind,
    rungs: unit.rungs.join(', '),
    unit: unit.unit,
  };
  const prompt = brief.replaceAll(
    /\{\{(?<key>\w+)\}\}/gu,
    (whole, key: string) => values[key] ?? whole,
  );
  const tools = ['--tools', 'read,grep,find,ls'];
  const child = Bun.spawn(['cortex', 'code', '-p', '--no-session', '--no-mcp', ...tools, prompt], {
    cwd: repository,
    env: io.env,
    signal: io.signal,
    stderr: 'pipe',
    stdin: 'ignore',
    stdout: 'pipe',
    timeout: timeout * MS,
  });
  const [stdout, stderr, code] = await Promise.all([
    child.stdout.text(),
    child.stderr.text(),
    child.exited,
  ]);
  if (child.signalCode !== null) {
    const cause = io.signal?.aborted === true ? 'the run aborted' : `timeout ${timeout} s`;
    return { error: `cortex ended by ${child.signalCode} (${cause}): ${tailOf(stderr)}` };
  }
  return code === 0
    ? answerOf(stdout, unit)
    : { error: `cortex exited ${code}: ${tailOf(stderr)}` };
};

export { walkOne };
