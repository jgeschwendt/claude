// Property checks on invocationOf over seeded random argv: every argv parses to a whole invocation or is refused with
// its reason, never a throw; a parse re-rendered, its flags shuffled among its positionals, parses back to itself; a count
// outside 1..999999, or --jobs past 32, is refused. A failure names its seed and argv; rerun one by setting SEED to it.
import { expect, test } from 'bun:test';
import { invocationOf } from './invocation';
import { LEVELS, WALKERS, WALKER_NAMES } from './walker';

test('--jobs defaults to the walker: opus 8, pi 2; an explicit --jobs wins', () => {
  const OPUS = 8;
  const PI = 2;
  const GIVEN = 4;
  const flags = [[], ['--walker', 'opus'], ['--walker', 'pi'], ['--walker', 'pi', '--jobs', '4']];
  const parsed = flags.map((each) => invocationOf(['repo', ...each]));
  expect(parsed).toMatchObject([OPUS, OPUS, PI, GIVEN].map((jobs) => ({ jobs })));
});

const SEED = 24_301;
const CASES = 4000;
const MAX_WORDS = 9;
// Park and Miller's minimal standard generator, its first draws dropped: neighbouring seeds start close together
const MODULUS = 2_147_483_647;
const MULTIPLIER = 48_271;
const WARMUP = 3;
// one word in RARE is random base-36 text rather than the pool's
const RARE = 16;
const RADIX = 36;
const RULINGS = ['accept', 'dup', 'landed', 'maybe', 'reject'];
// the flags that take the next word as their value
const VALUED = new Set([
  '--breadth',
  '--depth',
  '--jobs',
  '--timeout',
  '--until',
  '--walker',
  '--walks',
  '--weight',
]);
// --until's values: local times, and ones it refuses
const CLOCKS = ['00:00', '06:30', '23:59', '24:00', '6:30', '06:60', 'noon'];
const KEYS = ['jobs', 'timeout'] as const;
const IN_RANGE = ['1', '2', '10', '32', '33', '999999'];
// --jobs' own ceiling, the walker processes a run holds at once
const MAX_JOBS = 32;
// a walk's seconds a child and --forever's walks, unless given
const TIMEOUT = 600;
const WALKS = 1000;
const OUT_OF_RANGE = ['0', '-1', '01', '1.5', '1e3', '1000000', ' 1', '', 'x'];
// a finding's identity prefix as --verdict takes it after `<n>@`, and ones it refuses
const SHA256_HEX = 64;
const IDENTITIES = ['abcd', '0123abcd', 'f'.repeat(SHA256_HEX)];
const NOT_IDENTITIES = ['', 'abc', 'ABCD', 'abcg', 'f'.repeat(SHA256_HEX + 1)];
// `<n>@<id>` words: every in-range count with every identity, then the refused shapes
const REFS = IN_RANGE.flatMap((count) => IDENTITIES.map((identity) => `${count}@${identity}`));
const NOT_REFS = [
  ...IN_RANGE,
  ...OUT_OF_RANGE.map((count) => `${count}@abcd`),
  ...NOT_IDENTITIES.map((identity) => `1@${identity}`),
  '1@abcd@abcd',
];
const WORDS = [
  ...IN_RANGE,
  ...LEVELS,
  ...OUT_OF_RANGE,
  ...WALKER_NAMES,
  '1@abcd',
  '--',
  '--bogus',
  '--breadth',
  '--depth',
  '--forever',
  '--held',
  '--jobs',
  '--jobs=3',
  '--report',
  '--rewalk-open',
  '--timeout',
  '--until',
  '--verdict',
  '--walker',
  '--walker=pi',
  '--walks',
  '--weight',
  '--weight=fault',
  ...CLOCKS,
  '-x',
  '.',
  'a b',
  'accept',
  'dup',
  'gpt',
  'reject',
  'repo',
  'src/a.ts',
];

type Invocation = Exclude<ReturnType<typeof invocationOf>, string>;
type Random = () => number;

