#!/usr/bin/env bun
// ab.ts <spec.json> <out>: the A/B runner /ab drives. It refuses a spec it cannot hold to (an unknown key, `--safe-mode`,
// more than 30 loaded minutes, no probe on B, a spec changed since its data), re-runs itself under `run-loaded`, proves
// every edit check fails on unedited code and B's probe marker shows under B alone, then runs tasks × arms × repeats
// under the concurrency cap, each task with a repo in its own detached worktree, and writes `runs.jsonl` and
// `summary.md` with the verdict. A finished run leaves `raw/<run>.row.json`, so a rerun on the same out resumes.
// Exit 0: a verdict; 1: refused, a run failed or runs are missing.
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
  parse,
  record,
  refine,
  string,
  tuple,
  union,
} from 'verax';
import { loose } from '#loose';

const fail = (message: string): never => {
  process.stderr.write(`ab: ${message}\n`);
  process.exit(1);
};
const [specPath = '', outArgument = '', flag] = Bun.argv.slice(2);
if (specPath === '' || outArgument === '') {
  fail('usage: ab.ts <spec.json> <out>');
}

const MAX_MINUTES = 30;
const SIDES = ['A', 'B'] as const;
type Side = (typeof SIDES)[number];
const say = (text: string): void => {
  process.stdout.write(`${text}\n`);
};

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
const arm = object('arm', { args: words, model: optional(string()), probe: optional(probeShape) });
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
  arms: tuple([arm, arm]),
  concurrency: optional(atLeastOne),
  minutes: optional(loadMinutes),
  model: optional(string()),
  name: string(),
  repeats: atLeastOne,
  rule: union('rule', [tokensRule, qualityRule]),
  tasks: list(taskShape),
  timeout: optional(atLeastOne),
});
type Task = Infer<typeof taskShape>;
// what `claude -p --output-format json` prints, the fields read of it
const usage = loose('usage', {
  cache_creation_input_tokens: int(),
  cache_read_input_tokens: int(),
  input_tokens: int(),
  output_tokens: int(),
});
const resultShape = loose('result', {
  duration_ms: float(),
  is_error: boolean(),
  num_turns: int(),
  result: optional(string()),
  total_cost_usd: float(),
  usage,
});
// a transcript line that carries content parts; other lines are not counted
const part = loose('part', {
  is_error: optional(boolean()),
  name: optional(string()),
  type: string(),
});
const message = loose('message', { content: list(part) });
const entry = loose('entry', { message });
const count = record(int());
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
  tools: count,
  total: int(),
  turns: int(),
});
type Row = Infer<typeof rowShape>;

const specText = await Bun.file(specPath).text();
const spec = parse(JSON.parse(specText), specShape);
if (flag !== '--loaded') {
  // the batch loads this Mac on purpose, so it is declared; run-loaded exits 75 when nothing ran
  const self = [process.execPath, import.meta.path, specPath, outArgument, '--loaded'];
  const reason = ['--reason', `ab: ${spec.name}`, '--for', String(spec.minutes ?? MAX_MINUTES)];
  const wrapped = Bun.spawnSync(['run-loaded', ...reason, '--', ...self], {
    stdio: ['inherit', 'inherit', 'inherit'],
  });
  process.exit(wrapped.exitCode);
}
if (spec.arms.some(({ args }) => args.includes('--safe-mode'))) {
  fail('--safe-mode drops --settings hooks: both arms run without it');
}
const armOf = (side: Side): Infer<typeof arm> => spec.arms[SIDES.indexOf(side)] ?? fail(side);
const probe =
  armOf('B').probe ??
  fail('arm B needs a probe: a prompt whose transcript shows the change in effect');

const DEFAULT_CAP = 4;
const DEFAULT_TIMEOUT_S = 600;
const ERROR_TAIL = 300;
const MS = 1000;
const PERCENT = 100;
const TURN_PLACES = 2;
const fs = process.getBuiltinModule('node:fs/promises');
const path = process.getBuiltinModule('node:path');
const specDirectory = path.dirname(path.resolve(specPath));
await fs.mkdir(outArgument, { recursive: true });
const out = await fs.realpath(outArgument);
await Promise.all(
  ['raw', 'scratch', 'wt'].map(async (directory) =>
    fs.mkdir(`${out}/${directory}`, { recursive: true }),
  ),
);
const pinned = Bun.file(`${out}/spec.json`);
const writeWhole = async (file: string, text: string): Promise<void> => {
  await Bun.write(`${file}.part`, text);
  await fs.rename(`${file}.part`, file);
};
if (!(await pinned.exists())) {
  await writeWhole(`${out}/spec.json`, specText);
} else if ((await pinned.text()) !== specText) {
  fail(
    `${specPath} differs from the spec pinned in ${out}/spec.json: the rule is set before data, so start a new out`,
  );
}

