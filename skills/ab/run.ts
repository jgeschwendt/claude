// run(argv, io): the A/B runner behind `ab.ts <spec.json> <out>`. It refuses a spec it cannot hold to (an unknown key,
// `--safe-mode`, more than 30 loaded minutes, no probe on B, a spec changed since its data), re-runs itself under
// `run-loaded`, proves every edit check fails on unedited code and B's probe marker shows under B alone, then runs
// tasks × arms × repeats under the concurrency cap, each task with a repo in its own detached worktree, and writes
// `runs.jsonl` and `summary.md` with the verdict. A finished run leaves `raw/<run>.row.json`, so a rerun on the same out
// resumes. Resolves 0: a verdict; 1: refused, a run failed or runs are missing.
import { parse } from 'verax';
import {
  MAX_MINUTES,
  type Row,
  SIDES,
  type Side,
  type Task,
  claudeCommand,
  fill,
  resultShape,
  rowShape,
  specShape,
  tally,
} from './rows';
import { summarize } from './summary';

const DEFAULT_CAP = 4;
const DEFAULT_TIMEOUT_S = 600;
const ENTRY = `${import.meta.dir}/ab.ts`;
const ERROR_TAIL = 300;
const MS = 1000;
const fs = process.getBuiltinModule('node:fs/promises');
const path = process.getBuiltinModule('node:path');

/**
what a run reads of its process: the environment its children inherit (PATH finds `claude`, `git`, `jq` and
`run-loaded`; HOME or CLAUDE_CONFIG_DIR the transcripts), and where its two streams go
*/
type Io = {
  env: Record<string, string | undefined>;
  stderr: (text: string) => void;
  stdout: (text: string) => void;
};

/**
one invocation, `[<spec.json>, <out>, '--loaded'?]`: its exit code
*/
const run = async (argv: readonly string[], io: Io): Promise<number> => {
  const { env } = io;
  const refuse = (text: string): number => {
    io.stderr(`ab: ${text}\n`);
    return 1;
  };
  const [specPath = '', outArgument = '', flag] = argv;
  if (specPath === '' || outArgument === '') {
    return refuse('usage: ab.ts <spec.json> <out>');
  }
  const specText = await Bun.file(specPath).text();
  const spec = parse(JSON.parse(specText), specShape);
  if (flag !== '--loaded') {
    // the batch loads this Mac on purpose, so it is declared; run-loaded exits 75 when nothing ran
    const self = [process.execPath, ENTRY, specPath, outArgument, '--loaded'];
    const reason = ['--reason', `ab: ${spec.name}`, '--for', String(spec.minutes ?? MAX_MINUTES)];
    const wrapped = Bun.spawnSync(['run-loaded', ...reason, '--', ...self], {
      env,
      stdio: ['inherit', 'inherit', 'inherit'],
    });
    // null is a run a signal ended, which must not read as success
    return wrapped.exitCode ?? 1;
  }
  if (spec.arms.some(({ args }) => args.includes('--safe-mode'))) {
    return refuse('--safe-mode drops --settings hooks: both arms run without it');
  }
  const [armA, armB] = spec.arms;
  const { probe } = armB;
  if (probe === undefined) {
    return refuse('arm B needs a probe: a prompt whose transcript shows the change in effect');
  }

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
    return refuse(
      `${specPath} differs from the spec pinned in ${out}/spec.json: the rule is set before data, so start a new out`,
    );
  }

  const { CLAUDE_CONFIG_DIR: configHome, HOME: userHome } = env;
  const home = configHome ?? `${userHome}/.claude`;
  const cap = spec.concurrency ?? DEFAULT_CAP;
  const model = spec.model ?? 'opus';
  const timeout = (spec.timeout ?? DEFAULT_TIMEOUT_S) * MS;
  const sh = (
    command: readonly string[],
    cwd?: string,
    stdin?: string,
  ): { code: number | null; text: string } => {
    const done = Bun.spawnSync([...command], {
      cwd,
      env,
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
      io.stderr(`ab: worktree ${wt} of ${source} was not removed\n`);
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
  const spawnClaude = async ({
    name,
    prompt,
    side,
    tools,
    wt,
  }: Call): Promise<[string, string]> => {
    const session = crypto.randomUUID();
    const cwd = `${out}/scratch/${name}`;
    await fs.mkdir(cwd, { recursive: true });
    const command = claudeCommand({
      arm: side === 'A' ? armA : armB,
      model,
      prompt,
      session,
      specDirectory,
      tools,
      wt,
    });
    const child = Bun.spawn(command, { cwd, env, stderr: 'pipe', stdout: 'pipe', timeout });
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
    const [found] = await Array.fromAsync(glob.scan({ cwd: home }));
    if (found === undefined) {
      throw new Error(`${name}: no transcript ${session}.jsonl under ${home}/projects`);
    }
    return Bun.file(`${home}/${found}`).text();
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
        io.stderr(`✘ ${String(error)}\n`);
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
    return refuse(`preflight refused the batch: ${preflight.length} failed`);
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
    plan.map(async (planned) =>
      (await Bun.file(rowPath(planned.name)).exists()) ? [] : [planned],
    ),
  );

  /**
  one planned run: claude, its check, its transcript's tallies, written whole as its row
  */
  const runOne = async ({ name, rep, side, task }: Planned): Promise<void> =>
    inWorktree({
      name,
      repository: task.repo,
      work: async (wt) => {
        const prompt = fill(task.prompt, wt);
        const [session, stdout] = await spawnClaude({ name, prompt, side, tools: task.tools, wt });
        const result = parse(JSON.parse(stdout), resultShape);
        const tallies = tally(await transcript(name, session), task.tools);
        // intent-to-add first, so a file the run created shows beside edits to tracked ones
        const diff =
          wt === ''
            ? ''
            : (sh(['git', '-C', wt, 'add', '-N', '.']), sh(['git', '-C', wt, 'diff']).text);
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
        io.stdout(`${isSuccess ? '✔' : '✘'} ${name} ${row.total}\n`);
      },
    });
  const failures = await pool(pending.flat(), runOne);

  const loadRow = async ({ name }: Planned): Promise<Row[]> => {
    const file = Bun.file(rowPath(name));
    return (await file.exists()) ? [parse(await file.json(), rowShape)] : [];
  };
  const loaded = await Promise.all(plan.map(async (planned) => loadRow(planned)));
  const rows = loaded.flat();
  await writeWhole(`${out}/runs.jsonl`, rows.map((row) => `${JSON.stringify(row)}\n`).join(''));
  const summary = summarize({ planned: plan.length, rows, spec });
  await writeWhole(`${out}/summary.md`, summary);
  io.stdout(`${summary}\n`);
  return rows.length < plan.length || failures.length > 0 ? 1 : 0;
};

export { run };