// draws in (0, 1) from a seed in 1..MODULUS - 1; every product stays below 2^53, so exact
const randomOf = (seed: number): Random => {
  let state = seed;
  const random = (): number => {
    state = (state * MULTIPLIER) % MODULUS;
    return state / MODULUS;
  };
  Array.from({ length: WARMUP }, random);
  return random;
};
const pick = <Item>(random: Random, items: readonly Item[]): Item => {
  const item = items[Math.floor(random() * items.length)];
  if (item === undefined) {
    throw new Error('pick from an empty pool');
  }
  return item;
};
const wordOf = (random: Random): string =>
  random() < 1 / RARE ? random().toString(RADIX) : pick(random, WORDS);
// a --forever walk's shape, which the draw alone seldom reaches: on pi, then up to three words more, each a bound's
const foreverOf = (random: Random): string[] => {
  const BOUNDS = ['--until', '--walks', ...CLOCKS, ...IN_RANGE, ...OUT_OF_RANGE];
  const MORE = 4;
  const more = Array.from({ length: Math.floor(random() * MORE) }, () => pick(random, BOUNDS));
  return ['repo', '--forever', '--walker=pi', ...more];
};
// words drawn whole, a --forever walk's shape, or a --verdict's, which the draw alone seldom reaches: as is, one word redrawn, or one word more
const argvOf = (random: Random): string[] => {
  const SHAPES = 3;
  const shape = Math.floor(random() * SHAPES);
  if (shape === 0) {
    return Array.from({ length: Math.floor(random() * MAX_WORDS) }, () => wordOf(random));
  }
  if (shape === 1) {
    return foreverOf(random);
  }
  const numbers = [...REFS, ...NOT_REFS];
  const ruling = pick(random, RULINGS);
  const named = pick(random, numbers);
  if (ruling === 'landed') {
    return ['--verdict', 'repo', 'a', named, ruling];
  }
  const words = ['--verdict', 'repo', 'a', named, ruling, wordOf(random)];
  const verdict = ruling === 'dup' ? [...words, pick(random, numbers)] : words;
  const redrawn = Math.floor(random() * verdict.length * 2);
  if (redrawn < verdict.length) {
    return verdict.with(redrawn, wordOf(random));
  }
  return redrawn < verdict.length * (1 + 1 / 2) ? verdict : [...verdict, wordOf(random)];
};
// each case under its own seed, a failure rethrown with the seed and argv that make it
const forEachCase = (check: (draw: { argv: string[]; random: Random }) => void): void => {
  for (let index = 0; index < CASES; index += 1) {
    const random = randomOf(SEED + index);
    const argv = argvOf(random);
    try {
      check({ argv, random });
    } catch (error) {
      const reason = Error.isError(error) ? error.message : String(error);
      throw new Error(`seed ${SEED + index}, argv ${JSON.stringify(argv)}: ${reason}`, {
        cause: error,
      });
    }
  }
};

