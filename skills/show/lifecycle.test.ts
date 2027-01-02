// The daemon's lifecycle against the real process (`show serve`) and the hud it resolves from `@jlg/hud`: one instance
// by lock, SIGTERM drains and exits 0, hud goes with the daemon however it ends, a kill -9 leaves stale files a restart
// recovers from, a wait rides a restart, hud's source changing ends it, a version mismatch is named, and the threads
// the embedded hud stored are carried over. The CLI runs in this process, so its side counts toward coverage.
import { routes } from '@jlg/hud/protocol';
import { afterAll, expect, setSystemTime, test } from 'bun:test';
import { type Infer, unknown as anything, int, list, parse, record, string } from 'verax';
import { run } from './cli.ts';
import { speak } from './owner.ts';
import { threadShape } from './shapes.ts';

const { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } =
  process.getBuiltinModule('node:fs');
const { dirname } = process.getBuiltinModule('node:path');

/**
how long a drain may take before the daemon is called slow
*/
const DRAIN_BUDGET_MS = 5000;
/**
the daemons the lifecycle test boots, each given a drain budget's time
*/
const BOOTS = 3;
/**
the lifecycle test's own limit, which bun's default would not leave it: a drain budget for each of its boots
*/
const LIFECYCLE_MS = BOOTS * DRAIN_BUDGET_MS;
const DIR = import.meta.dir;
/**
a daemon's environment: this process's less any SHOW_HUD, so each child resolves hud from the package itself
*/
const ENV = Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== 'SHOW_HUD'));
/**
a wait's age when its daemon restarts: far past the bound on one outage
*/
const HOUR_MS = 3_600_000;
/**
how often a starting daemon is asked whether it is ready
*/
const POLL_MS = 50;
/**
the field that tells an event its place in the plan's log
*/
const POSITION = 'n';
const spawned: Bun.Subprocess[] = [];
Object.assign(Bun.env, { SHOW_NO_BROWSER: '1', SHOW_READER: '' });

/**
what a daemon answers on its health route, or nothing while it is not up
*/
const ask = async (root: string): Promise<Record<string, unknown>> => {
  try {
    const response = await fetch('http://show/health', { unix: `${root}/show/show.sock` });
    return parse(await response.json(), record(anything()));
  } catch {
    return {};
  }
};
/**
wait until the daemon on `root` reports ready, and give its health
*/
const ready = async (root: string): Promise<Record<string, unknown>> => {
  const health = await ask(root);
  const { state } = health;
  if (state === 'ready') {
    return health;
  }
  await Bun.sleep(POLL_MS);
  return ready(root);
};
/**
a `show serve` child on `root`, `flags` bun's own, and its health once it answers
*/
const start = async (
  root: string,
  extra: Record<string, string> = {},
  flags: readonly string[] = [],
): Promise<[Bun.Subprocess<'ignore', 'pipe', 'pipe'>, Record<string, unknown>]> => {
  const child = Bun.spawn([process.execPath, ...flags, `${DIR}/show`, 'serve'], {
    env: {
      ...ENV,
      SHOW_PORT: '0',
      XDG_STATE_HOME: root,
      ...extra,
    },
    stderr: 'pipe',
    stdout: 'pipe',
  });
  spawned.push(child);
  Object.assign(Bun.env, { XDG_STATE_HOME: root });
  return [child, await ready(root)];
};
/**
wait until the process `pid` names is gone: signal 0 reaches a live one and throws at a dead one
*/
const untilGone = async (pid: unknown): Promise<void> => {
  try {
    process.kill(parse(pid, int()), 0);
  } catch {
    return;
  }
  await Bun.sleep(POLL_MS);
  await untilGone(pid);
};
/**
one question with one choice under each id: a lifecycle test pays for no grammar or layout on each boot
*/
const planOf = (root: string, ...ids: string[]): string => {
  const questions = ids.map((id) => [
    id,
    ['Go?', [['choice', { id, options: { yes: { label: 'yes', lean: true } } }]]],
  ]);
  const plan = ['Lifecycle', [['note', { text: 'n' }]], Object.fromEntries(questions)];
  writeFileSync(`${root}/plan.json`, JSON.stringify(plan));
  return `${root}/plan.json`;
};

afterAll(() => {
  for (const child of spawned) {
    child.kill('SIGKILL');
  }
});

