import type { On, PromptSubmitInput, RenderSurface } from 'claude-code';
import { type Engine, expect, mock, test } from 'claude-code/testing';

const CAP = 10_000;
const NOW = 1_757_000_000_000;
const SEED =
  'Memory from earlier sessions is yours to pull\n\nalways · about the person, or pinned';
const STATS = 'recall: scorer="pplx" ms=1958\n';
const TIMEOUT = 5000;

/**
The engine beneath: `sandman recall` answering `stdout()`/`exitCode` (rejecting when `isThrown`), on `surfaces`, under
the session id `id()`, `$SANDMAN_CUE` set to `cue`; each of its runs, the log lines, every prompt that reached the
bottom, and each recalls write
*/
const engine = (
  on: On,
  {
    cue = undefined as string | undefined,
    exitCode = 0,
    id = (): string => 's1',
    isThrown = false,
    stdout = (): string => `${SEED}\n`,
    surfaces = ['terminal'] as RenderSurface[],
  } = {},
): {
  logs: string[];
  prompts: PromptSubmitInput[];
  recalls: () => unknown;
  runs: { argv: readonly string[]; stdin?: string; timeoutMs?: number }[];
} => {
  const [logs, prompts, written]: [string[], PromptSubmitInput[], unknown[]] = [[], [], []];
  const runs: { argv: readonly string[]; stdin?: string; timeoutMs?: number }[] = [];
  mock.clock(on, { now: NOW });
  mock.env(on, { HOME: '/home/test', ...(cue !== undefined && { SANDMAN_CUE: cue }) });
  on('process.run', ($, e) => {
    const ran = {
      exitCode: 0,
      isStderrTruncated: false,
      isStdoutTruncated: false,
      stderr: '',
      stdout: '',
    };
    if (!String(e.argv[0]).endsWith('sandman')) {
      return { value: ran };
    }
    runs.push({ argv: e.argv, stdin: e.init?.stdin, timeoutMs: e.init?.timeoutMs });
    if (e.argv[1] !== 'recall') {
      return { value: ran };
    }
    return isThrown
      ? { deny: 'timed out' }
      : { value: { ...ran, exitCode, stderr: `${STATS}more`, stdout: stdout() } };
  });
  on('prompt.submit', ($, e) => {
    prompts.push(e);
    return { context: e.context, text: e.text };
  });
  on('session.cwd', () => ({ value: '/w' }));
  on('session.id', () => ({ value: id() }));
  on('state.set', async ($, e, next) => {
    written.push(...(e.key === 'recalls' ? [e.value] : []));
    return next(e);
  });
  on('session.surfaces', () => ({ value: surfaces }));
  on('tool.call', ($, e) => ({
    result: '',
    text: String(Reflect.get(e, 'command') ?? Reflect.get(e, 'cue')),
  }));
  on('ui.log', ($, e) => {
    logs.push(e.text);
    return { value: undefined };
  });
  return { logs, prompts, recalls: () => written.at(-1), runs };
};

const submit = async ($: Engine, extra: Partial<PromptSubmitInput> = {}): Promise<void> => {
  await $.prompt.submit({ origin: { kind: 'composer' }, text: 'hi', wait: false, ...extra });
};

test('the first prompt seeds: sandman recall on its stdin, 5 s, stdout attached after what it carried, recorded with stderr', async ($, on) => {
  const { logs, prompts, recalls, runs } = engine(on);
  await submit($, { context: ['earlier'] });
  expect([logs, prompts.map(({ context }) => context), runs]).toEqual([
    [],
    [['earlier', SEED]],
    [
      {
        argv: ['/home/test/.local/bin/sandman', 'recall'],
        stdin: '{"cwd":"/w","interactive":true,"prompt":"hi","session":"s1","surface":"terminal"}',
        timeoutMs: TIMEOUT,
      },
    ],
  ]);
  expect(recalls()).toEqual([
    { at: NOW, session: 's1', stderr: `${STATS}more`, text: SEED, who: 'seed' },
  ]);
});

test('later prompts seed nothing; a meta prompt is skipped; a new session id (after /clear) seeds again', async ($, on) => {
  let session = 's1';
  const { prompts, runs } = engine(on, { id: () => session });
  await submit($, { isMeta: true });
  await submit($);
  await submit($);
  session = 's2';
  await submit($);
  expect(prompts.map(({ context }) => context)).toEqual([undefined, [SEED], undefined, [SEED]]);
  expect(runs.map(({ stdin }) => stdin)).toEqual([
    expect.stringContaining('"session":"s1"'),
    expect.stringContaining('"session":"s2"'),
  ]);
});

test('a harness prompt neither seeds nor takes the slot: the next prompt with an ask seeds on its own text', async ($, on) => {
  const { prompts, runs } = engine(on);
  await submit($, {
    origin: { kind: 'task-notification' },
    text: '<task-notification>a1</task-notification>',
  });
  await submit($, { origin: { kind: 'sdk' }, text: 'fix the clock' });
  expect(prompts.map(({ context }) => context)).toEqual([undefined, [SEED]]);
  expect(runs.map(({ stdin }) => stdin)).toEqual([
    expect.stringContaining('"prompt":"fix the clock"'),
  ]);
});

