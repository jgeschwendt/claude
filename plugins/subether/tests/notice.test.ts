import type { On, SessionStartInput } from 'claude-code';
import { type Engine, expect, mock, test } from 'claude-code/testing';

const DAMAGED = 1;
const FILLED = ['-maxdepth', '2', '-size', '+0'];
const INVALID = 2;
const LIMIT = 5000;
const LOOK = { cwd: '/', timeoutMs: LIMIT };
const MANY = 1200;
const PROJECTS = '/home/test/.claude/projects';

/**
A command's answer, or why it does not start
*/
type Ran = string | { exitCode?: number; stdout?: string };
type World = { claude?: Ran; find?: Ran; kind?: string; nociceptor?: Ran; sh?: Ran };

/**
A typed fixture from JSON
*/
const fixture: <T>(json: string) => T = JSON.parse;
const error = (owner?: string, state = 'logged'): string =>
  `${JSON.stringify({ id: 'e', owner, state })}\n`;
const listing = (...sessions: object[]): Ran => ({ stdout: JSON.stringify(sessions) });
const saved = (...ids: string[]): { stdout: string } => ({
  stdout: ids.map((id) => `${PROJECTS}/-home-test-my-app/${id}.jsonl\n`).join(''),
});
/**
A transcript's rows, one in each of `folders`
*/
const rows = (...folders: string[]): Ran => ({
  stdout: folders.map((cwd) => `${JSON.stringify({ cwd, type: 'user' })}\n`).join(''),
});

