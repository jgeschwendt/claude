// What a walk is asked for (its argv), what it keeps between steps and between runs (state.json), and what it says at
// the end (report.md).
import {
  type Infer,
  boolean,
  coerce,
  enums,
  float,
  int,
  list,
  object,
  optional,
  parse,
  record,
  refine,
  string,
  tuple,
} from 'verax';

const { parseArgs } = process.getBuiltinModule('node:util');
const fs = process.getBuiltinModule('node:fs');

const USAGE =
  'usage: gigawalk.ts <repo> <folder> [--setup <cmd>]… [--check <cmd>]… [--format <cmd>] [--rounds <n>] [--end] [--fresh] [--max <dollars>] [--dry]';
const DEFAULT_MAX = '20';
const DEFAULT_ROUNDS = '2';
// the most rounds `--end` takes to leave nothing open
const MOST_ROUNDS = 12;

const strings = list(string());
const dollars = refine(float(), 'a number of dollars above 0', (value) => value > 0);
const atLeastOne = refine(int(), 'at least 1', (value) => value >= 1);
const optionsShape = object('options', {
  check: strings,
  dry: boolean(),
  end: boolean(),
  format: optional(string()),
  fresh: boolean(),
  max: coerce(dollars, Number),
  rounds: coerce(atLeastOne, Number),
  setup: strings,
  // the repo, the folder
  target: tuple([string(), string()]),
});
type Options = Infer<typeof optionsShape>;

const readOptions = (argv: readonly string[]): Options => {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    args: [...argv],
    options: {
      check: { default: ['mise run check'], multiple: true, type: 'string' },
      dry: { default: false, type: 'boolean' },
      end: { default: false, type: 'boolean' },
      format: { type: 'string' },
      fresh: { default: false, type: 'boolean' },
      max: { default: DEFAULT_MAX, type: 'string' },
      rounds: { default: DEFAULT_ROUNDS, type: 'string' },
      setup: { default: [], multiple: true, type: 'string' },
    },
  });
  const options = parse({ ...values, target: positionals }, optionsShape);
  return options.end ? { ...options, rounds: MOST_ROUNDS } : options;
};
/**
the walk `argv` asks for; what it cannot read is refused with the usage
*/
const optionsOf = (argv: readonly string[]): Options => {
  try {
    return readOptions(argv);
  } catch (error) {
    throw new Error(`${String(error)}\n${USAGE}`, { cause: error });
  }
};

const editShape = object('edit', { new: string(), old: string() });
const broughtShape = {
  edits: list(editShape),
  gain: enums([
    'repeat gone',
    'branch or state gone',
    'concept or name gone',
    'falsehood gone',
    'tie gone',
    'better home',
  ]),
  what: string(),
  why: string(),
};
/**
a proposal on its way: `own` when its edits stand inside its bringer's ground, `out` when they do not; ruled, it is to
`land`, or goes `up` to the maker; it ends `made` or `held`, or is still `up`, and its bringer asked again
*/
const liveShape = object('live', {
  ...broughtShape,
  file: string(),
  id: string(),
  red: optional(string()),
  state: enums(['held', 'land', 'made', 'out', 'own', 'up']),
  unit: string(),
});
type Live = Infer<typeof liveShape>;
const caseShape = object('case', {
  file: string(),
  round: int(),
  state: enums(['held', 'made']),
  unit: string(),
  what: string(),
  why: string(),
});
type Case = Infer<typeof caseShape>;
// a round's dollars by the kind of agent, the first word of its label, to measure `estimate` by; a state from before it
// was kept has none
const kinds = optional(record(float()));
const roundShape = object('round', {
  brought: int(),
  dollars: float(),
  files: int(),
  folders: int(),
  held: int(),
  kinds,
  made: int(),
  parts: int(),
  unruled: int(),
});
const lives = list(liveShape);
/**
a round under way: who has been asked, what they brought, and whether the script's own landing is committed
*/
const flightShape = object('flight', {
  asked: strings,
  before: float(),
  brought: lives,
  files: int(),
  folders: int(),
  isLanded: boolean(),
  kinds,
  parts: int(),
});
type Flight = Infer<typeof flightShape>;
const freshShape = object('fresh', {
  id: string(),
  ruling: enums(['held', 'same', 'unruled', 'won']),
  what: string(),
  where: string(),
  why: string(),
});
const lookShape = object('look', { key: string(), seen: int() });
const runShape = object('run', {
  // the fresh challengers who have answered
  challenged: list(int()),
  // the first of `cases` ruled since `start`
  first: int(),
  flight: optional(flightShape),
  fresh: list(freshShape),
  // dollars set aside for the agents running now
  held: float(),
  isDone: boolean(),
  notes: strings,
  rounds: list(roundShape),
  spent: float(),
  unruled: lives,
});
type Run = Infer<typeof runShape>;
const stateShape = object('state', {
  cases: list(caseShape),
  // the clone's commit all this is true of: one past it is a step's that died before it was kept
  head: string(),
  // a part's, file's or folder's key when it was last looked at, and the looks that key has had
  looks: record(lookShape),
  needs: record(string()),
  run: runShape,
  start: string(),
  whole: string(),
});
type State = Infer<typeof stateShape>;
type Store = { keep: () => void; state: State };

