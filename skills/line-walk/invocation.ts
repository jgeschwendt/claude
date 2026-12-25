// invocationOf: walk.ts's argv into one of its three shapes, or the reason it is refused.
import { enums, is } from 'verax';
import type { Thinking, Walker } from './context';
import { type VerdictWord, type Weight, verdictShape, weightShape } from './ledger';
import { LEVELS, WALKERS, WALKER_NAMES, tryParse } from './walker';

// a walk's default bound on each child, in seconds, and the bound on --report's and --verdict's own Git call
const TIMEOUT = 600;
const USAGE = `usage: walk.ts <repo> [<path>…] [--walker opus|pi] [--jobs <n>] [--timeout <s>] [--breadth <level>] [--rewalk-open]
       walk.ts <repo> [<path>…] --walker pi --forever [--until <HH:MM>] [--walks <n>] [--depth <level>] [and the flags above]
       walk.ts <repo> --report [--held]
       walk.ts <repo> --verdict <unit> <n>@<id> accept|reject <reason> [--weight fault|structure|wording]
       walk.ts <repo> --verdict <unit> <n>@<id> dup <unit> <m>@<id>
       walk.ts <repo> --verdict <unit> <n>@<id> landed`;
const COUNT = /^[1-9]\d{0,5}$/u;
// the most walker processes a run holds at once, each with its own children
const MAX_JOBS = 32;
// --forever's walk cap unless --walks names one: past a night of oMLX walks at 2 jobs ⁅measured 2026-12-19 · one walk of the bench on oMLX 83–222 s⁆
const WALKS = 1000;
// --until's local time of day
const CLOCK = /^(?<hour>[01]\d|2[0-3]):(?<minute>[0-5]\d)$/u;
// a finding as --verdict names it: its number within the unit and a prefix of its identity, as --report prints them
const REF = /^(?<index>[1-9]\d{0,5})@(?<identity>[\da-f]{4,64})$/u;
const VERDICT_FORM =
  '--verdict takes <unit> <n>@<id> accept|reject <reason>, <unit> <n>@<id> dup <unit> <m>@<id> or <unit> <n>@<id> landed, as --report prints each <n>@<id>';
// every set of options that is no walk: one of theirs stands in no other
const ALONE: readonly (readonly string[])[] = [
  ['held', 'report'],
  ['report'],
  ['verdict'],
  ['verdict', 'weight'],
];
const OPTIONS = {
  'breadth': { type: 'string' },
  'depth': { type: 'string' },
  'forever': { type: 'boolean' },
  'held': { type: 'boolean' },
  'jobs': { type: 'string' },
  'report': { type: 'boolean' },
  // walk a unit again over the open proposals its record holds, which a walk otherwise leaves for their verdicts
  'rewalk-open': { type: 'boolean' },
  'timeout': { type: 'string' },
  'until': { type: 'string' },
  'verdict': { type: 'boolean' },
  'walker': { type: 'string' },
  'walks': { type: 'string' },
  'weight': { type: 'string' },
} as const;
const walkerShape = enums(WALKER_NAMES);
const levelShape = enums(LEVELS);

// a local time of day
type Clock = { hour: number; minute: number };
// --forever's bounds: it ends cleanly at the next `until` or after `walks` walks, whichever comes first
type Forever = { until?: Clock; walks: number };
type Walk = {
  forever?: Forever;
  jobs: number;
  mode: 'walk';
  repository: string;
  rewalkOpen: boolean;
  scopes: readonly string[];
  thinking: Thinking;
  timeout: number;
  walker: Walker;
};
// `isHeld`: what repeat walks held back, in the proposals' place
type Report = { isHeld: boolean; mode: 'report'; repository: string };
// a finding named: its number within its unit and a prefix of its identity, so a re-walk that renumbers is caught
type Ref = { identity: string; index: number };
// a finding's ruling: a verdict with its reason, and the judge's own weight if given, a duplicate of another finding, which takes that one's, or its change landed
type Ruling =
  | { original: Ref & { unit: string }; verdict: 'dup' }
  | { reason: string; verdict: VerdictWord; weight?: Weight }
  | { verdict: 'landed' };
type Verdict = Ref & Ruling & { mode: 'verdict'; repository: string; unit: string };
type Invocation = Report | Verdict | Walk;
type Values = {
  [Name in keyof typeof OPTIONS]?: (typeof OPTIONS)[Name]['type'] extends 'boolean'
    ? boolean
    : string;
};

