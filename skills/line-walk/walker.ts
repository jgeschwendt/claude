// walkOne: one unit through its walker — `claude -p` on opus or `pi -p` on the run's own oMLX, each read-only by its tool
// allowlist — on all its rungs, or deepened on one focus; its stdout parsed at the boundary: the walker's envelope read,
// then the last JSON object in the answer, held to the contract, or an error carrying the reason and the raw tail.
import { is, record, unknown, validate } from 'verax';
import type { Context, Walker } from './context';
import { type Finding, answerShapeOf } from './ledger';
import type { Unit } from './units';

const MS = 1000;
const TAIL = 400;
// the answer is sought in this much of stdout's end, so a runaway output costs a bounded scan
const WINDOW = 65_536;
// pi's thinking levels, its `--thinking <level>`
const LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
type Level = (typeof LEVELS)[number];
/**
what one walk asks: the findings the unit proposed before, never to be proposed again, and for a deepening its one
rung, walk or `structure`
*/
type Asked = { earlier: readonly Finding[]; focus?: string };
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
const answerOf = (stdout: string, unit: string, rungs: readonly string[]): Walked => {
  const result = validate(lastObject(stdout), answerShapeOf(unit, rungs));
  if (result.issues !== undefined) {
    const why = result.issues.map(({ message, path }) => `${path.join('.')}: ${message}`);
    return { error: `malformed walk (${why.join('; ')}): ${tailOf(stdout)}` };
  }
  return { findings: result.value.findings };
};
/**
`claude -p --output-format json`'s envelope: its `result` when `is_error` is false, else why not
*/
const resultOf = (stdout: string): ReturnType<Walker['read']> => {
  const envelope = tryParse(stdout.trim());
  if (!is(envelope, record(unknown()))) {
    return { error: `claude answered no JSON envelope: ${tailOf(stdout)}` };
  }
  const { is_error: isError, result } = envelope;
  if (isError === false && typeof result === 'string') {
    return { text: result };
  }
  const why = typeof result === 'string' ? result : stdout;
  return { error: `claude reported an error (is_error ${String(isError)}): ${tailOf(why)}` };
};
// opus walkers at once by default; pi on the one local oMLX takes 2
const OPUS_JOBS = 8;
const WALKER_NAMES = ['opus', 'pi'] as const;
// on demand opus walks, overnight pi on oMLX: each walker's argv, default --jobs, whether the run serves it its own
// oMLX, and stdout reader
const WALKERS: Record<(typeof WALKER_NAMES)[number], Walker> = {
  opus: {
    args: (prompt) => [
      '-p',
      '--model',
      'opus',
      '--tools',
      'Read,Grep,Glob',
      '--output-format',
      'json',
      prompt,
    ],
    command: 'claude',
    isLocal: false,
    jobs: OPUS_JOBS,
    read: resultOf,
  },
  // the model is the agent directory's default (local.ts); project-local pi resources are never loaded
  pi: {
    args: (prompt, thinking) => [
      '-p',
      '--no-session',
      '--no-mcp',
      '--no-approve',
      '--tools',
      'read,grep,find,ls',
      ...(thinking === undefined ? [] : ['--thinking', thinking]),
      prompt,
    ],
    command: 'pi',
    isLocal: true,
    jobs: 2,
    read: (stdout) => ({ text: stdout }),
  },
};

/**
one earlier finding as the brief lists it, with its verdict
*/
const earlierLineOf = ({ line, proposal, reason, rung, verdict, what }: Finding): string => {
  const judged = verdict === undefined ? 'open' : `${verdict}: ${reason ?? ''}`;
  return `- [${rung}] ${line === undefined ? '' : `${line} `}${what} → ${proposal} (${judged})`;
};
/**
the brief for `unit`, its per-unit placeholders filled in one pass, so no filled text is read as a placeholder: all
its rungs, or under `focus` that one alone; the earlier findings listed, a deepening's even when there are none
*/
const promptOf = (unit: Unit, brief: string, { earlier, focus }: Asked): string => {
  const lines = earlier.map((finding) => earlierLineOf(finding));
  const values: Record<string, string> = {
    earlier:
      focus === undefined && lines.length === 0
        ? ''
        : `\n\nThis unit's earlier proposals, open or judged; propose none of them again:\n\n${lines.join('\n') || '- none'}`,
    kind: unit.kind,
    // the answer line names the rungs a finding may carry, so a walk never answers with a containment rung
    rungs: (focus === undefined ? unit.rungs : [focus]).join(' | '),
    scope:
      focus === undefined
        ? `Walk only these, in order: ${unit.rungs.join(', ')}.`
        : `Walk only this: ${focus}.`,
    unit: unit.unit,
  };
  return brief.replaceAll(/\{\{(?<key>\w+)\}\}/gu, (whole, key: string) => values[key] ?? whole);
};
/**
`unit` walked by its walker in the repository, on all its rungs at the breadth level or on `focus` at the depth level,
killed past the timeout or when the run aborts
*/
const walkOne = async (unit: Unit, context: Context, asked: Asked): Promise<Walked> => {
  const { brief, io, repository, thinking, timeout, walker } = context;
  const { focus } = asked;
  const prompt = promptOf(unit, brief, asked);
  const level = focus === undefined ? thinking.breadth : thinking.depth;
  const child = Bun.spawn([walker.command, ...walker.args(prompt, level)], {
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
    return {
      error: `${walker.command} ended by ${child.signalCode} (${cause}): ${tailOf(stderr)}`,
    };
  }
  const read =
    code === 0
      ? walker.read(stdout)
      : { error: `${walker.command} exited ${code}: ${tailOf(stderr)}` };
  const rungs = focus === undefined ? unit.rungs : [focus];
  return 'error' in read ? read : answerOf(read.text, unit.unit, rungs);
};

export { LEVELS, type Level, WALKERS, WALKER_NAMES, walkOne };