const twoDigits = (part: number): string => String(part).padStart(2, '0');
// an invocation's flags, each with its value, and its positionals: what parses back to it
const partsOf = (invocation: Invocation): { flags: string[][]; positionals: string[] } => {
  if (invocation.mode === 'report') {
    const flags = [['--report'], ...(invocation.isHeld ? [['--held']] : [])];
    return { flags, positionals: [invocation.repository] };
  }
  if (invocation.mode === 'verdict') {
    const { identity, index, repository, unit } = invocation;
    const positionals = [repository, unit, `${index}@${identity}`];
    if (invocation.verdict === 'landed') {
      return { flags: [['--verdict']], positionals: [...positionals, 'landed'] };
    }
    if (invocation.verdict === 'dup') {
      const { original } = invocation;
      const root = [original.unit, `${original.index}@${original.identity}`];
      return { flags: [['--verdict']], positionals: [...positionals, 'dup', ...root] };
    }
    const { reason, verdict, weight } = invocation;
    return {
      flags: [['--verdict'], ...(weight === undefined ? [] : [['--weight', weight]])],
      positionals: [...positionals, verdict, reason],
    };
  }
  const { forever, jobs, repository, rewalkOpen, scopes, thinking, timeout, walker } = invocation;
  const name = WALKER_NAMES.find((each) => WALKERS[each] === walker) ?? '';
  const flags = [
    ['--walker', name],
    ['--jobs', String(jobs)],
    ['--timeout', String(timeout)],
    ...(forever === undefined ? [] : [['--forever'], ['--walks', String(forever.walks)]]),
    ...(forever?.until === undefined
      ? []
      : [
          [
            '--until',
            [forever.until.hour, forever.until.minute].map((part) => twoDigits(part)).join(':'),
          ],
        ]),
    ...(rewalkOpen ? [['--rewalk-open']] : []),
    ...Object.entries(thinking).map(([key, level]) => [`--${key}`, level]),
  ];
  return { flags, positionals: [repository, ...scopes] };
};
// an argv that parsed: its words that are no flag or flag's value, every word after `--`
const positionalsOf = (argv: readonly string[]): string[] => {
  const end = argv.indexOf('--');
  const head = end === -1 ? argv : argv.slice(0, end);
  const taken = head.filter((word, at) => !word.startsWith('-') && !VALUED.has(head[at - 1] ?? ''));
  return end === -1 ? taken : [...taken, ...argv.slice(end + 1)];
};
// the parts in a random order: flags shuffled, positionals kept in theirs and dealt among them, or after `--` when one
// reads as a flag
const renderOf = (invocation: Invocation, random: Random): string[] => {
  const { flags, positionals } = partsOf(invocation);
  const shuffled = flags.toSorted(() => random() - 1 / 2);
  if (positionals.some((word) => word.startsWith('-'))) {
    return [...shuffled.flat(), '--', ...positionals];
  }
  // each flag group lands before the positional at its drawn place, the positionals keeping their order
  const drawn = shuffled.map((group) => ({
    at: Math.floor(random() * (positionals.length + 1)),
    group,
  }));
  const at = (place: number): string[] =>
    drawn.filter((each) => each.at === place).flatMap(({ group }) => group);
  return [...positionals.flatMap((word, place) => [...at(place), word]), ...at(positionals.length)];
};

test('every argv parses to an invocation that renders back to itself in any order, or is refused with its reason', () => {
  const reached = new Map<string, number>();
  forEachCase(({ argv, random }) => {
    const invocation = invocationOf(argv);
    if (typeof invocation === 'string') {
      // run.ts puts the usage under it: no blank line, no trailing newline (parseArgs' own reasons take up to three)
      expect(invocation).toMatch(/^(?:[^\n]+\n)*[^\n]+$/u);
    } else {
      // every positional given is in the parse, the walk's default scope beside a bare repo
      const given = positionalsOf(argv);
      const isBare = invocation.mode === 'walk' && given.length === 1;
      expect(partsOf(invocation).positionals).toEqual(isBare ? [...given, '.'] : given);
      expect(invocationOf(renderOf(invocation, random))).toEqual(invocation);
    }
    // a --forever walk bounded by --until counts apart, so the generator is seen to reach it
    const isUntil =
      typeof invocation === 'object' &&
      invocation.mode === 'walk' &&
      invocation.forever?.until !== undefined;
    const mode = typeof invocation === 'string' ? 'refused' : invocation.mode;
    const kind = isUntil ? 'until' : mode;
    reached.set(kind, (reached.get(kind) ?? 0) + 1);
  });
  // the generator reaches every shape and refusals
  expect(
    reached
      .keys()
      .toArray()
      .toSorted((left, right) => left.localeCompare(right)),
  ).toEqual(['refused', 'report', 'until', 'verdict', 'walk']);
});