test(
  'one instance; a hud comment is waited for; SIGTERM drains, exits 0 and takes hud; a kill -9 too, and is recovered from',
  async () => {
    const root = mkdtempSync('/tmp/show-');
    const [first, { hud, url }] = await start(root);
    const second = Bun.spawn([process.execPath, `${DIR}/show`, 'serve'], {
      env: { ...ENV, SHOW_PORT: '0', XDG_STATE_HOME: root },
      stderr: 'pipe',
    });
    const refusal = new Response(second.stderr);
    expect([await second.exited, await refusal.text()]).toEqual([
      1,
      `show: running: another show holds ${root}/show/show.lock (pid ${first.pid})\n`,
    ]);
    const [opened] = await run(['open', planOf(root, 'go')]);
    expect(opened).toBe(0);
    // his comment through hud, the door, on the plan's page reaches `show wait`
    const [thread] = await speak(parse(url, string()), {
      action: 'open',
      page: '/lifecycle',
      selector: '#question-go',
      text: 'why this one?',
    });
    const [, waited] = await run(['wait', 'lifecycle']);
    expect(JSON.parse(waited)).toMatchObject([
      'comment',
      { [POSITION]: 0, question: 'go', text: 'why this one?', thread: thread?.id },
    ]);
    const began = Date.now();
    first.kill('SIGTERM');
    expect(await first.exited).toBe(0);
    expect(Date.now() - began).toBeLessThan(DRAIN_BUDGET_MS);
    await untilGone(hud);
    expect(readFileSync(`${root}/show/show.log`, 'utf8')).toMatch(
      /start \w+ pid \d+\n.*ready http:\/\/127\.0\.0\.1:\d+\/ hud \d+ behind http:\/\/127\.0\.0\.1:\d+\n.*open lifecycle\n.*hud exit 143\n.*exit SIGTERM\n$/u,
    );
    // killed outright, the daemon drains nothing: hud ends with its stdin, and a restart finds the port its own
    const [killed, { hud: orphan }] = await start(root);
    killed.kill('SIGKILL');
    await killed.exited;
    await untilGone(orphan);
    expect(existsSync(`${root}/show/show.sock`)).toBe(true);
    const [, health] = await start(root);
    expect(health['state']).toBe('ready');
    const [, listing] = await run(['list']);
    expect(listing).toContain('Lifecycle · 0 his turn · 1 waiting on the agent');
  },
  LIFECYCLE_MS,
);

test(
  'a wait an hour old rides a restart and resumes where it was: an event sent after it is handed over once',
  async () => {
    const root = mkdtempSync('/tmp/show-');
    const [first] = await start(root);
    await run(['open', planOf(root, 'go'), '--slug', 'rejoin']);
    const waiting = run(['wait', 'rejoin']);
    // the wait has sat an hour, far past the bound on one outage, when hud's source changes and the daemon restarts
    setSystemTime(Date.now() + HOUR_MS);
    try {
      first.kill('SIGTERM');
      expect(await first.exited).toBe(0);
      const [, { url }] = await start(root);
      const door = parse(url, string());
      const comment = async (text: string): Promise<void> => {
        await speak(door, { action: 'open', page: '/rejoin', selector: '#question-go', text });
      };
      await comment('after the restart');
      const [code, waited] = await waiting;
      expect([code, JSON.parse(waited)]).toMatchObject([
        0,
        ['comment', { [POSITION]: 0, text: 'after the restart' }],
      ]);
      await comment('the next one');
      const [, next] = await run(['wait', 'rejoin']);
      expect(JSON.parse(next)).toMatchObject(['comment', { [POSITION]: 1, text: 'the next one' }]);
      expect(readFileSync(`${root}/show/rejoin/cursor`, 'utf8')).toBe('2');
    } finally {
      setSystemTime();
    }
  },
  LIFECYCLE_MS,
);

test('a hud that dies under the daemon ends it, loudly', async () => {
  const root = mkdtempSync('/tmp/show-');
  const [daemon, { hud }] = await start(root);
  process.kill(parse(hud, int()), 'SIGKILL');
  expect(await daemon.exited).toBe(1);
  expect(readFileSync(`${root}/show/show.log`, 'utf8')).toMatch(/hud exit 137\n.*exit hud\n$/u);
});

/**
loaded into a daemon before its own code: its fs.watch replaced, as macOS may lose an event, by one that writes what it
was asked to watch to `asked`, tells a checkout's burst (two events) at each SIGUSR2, and holds the process until closed
*/
const watchedBy = (asked: string): string => `
  const fs = process.getBuiltinModule('node:fs');
  fs.watch = (directory, options, listener) => {
    fs.appendFileSync(${JSON.stringify(asked)}, JSON.stringify([directory, options]) + '\\n');
    process.on('SIGUSR2', () => {
      listener('change', 'serve.ts');
      listener('change', 'serve.ts');
    });
    const held = setInterval(() => {}, ${HOUR_MS});
    return { close: () => clearInterval(held) };
  };
`;

test("hud's source changing on disk ends the daemon once the burst settles, drained, exit 0 and said", async () => {
  const root = mkdtempSync('/tmp/show-');
  writeFileSync(`${root}/watch.js`, watchedBy(`${root}/asked`));
  const [daemon, { hud }] = await start(root, {}, ['--preload', `${root}/watch.js`]);
  const source = dirname(Bun.resolveSync('@jlg/hud/serve', DIR));
  expect(readFileSync(`${root}/asked`, 'utf8')).toBe(
    `${JSON.stringify([source, { recursive: true }])}\n`,
  );
  daemon.kill('SIGUSR2');
  expect(await daemon.exited).toBe(0);
  await untilGone(hud);
  expect(readFileSync(`${root}/show/show.log`, 'utf8')).toMatch(
    /hud exit 143\n.*exit hud changed serve\.ts\n$/u,
  );
});

