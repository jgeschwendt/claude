// End to end in this process, so the coverage counts: real daemons on port 0 under scratch state, driven through
// the CLI's `run`, and the page's HTTP and WebSocket surface through the hud child at the door: `@jlg/hud`'s own
// server, as the daemon resolves it.
import { routes } from '@jlg/hud/protocol';
import { afterAll, afterEach, expect, setSystemTime, spyOn, test } from 'bun:test';
import { unknown as anything, int, list, parse, record, scalar, string } from 'verax';
import { KINDS, planShape, validate } from './catalog.tsx';
import { FIX, VERSION, plist, run } from './cli.ts';
import { lit } from './lit.ts';
import { speak } from './owner.ts';
import { serve } from './server.tsx';

const { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } =
  process.getBuiltinModule('node:fs');
const { dirname } = process.getBuiltinModule('node:path');

const BAD_REQUEST = 400;
/**
setup's tries at `launchctl bootstrap`, and its pause between two
*/
const BOOTSTRAP_TRIES = 20;
const BOOTSTRAP_PAUSE_MS = 250;
/**
how long a request is held before its socket is cut
*/
const CUT_AFTER_MS = 50;
const DIR = import.meta.dir;
const EXAMPLE = `${DIR}/example.json`;
const EXECUTABLE = 0o755;
const FORBIDDEN = 403;
/**
an outage long past any bound a wait rejoins within
*/
const HOUR_MS = 3_600_000;
/**
the script hud adds to a page it relays, `<hud-link>` mounting itself on its server's way in
*/
const HUD_SCRIPT = `<script data-server="${routes.link}" src="${routes.script}" type="module"></script>`;
const PLAN = parse(JSON.parse(readFileSync(EXAMPLE, 'utf8')), list(anything()));
/**
the characters of an id the CLI prints
*/
const ID_SHORT = 8;
/**
how many times a browser call is looked for before it is called missing
*/
const LANDED_TRIES = 100;
/**
the daemon's log rotates past this size
*/
const LOG_CAP = 1_048_576;
/**
a pause long enough for a stop or a signal to drain
*/
const LONG_MS = 100;
const NOT_FOUND = 404;
const OK = 200;
/**
the field that tells an event its place in the plan's log
*/
const POSITION = 'n';
/**
the requests a fake daemon refuses before it is back: a wait's own and its first health check
*/
const REFUSED = 2;
/**
a slow reply, so a cut socket lands first
*/
const SLOW_MS = 500;
/**
a pause long enough for a request in flight to arrive
*/
const SHORT_MS = 50;
/**
the leading characters of a thread id a reply may name
*/
const THREAD_PREFIX = 6;
const UNAVAILABLE = 503;
/**
the states a machine's walk visits, so the animated ones
*/
const VISITED = 3;
const stops: (() => Promise<void>)[] = [];
// the daemons here run the hud the package resolves, no SHOW_HUD; the files after this one find it as it was
const { SHOW_HUD } = Bun.env;
const resolved = (): void => {
  Reflect.deleteProperty(Bun.env, 'SHOW_HUD');
};
resolved();
afterAll(() => {
  resolved();
  Object.assign(Bun.env, SHOW_HUD === undefined ? {} : { SHOW_HUD });
});
Reflect.deleteProperty(Bun.env, 'CLAUDE_CODE_SESSION_ID');
Object.assign(Bun.env, { SHOW_NO_BROWSER: '1', SHOW_READER: '' });

/**
the scratch state directory the next daemon and CLI use
*/
const stateHome = (): string => {
  const { XDG_STATE_HOME } = Bun.env;
  return `${XDG_STATE_HOME}`;
};

/**
a daemon on a fresh state directory (short, for the Unix socket's path limit)
*/
const boot = async (): Promise<{
  inner: string;
  root: string;
  stop: (reason: string) => Promise<void>;
  url: string;
}> => {
  resolved();
  Object.assign(Bun.env, { XDG_STATE_HOME: mkdtempSync('/tmp/show-') });
  const daemon = await serve({ port: 0 });
  stops.push(async () => daemon.stop('test'));
  return { ...daemon, root: `${stateHome()}/show` };
};
/**
a CLI call's code and text, loosely typed so a matcher can stand in for the text
*/
const show = async (...argv: string[]): Promise<unknown[]> => run(argv);
/**
what a CLI call printed
*/
const said = async (...argv: string[]): Promise<string> => {
  const [, text] = await run(argv);
  return text;
};
/**
text read as JSON
*/
const readJson = (text: string): unknown => JSON.parse(text);
/**
what a CLI call printed, read as JSON
*/
const parsed = async (...argv: string[]): Promise<unknown> => readJson(await said(...argv));
/**
the values of a JSON object
*/
const fieldsOf = record(anything());
const fields = (value: unknown): Record<string, unknown> => parse(value, fieldsOf);
/**
matchers, which type as `any`, held as what they are
*/
const anyNumber: unknown = expect.any(Number);
const anyString: unknown = expect.any(String);
const json = (body: unknown, origin?: string): RequestInit => ({
  body: JSON.stringify(body),
  headers: { 'content-type': 'application/json', ...(origin !== undefined && { origin }) },
  method: 'POST',
});
const control = async (
  path: string,
  { version = VERSION, ...init }: RequestInit & { version?: string } = {},
): Promise<Response> =>
  fetch(`http://show${path}`, {
    ...init,
    headers: { 'x-show-version': version },
    unix: `${stateHome()}/show/show.sock`,
  });
/**
the body of a response, read as text
*/
const textOf = async (response: Promise<Response>): Promise<string> => {
  const settled = await response;
  return settled.text();
};
/**
the body of a response, read as JSON
*/
const jsonOf = async (response: Promise<Response>): Promise<unknown> => {
  const settled = await response;
  return settled.json();
};
/**
the status of a response
*/
const statusOf = async (response: Promise<Response>): Promise<number> => {
  const settled = await response;
  return settled.status;
};
/**
the error a second daemon throws: a code beside its message
*/
const raised = scalar(
  'raised',
  (value: unknown): value is { code: string; message: string } =>
    Error.isError(value) && 'code' in value,
);
/**
what a second daemon on the same state refuses with
*/
const refused = async (): Promise<string[]> => {
  try {
    await serve({ port: 0 });
    return [];
  } catch (error) {
    const { code, message } = parse(error, raised);
    return [code, message];
  }
};
const opened = async (): Promise<string> => {
  await boot();
  return said('open', EXAMPLE);
};

afterEach(async () => {
  await Promise.all(stops.splice(0).map(async (stop) => stop()));
});

const lean = { label: 'x', lean: true };
/**
a machine config of one state
*/
const IDLE = { initial: 'idle', states: { idle: {} } };
/**
a titled machine part with `own` props
*/
const machine = (own: object): unknown[] => ['machine', { title: 't', ...own }];
const choice = (id: string, extra: object = {}): unknown[] => [
  'choice',
  { id, options: { yes: lean }, ...extra },
];

