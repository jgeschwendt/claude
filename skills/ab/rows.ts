// The shapes the runner parses (the spec, `claude -p`'s JSON result, transcript lines, its own rows) and the pure
// functions over them.
import {
  type Infer,
  boolean,
  enums,
  float,
  int,
  is,
  list,
  object,
  optional,
  record,
  refine,
  string,
  tuple,
  union,
} from 'verax';
import { loose } from '#loose';

const MAX_MINUTES = 30;
const SIDES = ['A', 'B'] as const;
const TURN_PLACES = 2;
const COST_PLACES = 3;
type Side = (typeof SIDES)[number];

const words = list(string());
const atLeastOne = refine(int(), 'at least 1', (value) => value >= 1);
const fraction = refine(float(), 'a fraction in [0, 1]', (value) => value >= 0 && value <= 1);
const loadMinutes = refine(
  int(),
  `1 to ${MAX_MINUTES}: run-loaded refuses more`,
  (value) => value >= 1 && value <= MAX_MINUTES,
);
const jqCheck = object('jq', { jq: string() });
const runCheck = object('run', { run: words });
const probeShape = object('probe', { marker: string(), prompt: string(), tools: words });
// A takes no probe of its own: B's runs under both
const armA = object('arm A', { args: words, model: optional(string()) });
const armB = object('arm B', {
  args: words,
  model: optional(string()),
  probe: optional(probeShape),
});
const tokensRule = object('tokens', { cut: fraction, kind: enums(['tokens']) });
const qualityRule = object('quality', { kind: enums(['quality']), rise: fraction });
const taskShape = object('task', {
  check: union('check', [jqCheck, runCheck]),
  id: string(),
  prompt: string(),
  repo: optional(string()),
  tools: words,
});
const specShape = object('spec', {
  // [A, B]: today, and today plus the change
  arms: tuple([armA, armB]),
  concurrency: optional(atLeastOne),
  minutes: optional(loadMinutes),
  model: optional(string()),
  name: string(),
  repeats: atLeastOne,
  rule: union('rule', [tokensRule, qualityRule]),
  tasks: refine(list(taskShape), 'at least one task', (tasks) => tasks.length > 0),
  timeout: optional(atLeastOne),
});
type Spec = Infer<typeof specShape>;
type Task = Infer<typeof taskShape>;
// what `claude -p --output-format json` prints, the fields read of it
const resultShape = loose('result', {
  duration_ms: float(),
  is_error: boolean(),
  num_turns: int(),
  result: optional(string()),
  total_cost_usd: float(),
  usage: loose('usage', {
    cache_creation_input_tokens: int(),
    cache_read_input_tokens: int(),
    input_tokens: int(),
    output_tokens: int(),
  }),
});
const part = loose('part', {
  is_error: optional(boolean()),
  name: optional(string()),
  type: string(),
});
// a transcript line that carries content parts; other lines are not counted
const entry = loose('entry', { message: loose('message', { content: list(part) }) });
const rowShape = object('row', {
  arm: enums(SIDES),
  cacheCreation: int(),
  cacheRead: int(),
  cost: float(),
  input: int(),
  isError: boolean(),
  output: int(),
  rep: int(),
  run: string(),
  seconds: float(),
  session: string(),
  stray: int(),
  success: boolean(),
  task: string(),
  toolErrors: int(),
  tools: record(int()),
  total: int(),
  turns: int(),
});
type Row = Infer<typeof rowShape>;

/**
`text` with `{wt}` filled by the run's worktree
*/
const fill = (text: string, wt: string): string => text.replaceAll('{wt}', () => wt);

