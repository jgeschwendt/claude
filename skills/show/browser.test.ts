// The whole loop in a real browser against the real hud, where both exist (skipped elsewhere, CI included): choose,
// write and Send; `show wait` sees it; a reply lands on the question with no reload; resolve collapses it; a restart
// keeps it all; and the console stays clean.
import { afterAll, expect, test } from 'bun:test';
import { hudPath, run } from './cli.ts';

const { existsSync, mkdtempSync } = process.getBuiltinModule('node:fs');

const DIR = import.meta.dir;
/**
how long the whole loop may take, two daemon boots and a browser included
*/
const LIMIT_MS = 60_000;
/**
how often, and how many times, a condition is looked for
*/
const POLL_MS = 100;
const TRIES = 100;
const SHOW_HUD = hudPath();
const isSkipped = Bun.which('agent-browser') === null || !existsSync(SHOW_HUD);
const BROWSER = String(Bun.which('agent-browser'));
const SESSION = `show-test-${process.pid}`;
const root = mkdtempSync('/tmp/show-');
const children: Bun.Subprocess[] = [];
Object.assign(Bun.env, { SHOW_NO_BROWSER: '1', SHOW_READER: '', XDG_STATE_HOME: root });

const browse = (...argv: string[]): string =>
  Bun.spawnSync([BROWSER, ...argv], { env: { ...process.env, AGENT_BROWSER_SESSION: SESSION } })
    .stdout.toString()
    .trim();
// through eval, which runs in the selected frame: agent-browser 0.45.0's `get count` counts in the top document
const count = (selector: string): string =>
  browse('eval', `document.querySelectorAll(${JSON.stringify(selector)}).length`);
/**
step into the page hud's shell frames: its iframe is in `<hud-link>`'s shadow root, where no frame selector reaches,
so it goes by the ref the accessibility snapshot gives it
*/
const enter = (): void => {
  browse('frame', 'main');
  const ref = /Iframe "the page" \[ref=(?<ref>e\d+)\]/u.exec(browse('snapshot'))?.groups?.['ref'];
  browse('frame', `@${String(ref)}`);
};
const until = async (isMet: () => boolean, tries = 0): Promise<void> => {
  if (isMet()) {
    return;
  }
  expect(tries).toBeLessThan(TRIES);
  await Bun.sleep(POLL_MS);
  await until(isMet, tries + 1);
};
const start = async (port: number): Promise<Bun.Subprocess> => {
  const child = Bun.spawn([process.execPath, `${DIR}/show`, 'serve'], {
    env: { ...process.env, SHOW_HUD, SHOW_PORT: String(port) },
  });
  children.push(child);
  await until(() =>
    Bun.spawnSync([`${DIR}/show`, 'health'], { env: process.env })
      .stdout.toString()
      .includes('"state":"ready"'),
  );
  return child;
};
const said = async (...argv: string[]): Promise<string> => {
  const [code, text] = await run(argv);
  expect(code).toBe(0);
  return text;
};

// the browser's close is sent once and not waited for: nothing after this file needs it gone, and a hook has 5 s, which three closes in a row outran on a loaded machine
afterAll(() => {
  for (const child of children) {
    child.kill('SIGKILL');
  }
  if (!isSkipped) {
    Bun.spawn([BROWSER, 'close'], {
      env: { ...process.env, AGENT_BROWSER_SESSION: SESSION },
      stdio: ['ignore', 'ignore', 'ignore'],
    }).unref();
  }
});

/**
a port nothing listens on
*/
const freePort = async (): Promise<number> => {
  const probe = Bun.serve({ fetch: () => new Response(), port: 0 });
  const port = Number(probe.port);
  await probe.stop(true);
  return port;
};