test('validate names the question and the field of every problem', () => {
  expect(validate(PLAN)).toEqual([]);
  expect(validate([])).toEqual(['plan: Expected length 3, received 0']);
  expect(validate('x')).toEqual(['plan: Expected tuple, received "x"']);
  expect(validate(['t', 'nope', { first: ['t', 'nope'] }])).toEqual([
    'overview: Expected list, received "nope"',
    'first.body: Expected list, received "nope"',
  ]);
  expect(validate(['t', [], []])).toEqual(['questions: Expected record, received list']);
  expect(
    validate(['t', [], { first: ['t', [['code', { code: 'x' }, 1]]], second: ['t', 'x', 1] }]),
  ).toEqual([
    'first.body[0] code: Expected length 2, received 3',
    'second: Expected length 2, received 3',
  ]);
  // a kind it does not know is told from a mistake in a kind it does, and the choice is never in the overview
  expect(
    validate([
      '',
      [['gauge', {}], ['choice', { id: 'c', options: { yes: lean }, title: 't' }], 'x'],
      { first: ['t', [['nope', 1], 'x']] },
    ]),
  ).toEqual([
    'overview[0] gauge.kind: Expected one of chart | code | compare | figure | list | machine | note | tabs, received "gauge"',
    'overview[1] choice.kind: Expected one of chart | code | compare | figure | list | machine | note | tabs, received "choice"',
    'overview[2]: Expected tuple, received "x"',
    'first.body[0] nope.kind: Expected one of chart | code | compare | figure | list | machine | note | tabs | choice, received "nope"',
    'first.body[1]: Expected tuple, received "x"',
  ]);
  expect(
    validate([
      '',
      [
        ['note', { text: 'fine' }],
        ['chart', { kind: 'pie', rows: [['l', -1], ['x']], title: 't' }],
        ['code', { code: 'x', lang: 'nope', title: 't' }],
        ['compare', { pair: ['a'], title: 't' }],
        ['figure', { title: 't' }],
        ['list', { items: [], title: 't' }],
        ['machine', { machine: 'five', title: 't' }],
        ['machine', { id: 'x', loop: false, machine: ['a'], title: 't' }],
        ['machine', { loop: true, machine: IDLE, title: 't' }],
        ['tabs', { tabs: [['a', 'b']], title: 't' }],
        [
          'tabs',
          {
            tabs: [
              ['same', 'a'],
              ['same', 'b'],
            ],
            title: 't',
          },
        ],
        [
          'tabs',
          {
            tabs: [
              ['one', 'a', 'nope'],
              ['two', 'b'],
            ],
            title: 't',
          },
        ],
        [
          'tabs',
          {
            tabs: [
              ['one', 'a', 'rust', 'x'],
              ['two', 'b'],
            ],
            title: 't',
          },
        ],
        ['code', { code: 'x' }],
      ],
      {
        alpha: ['', []],
        bravo: [
          't',
          [
            ['note', { text: 't', title: '' }],
            ['note', { text: 'fine' }],
          ],
        ],
        charlie: ['t', [['choice', { hint: 'h', id: 'm', options: { yes: lean }, pick: 'many' }]]],
        delta: ['t', [['choice', { id: 'p', options: { yes: lean }, pick: 'some' }]]],
        echo: ['t', [['choice', { id: '1', options: {} }]]],
        foxtrot: ['t', [['choice', { id: 'n', options: { '7': lean } }]]],
      },
    ]),
  ).toEqual([
    'title: Expected a non-empty string',
    'overview[1] chart.kind: Expected one of bar | split, received "pie"',
    'overview[1] chart.rows[0][1]: Expected a number ≥ 0',
    'overview[1] chart.rows[1]: Expected length 2, received 1',
    'overview[2] code.lang: Expected a shiki language id, such as "rust" or "sh"',
    'overview[3] compare.pair: Expected length 2, received 1',
    'overview[4] figure.svg: Expected String, missing',
    'overview[5] list.items: Expected at least one',
    'overview[6] machine.machine: Expected machine, received "five"',
    'overview[7] machine.loop: Expected true, received false',
    'overview[7] machine.id: Unknown field on machine',
    'overview[8] machine: Expected loop only with a list of steps',
    'overview[9] tabs.tabs: Expected at least two tabs with distinct labels',
    'overview[10] tabs.tabs: Expected at least two tabs with distinct labels',
    'overview[11] tabs.tabs: Expected each tab language a shiki language id, such as "rust" or "sh"',
    'overview[12] tabs.tabs[0]: Expected tab, received list',
    'overview[13] code: Expected a title',
    'alpha.title: Expected a non-empty string',
    'bravo.body[0] note.title: Expected a non-empty string',
    'charlie.body[0] choice.hint: Unknown field on choice',
    'delta.body[0] choice.pick: Expected one of many | one, received "some"',
    'echo.body[0] choice.id: Expected a letter, then letters, digits, - or _',
    'echo.body[0] choice.options: Expected at least one option, each value not a whole number (JS orders those first)',
    'foxtrot.body[0] choice.options: Expected at least one option, each value not a whole number (JS orders those first)',
  ]);
});

test('validate holds a plan to the rules its fields cannot say alone', () => {
  const idle = machine({ machine: IDLE });
  const badId = 'questions: Expected each id a letter, then letters, digits, - or _';
  // every question settled and taken off: the findings stand alone
  expect(validate(['t', [], {}])).toEqual([]);
  expect(validate(['t', [], { 1: ['t', []] }])).toEqual([badId]);
  expect(validate(['t', [], { 'a b': ['t', []] }])).toEqual([badId]);
  expect(
    validate([
      't',
      [['machine', { loop: true, machine: ['a'], title: 't' }], idle],
      {
        alpha: ['t', [choice('one', { options: { yes: { label: 'x' } } })]],
        bravo: ['t', [choice('two', { pick: 'many' })]],
        charlie: ['t', [choice('six', { options: { no: lean, yes: { label: 'y', lean: true } } })]],
        delta: ['t', [['machine', { loop: true, machine: IDLE }]]],
        echo: ['t', [choice('same'), choice('same'), choice('other')]],
        foxtrot: ['t', [choice('one', { title: 'Two choices' }), choice('two')]],
        golf: ['t', []],
        hotel: ['t', [['note', { text: 'first' }], choice('one'), ['note', { text: 'late' }]]],
      },
    ]),
  ).toEqual([
    'charlie.body[0] choice: Expected at most one lean option unless pick is "many"',
    'delta.body[0] machine: Expected loop only with a list of steps',
    'echo: Expected choice ids distinct',
    // one shape of question: a context after a choice is refused, wherever the choice sits
    'hotel: Expected every context before the first choice',
  ]);
});

test('validate asks xstate once the fields check, naming the machine and its field', () => {
  const states = { busy: {}, idle: { on: { GO: 'busy', STAY: 'idle' } } };
  const gone = { initial: 'gone', states: { idle: {} } };
  expect(
    validate([
      'f',
      [
        machine({
          machine: { initial: 'idle', states: { idle: { initial: 'busy', states: { busy: {} } } } },
        }),
        machine({ machine: gone }),
        machine({ machine: { initial: 'idle', states }, walk: ['STAY', 'NOPE'] }),
        machine({ machine: ['a', 'b'], walk: ['next', 'next'] }),
        machine({
          machine: {
            initial: 'idle',
            states: { busy: { type: 'final' }, idle: { on: { GO: 'busy' } } },
          },
          walk: ['GO'],
        }),
        machine({ machine: { initial: 'idle', states: { idle: { on: { GO: 'nowhere' } } } } }),
      ],
      { kept: ['t', [machine({ machine: gone }), ['note', { text: 'n' }]]] },
    ]),
  ).toEqual([
    'overview[0] machine.config: state "idle" is compound; nested, parallel and history states are not drawn, so flatten the machine',
    'overview[1] machine.config: Initial state node "gone" not found on parent state node #(machine)',
    'overview[2] machine.walk: "NOPE" is not an event from "idle" (it takes: GO, STAY)',
    'overview[3] machine.walk: "next" is not an event from "b" (it takes: nothing)',
    "overview[5] machine.config: Invalid transition definition for state node '(machine).idle':\nChild state 'nowhere' does not exist on '(machine)'",
    'kept.body[0] machine.config: Initial state node "gone" not found on parent state node #(machine)',
  ]);
});

test('a machine without a walk goes down its longest simple path; a shorthand chain wraps tall', async () => {
  const [, overview, questions] = await lit([
    'f',
    [
      [
        'machine',
        {
          machine: {
            initial: 'first',
            states: {
              first: { on: { SHORT: 'last', STEP: 'middle' } },
              last: {},
              lone: {},
              middle: { on: { STEP: 'last' } },
            },
          },
          title: 'long',
        },
      ],
      ['machine', { machine: ['one & <two>', 'three', 'four', 'five', 'six'], title: 'shorthand' }],
    ],
    {
      drawn: [
        't',
        [
          ['machine', { machine: ['a', 'b'] }],
          ['note', { text: 't' }],
        ],
      ],
      plain: ['t', []],
    },
  ]);
  const [long, chain] = overview.map(([, own]) => {
    const { svg } = fields(own);
    return parse(svg, string());
  });
  // first, middle and last lit in turn; lone, never visited, never animated
  expect(long).toContain("values='0.35;0;0'");
  expect(long).toContain("values='0;0;0.35'");
  expect(long?.match(/<animate /gu)).toHaveLength(VISITED);
  expect(long).toContain('>STEP</text>');
  // unlabelled edges, escaped names, and the taller layout once the chain outgrows the page
  expect(chain).toContain('one &amp; &lt;two&gt;');
  expect(chain).not.toContain('>next</text>');
  expect(chain).toMatch(/viewBox='0 0 \d+ \d+'/u);
  // a question's body is drawn too, the other contexts and a question without a body left alone
  const { drawn, plain } = questions;
  expect(JSON.stringify(drawn)).toContain('"svg":"<svg ');
  expect(drawn?.[1].at(-1)).toEqual(['note', { text: 't' }]);
  expect(plain).toEqual(['t', []]);
});