test("a walk takes the page's defaults, or what its flags name, a bad one told by its value; a unit --report quoted is read back, any other word taken as is", () => {
  const defaults = { rewalkOpen: false, thinking: {}, timeout: TIMEOUT };
  const alone = '--report stands alone or with --held, --verdict alone or with --weight';
  expect(invocationOf(['repo'])).toMatchObject(defaults);
  const pi = ['repo', '--walker=pi', '--forever'];
  expect(invocationOf(pi)).toMatchObject({ forever: { walks: WALKS }, thinking: {} });
  const flags = ['--until=01:02', '--walks=2', '--breadth=low', '--depth=high'];
  expect(invocationOf([...pi, ...flags])).toMatchObject({
    forever: { until: { hour: 1, minute: 2 }, walks: 2 },
    thinking: { breadth: 'low', depth: 'high' },
  });
  for (const [refused, reason] of [
    [['repo', '--depth=low'], '--depth is the deepening --forever runs; give it with --forever'],
    [[...pi, '--depth=wat'], `--breadth and --depth take ${LEVELS.join(', ')}, not wat`],
    [[...pi, '--until=101:02'], '--until takes a local time HH:MM, not 101:02'],
    [[...pi, '--until=01:022'], '--until takes a local time HH:MM, not 01:022'],
    [['repo', '--report', '--verdict'], alone],
    [['repo', '--report', '--jobs=1'], alone],
    [['repo', '--held'], alone],
    [['repo', '--weight=fault'], alone],
    [
      ['repo', '--verdict', '--weight=fault', 'a', '1@abcd', 'landed'],
      '--weight takes fault, structure or wording beside accept or reject, not landed fault',
    ],
    [
      ['repo', '--verdict', 'a', '1@abcd', 'landed', 'r'],
      '--verdict takes accept, reject, dup or landed alone, not landed',
    ],
    [['repo', '--report', 'src'], '--report takes the repo alone'],
    [
      ['repo', '--verdict', '--weight=big', 'a', '1@abcd', 'accept', 'r'],
      '--weight takes fault, structure or wording beside accept or reject, not accept big',
    ],
    [
      ['repo', '--verdict', '--weight=fault', 'a', '1@abcd', 'dup', 'b', '1@abcd'],
      '--weight takes fault, structure or wording beside accept or reject, not dup fault',
    ],
  ] as const) {
    expect(invocationOf(refused)).toBe(reason);
  }
  for (const [word, unit] of [
    [String.raw`"a\nb"`, 'a\nb'],
    [' "a"', ' "a"'],
    ['"a', '"a'],
    ['7', '7'],
  ] as const) {
    expect(invocationOf(['repo', '--verdict', word, '1@abcd', 'accept', 'r'])).toMatchObject({
      unit,
    });
  }
});

test("a count from 1 to 999999, --jobs to 32, parses to its number in any of its places, a verdict's beside a 4 to 64 hex identity prefix; any other is refused", () => {
  forEachCase(({ random }) => {
    const [key, inside, outside] = [
      pick(random, KEYS),
      pick(random, IN_RANGE),
      pick(random, OUT_OF_RANGE),
    ];
    const flag = `--${key}`;
    const walk = invocationOf(['repo', `${flag}=${inside}`]);
    if (key === 'jobs' && Number(inside) > MAX_JOBS) {
      expect(walk).toBe(`--jobs takes a whole number from 1 to ${MAX_JOBS}, not ${inside}`);
    } else {
      expect(typeof walk === 'object' && walk.mode === 'walk' && walk[key]).toBe(Number(inside));
    }
    expect(invocationOf(['repo', `${flag}=${outside}`])).toBe(
      `${flag} takes a whole number from 1, not ${outside}`,
    );
    const form = /^--verdict takes <unit> <n>@<id>/u;
    const [ref, bad, identity] = [
      pick(random, REFS),
      pick(random, NOT_REFS),
      pick(random, IDENTITIES),
    ];
    expect(invocationOf(['--verdict', '--', 'repo', 'a', bad, 'accept', 'r'])).toMatch(form);
    expect(invocationOf(['--verdict', '--', 'repo', 'a', ref, 'dup', 'b', bad])).toMatch(form);
    const named = `${inside}@${identity}`;
    expect(invocationOf(['--verdict', '--', 'repo', 'a', named, 'dup', 'b', named])).toEqual({
      identity,
      index: Number(inside),
      mode: 'verdict',
      original: { identity, index: Number(inside), unit: 'b' },
      repository: 'repo',
      unit: 'a',
      verdict: 'dup',
    });
  });
});
