import type { On, SessionEndInput, SessionStartInput } from 'claude-code';
import { type Engine, expect, mock, test } from 'claude-code/testing';

/**
A typed fixture from JSON
*/
const fixture: <T>(json: string) => T = JSON.parse;
const MISSING = 127;

/**
A call that waits for a second one, which frees both
*/
const barrier = (): (() => Promise<void>) => {
  const waiting: (() => void)[] = [];
  return async () =>
    new Promise((resolve) => {
      waiting.push(resolve);
      if (waiting.length > 1) {
        for (const free of waiting) {
          free();
        }
      }
    });
};

/**
The engine beneath: settle's start exiting `exitCode`, or never starting when `isDenied`, it and core each calling
`meet` first; its runs, the log, and what reached core
*/
const engine = (
  on: On,
  { exitCode = 0, isDenied = false, meet = async (): Promise<void> => undefined } = {},
): { core: unknown[]; logs: string[]; runs: unknown[] } => {
  const [core, logs, runs]: [unknown[], string[], unknown[]] = [[], [], []];
  mock.env(on, { HOME: '/home/test' });
  on('process.run', async ($, e) => {
    // `sandman take` runs beside it at the end
    if (e.argv[0] !== '/bin/sh') {
      return { deny: 'not settle' };
    }
    await meet();
    runs.push([e.argv[1]?.replace(/^.*(?=\/subether\/)/u, ''), e.argv.length, e.init]);
    const whole = { isStderrTruncated: false, isStdoutTruncated: false, stdout: '' };
    return isDenied ? { deny: 'no sh' } : { value: { ...whole, exitCode, stderr: 'no bun\n' } };
  });
  on('session.cwd', () => ({ value: '/w' }));
  on('session.end', async ($, e) => {
    await meet();
    core.push(e);
    return { sessionId: e.sessionId };
  });
  on('session.start', async ($, e) => {
    await meet();
    core.push(e);
    return { cwd: e.cwd };
  });
  on('ui.log', ($, e) => {
    // the hooks beside it, unanswered here, log too
    if (!/^(?:gauge|sandman)\b/u.test(e.text)) {
      logs.push(e.text);
    }
    return { value: undefined };
  });
  return { core, logs, runs };
};

const end = (reason: string): SessionEndInput =>
  fixture(`{"reason":"${reason}","resume":{"id":"s1"},"sessionId":"s1"}`);
const START: SessionStartInput = fixture('{"cwd":"/w","isInteractive":false,"surface":null}');
/**
what is run: the start script, from `/`
*/
const RUN = ['/subether/settle/start.sh', 2, { cwd: '/' }];

/**
An event settle starts on: its name, its input, its fire and its answer
*/
type Fire = [string, unknown, ($: Engine) => Promise<unknown>, unknown];
const started: Fire = [
  'session.start',
  START,
  async ($): Promise<unknown> => $.session.start(START),
  { cwd: '/w' },
];
const ends = ['clear', 'logout', 'other', 'prompt_input_exit', 'resume'].map((reason): Fire => [
  `session.end, ${reason}`,
  end(reason),
  async ($): Promise<unknown> => $.session.end(end(reason)),
  { sessionId: 's1' },
]);

for (const [name, input, fire, answer] of [started, ...ends]) {
  test(`${name}: settle started once, and core with the event unchanged`, async ($, on) => {
    const { core, logs, runs } = engine(on);
    expect(await fire($)).toEqual(answer);
    expect([core, logs, runs]).toEqual([[input], [], [RUN]]);
  });
}

for (const [name, input, fire, answer] of [started, ...ends.slice(0, 1)]) {
  test(`${name}: settle's start and core run side by side`, async ($, on) => {
    // each waits for the other to be reached, so one that is awaited first never ends
    engine(on, { meet: barrier() });
    expect(await fire($)).toEqual(answer);
  });

  test(`${name}: a start that fails is a log line, and core still runs`, async ($, on) => {
    const { core, logs } = engine(on, { exitCode: MISSING });
    expect(await fire($)).toEqual(answer);
    expect([core, logs]).toEqual([[input], ['no bun']]);
  });

  test(`${name}: a start that never runs is a log line, and core still runs`, async ($, on) => {
    const { core, logs } = engine(on, { isDenied: true });
    expect(await fire($)).toEqual(answer);
    expect([core, logs]).toEqual([
      [input],
      [expect.stringMatching(/^settle did not start: .*no sh/u)],
    ]);
  });
}