/**
a run with nothing done yet, on top of what is reported with it
*/
const runFrom = ({
  first,
  fresh,
  notes,
  unruled,
}: Pick<Run, 'first' | 'fresh' | 'notes' | 'unruled'>): Run => ({
  challenged: [],
  first,
  fresh,
  held: 0,
  isDone: false,
  notes,
  rounds: [],
  spent: 0,
  unruled,
});
/**
what is known of the target of `base`, first walked from the commit `start`: a run that was killed goes on, what its
agents could have cost paid; one that ended is followed by another
*/
const openStore = async (base: string, start: string): Promise<Store> => {
  const file = Bun.file(`${base}/state.json`);
  const run = runFrom({ first: 0, fresh: [], notes: [], unruled: [] });
  const state = (await file.exists())
    ? parse(await file.json(), stateShape)
    : { cases: [], head: start, looks: {}, needs: {}, run, start, whole: '' };
  state.run.spent += state.run.held;
  state.run.held = 0;
  if (state.run.isDone) {
    // on top of the one before, so what it reports is of both, as its patch is
    state.run = runFrom(state.run);
  }
  return {
    /**
    the state written whole, in one step no other job of this process can come between
    */
    keep: (): void => {
      fs.writeFileSync(`${base}/state.json.part`, JSON.stringify(state));
      fs.renameSync(`${base}/state.json.part`, `${base}/state.json`);
    },
    state,
  };
};

/**
whether one attacker brought `one` and `other`, in different rounds, in the same words or by the same edits
*/
const isSame = (one: Live, other: Live): boolean =>
  one.unit === other.unit &&
  (one.what === other.what || (one.edits.length > 0 && Bun.deepEquals(one.edits, other.edits)));
/**
the flight's rulings, each a case from now on; what no one ruled on has who brought it asked again.
Brought again, it is listed by its last ruling alone
*/
const closeFlight = ({ cases, looks, run }: State): void => {
  const { brought } = run.flight ?? { brought: [] };
  run.unruled = run.unruled.filter((old) => brought.every((live) => !isSame(old, live)));
  for (const live of brought) {
    const { file, state, unit, what, why } = live;
    if (state === 'held' || state === 'made') {
      cases.push({ file, round: run.rounds.length + 1, state, unit, what, why });
    } else {
      looks[unit] = { key: '', seen: 0 };
      run.unruled.push(live);
    }
  }
  delete run.flight;
};
/**
a run anew from `start`, with all that is known by its content; what was made since the last start is known only when
`isIn` says it is there
*/
const restart = (state: State, start: string, isIn: boolean): void => {
  const cases = state.cases.filter(
    (each, index) => isIn || index < state.run.first || each.state === 'held',
  );
  const run = runFrom({ first: cases.length, fresh: [], notes: [], unruled: [] });
  Object.assign(state, { cases, head: start, run, start });
};

const section = (title: string, lines: readonly string[]): string =>
  `## ${title}\n\n${lines.join('\n') || 'none'}\n`;
const quoted = (mark: string, text: string): string =>
  text
    .split('\n')
    .map((line) => `      ${mark}${line}`)
    .join('\n');
/**
`report.md`: the run's rounds, what it made and what was held with the why of each, what no one ruled on in full, what
the fresh challengers brought, and the faults seen
*/
const reportOf = (folder: string, { cases, run }: State): string => {
  const listed = (state: Case['state']): string[] =>
    cases
      .slice(run.first)
      .filter((each) => each.state === state)
      .map(({ round, unit, what, why }) => `- r${round} \`${unit}\`: ${what}\n  ${why}`);
  const rows = run.rounds.map(
    ({ brought, dollars: cost, files, folders, held, made, parts, unruled }, index) =>
      `| ${index + 1} | ${parts} | ${files} | ${folders} | ${brought} | ${made} | ${held} | ${unruled} | ${cost.toFixed(2)} |`,
  );
  const unruled = run.unruled.map(({ edits, id, unit, what, why }) =>
    [
      `- ${id} \`${unit}\`: ${what}\n  ${why}`,
      ...edits.map((edit) => `\n${quoted('-', edit.old)}\n${quoted('+', edit.new)}\n`),
    ].join('\n'),
  );
  const fresh = run.fresh.map(
    ({ ruling, what, where, why }) => `- ${ruling} \`${where}\`: ${what}\n  ${why}`,
  );
  return [
    `# gigawalk · ${folder}\n`,
    '| round | open parts | files | folders | brought | made | held | unruled | dollars |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
    section('Made', listed('made')),
    section('Held', listed('held')),
    section('Unruled, not applied', unruled),
    section('Fresh challengers, not applied', fresh),
    section(
      'Faults seen, not fixed',
      run.notes.map((note) => `- ${note}`),
    ),
  ].join('\n');
};

export {
  type Case,
  type Flight,
  type Live,
  type Options,
  type State,
  type Store,
  broughtShape,
  closeFlight,
  openStore,
  optionsOf,
  reportOf,
  restart,
  strings,
};