test('a daemon on another version is named, with the fix', async () => {
  await start(mkdtempSync('/tmp/show-'), { SHOW_VERSION: 'old' });
  expect<unknown[]>(await run(['health'])).toEqual([
    1,
    expect.stringMatching(
      /^show: version: daemon runs old, this CLI is \w+: restart the daemon: `show setup`$/u,
    ),
  ]);
  expect<unknown[]>(await run(['list'])).toEqual([
    1,
    expect.stringMatching(/^show: version: daemon runs old, this CLI is \w+/u),
  ]);
});

// threads.fixture.json: four threads as the embedded hud stored them, the live store's shape on 2026-12-03 (`context`
// a string, `id`, `messages` of `at`, `author` and `text` and no id, `page`, `selector`, `status`, `x`, `y`, and no
// `state`), kept as it was: hud rewrites a store that old in place, so it is the carry-over's test
test("the embedded hud's threads carry over: hud takes the old store in place, and the plan reads on", async () => {
  const root = mkdtempSync('/tmp/show-');
  const fixture = readFileSync(`${DIR}/threads.fixture.json`, 'utf8');
  const stored = list(record(anything()));
  const before = parse(JSON.parse(fixture), stored);
  mkdirSync(`${root}/show`);
  writeFileSync(`${root}/show/threads.json`, fixture);
  const [, { url }] = await start(root);
  const door = parse(url, string());
  const read = async (): Promise<Infer<typeof threadShape>[]> => {
    const response = await fetch(new URL(routes.threads, door));
    return parse(await response.json(), list(threadShape));
  };
  // each thread's life, whose turn and that side's receipt while open, and how many messages it holds
  const states = async (): Promise<string[]> => {
    const threads = await read();
    return threads.map(({ messages, read: isRead, status, turn }) =>
      [
        status === 'resolved' ? status : `${turn} ${isRead ? 'read' : 'unread'}`,
        messages.length,
      ].join(' '),
    );
  };
  // every thread whole, its selector now its context's, each given the turn and receipt its status and last speaker
  // name: the daemon's watch reads nothing, so a thread he spoke last on stays unread on the agent's turn until `show
  // wait` hands it over or the daemon moves it
  expect(await read()).toMatchObject(
    before.map(({ id, page, selector, status }) => ({ context: { selector }, id, page, status })),
  );
  expect(await states()).toEqual(['resolved 2', 'user read 2', 'agent unread 3', 'agent unread 1']);
  // the plan reads them as before: whose turn each question is, and nothing he said before is an event again
  await run(['open', planOf(root, 'settled', 'answered', 'asked'), '--slug', 'moved']);
  const [, listing] = await run(['list']);
  expect(listing).toContain('· 2 his turn · 1 waiting on the agent · 0 agent working ·');
  // the agent's routes take a carried thread, each read first, and his next comment is the plan's first event, read
  // as `show wait` hands it over
  expect(await run(['reply', 'moved', 'asked', 'the', 'tests', 'too'])).toEqual([
    0,
    'replied 0c000000',
  ]);
  expect(await run(['resolve', 'moved', '0d00'])).toEqual([
    0,
    'resolved 0d000000-0000-4000-8000-000000000000',
  ]);
  await speak(door, {
    action: 'reply',
    id: '0b000000-0000-4000-8000-000000000000',
    page: '/moved',
    text: 'this one',
  });
  const [, spoken] = await states();
  expect(spoken).toBe('agent unread 3');
  const [, waited] = await run(['wait', 'moved']);
  expect(JSON.parse(waited)).toMatchObject([
    'comment',
    { [POSITION]: 0, question: 'answered', text: 'this one' },
  ]);
  expect(await states()).toEqual(['resolved 2', 'agent read 3', 'user unread 4', 'resolved 1']);
  // an answer of his, said on its question's thread as the page says it, is read as `show wait` hands it over
  await fetch(new URL('moved/answer', door), {
    body: JSON.stringify({ message: 'ok', question: 'asked' }),
    // the door less its closing slash
    headers: { origin: door.slice(0, -1) },
    method: 'POST',
  });
  await speak(door, {
    action: 'reply',
    id: '0c000000-0000-4000-8000-000000000000',
    page: '/moved',
    text: 'ok',
  });
  const answered = await states();
  expect(answered.at(2)).toBe('agent unread 5');
  const [, sent] = await run(['wait', 'moved']);
  expect(JSON.parse(sent)).toMatchObject([
    'answer',
    { [POSITION]: 1, message: 'ok', question: 'asked' },
  ]);
  expect(await states()).toEqual(['resolved 2', 'agent read 3', 'agent read 5', 'resolved 1']);
  // a reply sent as his word on a thread already read: hud has taken his word before the watch's line is back at the daemon, which reads hud's threads afresh and so reads his word first
  await speak(door, {
    action: 'reply',
    id: '0b000000-0000-4000-8000-000000000000',
    page: '/moved',
    text: 'and this',
  });
  expect(await run(['reply', 'moved', 'answered', 'both'])).toEqual([0, 'replied 0b000000']);
  expect(await states()).toEqual(['resolved 2', 'user unread 5', 'agent read 5', 'resolved 1']);
});