test('a session drawn nowhere (-p) seeds as not interactive, with no surface; nothing printed attaches nothing', async ($, on) => {
  const { logs, prompts, recalls, runs } = engine(on, { stdout: () => ' \n', surfaces: [] });
  await submit($);
  expect([logs, prompts[0]?.context, runs[0]?.stdin]).toEqual([
    [],
    undefined,
    '{"cwd":"/w","interactive":false,"prompt":"hi","session":"s1"}',
  ]);
  expect(recalls()).toEqual([expect.objectContaining({ text: '' })]);
});

test('$SANDMAN_CUE rides the seed as its cue', async ($, on) => {
  const { runs } = engine(on, { cue: "routine 'nm': block 3 exited 7\nab" });
  await submit($);
  expect(runs[0]?.stdin).toBe(
    String.raw`{"cue":"routine 'nm': block 3 exited 7\nab","cwd":"/w","interactive":true,"prompt":"hi","session":"s1","surface":"terminal"}`,
  );
});

test('an empty $SANDMAN_CUE is left out', async ($, on) => {
  const { runs } = engine(on, { cue: '' });
  await submit($);
  expect(runs[0]?.stdin).toBe(
    '{"cwd":"/w","interactive":true,"prompt":"hi","session":"s1","surface":"terminal"}',
  );
});

test('a seed past the cap is cut at its last line break, named, and logged; with no break, at the cap', async ($, on) => {
  const long = `${'a'.repeat(CAP - 1)}\n${'b'.repeat(CAP)}`;
  let [session, stdout] = ['s1', long];
  const { logs, prompts } = engine(on, { id: () => session, stdout: () => stdout });
  await submit($);
  [session, stdout] = ['s2', 'c'.repeat(CAP + 1)];
  await submit($);
  const reason = `context cap: sandman recall printed ${long.length} chars, cap ${CAP}`;
  expect(prompts.map(({ context }) => context?.[0])).toEqual([
    `${'a'.repeat(CAP - 1)}\n… [${reason}]`,
    expect.stringMatching(new RegExp(`^c{${CAP}}… \\[context cap: `, 'u')),
  ]);
  expect(logs[0]).toBe(reason);
});

/**
Two prompts over a seed lost for the reason `line`: one note, one guard line, one log line, one recorded error
*/
const expectLost = async (
  $: Engine,
  { logs, prompts, recalls, runs }: ReturnType<typeof engine>,
  line: string,
): Promise<void> => {
  await submit($);
  await submit($);
  expect([logs, prompts.map(({ context }) => context), runs.slice(1)]).toEqual([
    [`context: sandman recall: ${line}`],
    [
      [
        `sandman's memory seed failed (${line}): nothing from earlier sessions is attached. Pull it yourself: \`sandman recall --session s1 --cue "<what you are about to do>"\`.`,
      ],
      undefined,
    ],
    [
      {
        argv: ['/home/test/.local/bin/sandman', 'mark'],
        stdin: JSON.stringify({
          kind: 'guard',
          rationale: `seed lost: ${line}`,
          session: 's1',
          tool: 'sandman recall',
        }),
        timeoutMs: TIMEOUT,
      },
    ],
  ]);
  expect(recalls()).toEqual([{ at: NOW, error: line, session: 's1', text: '', who: 'seed' }]);
};

test('a seed lost to a non-zero exit is never silent: a note in its place, a guard line in the ledger, one log line, its error recorded; not retried', async ($, on) => {
  const world = engine(on, { exitCode: 2 });
  await expectLost($, world, 'Error: exited 2: recall: scorer="pplx" ms=1958');
});

test('a seed lost to a run that rejects is never silent: a note in its place, a guard line in the ledger, one log line, its error recorded; not retried', async ($, on) => {
  const world = engine(on, { isThrown: true });
  await expectLost($, world, 'HooksError: subether: $.process.run: timed out');
});

test('a pull the agent ran, by Bash or MCP, is kept once its result has a recall header; another Bash call, or a denied one, is not', async ($, on) => {
  const { recalls } = engine(on);
  const pulled = 'sandman recall --cue x\nrecall · x · 0 of 3';
  await $.tool.call({ command: pulled, tool: 'Bash' });
  await $.tool.call({ command: 'sandman recall --cue x', tool: 'Bash' });
  await $.tool.call({ command: 'sandman recall --cue x; git stash', tool: 'Bash' });
  await $.tool.call({ command: 'cat f\nrecall · x · 0 of 3', tool: 'Bash' });
  await $.tool.call({ cue: 'recall · y · 1 of 3', tool: 'mcp__sandman__recall' });
  expect(recalls()).toEqual([
    { at: NOW, session: 's1', text: pulled, who: 'agent' },
    { at: NOW, session: 's1', text: 'recall · y · 1 of 3', who: 'agent' },
  ]);
});