type Invocation = {
  arm: Infer<typeof armA>;
  model: string;
  prompt: string;
  session: string;
  specDirectory: string;
  tools: readonly string[];
  wt: string;
};
/**
the `claude -p` argv of one run under `arm`, whose own model, if set, replaces the spec's
*/
const claudeCommand = (call: Invocation): string[] => {
  const {
    arm: { args, model = call.model },
    prompt,
    session,
    specDirectory,
    tools,
    wt,
  } = call;
  // `{dir}` is the spec's directory: a run's cwd is its own scratch, so a relative path would miss
  const resolved = args.map((word) => word.replaceAll('{dir}', () => specDirectory));
  const where = wt === '' ? [] : ['--add-dir', wt];
  // the prompt after `--`, or a variadic tool flag swallows it; no tools is `--tools ""`, since an empty
  // --allowedTools takes the `--` itself, with --strict-mcp-config: `--tools` loads every MCP server's
  // schemas up front, 354k tokens a call against 15k ⁅measured 2026-12-15 · one haiku "hi" per flag set⁆
  const grant =
    tools.length === 0 ? ['--tools', '', '--strict-mcp-config'] : ['--allowedTools', ...tools];
  return [
    'claude',
    '-p',
    '--model',
    model,
    '--output-format',
    'json',
    ...resolved,
    ...where,
    '--session-id',
    session,
    ...grant,
    '--',
    prompt,
  ];
};

/**
tool uses by name, failed tool results, and uses of a tool outside `allowed`, run or denied: `--allowedTools` lets one
run whenever the owner's own permissions allow it. A scoped grant, `Bash(git diff:*)`, counts as its tool's name, so a use
outside its scope is not in `stray`
*/
const tally = (
  text: string,
  allowed: readonly string[],
): Pick<Row, 'stray' | 'toolErrors' | 'tools'> => {
  const lines = text
    .split('\n')
    .filter(Boolean)
    .map((json): unknown => JSON.parse(json));
  const parts = lines.flatMap((line) => (is(line, entry) ? line.message.content : []));
  const names = parts.flatMap((item) => (item.type === 'tool_use' ? [item.name ?? ''] : []));
  const sorted = names.toSorted((left, right) => left.localeCompare(right, 'en'));
  const tools: Record<string, number> = {};
  for (const name of sorted) {
    tools[name] = (tools[name] ?? 0) + 1;
  }
  const failed = parts.filter((item) => item.type === 'tool_result' && item.is_error === true);
  const granted = new Set(allowed.map((grant) => grant.replace(/\(.*/su, '')));
  return {
    stray: names.filter((name) => !granted.has(name)).length,
    toolErrors: failed.length,
    tools,
  };
};

const mean = (group: readonly Row[], pick: (row: Row) => number): number =>
  group.length === 0 ? 0 : group.reduce((sum, row) => sum + pick(row), 0) / group.length;
const signed = (value: number): string => `${value >= 0 ? '+' : ''}${value.toFixed(1)} %`;
/**
the summary table's columns after task and arm: each heading with its figure for a group of runs
*/
const COLUMNS: readonly { cell: (group: readonly Row[]) => string; label: string }[] = [
  { cell: (group) => String(group.length), label: 'n' },
  { cell: (group) => String(group.filter((row) => row.success).length), label: 'ok' },
  { cell: (group) => mean(group, (row) => row.total).toFixed(0), label: 'total' },
  { cell: (group) => mean(group, (row) => row.cacheRead).toFixed(0), label: 'cache read' },
  { cell: (group) => mean(group, (row) => row.cacheCreation).toFixed(0), label: 'cache creation' },
  { cell: (group) => mean(group, (row) => row.output).toFixed(0), label: 'output' },
  { cell: (group) => mean(group, (row) => row.turns).toFixed(TURN_PLACES), label: 'turns' },
  { cell: (group) => mean(group, (row) => row.cost).toFixed(COST_PLACES), label: 'cost $' },
  { cell: (group) => mean(group, (row) => row.seconds).toFixed(1), label: 'seconds' },
  { cell: (group) => String(group.reduce((sum, row) => sum + row.stray, 0)), label: 'stray' },
];

export {
  type Row,
  type Side,
  type Spec,
  type Task,
  COLUMNS,
  MAX_MINUTES,
  SIDES,
  claudeCommand,
  fill,
  mean,
  resultShape,
  rowShape,
  signed,
  specShape,
  tally,
};