/**
`<n>@<id>` as a finding's number and identity prefix, or nothing when it is not one
*/
const refOf = (word: string): Ref | undefined => {
  const { identity, index } = REF.exec(word)?.groups ?? {};
  return identity === undefined ? undefined : { identity, index: Number(index) };
};
/**
a unit as --verdict takes it: as --report prints it, so a name --report escaped (a JSON string, quoted) is read back
through JSON; any other word as is
*/
const unitOf = (word: string): string => {
  // a name that only starts with a quote parses as no JSON string, and is taken as is
  const parsed = word.startsWith('"') ? tryParse(word) : undefined;
  return typeof parsed === 'string' ? parsed : word;
};
/**
the ruling after `--verdict <unit> <n>@<id>`: accept or reject and its reason, never blank, as each later brief tells it, dup and the original's unit, number
and identity prefix, or landed alone
*/
const rulingOf = (words: readonly string[], weight?: string): Ruling | string => {
  const [word = '', ...rest] = words;
  const [first = '', second = ''] = rest;
  if (weight !== undefined && !(is(word, verdictShape) && is(weight, weightShape))) {
    return `--weight takes fault, structure or wording beside accept or reject, not ${word} ${weight}`;
  }
  if (word === 'dup') {
    const original = refOf(second);
    return original !== undefined && rest.length === 2
      ? { original: { ...original, unit: unitOf(first) }, verdict: 'dup' }
      : VERDICT_FORM;
  }
  if (!is(word, verdictShape)) {
    return word === 'landed' && rest.length === 0
      ? { verdict: word }
      : `--verdict takes accept, reject, dup or landed alone, not ${word}`;
  }
  return rest.length === 1 && first.trim() !== ''
    ? { reason: first, verdict: word, ...(is(weight, weightShape) && { weight }) }
    : VERDICT_FORM;
};
/**
`--verdict`'s words after the repository
*/
const verdictOf = (
  repository: string,
  words: readonly string[],
  { weight }: Values,
): Verdict | string => {
  const [unit = '', named = '', ...rest] = words;
  const ref = refOf(named);
  if (ref === undefined) {
    return VERDICT_FORM;
  }
  const ruling = rulingOf(rest, weight);
  return typeof ruling === 'string'
    ? ruling
    : { ...ruling, ...ref, mode: 'verdict', repository, unit: unitOf(unit) };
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
--forever's bounds, with it only and on pi alone: --until a local HH:MM, --walks a whole number from 1 (WALKS)
*/
const foreverOf = ({ forever, until, walker, walks }: Values): Forever | string | undefined => {
  if (forever !== true) {
    return until === undefined && walks === undefined
      ? undefined
      : '--until and --walks bound --forever; give them with it';
  }
  if (walker !== 'pi') {
    return '--forever walks without end on --walker pi alone: opus walks on demand';
  }
  const { hour, minute } = CLOCK.exec(until ?? '')?.groups ?? {};
  if (until !== undefined && hour === undefined) {
    return `--until takes a local time HH:MM, not ${until}`;
  }
  const cap = walks ?? String(WALKS);
  return COUNT.test(cap)
    ? {
        ...(hour !== undefined && { until: { hour: Number(hour), minute: Number(minute) } }),
        walks: Number(cap),
      }
    : `--walks takes a whole number from 1, not ${cap}`;
};
/**
a walk's thinking levels and --forever's bounds, or why either is refused
*/
const settingsOf = (values: Values): string | { forever?: Forever; thinking: Thinking } => {
  const thinking = thinkingOf(values);
  if (typeof thinking === 'string') {
    return thinking;
  }
  const forever = foreverOf(values);
  return typeof forever === 'string'
    ? forever
    : { ...(forever !== undefined && { forever }), thinking };
};
/**
why `--<key> <text>` is refused: not a whole number from 1, or --jobs past MAX_JOBS
*/
const countRefusalOf = (key: string, text: string): string | undefined => {
  if (!COUNT.test(text)) {
    return `--${key} takes a whole number from 1, not ${text}`;
  }
  return key === 'jobs' && Number(text) > MAX_JOBS
    ? `--jobs takes a whole number from 1 to ${MAX_JOBS}, not ${text}`
    : undefined;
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
    timeout: values.timeout ?? String(TIMEOUT),
  };
  // an empty path, as an unset variable quoted gives, would read as the directory itself: a slip walks no whole repository
  const bad = [repository, ...scopes].includes('')
    ? 'a repository or path is empty'
    : Object.entries(counts)
        .map(([key, text]) => countRefusalOf(key, text))
        .find((refusal) => refusal !== undefined);
  if (bad !== undefined) {
    return bad;
  }
  const settings = settingsOf(values);
  return typeof settings === 'string'
    ? settings
    : {
        ...(settings.forever !== undefined && { forever: settings.forever }),
        jobs: Number(counts.jobs),
        mode: 'walk',
        repository,
        rewalkOpen: values['rewalk-open'] === true,
        scopes: scopes.length === 0 ? ['.'] : scopes,
        thinking: settings.thinking,
        timeout: Number(counts.timeout),
        walker,
      };
};
/**
`--report`, which takes no words after the repository
*/
const reportOf = (
  repository: string,
  words: readonly string[],
  { held }: Values,
): Report | string =>
  words.length === 0
    ? { isHeld: held === true, mode: 'report', repository }
    : '--report takes the repo alone';
type Parsed = { positionals: string[]; values: Values };
const parsedOf = (argv: readonly string[]): Parsed | string => {
  const { parseArgs } = process.getBuiltinModule('node:util');
  try {
    return parseArgs({ allowPositionals: true, args: [...argv], options: OPTIONS });
  } catch (error) {
    return Error.isError(error) ? error.message : String(error);
  }
};
/**
the invocation `values` and `words` make on `repository`: a report or a verdict (ALONE), else a walk
*/
const modeOf = (
  repository: string,
  words: readonly string[],
  values: Values,
): Invocation | string => {
  const given = Object.keys(values);
  if (ALONE.flat().every((name) => !given.includes(name))) {
    return walkOf(repository, words, values);
  }
  const isAlone = ALONE.some(
    (names) => names.length === given.length && names.every((name) => given.includes(name)),
  );
  if (!isAlone) {
    return '--report stands alone or with --held, --verdict alone or with --weight';
  }
  return values.report === true
    ? reportOf(repository, words, values)
    : verdictOf(repository, words, values);
};

const invocationOf = (argv: readonly string[]): Invocation | string => {
  const parsed = parsedOf(argv);
  if (typeof parsed === 'string') {
    return parsed;
  }
  const [repository, ...words] = parsed.positionals;
  return repository === undefined ? 'no repository' : modeOf(repository, words, parsed.values);
};

export { type Clock, type Forever, type Ruling, TIMEOUT, USAGE, invocationOf };