const { CLAUDE_CONFIG_DIR: configHome, HOME: userHome = '' } = Bun.env;
const home = configHome ?? `${userHome}/.claude`;
const cap = spec.concurrency ?? DEFAULT_CAP;
const timeout = (spec.timeout ?? DEFAULT_TIMEOUT_S) * MS;
const fill = (text: string, wt: string): string => text.replaceAll('{wt}', () => wt);
const sh = (
  argv: readonly string[],
  cwd?: string,
  stdin?: string,
): { code: number; text: string } => {
  const done = Bun.spawnSync([...argv], {
    cwd,
    stdin: stdin === undefined ? 'ignore' : Buffer.from(stdin),
  });
  return { code: done.exitCode, text: `${done.stdout.toString()}${done.stderr.toString()}` };
};

/**
a fresh detached worktree of `source` at HEAD, a stale one of a killed run removed first
*/
const addWorktree = async (source: string, wt: string): Promise<void> => {
  await fs.rm(wt, { force: true, recursive: true });
  sh(['git', '-C', source, 'worktree', 'prune']);
  const added = sh(['git', '-C', source, 'worktree', 'add', '--detach', wt, 'HEAD']);
  if (added.code !== 0) {
    throw new Error(`worktree add ${wt}: ${added.text.trim()}`);
  }
};
/**
the worktree removed, and checked gone from `source`'s list, a bare layout's included
*/
const removeWorktree = (source: string, wt: string): void => {
  sh(['git', '-C', source, 'worktree', 'remove', '--force', wt]);
  const { text } = sh(['git', '-C', source, 'worktree', 'list', '--porcelain']);
  if (text.includes(`worktree ${wt}\n`)) {
    process.stderr.write(`ab: worktree ${wt} of ${source} was not removed\n`);
  }
};
type Scope<T> = { name: string; repository?: string; work: (wt: string) => Promise<T> };
/**
`work` in its own worktree of `repository`, removed after it whatever happens; no repository, no worktree
*/
const inWorktree = async <T>({ name, repository, work }: Scope<T>): Promise<T> => {
  if (repository === undefined) {
    return work('');
  }
  const source = path.resolve(specDirectory, repository);
  const wt = `${out}/wt/${name}`;
  await addWorktree(source, wt);
  try {
    return await work(wt);
  } finally {
    removeWorktree(source, wt);
  }
};

type Call = { name: string; prompt: string; side: Side; tools: readonly string[]; wt: string };
/**
one `claude -p` under arm `side`, its session id its own so its transcript can be found; stdout and stderr kept raw
*/
const spawnClaude = async (call: Call): Promise<[string, string]> => {
  const { name, prompt, side, tools, wt } = call;
  const session = crypto.randomUUID();
  const cwd = `${out}/scratch/${name}`;
  await fs.mkdir(cwd, { recursive: true });
  const { args, model = spec.model ?? 'opus' } = armOf(side);
  const head = ['claude', '-p', '--model', model, '--output-format', 'json', ...args];
  const where = wt === '' ? [] : ['--add-dir', wt];
  // the prompt after `--`, or a variadic tool flag swallows it; no tools is `--tools ""`, since an empty
  // --allowedTools takes the `--` itself
  const grant = tools.length === 0 ? ['--tools', ''] : ['--allowedTools', ...tools];
  const argv = [...head, ...where, '--session-id', session, ...grant, '--', prompt];
  const child = Bun.spawn(argv, { cwd, stderr: 'pipe', stdout: 'pipe', timeout });
  const [stdout, stderr, code] = await Promise.all([
    child.stdout.text(),
    child.stderr.text(),
    child.exited,
  ]);
  await Promise.all([
    Bun.write(`${out}/raw/${name}.json`, stdout),
    Bun.write(`${out}/raw/${name}.err`, `${stderr}exit=${code}\n`),
  ]);
  if (stdout.trim() === '') {
    throw new Error(
      `${name}: claude exited ${code} with no result: ${stderr.trim().slice(-ERROR_TAIL)}`,
    );
  }
  return [session, stdout];
};

/**
the transcript `session` left under the config home, whole
*/
const transcript = async (name: string, session: string): Promise<string> => {
  const glob = new Bun.Glob(`projects/*/${session}.jsonl`);
  const scan = glob.scan({ cwd: home });
  const [found] = await Array.fromAsync(scan);
  if (found === undefined) {
    throw new Error(`${name}: no transcript ${session}.jsonl under ${home}/projects`);
  }
  return Bun.file(`${home}/${found}`).text();
};