test('the CLI says plainly when the daemon is down, and its usage', async () => {
  Object.assign(Bun.env, { XDG_STATE_HOME: mkdtempSync('/tmp/show-') });
  expect(await show('list')).toEqual([1, expect.stringMatching(/^show: down: no daemon on/u)]);
  expect(await said()).toStartWith('show: usage: show close <slug>\n  show health');
  const [code] = await show('reply', 'x');
  expect(code).toBe(1);
  expect(await show('open', '/nope.json')).toEqual([
    1,
    expect.stringMatching(/^show: invalid: \/nope\.json: /u),
  ]);
});

test('a request cut off mid-flight is outcome unknown, never retried', async () => {
  const root = mkdtempSync('/tmp/show-');
  mkdirSync(`${root}/show`);
  const cut = Bun.serve({
    fetch: async () => {
      setTimeout(() => {
        void cut.stop(true);
      }, CUT_AFTER_MS);
      await Bun.sleep(SLOW_MS);
      return new Response('late');
    },
    unix: `${root}/show/show.sock`,
  });
  Object.assign(Bun.env, { XDG_STATE_HOME: root });
  expect(await show('close', 'x')).toEqual([
    1,
    expect.stringMatching(/^show: unknown: outcome unknown: /u),
  ]);
});

test('a wait rides a daemon that is still booting, as a restart under a slow runner leaves it', async () => {
  const root = mkdtempSync('/tmp/show-');
  mkdirSync(`${root}/show/x`, { recursive: true });
  const replies = [
    Response.json(
      { error: { code: 'booting', message: 'show is booting' } },
      { status: UNAVAILABLE },
    ),
    Response.json({ state: 'ready' }),
    Response.json(['note', { text: 'ready' }]),
  ].values();
  const daemon = Bun.serve({
    fetch: () => replies.next().value ?? new Response(),
    unix: `${root}/show/show.sock`,
  });
  stops.push(async () => daemon.stop(true));
  Object.assign(Bun.env, { XDG_STATE_HOME: root });
  expect(await show('wait', 'x')).toEqual([0, '["note",{"text":"ready"}]']);
  expect(replies.next().done).toBe(true);
});

test('a wait gives up plainly once one outage outlasts its bound, on the stage it last heard', async () => {
  const root = mkdtempSync('/tmp/show-');
  mkdirSync(`${root}/show/x`, { recursive: true });
  const asked: string[] = [];
  const daemon = Bun.serve({
    fetch: (request) => {
      const { pathname } = new URL(request.url);
      asked.push(pathname);
      // the wait's own request and the first health check are refused
      if (asked.length <= REFUSED) {
        return Response.json(
          { error: { code: 'stopping', message: 'show is stopping' } },
          { status: UNAVAILABLE },
        );
      }
      // the outage has run an hour by the time its second health check comes back
      setSystemTime(Date.now() + HOUR_MS);
      return Response.json({ state: 'booting' });
    },
    unix: `${root}/show/show.sock`,
  });
  stops.push(async () => daemon.stop(true));
  Object.assign(Bun.env, { XDG_STATE_HOME: root });
  try {
    expect(await show('wait', 'x')).toEqual([
      1,
      `show: booting: show stayed booting for 120000 ms: ${FIX}`,
    ]);
  } finally {
    setSystemTime();
  }
  expect(asked).toEqual(['/plans/x/events', '/health', '/health']);
  expect(existsSync(`${root}/show/x/cursor`)).toBe(false);
});

test('boots, refuses a second instance, reports its version and rotates its log', async () => {
  resolved();
  Object.assign(Bun.env, { XDG_STATE_HOME: mkdtempSync('/tmp/show-') });
  mkdirSync(`${stateHome()}/show`);
  writeFileSync(`${stateHome()}/show/show.log`, 'x'.repeat(LOG_CAP + 1));
  const booting = serve({ port: 0 });
  const { state: booted } = fields(await parsed('health'));
  expect(booted).toBe('booting');
  expect(await show('list')).toEqual([1, 'show: booting: show is booting']);
  const daemon = await booting;
  stops.push(async () => daemon.stop('test'));
  const second = await refused();
  expect(second).toEqual([
    'running',
    `another show holds ${stateHome()}/show/show.lock (pid ${process.pid})`,
  ]);
  expect(await parsed('health')).toEqual({
    hud: anyNumber,
    pid: process.pid,
    state: 'ready',
    url: daemon.url,
    version: VERSION,
  });
  expect(existsSync(`${stateHome()}/show/show.log.1`)).toBe(true);
  expect(await jsonOf(control('/plans', { version: 'old' }))).toEqual({
    error: { code: 'version', message: `daemon runs ${VERSION}, this CLI is old: ${FIX}` },
  });
  expect(await statusOf(control('/nope'))).toBe(NOT_FOUND);
  expect(await show('list')).toEqual([0, 'no open plans']);
});

test('without hud it does not boot; a hud that dies ends the daemon, and both say why', async () => {
  Object.assign(Bun.env, { SHOW_HUD: '/nope.ts', XDG_STATE_HOME: mkdtempSync('/tmp/show-') });
  const log = `${stateHome()}/show/show.log`;
  expect(await refused()).toEqual(['hud', `no hud from /nope.ts: see ${log}`]);
  expect(readFileSync(log, 'utf8')).toMatch(/hud exit 1 .*\n.*exit hud\n$/u);
  expect(await show('list')).toEqual([1, expect.stringMatching(/^show: down:/u)]);
  const { root } = await boot();
  const { hud } = fields(await parsed('health'));
  process.kill(parse(hud, int()), 'SIGKILL');
  await Bun.sleep(LONG_MS);
  expect(process.exitCode).toBe(1);
  process.exitCode = 0;
  expect(await show('list')).toEqual([1, expect.stringMatching(/^show: down:/u)]);
  expect(readFileSync(`${root}/show.log`, 'utf8')).toMatch(/hud exit 137\n.*exit hud\n$/u);
});