// first, and stopped at its end: one state directory holds one daemon at a time
test.skipIf(isSkipped)(
  'the catalog hydrates clean and never scrolls sideways, wide or narrow',
  async () => {
    const port = await freePort();
    const daemon = await start(port);
    // hud answers a tab's navigation with its shell, the page in a frame under it
    browse('open', `http://127.0.0.1:${port}/ui`);
    enter();
    for (const width of ['1280', '420']) {
      browse('set', 'viewport', width, '900');
      expect(browse('eval', 'document.documentElement.scrollWidth <= innerWidth')).toBe('true');
    }
    // once hydrated, a question with no ★ has nothing picked, a tap picks and a second leaves it, and the refused Send says so on the question
    await until(
      () =>
        browse(
          'eval',
          'Object.keys(document.querySelector("#root")).some((key) => key.startsWith("__reactContainer"))',
        ) === 'true',
    );
    expect(count('#question-untouched input:checked')).toBe('0');
    for (const value of ['hold', 'hold']) {
      browse('click', `#question-untouched input[value=${value}]`);
      expect(count(`#question-untouched input[value=${value}]:checked`)).toBe('1');
    }
    expect(count('#question-untouched .pick:has(:checked)')).toBe('1');
    browse('click', '#question-untouched button[value=ask]');
    await until(() =>
      browse('get', 'text', '#question-untouched [role=alert]').includes('records nothing'),
    );
    // hud is mounted on the catalog as on a plan: a comment through it reaches `show wait ui`, and its cards stay; the
    // owner's moves leave from the shell's `<hud-link>`, on an element of the page it frames
    browse('frame', 'main');
    browse(
      'eval',
      'const link = document.querySelector("hud-link"); link.open(link.view.document.querySelector("h1"), "from the catalog", { left: 50, top: 50 })',
    );
    enter();
    expect(JSON.parse(await said('wait', 'ui'))).toMatchObject([
      'comment',
      { text: 'from the catalog' },
    ]);
    expect(count('#question-waiting .thread li')).toBe('1');
    expect(await said('list')).toBe('no open plans');
    expect(browse('errors')).toBe('');
    expect(browse('console')).not.toMatch(/error/iu);
    daemon.kill('SIGTERM');
    expect(await daemon.exited).toBe(0);
  },
  LIMIT_MS,
);

test.skipIf(isSkipped)(
  'a Send, a reply, a resolve and a restart in a real browser',
  async () => {
    const port = await freePort();
    const first = await start(port);
    browse('open', await said('open', `${DIR}/example.json`));
    browse('set', 'viewport', '420', '900');
    // the shell's `<hud-link>` is on the page once its frame has loaded
    await until(
      () => browse('eval', 'Boolean(document.querySelector("hud-link")?.view.frame)') === 'true',
    );
    enter();
    browse('click', '#question-land input[value=hold]');
    // an Ask beside a picked option is his words alone
    browse('fill', '#question-land textarea', 'what lands?');
    browse('click', '#question-land button[value=ask]');
    const asked = await said('wait', 'lints-canon');
    expect(JSON.parse(asked)).toMatchObject(['ask', { message: 'what lands?', question: 'land' }]);
    expect(asked).not.toContain('picks');
    await until(() => browse('get', 'text', '#question-land .thread').includes('what lands?'));
    browse('click', '#question-land button[value="land:hold"]');
    expect(JSON.parse(await said('wait', 'lints-canon'))).toMatchObject([
      'answer',
      { picks: { land: ['hold'] }, question: 'land' },
    ]);
    await until(() =>
      browse('get', 'text', '#question-land .thread').includes('land: hold, I want to look'),
    );
    // the agent's reply moves the question back to his turn, the words he is typing with it
    browse('fill', '#question-land textarea', 'half a thought');
    await said('reply', 'lints-canon', 'land', 'holding until you have looked');
    await until(() =>
      browse('get', 'text', '#question-land .thread').includes('holding until you have looked'),
    );
    // the choice he answered stays drawn on his pick; on another question ⋯ opens the one-click replies, and one click sends its words
    expect(count('#question-land input[value="hold"]:checked')).toBe('1');
    expect(count('main > .turn')).toBe('0');
    expect(browse('get', 'value', '#question-land textarea')).toBe('half a thought');
    browse('click', '#question-else .more');
    expect(count('#replies-else:popover-open')).toBe('1');
    browse('click', '#replies-else button[value="Your call"]');
    expect(JSON.parse(await said('wait', 'lints-canon'))).toMatchObject([
      'answer',
      { message: 'Your call', question: 'else' },
    ]);
    await until(() => browse('get', 'text', '#question-else .thread').includes('Your call'));
    await said('resolve', 'lints-canon', 'land');
    await until(() =>
      browse('get', 'text', '.resolved').includes('jlg.io harness · hold, I want to look'),
    );
    first.kill('SIGTERM');
    expect(await first.exited).toBe(0);
    await start(port);
    await said('status', 'lints-canon', 'back after a restart');
    await until(() => browse('get', 'text', '.tasks').includes('back after a restart'));
    expect(browse('get', 'text', '.resolved')).toContain('jlg.io harness');
    expect(browse('errors')).toBe('');
    expect(browse('console')).not.toMatch(/error/iu);
  },
  LIMIT_MS,
);