/**
tool uses by name, failed tool results, and uses of a tool outside `allowed`, which `--allowedTools` lets through
whenever the owner's own permissions allow it
*/
const tally = (
  text: string,
  allowed: readonly string[],
): Pick<Row, 'stray' | 'toolErrors' | 'tools'> => {
  const lines: unknown[] = text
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
  return {
    stray: names.filter((name) => !allowed.includes(name)).length,
    toolErrors: failed.length,
    tools,
  };
};

type Judged = { answer: string; name: string; task: Task; wt: string };
/**
the task's check: a jq expression on the JSON answer (fences stripped), or a command run from the spec's directory
with `{wt}` filled
*/
const isPassing = async ({ answer, name, task, wt }: Judged): Promise<boolean> => {
  const bare = answer.replaceAll(/^\s*```(?:json)?\s*|\s*```\s*$/gu, '');
  const verdict =
    'jq' in task.check
      ? sh(['jq', '-e', task.check.jq], specDirectory, bare)
      : sh(
          task.check.run.map((word) => fill(word, wt)),
          specDirectory,
        );
  await Bun.write(`${out}/raw/${name}.check`, `${verdict.text}exit=${verdict.code}\n`);
  return verdict.code === 0;
};

/**
`work` over `items`, `cap` at a time; each failure is reported and the rest run on
*/
const pool = async <T>(
  items: readonly T[],
  work: (item: T) => Promise<void>,
): Promise<string[]> => {
  const failures: string[] = [];
  let cursor = 0;
  const next = async (): Promise<void> => {
    const item = items[cursor];
    cursor += 1;
    if (item === undefined) {
      return;
    }
    try {
      await work(item);
    } catch (error) {
      failures.push(String(error));
      process.stderr.write(`✘ ${String(error)}\n`);
    }
    await next();
  };
  await Promise.all(Array.from({ length: Math.min(cap, items.length) }, next));
  return failures;
};

/**
an edit check that passes on unedited code proves nothing
*/
const checkFailsUnedited = async (task: Task): Promise<void> =>
  inWorktree({
    name: `pre-${task.id}`,
    repository: task.repo,
    work: async (wt) => {
      if (await isPassing({ answer: '', name: `pre-${task.id}`, task, wt })) {
        throw new Error(`task ${task.id}: its check passes on unedited code`);
      }
    },
  });
/**
B's change is what is measured only when its marker shows under B and not under A
*/
const probeArm = async (side: Side): Promise<void> => {
  const { marker, prompt, tools } = probe;
  const name = `probe-${side}`;
  const [session] = await spawnClaude({ name, prompt, side, tools, wt: '' });
  const seen = await transcript(name, session);
  const isSeen = seen.includes(marker);
  if (isSeen !== (side === 'B')) {
    throw new Error(
      `probe: marker ${JSON.stringify(marker)} ${isSeen ? 'shows under A' : 'missing under B'}`,
    );
  }
};
const edits = spec.tasks.filter((task) => task.repo !== undefined && 'run' in task.check);
const preflight = await pool<Side | Task>([...edits, ...SIDES], async (item) =>
  typeof item === 'string' ? probeArm(item) : checkFailsUnedited(item),
);
if (preflight.length > 0) {
  fail(`preflight refused the batch: ${preflight.length} failed`);
}

type Planned = { name: string; rep: number; side: Side; task: Task };
const reps = Array.from({ length: spec.repeats }, (_unused, index) => index + 1);
const plan: Planned[] = reps.flatMap((rep) =>
  spec.tasks.flatMap((task) =>
    SIDES.map((side) => ({ name: `${task.id}-${side}-${rep}`, rep, side, task })),
  ),
);
const rowPath = (name: string): string => `${out}/raw/${name}.row.json`;
const pending = await Promise.all(
  plan.map(async (run) => ((await Bun.file(rowPath(run.name)).exists()) ? [] : [run])),
);

/**
one planned run: claude, its check, its transcript's tallies, written whole as its row
*/
const runOne = async ({ name, rep, side, task }: Planned): Promise<void> =>
  inWorktree({
    name,
    repository: task.repo,
    work: async (wt) => {
      const [session, stdout] = await spawnClaude({
        name,
        prompt: fill(task.prompt, wt),
        side,
        tools: task.tools,
        wt,
      });
      const result = parse(JSON.parse(stdout), resultShape);
      const tallies = tally(await transcript(name, session), task.tools);
      const diff = wt === '' ? '' : sh(['git', '-C', wt, 'diff']).text;
      const isSuccess =
        !result.is_error && (await isPassing({ answer: result.result ?? '', name, task, wt }));
      const {
        cache_creation_input_tokens: creation,
        cache_read_input_tokens: read,
        input_tokens: input,
        output_tokens: output,
      } = result.usage;
      const row: Row = {
        arm: side,
        cacheCreation: creation,
        cacheRead: read,
        cost: result.total_cost_usd,
        input,
        isError: result.is_error,
        output,
        rep,
        run: name,
        seconds: result.duration_ms / MS,
        session,
        success: isSuccess,
        task: task.id,
        total: input + creation + read + output,
        turns: result.num_turns,
        ...tallies,
      };
      await Promise.all([
        Bun.write(`${out}/raw/${name}.diff`, diff),
        writeWhole(rowPath(name), JSON.stringify(row)),
      ]);
      say(`${isSuccess ? '✔' : '✘'} ${name} ${row.total}`);
    },
  });