test('open validates, registers and lists; the page renders it; Host and Origin are checked', async () => {
  const { inner } = await boot();
  const url = await said('open', EXAMPLE);
  expect(url).toEndWith('/lints-canon');
  expect(await show('open', EXAMPLE)).toEqual([
    1,
    'show: exists: lints-canon is open: show update lints-canon <plan.json>, or open with --slug',
  ]);
  const bad = `${stateHome()}/bad.json`;
  writeFileSync(bad, JSON.stringify(['t', [], { 1: ['t', []] }]));
  expect(await show('open', bad, '--slug', 'Bad Slug')).toEqual([
    1,
    'show: invalid: questions: Expected each id a letter, then letters, digits, - or _\nslug "Bad Slug": lowercase letters, digits and -',
  ]);
  expect(await show('list')).toEqual([
    0,
    `${url}  Lints canon · 6 his turn · 0 waiting on the agent · 0 agent working · `,
  ]);
  const page = await textOf(fetch(url));
  expect(page).toContain('allow in canon<!-- --> ★');
  // an option's hint is one small line under its label
  expect(page).toContain('<small>192 hits, all numeric suffixes</small>');
  // the page reads overview, tasks, then the questions
  expect(page).toMatch(/class="overview"[^]*class="tasks"[^]*<article class="question"/u);
  // a question's body, each item under a small heading only when it has a title
  expect(page).toContain('<div class="part"><h3>Steps</h3><ul>');
  expect(page).toContain('<div class="part"><div class="pair">');
  expect(page).toContain('Cost: 39 renames in routines');
  expect(page).toContain(`<div class="figure"><svg viewBox='0 0 400 80'`);
  // drawn on the server, in the state the page hydrates from
  expect(page).toContain('<div class="machine"><svg ');
  expect(page).toContain(String.raw`"svg":"<svg `);
  expect(page).toContain('window.__SHOW__={');
  // highlighted on the server, in the state the page hydrates from, uncoloured by anything but variables
  expect(page).toContain('<div class="lit"><pre class="shiki css-variables"');
  expect(page).toContain('color:var(--shiki-token-keyword)');
  expect(page).toContain(String.raw`"html":["<pre class=\"shiki css-variables\"`);
  // a tabs context: the bar, the first tab's highlighted sample, and an HTML entry per tab (plain is empty)
  expect(page).toContain('<div class="tablist" role="tablist"><button aria-selected="true"');
  expect(page).toContain('<div role="tabpanel"><div class="lit">');
  expect(page).toContain('</pre>",""]');
  const index = await fetch(url.replace('lints-canon', ''));
  expect(await index.text()).toContain('Lints canon');
  const missing = await fetch(url.replace('lints-canon', 'gone'));
  expect<unknown[]>([missing.status, await missing.text()]).toEqual([
    NOT_FOUND,
    expect.stringContaining('No open plan at /gone'),
  ]);
  const script = await fetch(url.replace('lints-canon', 'client.js'));
  expect(script.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
  const style = await fetch(url.replace('lints-canon', 'style.css'));
  expect(await style.text()).toContain('--glass');
  // hud checks the browser at the door; behind it the daemon's own port takes its Host alone, and no Origin but the door's, which hud passes on
  const evil = json({}, 'http://evil.test');
  const behind = `${inner}/lints-canon`;
  expect(await statusOf(fetch(`${url}/answer`, evil))).toBe(FORBIDDEN);
  expect(await statusOf(fetch(behind, { headers: { host: 'evil.test' } }))).toBe(FORBIDDEN);
  const own = json({}, inner);
  expect(await statusOf(fetch(`${behind}/answer`, own))).toBe(FORBIDDEN);
  const door = url.replace('/lints-canon', '');
  const local = door.replace('127.0.0.1', () => 'localhost');
  expect(await statusOf(fetch(behind, { headers: { origin: door } }))).toBe(OK);
  expect(await statusOf(fetch(behind, { headers: { origin: local } }))).toBe(OK);
  expect(await statusOf(fetch(behind, { headers: { upgrade: 'websocket' } }))).toBe(BAD_REQUEST);
});

test('the catalog shows every kind beside its source and every state of a question, and records nothing', async () => {
  // hud puts `<hud-link>`'s script on every page it relays, the catalog as any other (a tab's navigation gets hud's
  // shell instead, which frames the page)
  const { root, url } = await boot();
  const index = await textOf(fetch(url));
  expect(index).toContain(HUD_SCRIPT);
  expect(index).toContain('<a class="back" href="/ui">');
  const response = await fetch(`${url}ui`);
  const page = await response.text();
  expect(response.status).toBe(OK);
  expect(page).toContain('<body class="ui">');
  expect(page).toContain(HUD_SCRIPT);
  // every kind heads a part, and every part of example.json but a choice sits beside its highlighted source
  expect(
    KINDS.filter((kind) =>
      [`<h2>${kind}</h2>`, `<h2>${kind} · `].every((head) => !page.includes(head)),
    ),
  ).toEqual([]);
  const [, overview, questions] = parse(PLAN, planShape);
  const contexts = [...overview, ...Object.values(questions).flatMap(([, body]) => body)].filter(
    ([kind]) => kind !== 'choice',
  );
  expect(
    page.split('<h2>source</h2><div class="lit"><pre class="shiki css-variables"'),
  ).toHaveLength(contexts.length + 1);
  // the states, each fed to the page's own question: nothing picked where no option is a ★, a pick-many fresh on its
  // ★s, a pick with its comment typed, then whose turn it is
  const states = ['untouched', 'picked-many', 'picked-commented', 'working', 'waiting', 'resolved'];
  const cards = /(?<=id="question-)[\w-]+/gu;
  expect<string[] | null>(page.match(cards)).toEqual(states);
  // every pick-one option has its ↵, a picked one of either kind its comment too, and no option a ✎
  expect(
    states.slice(0, states.indexOf('working')).map(
      (id) =>
        page
          .slice(page.indexOf(`id="question-${id}"`))
          .split('</article>', 1)[0]
          ?.match(/checked=""|name="note:|value="(?:after the tag|land:land)"|✎/gu) ?? [],
    ),
  ).toEqual([
    ['value="land:land"'],
    ['checked=""', 'name="note:', 'checked=""', 'name="note:'],
    ['checked=""', 'name="note:', 'value="after the tag"', 'value="land:land"'],
  ]);
  // ?states leaves the overview out, every kind section with it, and keeps the status, the tasks and the state cards
  const bare = await textOf(fetch(`${url}ui?states`));
  expect(KINDS.filter((kind) => bare.includes(`<h2>${kind}`))).toEqual([]);
  expect(bare).toContain('<section class="overview"></section><section class="tasks">');
  expect<string[] | null>(bare.match(cards)).toEqual(states);
  expect(page).toContain('<h2 class="turn working">Agent working · 1</h2>');
  expect(page).toContain('<h2 class="turn waiting">Waiting on the agent · 1</h2>');
  expect(page).toContain('<summary>✓ Resolved<!-- --> · land as it is</summary>');
  // an answered choice is a plain line of the thread, and stays drawn under it on his pick
  expect(page).toContain('</small>land: land as it is</li><li class="agent">');
  expect(page.slice(page.indexOf('id="question-working"')).split('</article>', 1)[0]).toContain(
    'name="pick:land" checked="" value="land"',
  );
  // its own socket frame, so a new daemon version reloads it as it does a plan
  const socket = new WebSocket(`${url}ui`.replace('http', 'ws'));
  const frame = await new Promise((resolve) => {
    socket.addEventListener('message', ({ data }) => {
      resolve(readJson(String(data)));
    });
  });
  expect(frame).toMatchObject({ slug: 'ui', version: VERSION });
  // nothing is recorded: a Send and a Resolve are refused, no plan is listed, no slug takes its place
  const origin = url.slice(0, -1);
  const refusal = { error: { code: 'catalog', message: 'the component catalog records nothing' } };
  expect(
    await Promise.all(
      ['answer', 'resolve'].map(async (verb) =>
        jsonOf(fetch(`${url}ui/${verb}`, json({ message: 'hi', question: 'untouched' }, origin))),
      ),
    ),
  ).toEqual([refusal, refusal]);
  expect(await show('open', EXAMPLE, '--slug', 'ui')).toEqual([
    1,
    'show: invalid: slug "ui": taken by the component catalog at /ui',
  ]);
  expect(await show('list')).toEqual([0, 'no open plans']);
  expect(existsSync(`${root}/ui/plan.json`)).toBe(false);
  expect(readFileSync(`${root}/ui/answers.jsonl`, 'utf8')).toBe('');
});

/**
his hud comment on the catalog of the daemon at `to`, pinned on `selector`: the id of its thread
*/
const pin = async (to: string, selector: string, text: string): Promise<string> => {
  const threads = await speak(to, { action: 'open', page: '/ui', selector, text });
  return String(threads.at(-1)?.id);
};

test('a hud comment on the catalog is waited for, replied to and resolved as on a plan, and it is still no plan', async () => {
  const { root, stop, url } = await boot();
  const id = await pin(url, 'h1', 'tighter cards');
  expect(await parsed('wait', 'ui')).toEqual([
    'comment',
    { [POSITION]: 0, at: anyString, text: 'tighter cards', thread: id },
  ]);
  const short = id.slice(0, THREAD_PREFIX);
  expect(await show('reply', 'ui', short, 'on', 'it')).toEqual([
    0,
    `replied ${id.slice(0, ID_SHORT)}`,
  ]);
  expect(await show('resolve', 'ui', short)).toEqual([0, `resolved ${id}`]);
  expect(readJson(readFileSync(`${root}/threads.json`, 'utf8'))).toMatchObject([
    { id, messages: [{ author: 'user' }, { author: 'agent', text: 'on it' }], status: 'resolved' },
  ]);
  // his comment rides the page's state beside the states it draws, which stay as authored
  const page = await textOf(fetch(`${url}ui`));
  expect(page).toContain('"text":"tighter cards"');
  expect(page).toContain('<h2 class="turn waiting">Waiting on the agent · 1</h2>');
  // a comment pinned on a card names its question, and the card's own thread still shows
  await pin(url, '#question-waiting', 'this one');
  expect(await parsed('wait', 'ui')).toMatchObject([
    'comment',
    { [POSITION]: 1, question: 'waiting', text: 'this one' },
  ]);
  expect(await textOf(fetch(`${url}ui`))).toContain('</small>land: land as it is</li></ol>');
  // no plan: not listed, on the index or by the CLI, and no other verb takes it
  expect(await textOf(fetch(url))).toContain('No open plans.');
  expect(await show('list')).toEqual([0, 'no open plans']);
  const noPlan = [1, 'show: not_found: no open plan ui'];
  expect(await show('status', 'ui', 'a line')).toEqual(noPlan);
  expect(await show('update', 'ui', EXAMPLE)).toEqual(noPlan);
  expect(await show('close', 'ui')).toEqual(noPlan);
  expect(existsSync(`${root}/ui/plan.json`)).toBe(false);
  // a restart keeps what he said: the next wait is the next comment, and the catalog is still no plan
  const next = parsed('wait', 'ui');
  await Bun.sleep(SHORT_MS);
  await stop('restart');
  // a stored plan a newer contract refuses is skipped and said, and the daemon boots without it
  mkdirSync(`${root}/stale`);
  const late = [
    ['choice', { id: 'c', options: { yes: { label: 'yes' } } }],
    ['note', { text: 'late' }],
  ];
  writeFileSync(`${root}/stale/plan.json`, JSON.stringify(['Stale', [], { late: ['Q', late] }]));
  const again = await serve({ port: 0 });
  stops.push(async () => again.stop('test'));
  expect(readFileSync(`${root}/show.log`, 'utf8')).toContain(
    'skip stale: late: Expected every context before the first choice',
  );
  expect(await show('list')).toEqual([0, 'no open plans']);
  await pin(again.url, 'h1', 'after');
  expect(await next).toMatchObject(['comment', { [POSITION]: 2, text: 'after' }]);
});

test('answers are checked, recorded, waited for once each, and pushed over the socket', async () => {
  const url = await opened();
  const origin = url.replace(/\/lints-canon$/u, '');
  const answer = async (body: object): Promise<Response> =>
    fetch(`${url}/answer`, json(body, origin));
  expect(await statusOf(answer({ question: 'nope' }))).toBe(NOT_FOUND);
  expect(
    await statusOf(
      fetch(`${url}/answer`, { body: 'not json', headers: { origin }, method: 'POST' }),
    ),
  ).toBe(NOT_FOUND);
  const wrong = {
    error: { code: 'invalid', message: 'choose land: land, hold, or write a message' },
  };
  // an unknown value or choice, nothing, two picks on a pick-one choice, a repeated pick, a stranger's shape
  expect(
    await Promise.all(
      [
        { picks: { land: ['maybe'] } },
        { message: ' ' },
        { picks: { land: ['land', 'hold'] } },
        { picks: { land: ['hold', 'hold'] } },
        { picks: { elsewhere: ['land'] } },
        { picks: { land: {} } },
        { picks: 'land' },
      ].map(async (body) => jsonOf(answer({ question: 'land', ...body }))),
    ),
  ).toEqual([wrong, wrong, wrong, wrong, wrong, wrong, wrong]);
  expect(await jsonOf(answer({ message: ' ', question: 'else' }))).toEqual({
    error: { code: 'invalid', message: 'write a message' },
  });
  const socket = new WebSocket(url.replace('http', 'ws'));
  const frames: { events?: unknown[]; status?: unknown }[] = [];
  socket.addEventListener('message', ({ data }) => {
    const frame = readJson(String(data));
    frames.push(fields(frame));
  });
  await new Promise((resolve) => {
    socket.addEventListener('open', resolve);
  });
  expect(
    await statusOf(
      answer({ message: ' look first ', picks: { land: ['hold'] }, question: 'land' }),
    ),
  ).toBe(OK);
  expect(await parsed('wait', 'lints-canon')).toEqual([
    'answer',
    {
      [POSITION]: 0,
      at: anyString,
      message: 'look first',
      picks: { land: ['hold'] },
      question: 'land',
    },
  ]);
  const next = parsed('wait', 'lints-canon');
  await Bun.sleep(SHORT_MS);
  await answer({ message: 'ship it', question: 'else' });
  expect(await next).toMatchObject([
    'answer',
    { [POSITION]: 1, message: 'ship it', question: 'else' },
  ]);
  // his own words alone answer a question with choices: no picks key
  await answer({ message: 'both, staged', question: 'land' });
  expect(await parsed('wait', 'lints-canon')).toEqual([
    'answer',
    { [POSITION]: 2, at: anyString, message: 'both, staged', question: 'land' },
  ]);
  // an Ask is his words alone, whatever picks and comments its body carries, and nothing without words
  const ask = async (body: object): Promise<Response> => fetch(`${url}/ask`, json(body, origin));
  expect(await jsonOf(ask({ picks: { land: ['land'] }, question: 'land' }))).toEqual({
    error: { code: 'invalid', message: 'write a question' },
  });
  await ask({
    message: ' why hold? ',
    notes: { land: { hold: 'x' } },
    picks: { land: ['hold'] },
    question: 'land',
  });
  const asked = await parsed('wait', 'lints-canon');
  expect(asked).toMatchObject(['ask', { message: 'why hold?', question: 'land' }]);
  expect(JSON.stringify(asked)).not.toMatch(/notes|picks/u);
  // a pick-many choice: picks in authored order, and only the option comments he wrote, for options and choices the question has
  await answer({
    notes: { elsewhere: { other: 'y' }, rules: { ascii: ' ', docs: ' later ', zzz: 'x' } },
    picks: { rules: ['ascii', 'numeric'] },
    question: 'allow',
  });
  expect(await parsed('wait', 'lints-canon')).toMatchObject([
    'answer',
    { notes: { rules: { docs: 'later' } }, picks: { rules: ['numeric', 'ascii'] } },
  ]);
  // two choices in one answer: each pick-one at most one value, each list in authored order; a choice with nothing picked is left out, and a note alone is an answer
  const two = answer({
    picks: { keep: ['drop'], where: ['tests', 'canon'] },
    question: 'attribute',
  });
  expect(await statusOf(two)).toBe(OK);
  expect(await parsed('wait', 'lints-canon')).toMatchObject([
    'answer',
    { picks: { keep: ['drop'], where: ['canon', 'tests'] }, question: 'attribute' },
  ]);
  await answer({
    notes: { keep: { keep: 'because' } },
    picks: { where: [] },
    question: 'attribute',
  });
  expect(await parsed('wait', 'lints-canon')).toEqual([
    'answer',
    {
      [POSITION]: anyNumber,
      at: anyString,
      notes: { keep: { keep: 'because' } },
      question: 'attribute',
    },
  ]);
  socket.send('the page never speaks on its socket');
  await Bun.sleep(SHORT_MS);
  expect(frames.at(-1)?.events?.at(-1)).toMatchObject([
    'answer',
    { notes: { keep: { keep: 'because' } } },
  ]);
  expect(await show('status', 'lints-canon', 'one', 'two')).toEqual([
    0,
    'status lints-canon: 2 lines',
  ]);
  await Bun.sleep(SHORT_MS);
  expect(frames.at(-1)?.status).toMatchObject({
    at: anyString,
    lines: ['one', 'two'],
  });
  expect(await textOf(fetch(url))).toContain('<li>two</li>');
  socket.close();
});

test('threads: the owner speaks on hud, the agent replies and resolves', async () => {
  const url = await opened();
  // his move on hud: a new thread on a page and selector, or with `id` his reply on one
  const say = async (frame: {
    id?: string;
    page: string;
    selector: string;
    text: string;
  }): Promise<{ id: string }> => {
    const { id, ...open } = frame;
    const door = url.replace('lints-canon', '');
    const threads = await speak(
      door,
      id === undefined
        ? { action: 'open', ...open }
        : { action: 'reply', id, page: open.page, text: open.text },
    );
    return { id: id ?? String(threads.at(-1)?.id) };
  };
  expect(await show('reply', 'lints-canon', 'land', 'hi')).toEqual([
    1,
    'show: no_thread: the owner has not written on land yet',
  ]);
  await fetch(`${url}/answer`, json({ picks: { land: ['land'] }, question: 'land' }));
  const thread = await say({
    page: '/lints-canon',
    selector: '#question-land',
    text: 'land: land as it is',
  });
  const pinned = await say({ page: '/lints-canon', selector: 'h1', text: 'nice title' });
  await say({ page: '/elsewhere', selector: 'h1', text: 'not a form' });
  expect(await parsed('wait', 'lints-canon')).toMatchObject([
    'answer',
    { [POSITION]: 0, picks: { land: ['land'] } },
  ]);
  expect(await parsed('wait', 'lints-canon')).toMatchObject([
    'comment',
    { [POSITION]: 1, text: 'nice title', thread: pinned.id },
  ]);
  // counts are questions: a comment on the title is no question's
  expect(await said('list')).toContain('· 5 his turn · 1 waiting on the agent · 0 agent working ·');
  // the question he last spoke on waits below the untouched ones, on a reload too
  expect(await textOf(fetch(url))).toMatch(
    /<article class="question" id="question-allow"[^]*<h2 class="turn waiting">Waiting on the agent · 1<\/h2><article class="question" id="question-land"/u,
  );
  expect(await show('reply', 'lints-canon', 'land', '--working', 'landing', 'now')).toEqual([
    0,
    `replied ${thread.id.slice(0, ID_SHORT)}`,
  ]);
  expect(await said('list')).toContain('· 5 his turn · 0 waiting on the agent · 1 agent working ·');
  expect(await textOf(fetch(url))).toContain('<h2 class="turn working">Agent working · 1</h2>');
  expect(await show('reply', 'lints-canon', pinned.id.slice(0, THREAD_PREFIX), 'thanks')).toEqual([
    0,
    `replied ${pinned.id.slice(0, ID_SHORT)}`,
  ]);
  expect(await said('reply', 'lints-canon', '', 'x')).toStartWith(
    'show: ambiguous: 2 threads match',
  );
  expect(await said('reply', 'lints-canon', 'zzz', 'x')).toStartWith(
    'show: not_found: 0 threads match zzz',
  );
  expect(await show('reply', 'lints-canon', 'land', ' ')).toEqual([
    1,
    'show: invalid: nothing to say',
  ]);
  await say({ id: thread.id, page: '/lints-canon', selector: '#question-land', text: 'and then?' });
  expect(await parsed('wait', 'lints-canon')).toMatchObject([
    'comment',
    { question: 'land', text: 'and then?' },
  ]);
  // his word on a working question makes it wait on the agent; a plain reply hands it back to him
  expect(await said('list')).toContain('· 5 his turn · 1 waiting on the agent · 0 agent working ·');
  await said('reply', 'lints-canon', 'land', 'landed: your call');
  expect(await said('list')).toContain('· 6 his turn · 0 waiting on the agent · 0 agent working ·');
  expect(await show('resolve', 'lints-canon', 'land')).toEqual([0, 'resolved land']);
  expect(await show('resolve', 'lints-canon', pinned.id)).toEqual([0, `resolved ${pinned.id}`]);
  expect(await show('resolve', 'lints-canon', thread.id)).toEqual([0, 'resolved land']);
  expect(await show('resolve', 'lints-canon', 'zzz')).toEqual([
    1,
    'show: not_found: no question or thread zzz on lints-canon',
  ]);
  const stray = fetch(`${url}/resolve`, json({ question: 'zzz' }));
  expect(await textOf(stray)).toContain('no question zzz on lints-canon');
  const page = await textOf(fetch(url));
  expect(page).toContain('<a class="back" href="/">← All plans</a>');
  // the resolved come last, each collapsed to its line
  expect(page).toMatch(
    /<article class="question" id="question-allow"[^]*<section class="resolved"><h2>Resolved · 1<\/h2><details><summary>/u,
  );
  expect(page).toContain('✓ jlg.io harness<!-- --> · land as it is');
  expect(await said('list')).toContain('· 5 his turn · 0 waiting');
  // hud's refusal is the daemon's: a resolved thread takes no reply until he speaks on it again
  expect(await show('reply', 'lints-canon', pinned.id, 'too late')).toEqual([
    1,
    'show: hud: agent.reply not taken in resolved',
  ]);
  await fetch(`${url}/answer`, json({ picks: { land: ['hold'] }, question: 'land' }));
  expect(await said('list')).toContain('· 6 his turn · 0 waiting');
});

test('update, status, close and the routes that refuse', async () => {
  const url = await opened();
  const changed = `${stateHome()}/changed.json`;
  writeFileSync(changed, JSON.stringify(['Lints canon, again', ...PLAN.slice(1)]));
  expect(await show('update', 'lints-canon', changed)).toEqual([0, url]);
  writeFileSync(changed, '[]');
  expect(await said('update', 'lints-canon', changed)).toStartWith(
    'show: invalid: plan: Expected length 3, received 0',
  );
  expect(await show('update', 'nope', EXAMPLE)).toEqual([1, 'show: not_found: no open plan nope']);
  const socket = `${stateHome()}/show/show.sock`;
  const refusal = await jsonOf(
    fetch('http://show/plans/lints-canon/status', {
      body: '{"lines":[1]}',
      headers: { 'x-show-version': VERSION },
      method: 'PUT',
      unix: socket,
    }),
  );
  expect(refusal).toEqual({
    error: { code: 'invalid', message: 'lines: expected [string, …]' },
  });
  const waiting = show('wait', 'lints-canon');
  await Bun.sleep(SHORT_MS);
  expect(await show('close', 'lints-canon')).toEqual([0, 'closed lints-canon']);
  expect(await waiting).toEqual([1, 'show: not_found: lints-canon was closed']);
  expect(await show('list')).toEqual([0, 'no open plans']);
  expect(await show('open', EXAMPLE)).toEqual([0, url]);
});

test('a new question is read a second time before he sees it, and only once', async () => {
  const { root, url } = await boot();
  const reader = `${root}/reader`;
  const file = `${root}/plan.json`;
  // what the reader answers for each question, by the first word of its title
  writeFileSync(
    reader,
    `#!/bin/sh
case "$(cat)" in
*Rival*) echo '{"structured_output":{"add":[{"how":"no lock at all","label":"one file each"}],"missing":["who writes?"],"star":"one file each"},"total_cost_usd":1}';;
*Holds*) echo '{"structured_output":{"add":[],"missing":[],"star":""}}';;
*) echo 'out of tokens' >&2; exit 3;;
esac
`,
  );
  chmodSync(reader, EXECUTABLE);
  const write = (questions: Record<string, unknown>): void => {
    writeFileSync(file, JSON.stringify(['Reads', [], questions]));
  };
  Object.assign(Bun.env, { SHOW_READER: reader });
  try {
    write({
      holds: ['Holds?', [choice('go')]],
      many: ['Broken, but a pick of many', [choice('go', { pick: 'many' })]],
      rival: ['Rival?', [choice('go')]],
    });
    expect(await show('open', file)).toEqual([
      1,
      `show: read: not sent yet. A second reader worked each new question out for itself. Look up what is missing, take in or drop each option by the facts, then run this again:
rival · Rival?
  add · one file each: no lock at all
  star · one file each
  missing · who writes?`,
    ]);
    expect(await said('list')).toBe('no open plans');
    expect(await show('open', file)).toEqual([0, `${url}reads`]);
    // one that cannot be read never holds the plan up, and is tried again
    write({ broken: ['Broken?', [choice('go')]], rival: ['Rival?', [choice('go')]] });
    const unread = `${url}reads\nbroken had no second read: `;
    const ended = `${unread}${reader} ended on 3 out of tokens`;
    expect(await show('update', 'reads', file)).toEqual([0, ended]);
    Object.assign(Bun.env, { SHOW_READER: `${root}/missing` });
    expect(await show('update', 'reads', file)).toEqual([0, expect.stringContaining(unread)]);
  } finally {
    Object.assign(Bun.env, { SHOW_READER: '' });
  }
});

test('a question whose first page lacked what he wanted teaches the reader of the next, across plans and restarts', async () => {
  const { root, stop, url } = await boot();
  const file = `${root}/plan.json`;
  const open = async (options: object, ...verb: string[]): Promise<void> => {
    const questions = {
      first: ['First?', [choice('go')]],
      later: ['Later?', [['note', { text: 'why' }], choice('go', { options })]],
      words: ['Words?', [choice('go')]],
    };
    writeFileSync(file, JSON.stringify(['Cases', [], questions]));
    expect(await show(...verb, file)).toEqual([0, `${url}cases`]);
  };
  const post = async (verb: string, body: object): Promise<number> =>
    statusOf(fetch(`${url}cases/${verb}`, json(body)));
  const drafted = { lock: { hint: 'one holds it', label: 'a lock', lean: true } };
  await open(drafted, 'open');
  expect(await textOf(fetch(url))).not.toContain('Your answers:');
  await post('ask', { message: 'what if nobody waits?', question: 'later' });
  await open({ ...drafted, files: { label: 'a file each' } }, 'update', 'cases');
  await post('answer', {
    notes: { go: { files: 'yes' } },
    picks: { go: ['lock'] },
    question: 'later',
  });
  // his newest pick on a choice wins
  await post('answer', { picks: { go: ['files'] }, question: 'later' });
  await post('answer', { picks: { go: ['yes'] }, question: 'first' });
  await post('resolve', { question: 'first' });
  // a one-click reply is no answer
  await post('answer', { message: 'Your call', question: 'words' });
  expect(await textOf(fetch(url))).toContain('Your answers: 2 ·');
  await post('answer', { message: 'neither', question: 'words' });
  const counted =
    'Your answers: 3 · 1 picked from the first page · 1 from an option added later · 1 in your own words';
  expect(await textOf(fetch(url))).toContain(counted);
  await stop('test');
  const again = await serve({ port: 0 });
  stops.push(async () => again.stop('test'));
  expect(await textOf(fetch(again.url))).toContain(counted);
  await show('close', 'cases');
  expect(await textOf(fetch(again.url))).toContain(counted);
  // the taught reader alone is given `before`, and only what it would add is taken
  const reader = `${root}/reader`;
  writeFileSync(
    reader,
    `#!/bin/sh
page=$(cat)
case "$page" in
*before*) echo "$page" > ${root}/taught; echo '{"structured_output":{"add":[{"how":"h","label":"taught"}],"missing":["no"],"star":"no"}}';;
*) echo '{"structured_output":{"add":[{"how":"h","label":"own"}],"missing":[],"star":""}}';;
esac
`,
  );
  chmodSync(reader, EXECUTABLE);
  writeFileSync(file, JSON.stringify(['Next', [], { next: ['Next?', [choice('go')]] }]));
  Object.assign(Bun.env, { SHOW_READER: reader });
  try {
    expect(await said('open', file)).toEndWith(
      ':\nnext · Next?\n  add · own: h\n  add · taught: h',
    );
  } finally {
    Object.assign(Bun.env, { SHOW_READER: '' });
  }
  expect(readJson(readFileSync(`${root}/taught`, 'utf8'))).toMatchObject({
    before: [
      {
        chose: [{ hint: '', label: 'a file each' }],
        options: [{ hint: 'one holds it', label: 'a lock' }],
        question: 'Later?',
        said: ['what if nobody waits?', 'yes'],
        starred: ['a lock'],
      },
      { chose: [], question: 'Words?', said: ['neither'] },
    ],
  });
});

test('open shows the plan in the browser when no tab has it, update never', async () => {
  const { root } = await boot();
  const opener = `${root}/opener`;
  const seen = `${root}/opened`;
  writeFileSync(opener, `#!/bin/sh\necho "$1" >> ${seen}\n`);
  chmodSync(opener, EXECUTABLE);
  const snapshot = (): string[] =>
    (existsSync(seen) ? readFileSync(seen, 'utf8') : '').split('\n').filter(Boolean);
  // an opener runs on its own schedule: wait for the call to land, or for long enough that none will
  const landed = async (count: number, tries = 0): Promise<string[]> => {
    await Bun.sleep(SHORT_MS);
    const lines = snapshot();
    return lines.length >= count || tries >= LANDED_TRIES ? lines : landed(count, tries + 1);
  };
  const quiet = async (): Promise<string[]> => {
    await Bun.sleep(LONG_MS);
    return snapshot();
  };
  Reflect.deleteProperty(Bun.env, 'SHOW_NO_BROWSER');
  Object.assign(Bun.env, { SHOW_OPENER: opener });
  try {
    const url = await said('open', EXAMPLE);
    expect(await landed(1)).toEqual([url]);
    const again = async (...flags: string[]): Promise<unknown[]> => {
      await show('close', 'lints-canon');
      return show('open', EXAMPLE, ...flags);
    };
    expect(await show('update', 'lints-canon', EXAMPLE)).toEqual([0, url]);
    await again('--quiet');
    Object.assign(Bun.env, { SHOW_NO_BROWSER: '1' });
    await again();
    Reflect.deleteProperty(Bun.env, 'SHOW_NO_BROWSER');
    // a tab left on the slug keeps its socket through the close: the plan opened again is already shown
    const tab = new WebSocket(url.replace('http', 'ws'));
    // hud in front opens the tab's socket before its own to the daemon: the first frame says the daemon has the tab
    await new Promise((resolve) => {
      tab.addEventListener('message', resolve, { once: true });
    });
    await again();
    expect(await quiet()).toEqual([url]);
    tab.close();
    // and the daemon hears of the close after the tab does: asked past the CLI, which would open a browser
    const plan = readJson(readFileSync(EXAMPLE, 'utf8'));
    const gone = async (): Promise<void> => {
      await show('close', 'lints-canon');
      const body = JSON.stringify({ plan, session: '' });
      const answer = await jsonOf(control('/plans', { body, method: 'POST' }));
      await (fields(answer)['shown'] === false ? undefined : gone());
    };
    await gone();
    await again();
    expect(await landed(2)).toEqual([url, url]);
    Object.assign(Bun.env, { SHOW_OPENER: `${root}/missing` });
    expect(await again()).toEqual([0, url]);
  } finally {
    Object.assign(Bun.env, { SHOW_NO_BROWSER: '1' });
    Reflect.deleteProperty(Bun.env, 'SHOW_OPENER');
  }
});

test('state survives a restart, a wait rides through it, and every stop drains once', async () => {
  const { root, stop } = await boot();
  await show('open', EXAMPLE);
  await show('status', 'lints-canon', 'kept');
  const listed = await said('list');
  const [listing] = listed.split('lints-canon', 1);
  await speak(String(listing), {
    action: 'open',
    page: '/lints-canon',
    selector: 'h1',
    text: 'before',
  });
  await show('wait', 'lints-canon');
  writeFileSync(`${root}/lints-canon/status.json.tmp`, 'torn');
  const waiting = parsed('wait', 'lints-canon');
  await Bun.sleep(SHORT_MS);
  await Promise.all([stop('first'), stop('second')]);
  rmSync(`${root}/cases.json`);
  const again = await serve({ port: 0 });
  stops.push(async () => again.stop('test'));
  expect(existsSync(`${root}/lints-canon/status.json.tmp`)).toBe(false);
  expect(await show('list')).toEqual([0, expect.stringContaining('Lints canon · 6 his turn')]);
  // the plan is from before its cases were kept: the boot met it, so his answer on a choice counts
  await fetch(`${again.url}lints-canon/answer`, json({ message: 'still here?', question: 'land' }));
  expect(await waiting).toMatchObject(['answer', { [POSITION]: 1, message: 'still here?' }]);
  expect(await textOf(fetch(again.url))).toContain('Your answers: 1 ·');
  expect(readFileSync(`${root}/show.log`, 'utf8')).toMatch(/exit first\n.*start /u);
});

test('a stop just as hud dies, before its exit is known, still ends the daemon', async () => {
  const { root, stop } = await boot();
  const { hud } = fields(await parsed('health'));
  process.kill(parse(hud, int()), 'SIGKILL');
  // holds this thread until hud is dead, so the stop below finds it unreaped, its group refusing the signal: EPERM
  Bun.spawnSync(['/usr/bin/caffeinate', '-w', String(hud)]);
  await stop('test');
  expect(readFileSync(`${root}/show.log`, 'utf8')).toMatch(/hud exit 137\n.*exit test\n$/u);
});

// the event is handed over, as macOS may lose one ⁅measured 2026-12-23 · an eighth of a run's while fseventsd was busy⁆
test("hud's source changing drains the daemon once the burst settles, and logs the file", async () => {
  resolved();
  const root = mkdtempSync('/tmp/show-');
  Object.assign(Bun.env, { XDG_STATE_HOME: root });
  using watched = spyOn(process.getBuiltinModule('node:fs'), 'watch');
  const daemon = await serve({ port: 0 });
  stops.push(async () => daemon.stop('test'));
  const made: (readonly unknown[])[] = watched.mock.calls;
  expect(made).toEqual([
    [dirname(Bun.resolveSync('@jlg/hud/serve', DIR)), { recursive: true }, expect.any(Function)],
  ]);
  const hear = made[0]?.at(-1);
  if (typeof hear === 'function') {
    Reflect.apply(hear, undefined, ['change', 'serve.ts']);
    Reflect.apply(hear, undefined, ['change', 'serve.ts']);
  }
  const exited = async (): Promise<string> => {
    const log = readFileSync(`${root}/show/show.log`, 'utf8');
    if (/^\S+ exit .*\n$/mu.test(log)) {
      return log;
    }
    await Bun.sleep(SHORT_MS);
    return exited();
  };
  expect(await exited()).toMatch(/hud exit 143\n.*exit hud changed serve\.ts\n$/u);
  expect(await show('list')).toEqual([1, expect.stringMatching(/^show: down:/u)]);
});

test('a stop signal and a panic both drain, and log why', async () => {
  const { root } = await boot();
  process.emit('SIGTERM', 'SIGTERM');
  await Bun.sleep(LONG_MS);
  expect(await show('list')).toEqual([1, expect.stringMatching(/^show: down:/u)]);
  await boot();
  process.emit('uncaughtException', new Error('boom'));
  await Bun.sleep(LONG_MS);
  expect(process.exitCode).toBe(1);
  process.exitCode = 0;
  expect(readFileSync(`${root}/show.log`, 'utf8')).toContain('exit SIGTERM');
  expect(readFileSync(`${stateHome()}/show/show.log`, 'utf8')).toMatch(
    /panic Error: boom[^]*exit panic/u,
  );
});

test('serve runs the daemon in place; setup writes the launchd job and loads it', async () => {
  resolved();
  Object.assign(Bun.env, { SHOW_PORT: '0', XDG_STATE_HOME: mkdtempSync('/tmp/show-') });
  expect(await show('serve')).toEqual([0, '']);
  process.emit('SIGINT', 'SIGINT');
  await Bun.sleep(LONG_MS);
  const home = mkdtempSync('/tmp/show-');
  mkdirSync(`${home}/Library/LaunchAgents`, { recursive: true });
  // a spawned child gets the environment the process started with, so the stub carries its own paths
  // a bootstrap that fails `fails` times (launchd still unloading the old job), each ending by `end`, and then loads it
  const launchctl = (fails: number, end = 'exit 5'): void => {
    writeFileSync(`${home}/tries`, '');
    writeFileSync(
      `${home}/launchctl`,
      `#!/bin/sh\necho "$*" >> ${home}/calls; [ "$1" = bootout ] && exit 0\necho >> ${home}/tries; [ $(wc -l < ${home}/tries) -gt ${fails} ] || { echo 'Bootstrap failed: 5: Input/output error' >&2; ${end}; }\n`,
    );
    chmodSync(`${home}/launchctl`, EXECUTABLE);
  };
  // the stub answers by its count of tries, not by time, so setup's pauses are counted and not slept
  using paused = spyOn(Bun, 'sleepSync').mockReturnValue();
  const { HOME, PATH } = Bun.env;
  Object.assign(Bun.env, { HOME: home, PATH: home });
  try {
    // a job that would come up without hud is refused before anything changes
    Object.assign(Bun.env, { SHOW_HUD: '/nope.ts' });
    expect(await show('setup')).toEqual([
      1,
      "show: hud: no hud server at /nope.ts: SHOW_HUD=<hud's src/serve.ts> show setup",
    ]);
    // an override that is there rides the job
    writeFileSync(`${home}/hud.ts`, '');
    Object.assign(Bun.env, { SHOW_HUD: `${home}/hud.ts` });
    launchctl(0);
    await show('setup');
    expect(readFileSync(`${home}/Library/LaunchAgents/io.jlg.show.plist`, 'utf8')).toBe(
      plist('null', `${home}/hud.ts`),
    );
    resolved();
    launchctl(2);
    expect(await show('setup')).toEqual([
      0,
      `loaded io.jlg.show from ${home}/Library/LaunchAgents/io.jlg.show.plist`,
    ]);
    // two failures, then the load
    expect(readFileSync(`${home}/tries`, 'utf8')).toHaveLength(['fail', 'fail', 'load'].length);
    // killed by a signal, launchctl has no exit code, and has still failed
    launchctl(BOOTSTRAP_TRIES, 'kill -KILL $$');
    expect(await said('setup')).toEndWith(': Bootstrap failed: 5: Input/output error');
    expect(readFileSync(`${home}/tries`, 'utf8')).toHaveLength(BOOTSTRAP_TRIES);
    // a pause after every failure but the last: the two before the load, then all but one of the tries
    expect(paused.mock.calls).toEqual(
      Array.from({ length: 2 + BOOTSTRAP_TRIES - 1 }, () => [BOOTSTRAP_PAUSE_MS]),
    );
  } finally {
    Object.assign(Bun.env, { HOME, PATH });
  }
  // with no override the job carries no path: the daemon resolves `@jlg/hud` at every boot
  expect(readFileSync(`${home}/Library/LaunchAgents/io.jlg.show.plist`, 'utf8')).toBe(
    plist('null'),
  );
  expect(readFileSync(`${home}/calls`, 'utf8')).toMatch(
    /^bootout gui\/\d+\/io\.jlg\.show\nbootstrap gui\/\d+ .*\n/u,
  );
});

test('the launchd job keeps show alive under the repo pinned bun', () => {
  const text = plist('/usr/local/bin/mise', '/hud.ts');
  // SHOW_HUD rides the job, its key first as the keys are sorted
  expect(text).toContain(
    '<dict>\n  <key>EnvironmentVariables</key>\n  <dict>\n    <key>SHOW_HUD</key>\n    <string>/hud.ts</string>\n  </dict>\n  <key>KeepAlive</key>',
  );
  expect(plist('/usr/local/bin/mise')).toContain('<dict>\n  <key>KeepAlive</key>');
  expect(text).toContain('<key>KeepAlive</key>\n  <true/>');
  expect(text).toContain('<key>RunAtLoad</key>\n  <true/>');
  expect(text).toContain('<string>io.jlg.show</string>');
  expect(text).toContain(
    `    <string>/usr/local/bin/mise</string>\n    <string>x</string>\n    <string>-C</string>\n    <string>${DIR}</string>\n    <string>--</string>\n    <string>bun</string>\n    <string>${DIR}/show</string>\n    <string>serve</string>`,
  );
});
