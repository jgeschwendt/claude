// run(argv, io): the A/B runner behind `ab.ts <spec.json> <out>`. It parses the spec (an unknown key, a probe on A, no
// task or more than `MAX_MINUTES` rejects) and re-runs itself under `run-loaded`. That run refuses `--safe-mode`, no probe
// on B, two tasks with one id and a spec changed since pinning, proves every edit check fails on unedited code and B's
// probe marker shows under B alone, then runs tasks × arms × repeats under the concurrency cap, each run on a repo in its
// own detached worktree, and writes `runs.jsonl` and `summary.md` with the verdict. A finished run leaves
// `raw/<run>.row.json`, so a rerun on the same out resumes. Resolves 0: a verdict; 1: refused or a run failed; else the
// code `run-loaded` ended with (75: nothing ran).
import { type Infer, parse } from 'verax';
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
what `run` takes of its process: the environment its children inherit (PATH finds `claude`, `git`, `jq` and
`run-loaded`; HOME or CLAUDE_CONFIG_DIR the transcripts), and where its own text goes; the re-run under
`run-loaded` inherits the process's streams instead
*/
type Io = {
  env: Record<string, string | undefined>;
  stderr: { write: (text: string) => unknown };
  stdout: { write: (text: string) => unknown };
};

/**
one invocation, `[<spec.json>, <out>, '--loaded'?]`: its exit code
*/
const run = async (argv: readonly string[], io: Io): Promise<number> => {
  const { env } = io;
  const refuse = (text: string): number => {
    io.stderr.write(`ab: ${text}\n`);
    return 1;
  };
  const [specPath = '', outArgument = '', ...flags] = argv;
  const flag = flags.join(' ');
  if (specPath === '' || outArgument === '' || !['', '--loaded'].includes(flag)) {
    return refuse('usage: ab.ts <spec.json> <out>');
  }
  const specText = await Bun.file(specPath).text();
  const spec = parse(JSON.parse(specText), specShape);
  if (flag === '') {
    // the batch loads this Mac on purpose, so it is declared
    const self = [process.execPath, ENTRY, specPath, outArgument, '--loaded'];
    const minutes = String(spec.minutes ?? MAX_MINUTES);
    const wrapped = Bun.spawnSync(
      ['run-loaded', '--reason', `ab: ${spec.name}`, '--for', minutes, '--', ...self],
      { env, stdio: ['inherit', 'inherit', 'inherit'] },
    );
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
  // a Mac's disk ignores case, so ids that differ by it alone would share a row file
  const ids = spec.tasks.map(({ id }) => id.toLowerCase());
  const twin = ids.find((id, index) => ids.indexOf(id) !== index);
  if (twin !== undefined) {
    return refuse(
      `two tasks have the id ${twin}, case aside: their runs would share a name, a worktree and a row`,
    );
  }

  const specDirectory = path.dirname(path.resolve(specPath));
  await fs.mkdir(outArgument, { recursive: true });
  const out = await fs.realpath(outArgument);
  const pin = `${out}/spec.json`;
  const pinned = Bun.file(pin);
  const writeWhole = async (file: string, text: string): Promise<void> => {
    const part = `${file}.part`;
    await Bun.write(part, text);
    await fs.rename(part, file);
  };
  if (!(await pinned.exists())) {
    await writeWhole(pin, specText);
  } else if ((await pinned.text()) !== specText) {
    return refuse(
      `${specPath} differs from the spec pinned in ${pin}: the rule is set before data, so start a new out`,
    );
  }

  const { CLAUDE_CONFIG_DIR: configHome, HOME: userHome } = env;
  const home = configHome ?? `${userHome}/.claude`;
  const cap = spec.concurrency ?? DEFAULT_CAP;
  const model = spec.model ?? 'opus';
  const timeout = spec.timeout ?? DEFAULT_TIMEOUT_S;
  const sh = (command: readonly string[]): { code: number | null; text: string } => {
    const done = Bun.spawnSync([...command], { cwd: specDirectory, env });
    return { code: done.exitCode, text: `${done.stdout.toString()}${done.stderr.toString()}` };
  };
  type Timed = {
    command: string[];
    cwd: string;
    log: string;
    stdin?: string;
    stdout?: string;
    what: string;
  };
  /**
  a new file in raw/, so one a killed batch left still writing keeps its own
  */
  const opened = async (name: string): Promise<Awaited<ReturnType<typeof fs.open>>> => {
    const file = `${out}/raw/${name}`;
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.rm(file, { force: true });
    return fs.open(file, 'w');
  };
  /**
  `command` run to its end, its stderr, then its exit code, in raw/`log`, its stdout there too unless it has a file of its
  own: its exit code, or a throw naming `what` once the spec's time limit has ended it. Files, not pipes: a descendant
  left holding a pipe open would keep the run waiting past the limit
  */
  const timed = async ({ command, cwd, log, stdin, stdout, what }: Timed): Promise<number> => {
    await using file = await opened(log);
    await using own = stdout === undefined ? undefined : await opened(stdout);
    const limit = AbortSignal.timeout(timeout * MS);
    const code = await Bun.spawn(command, {
      cwd,
      env,
      signal: limit,
      stderr: file.fd,
      stdin: stdin === undefined ? 'ignore' : Buffer.from(stdin),
      stdout: (own ?? file).fd,
    }).exited;
    await file.write(`exit=${code}\n`);
    if (limit.aborted) {
      throw new Error(`${what} was ended by the time limit of ${timeout} s, exit ${code}`);
    }
    return code;
  };

  /**
  a fresh detached worktree of `source` at HEAD, a stale one of a killed run removed first
  */
  const addWorktree = async (source: string, wt: string): Promise<void> => {
    await fs.rm(wt, { force: true, recursive: true });
    const added = sh(['git', '-C', source, 'worktree', 'add', '--force', '--detach', wt, 'HEAD']);
    if (added.code !== 0) {
      throw new Error(`worktree add ${wt}: ${added.text.trim()}`);
    }
  };
  /**
  the worktree removed; one still in `source`'s list after that is reported on stderr, and fails nothing
  */
  const removeWorktree = (source: string, wt: string): void => {
    sh(['git', '-C', source, 'worktree', 'remove', '--force', wt]);
    const { text } = sh(['git', '-C', source, 'worktree', 'list', '--porcelain']);
    if (text.includes(`worktree ${wt}\n`)) {
      io.stderr.write(`ab: worktree ${wt} of ${source} was not removed\n`);
    }
  };
  type Scope = { name: string; repository?: string; work: (wt: string) => Promise<void> };
  /**
  `work` in its own worktree of `repository`, removed after it even when it throws; no repository, no worktree
  */
  const inWorktree = async ({ name, repository, work }: Scope): Promise<void> => {
    if (repository === undefined) {
      await work('');
      return;
    }
    const source = path.resolve(specDirectory, repository);
    const wt = `${out}/wt/${name}`;
    await addWorktree(source, wt);
    try {
      await work(wt);
    } finally {
      removeWorktree(source, wt);
    }
  };
  /**
  what the run left unstaged in `wt`, a file it created included: intent-to-add first, or only tracked ones show;
  what it staged or committed itself does not show
  */
  const diffOf = (wt: string): string => {
    if (wt === '') {
      return '';
    }
    sh(['git', '-C', wt, 'add', '-N', '.']);
    return sh(['git', '-C', wt, 'diff']).text;
  };

  type Call = { name: string; prompt: string; side: Side; tools: readonly string[]; wt: string };
  /**
  one `claude -p` under arm `side`, in an empty scratch directory, its session id its own so its transcript can be
  found, and its result; stdout is kept in raw/<name>.json, stderr and the exit code in raw/<name>.err, and an empty
  stdout throws
  */
  const spawnClaude = async ({
    name,
    prompt,
    side,
    tools,
    wt,
  }: Call): Promise<[string, Infer<typeof resultShape>]> => {
    const session = crypto.randomUUID();
    const cwd = `${out}/scratch/${name}`;
    await fs.rm(cwd, { force: true, recursive: true });
    await fs.mkdir(cwd, { recursive: true });
    const code = await timed({
      command: claudeCommand({
        arm: side === 'A' ? armA : armB,
        model,
        prompt,
        session,
        specDirectory,
        tools,
        wt,
      }),
      cwd,
      log: `${name}.err`,
      stdout: `${name}.json`,
      what: `${name}: claude`,
    });
    const stdout = await Bun.file(`${out}/raw/${name}.json`).text();
    if (stdout.trim() === '') {
      const stderr = await Bun.file(`${out}/raw/${name}.err`).text();
      throw new Error(
        `${name}: claude exited ${code} with no result: ${stderr.trim().slice(-ERROR_TAIL)}`,
      );
    }
    return [session, parse(JSON.parse(stdout), resultShape)];
  };

  /**
  the transcript `session` left under the config home, whole
  */
  const transcript = async (name: string, session: string): Promise<string> => {
    const glob = new Bun.Glob(`projects/*/${session}.jsonl`);
    const [found] = await Array.fromAsync(glob.scan({ absolute: true, cwd: home }));
    if (found === undefined) {
      throw new Error(`${name}: no transcript ${session}.jsonl under ${home}/projects`);
    }
    return Bun.file(found).text();
  };

  type Judged = { answer: string; name: string; task: Task; wt: string };
  /**
  the task's check: a jq expression on the JSON answer (fences stripped), or a command run from the spec's directory
  with `{wt}` filled; its output and exit code are kept in raw/<name>.check
  */
  const isPassing = async ({ answer, name, task, wt }: Judged): Promise<boolean> => {
    const bare = answer.replaceAll(/^\s*```(?:json)?\s*|\s*```\s*$/gu, '');
    const code = await timed({
      cwd: specDirectory,
      log: `${name}.check`,
      what: `${name}: its check`,
      ...('jq' in task.check
        ? { command: ['jq', '-e', task.check.jq], stdin: bare }
        : { command: task.check.run.map((word) => fill(word, wt)) }),
    });
    return code === 0;
  };

  /**
  `work` over `items`, `cap` at a time; each failure is reported and the rest run on; how many failed
  */
  const pool = async <T>(
    items: readonly T[],
    work: (item: T) => Promise<void>,
  ): Promise<number> => {
    let failures = 0;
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
        failures += 1;
        io.stderr.write(`✘ ${String(error)}\n`);
      }
      await next();
    };
    await Promise.all(Array.from({ length: cap }, next));
    return failures;
  };

  /**
  an edit check that passes on unedited code proves nothing
  */
  const checkFailsUnedited = async (task: Task): Promise<void> => {
    const name = `pre-${task.id}`;
    await inWorktree({
      name,
      repository: task.repo,
      work: async (wt) => {
        if (await isPassing({ answer: '', name, task, wt })) {
          throw new Error(`task ${task.id}: its check passes on unedited code`);
        }
      },
    });
  };
  /**
  B's change is what is measured only when its marker shows under B and not under A, in a probe that did not fail
  */
  const probeArm = async (side: Side): Promise<void> => {
    const { marker, prompt, tools } = probe;
    const name = `probe-${side}`;
    const [session, result] = await spawnClaude({ name, prompt, side, tools, wt: '' });
    if (result.is_error) {
      throw new Error(`${name}: claude reported an error: ${result.result ?? ''}`);
    }
    const seen = await transcript(name, session);
    const isSeen = seen.includes(marker);
    if (isSeen !== (side === 'B')) {
      throw new Error(
        `probe: marker ${JSON.stringify(marker)} ${isSeen ? 'shows under A' : 'missing under B'}`,
      );
    }
  };
  const edits = spec.tasks.filter((task) => task.repo !== undefined && 'run' in task.check);
  const checks = [
    ...edits.map((task) => async (): Promise<void> => checkFailsUnedited(task)),
    ...SIDES.map((side) => async (): Promise<void> => probeArm(side)),
  ];
  const preflight = await pool(checks, async (check) => check());
  if (preflight > 0) {
    return refuse(`preflight refused the batch: ${preflight} failed`);
  }

  type Planned = { name: string; rep: number; side: Side; task: Task };
  const reps = Array.from({ length: spec.repeats }, (_unused, index) => index + 1);
  const plan: Planned[] = reps.flatMap((rep) =>
    spec.tasks.flatMap((task) =>
      SIDES.map((side) => ({ name: `${task.id}-${side}-${rep}`, rep, side, task })),
    ),
  );
  const rowPath = (name: string): string => `${out}/raw/${name}.row.json`;

  /**
  one planned run: claude, its transcript's tallies, its check (skipped, as failed, when claude reports an error), written
  whole as its row, last, since a rerun skips a run that has one; its diff is kept in raw/<name>.diff
  */
  const runOne = async ({ name, rep, side, task }: Planned): Promise<void> =>
    inWorktree({
      name,
      repository: task.repo,
      work: async (wt) => {
        const prompt = fill(task.prompt, wt);
        const [session, result] = await spawnClaude({ name, prompt, side, tools: task.tools, wt });
        const tallies = tally(await transcript(name, session), task.tools);
        const diff = diffOf(wt);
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
        await Bun.write(`${out}/raw/${name}.diff`, diff);
        await writeWhole(rowPath(name), JSON.stringify(row));
        io.stdout.write(`${isSuccess ? '✔' : '✘'} ${name} ${row.total}\n`);
      },
    });
  const failures = await pool(plan, async (planned) => {
    if (!(await Bun.file(rowPath(planned.name)).exists())) {
      await runOne(planned);
    }
  });

  const loaded = await Promise.all(
    plan.map(async ({ name }): Promise<Row[]> => {
      const file = Bun.file(rowPath(name));
      return (await file.exists()) ? [parse(await file.json(), rowShape)] : [];
    }),
  );
  const rows = loaded.flat();
  await writeWhole(`${out}/runs.jsonl`, rows.map((row) => `${JSON.stringify(row)}\n`).join(''));
  const summary = summarize({ planned: plan.length, rows, spec });
  await writeWhole(`${out}/summary.md`, summary);
  io.stdout.write(`${summary}\n`);
  // a planned run without a row has failed, so this covers the missing ones too
  return failures > 0 ? 1 : 0;
};

export { run };