const failures = await pool(pending.flat(), runOne);

const loadRow = async ({ name }: Planned): Promise<Row[]> => {
  const file = Bun.file(rowPath(name));
  return (await file.exists()) ? [parse(await file.json(), rowShape)] : [];
};
const loaded = await Promise.all(plan.map(async (run) => loadRow(run)));
const rows = loaded.flat();
await writeWhole(`${out}/runs.jsonl`, rows.map((row) => `${JSON.stringify(row)}\n`).join(''));

const mean = (group: readonly Row[], pick: (row: Row) => number): number =>
  group.length === 0 ? 0 : group.reduce((sum, row) => sum + pick(row), 0) / group.length;
const of = (side: Side, task?: string): Row[] =>
  rows.filter((row) => row.arm === side && (task === undefined || row.task === task));
const columns = [
  'n',
  'ok',
  'total',
  'cache read',
  'cache creation',
  'output',
  'turns',
  'cost $',
  'seconds',
  'stray',
];
const cells = (group: readonly Row[]): string[] => [
  String(group.length),
  String(group.filter((row) => row.success).length),
  mean(group, (row) => row.total).toFixed(0),
  mean(group, (row) => row.cacheRead).toFixed(0),
  mean(group, (row) => row.cacheCreation).toFixed(0),
  mean(group, (row) => row.output).toFixed(0),
  mean(group, (row) => row.turns).toFixed(TURN_PLACES),
  mean(group, (row) => row.cost).toFixed(TURN_PLACES + 1),
  mean(group, (row) => row.seconds).toFixed(1),
  String(group.reduce((sum, row) => sum + row.stray, 0)),
];
const [allA, allB] = [of('A'), of('B')];
const delta = (pick: (row: Row) => number): number => {
  const base = mean(allA, pick);
  return base === 0 ? 0 : ((mean(allB, pick) - base) / base) * PERCENT;
};
const signed = (value: number): string => `${value >= 0 ? '+' : ''}${value.toFixed(1)} %`;
const change = delta((row) => row.total);
const [rateA, rateB] = [
  mean(allA, (row) => Number(row.success)),
  mean(allB, (row) => Number(row.success)),
];
const { rule } = spec;
const isPass =
  rule.kind === 'tokens'
    ? -change >= rule.cut * PERCENT && rateB >= rateA
    : rateB > rateA && change <= rule.rise * PERCENT;
const ruleText =
  rule.kind === 'tokens'
    ? `B cuts mean total tokens per task by at least ${(rule.cut * PERCENT).toFixed(0)} % with no success loss`
    : `B raises success with mean total tokens per task at most ${(rule.rise * PERCENT).toFixed(0)} % higher`;
const missing = plan.length - rows.length;
const verdict = (): string => {
  if (missing > 0) {
    return `INCOMPLETE: ${missing} of ${plan.length} runs have no result; rerun the same command to resume`;
  }
  return isPass ? 'PASS' : 'FAIL';
};
const stray = rows.reduce((sum, row) => sum + row.stray, 0);
const groups = [...spec.tasks.map((task) => task.id), undefined];
const table = groups.flatMap((task) =>
  SIDES.map((side) => `| ${task ?? 'all'} | ${side} | ${cells(of(side, task)).join(' | ')} |`),
);
const turns = signed(delta((row) => row.turns));
const cost = signed(delta((row) => row.cost));
const success = `${(rateA * PERCENT).toFixed(0)} % → ${(rateB * PERCENT).toFixed(0)} %`;
const isolation = `isolation: ${stray} tool uses outside --allowedTools got through on the owner's own permissions`;
const summary = [
  `# ab: ${spec.name}`,
  '',
  `rule: ${ruleText}`,
  '',
  `| task | arm | ${columns.join(' | ')} |`,
  `|${' --- |'.repeat(columns.length + SIDES.length)}`,
  ...table,
  '',
  `B vs A: total ${signed(change)}, turns ${turns}, cost ${cost}, success ${success}`,
  '',
  `verdict: ${verdict()}`,
  ...(stray > 0 ? ['', isolation] : []),
  '',
].join('\n');
await writeWhole(`${out}/summary.md`, summary);
say(summary);
process.exitCode = missing > 0 || failures.length > 0 ? 1 : 0;
