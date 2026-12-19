// invocationOf: walk.ts's argv into one of its three shapes, or the reason it is refused.
import { enums, is } from 'verax';
import type { Thinking, Walker } from './context';
import { type VerdictWord, verdictShape } from './ledger';
import { LEVELS, WALKERS, WALKER_NAMES } from './walker';

// a walk's default bound on each child, in seconds, and the bound on --report's and --verdict's own Git call
const TIMEOUT = 600;
const USAGE = `usage: walk.ts <repo> [<path>…] [--walker opus|cortex] [--jobs <n>] [--passes <n>] [--timeout <s>] [--breadth <level>] [--forever [--depth <level>]]
       walk.ts <repo> --report
       walk.ts <repo> --verdict <unit> <n> accept|reject <reason>`;
const COUNT = /^[1-9]\d{0,5}$/u;
const VERDICT_WORDS = 4;
const OPTIONS = {
  breadth: { type: 'string' },
  depth: { type: 'string' },
  forever: { type: 'boolean' },
  jobs: { type: 'string' },
  passes: { type: 'string' },
  report: { type: 'boolean' },
  timeout: { type: 'string' },
  verdict: { type: 'boolean' },
  walker: { type: 'string' },
} as const;
const walkerShape = enums('Walker', WALKER_NAMES);
const levelShape = enums('Level', LEVELS);

type Walk = {
  forever: boolean;
  jobs: number;
  mode: 'walk';
  passes: number;
  repository: string;
  scopes: readonly string[];
  thinking: Thinking;
  timeout: number;
  walker: Walker;
};
type Report = { mode: 'report'; repository: string };
type Verdict = {
  index: number;
  mode: 'verdict';
  reason: string;
  repository: string;
  unit: string;
  verdict: VerdictWord;
};
type Invocation = Report | Verdict | Walk;
type Values = {
  [Name in keyof typeof OPTIONS]?: (typeof OPTIONS)[Name]['type'] extends 'boolean'
    ? boolean
    : string;
};

/**
`--verdict`'s four words after the repository
*/
const verdictOf = (repository: string, words: readonly string[]): Verdict | string => {
  const [unit = '', index = '', word = '', reason = ''] = words;
  if (words.length !== VERDICT_WORDS || !COUNT.test(index)) {
    return '--verdict takes <unit> <n> accept|reject <reason>';
  }
  if (!is(word, verdictShape)) {
    return `--verdict takes accept or reject, not ${word}`;
  }
  return { index: Number(index), mode: 'verdict', reason, repository, unit, verdict: word };
};
/**
--breadth and --depth as thinking levels, each unset unless given; --depth, the deepening's, only beside --forever
*/
const thinkingOf = ({ breadth, depth, forever }: Values): Thinking | string => {
  const bad = [breadth, depth].find((level) => level !== undefined && !is(level, levelShape));
  if (bad !== undefined) {
    return `--breadth and --depth take ${LEVELS.join(', ')}, not ${bad}`;
  }
  if (depth !== undefined && forever !== true) {
    return '--depth is the deepening --forever runs; give it with --forever';
  }
  return { ...(is(breadth, levelShape) && { breadth }), ...(is(depth, levelShape) && { depth }) };
};
/**
a walk of `scopes` by its walker, opus unless named; its counts whole numbers from 1, --jobs the walker's own unless
given
*/
const walkOf = (repository: string, scopes: readonly string[], values: Values): Walk | string => {
  const name = values.walker ?? 'opus';
  if (!is(name, walkerShape)) {
    return `--walker takes ${WALKER_NAMES.join(' or ')}, not ${name}`;
  }
  const walker = WALKERS[name];
  const counts = {
    jobs: values.jobs ?? String(walker.jobs),
    passes: values.passes ?? '10',
    timeout: values.timeout ?? String(TIMEOUT),
  };
  const bad = Object.entries(counts).find(([, text]) => !COUNT.test(text));
  if (bad !== undefined) {
    return `--${bad[0]} takes a whole number from 1, not ${bad[1]}`;
  }
  const thinking = thinkingOf(values);
  return typeof thinking === 'string'
    ? thinking
    : {
        forever: values.forever === true,
        jobs: Number(counts.jobs),
        mode: 'walk',
        passes: Number(counts.passes),
        repository,
        scopes: scopes.length === 0 ? ['.'] : scopes,
        thinking,
        timeout: Number(counts.timeout),
        walker,
      };
};
type Parsed = { positionals: string[]; values: Values };
const parsedOf = (argv: readonly string[]): Parsed | string => {
  const { parseArgs } = process.getBuiltinModule('node:util');
  try {
    return parseArgs({ allowPositionals: true, args: [...argv], options: OPTIONS, strict: true });
  } catch (error) {
    return Error.isError(error) ? error.message : String(error);
  }
};

const invocationOf = (argv: readonly string[]): Invocation | string => {
  const parsed = parsedOf(argv);
  if (typeof parsed === 'string') {
    return parsed;
  }
  const { positionals, values } = parsed;
  const [repository, ...rest] = positionals;
  if (repository === undefined) {
    return 'no repository';
  }
  const walkFlags = [
    values.breadth,
    values.depth,
    values.forever,
    values.jobs,
    values.passes,
    values.timeout,
    values.walker,
  ];
  const modes = [values.report, values.verdict].filter(Boolean).length;
  if (modes > 0 && (modes > 1 || walkFlags.some((flag) => flag !== undefined))) {
    return '--report and --verdict stand alone';
  }
  if (values.report === true) {
    return rest.length === 0 ? { mode: 'report', repository } : '--report takes the repo alone';
  }
  if (values.verdict === true) {
    return verdictOf(repository, rest);
  }
  return walkOf(repository, rest, values);
};

export { TIMEOUT, USAGE, invocationOf };