/**
The engine beneath the session `S0`: what each command answers, `isStuck` when never; the runs and the log
*/
const engine = (
  on: On,
  { kind = '', ...world }: World,
  isStuck = false,
): { logs: string[]; runs: unknown[]; time: ReturnType<typeof mock.clock> } => {
  const [logs, runs]: [string[], unknown[]] = [[], []];
  const answers = new Map<string, Ran>(Object.entries(world));
  const time = mock.clock(on);
  mock.env(on, { CLAUDE_CODE_SESSION_KIND: kind, HOME: '/home/test' });
  // the pane's, opened at the same start
  on('command.register', ($, e) => ({ value: { command: e.name } }));
  on('ui.open', () => ({ value: { isPlaced: true } }));
  on('fs.exists', ($, e) => ({ value: e.path !== '/gone' }));
  on('process.run', async ($, e) => {
    runs.push([e.argv, e.init]);
    if (isStuck) {
      await new Promise(() => {
        // never answered
      });
    }
    const ran = answers.get(e.argv[0]?.replace(/^.*\//u, '') ?? '') ?? 'not asked for';
    if (typeof ran === 'string') {
      return { deny: ran };
    }
    const whole = { isStderrTruncated: false, isStdoutTruncated: false, stderr: 'said\n' };
    return { value: { exitCode: 0, stdout: '', ...whole, ...ran } };
  });
  on('session.id', () => ({ value: 'S0' }));
  on('session.start', ($, e) => ({ cwd: e.cwd }));
  on('ui.log', ($, e) => {
    // the gauge's first reading, unanswered here, logs too
    if (!e.text.startsWith('gauge: ')) {
      logs.push(e.text);
    }
    return { value: undefined };
  });
  return { logs, runs, time };
};

const TERMINAL: SessionStartInput = { cwd: '/w', isInteractive: true, surface: 'terminal' };
// a headless run is not interactive either; `surface` alone keeps the notice from it
const HEADLESS: SessionStartInput = fixture('{"cwd":"/w","isInteractive":true,"surface":null}');

/**
What a session's start in `world` tells and runs, its look over
*/
const told = async (
  $: Engine,
  on: On,
  world: World,
): Promise<{ logs: string[]; runs: unknown[] }> => {
  const { logs, runs, time } = engine(on, world);
  expect(await $.session.start(TERMINAL)).toEqual({ cwd: '/w' });
  await time.settle();
  return { logs, runs };
};

test('errors an ended session left and one raised: told by four bounded looks, with its folder, the command on its own line', async ($, on) => {
  const { logs, runs } = await told($, on, {
    claude: listing({ kind: 'background' }, { pid: 1, sessionId: 's9' }),
    find: saved('S1'),
    kind: 'other',
    nociceptor: {
      stdout: error('loop:s1') + error('loop:s1', 'read') + error('loop:s1', 'raised'),
    },
    sh: rows('/tmp', '/home/test/my app', '/home/test/my app/src'),
  });
  expect(logs).toEqual([
    'errors · 2 left by an ended session in ~/my app · 1 for you: nociceptor',
    'claude --resume S1',
  ]);
  const ends = ['-c', 'head -c 1048576 "$1"; echo; tail -c 1048576 "$1"', '_'];
  expect(runs).toEqual([
    [['/home/test/.local/bin/nociceptor', '--json'], LOOK],
    [['/home/test/.local/bin/claude', 'agents', '--json', '--all'], LOOK],
    [['/usr/bin/find', PROJECTS, ...FILLED, '(', '-iname', 's1.jsonl', ')'], LOOK],
    [['/bin/sh', ...ends, `${PROJECTS}/-home-test-my-app/S1.jsonl`], LOOK],
  ]);
});

test('over in the background, however it ended: ended, and the folder left out when it is not known', async ($, on) => {
  const over = ['done', 'failed', 'stopped'].map((state) => ({ sessionId: state, state }));
  const { logs } = await told($, on, {
    claude: listing(...over),
    find: saved('done', 'failed', 'stopped'),
    nociceptor: { stdout: over.map(({ state }) => error(`loop:${state}`)).join('') },
    sh: rows('/tmp'),
  });
  expect(logs).toEqual([
    'errors · 3 left by 3 ended sessions, 3 resumable, one below',
    'claude --resume done',
  ]);
});

test('a nociceptor that does not answer: the start goes on without it', async ($, on) => {
  const { runs, time } = engine(on, {}, true);
  expect(await $.session.start(TERMINAL)).toEqual({ cwd: '/w' });
  await time.settle();
  expect(runs).toHaveLength(1);
});

test('several ended: counted, and the first with a transcript named', async ($, on) => {
  const { logs, runs } = await told($, on, {
    claude: listing(),
    find: saved('S3', 's2', 'xs1'),
    nociceptor: {
      stdout: error('loop:s1') + error('loop:s2').repeat(MANY) + error('loop:S3'),
    },
    sh: rows('/home/test/my-app'),
  });
  expect(logs).toEqual([
    'errors · 1,202 left by 3 ended sessions, 2 resumable, one below from ~/my-app',
    'claude --resume s2',
  ]);
  const names = ['-iname', 's1.jsonl', '-o', '-iname', 's2.jsonl', '-o', '-iname', 's3.jsonl'];
  expect(runs).toContainEqual([['/usr/bin/find', PROJECTS, ...FILLED, '(', ...names, ')'], LOOK]);
});

const FOLDERS: [string, string, string, string][] = [
  ['with a capital letter', '-home-test-My-App', '/home/test/My.App', ' in ~/My.App'],
  ['home itself', '-home-test', '/home/test', ' in ~'],
  ["another's home", '-home-tester', '/home/tester', ' in /home/tester'],
  ['gone', '-gone', '/gone', ''],
];
for (const [name, kept, cwd, shown] of FOLDERS) {
  test(`its folder, ${name}: ${shown === '' ? 'left out' : `told${shown}`}`, async ($, on) => {
    const { logs } = await told($, on, {
      claude: listing(),
      find: { stdout: `${PROJECTS}/${kept}/s1.jsonl\n` },
      nociceptor: { stdout: error('loop:s1') },
      sh: rows(cwd),
    });
    expect(logs).toEqual([`errors · 1 left by an ended session${shown}`, 'claude --resume s1']);
  });
}

const ENDED = Array.from({ length: MANY }, (_none, index) => error(`loop:x${index}`)).join('');
const CUTS: [string, string, string[]][] = [
  [
    'at least what it holds whole, each count with its comma',
    `${ENDED}${error('person').repeat(MANY)}`,
    [
      'errors · at least 1,200 left by 1,200 ended sessions that cannot be resumed · 1,200 for you: nociceptor',
    ],
  ],
  [
    "nociceptor named, since the person's own may be past the cut",
    error('loop:s1'),
    ['errors · at least 1 left by an ended session: nociceptor', 'claude --resume s1'],
  ],
  ['some said to be open, none counted', error(), ['errors · open: nociceptor']],
];
for (const [name, whole, lines] of CUTS) {
  test(`a listing cut at 4 MiB: ${name}`, async ($, on) => {
    const nociceptor = { stdout: `${whole}{"id` };
    const { logs } = await told($, on, { claude: listing(), find: saved('s1'), nociceptor });
    expect(logs).toEqual(lines);
  });
}

const LOOKS: [string, Ran, RegExp, string[]][] = [
  [
    'one folder unreadable',
    { ...saved('s2'), exitCode: 1 },
    /^which sessions can be resumed is not sure: said$/u,
    ['errors · 2 left by 2 ended sessions, one below', 'claude --resume s2'],
  ],
  [
    'not in time',
    'late',
    /^which sessions can be resumed is not sure: .*late/u,
    ['errors · 2 left by 2 ended sessions: nociceptor'],
  ],
];
for (const [name, find, why, lines] of LOOKS) {
  test(`the look for transcripts fails, ${name}: a log line, none said to be past resuming`, async ($, on) => {
    const nociceptor = { stdout: error('loop:s1') + error('loop:s2') };
    const { logs } = await told($, on, { claude: listing(), find, nociceptor });
    expect(logs).toEqual([expect.stringMatching(why), ...lines]);
  });
}

test('live, waiting in the background, or this one, whatever the case: not ended, nothing said', async ($, on) => {
  const { logs, runs } = await told($, on, {
    claude: listing(
      { pid: 1, sessionId: 'S1', state: 'done' },
      { sessionId: 's2', state: 'blocked' },
    ),
    nociceptor: { stdout: error('loop:s1') + error('loop:S2') + error('loop:s0') },
  });
  expect([logs, runs.length]).toEqual([[], 2]);
});

test("none open but a repo's: claude not asked, nothing said", async ($, on) => {
  const { logs, runs } = await told($, on, { nociceptor: { stdout: error() } });
  expect([logs, runs.length]).toEqual([[], 1]);
});

const OWED = { stdout: error('loop:s1') + error('loop:s2', 'raised') };
const UNKNOWNS: [string, World, RegExp][] = [
  ['claude does not start', { claude: 'gone' }, /^claude agents --json failed: .*gone/u],
  ['claude fails', { claude: { exitCode: 1 } }, /^claude agents --json exited 1: said$/u],
  [
    'claude lists a process with no session',
    { claude: listing({ pid: 1 }) },
    /^which sessions ended with errors open is unknown: .*no session id$/u,
  ],
];
for (const [name, world, why] of UNKNOWNS) {
  test(`${name}: a log line, and only what is certain said`, async ($, on) => {
    const { logs } = await told($, on, { nociceptor: OWED, ...world });
    expect(logs).toEqual([expect.stringMatching(why), 'errors · 1 for you: nociceptor']);
  });
}

test('damage hides no error: a log line, then the rest', async ($, on) => {
  const nociceptor = { exitCode: DAMAGED, stdout: error('person') };
  const { logs } = await told($, on, { nociceptor });
  expect(logs).toEqual(['nociceptor --json exited 1: said', 'errors · 1 for you: nociceptor']);
});

test('nociceptor fails, its output not read: a log line alone', async ($, on) => {
  const nociceptor = { exitCode: INVALID, stdout: error('person') };
  const { logs } = await told($, on, { nociceptor });
  expect(logs).toEqual(['nociceptor --json exited 2: said']);
});

test('a listing that does not parse: a log line alone', async ($, on) => {
  const { logs } = await told($, on, { nociceptor: { stdout: `${error('person')}{"id\n` } });
  expect(logs).toEqual([expect.stringMatching(/^open errors: .*JSON/u)]);
});

test('a headless session: nociceptor not asked', async ($, on) => {
  const { runs, time } = engine(on, { nociceptor: OWED });
  expect(await $.session.start(HEADLESS)).toEqual({ cwd: '/w' });
  await time.settle();
  expect(runs).toEqual([]);
});

test('a background session: nociceptor not asked', async ($, on) => {
  const { runs } = await told($, on, { kind: 'bg', nociceptor: OWED });
  expect(runs).toEqual([]);
});
