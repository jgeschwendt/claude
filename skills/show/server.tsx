// The daemon: hud's standalone server is the browser's door, an owned child that checks Host and Origin, keeps the
// threads and relays every page to this process on a loopback port of its own; the CLI's control API on a Unix
// socket in a 0700 directory; every plan on disk under `home()/<slug>/`, which a cold boot re-reads. One instance
// by flock; every stop signal drains inside BUDGET_MS, under launchd's 20 s, and takes hud with it.
import { type AgentMove, type AgentRequest, routes, token } from '@jlg/hud/protocol';
import { FFIType, dlopen } from 'bun:ffi';
import { renderToReadableStream } from 'react-dom/server';
import {
  type Infer,
  type Schema,
  unknown as anything,
  boolean,
  parse as decode,
  list,
  optional,
  string,
} from 'verax';
import { loose } from '#loose';
import {
  type Asked,
  type Plan,
  type Said,
  asking,
  byChoice,
  choicesOf,
  optionsOf,
  picked,
  planShape,
  spoken,
  validate,
} from './catalog.tsx';
import { DIR, FIX, FailError, VERSION, home, hudPath } from './cli.ts';
import { lit } from './lit.ts';
import {
  App,
  type Entry,
  type State,
  type Status,
  type Summary,
  type Thread,
  selectorOf,
  threadOf,
  turnOf,
} from './page.tsx';
import { entryShape, statusShape, threadShape } from './shapes.ts';
import { UI, catalogOf } from './ui.ts';

const fs = process.getBuiltinModule('node:fs');
const {
  appendFileSync,
  chmodSync,
  closeSync,
  existsSync,
  ftruncateSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} = fs;
const { dirname } = process.getBuiltinModule('node:path');

/**
the status of a request that could not be understood
*/
const BAD_REQUEST = 400;
/**
how long a stop lets in-flight requests finish before it closes every socket
*/
const BUDGET_MS = 5000;
/**
how long hud's source must sit still before the daemon restarts on it: a checkout or merge touches many files at once
*/
const CHANGE_MS = 500;
/**
the status of a request the plan's current state refuses
*/
const CONFLICT = 409;
/**
the port a browser reaches the pages on when SHOW_PORT does not say
*/
const DEFAULT_PORT = 7469;
/**
the mode of the state directory: the owner alone
*/
const DIR_MODE = 0o700;
/**
how often a stop looks again for in-flight requests
*/
const DRAIN_POLL_MS = 10;
/**
the status of a request from a Host or Origin that is not ours
*/
const FORBIDDEN = 403;
/**
LOCK_EX (2) | LOCK_NB (4): an exclusive lock that fails rather than waits
*/
const LOCK_EX_NB = 6;
/**
the log rotates past 1 MiB
*/
const LOG_CAP = 1_048_576;
/**
the fraction of a second a timestamp carries: milliseconds, as `toISOString` does
*/
const MS_DIGITS = 3;
const NO_STORE = { 'cache-control': 'no-store' };
/**
the status of a question, plan or route that is not there
*/
const NOT_FOUND = 404;
const OK = 200;
const PANICS = ['uncaughtException', 'unhandledRejection'] as const;
/**
a pathname split to its empty lead, its slug and its verb
*/
const PATH_PARTS = 3;
const PLAN_FILES = new Bun.Glob('*/plan.json');
/**
the field that tells an event its place in the plan's log
*/
const POSITION = 'n';
const SIGNALS = ['SIGHUP', 'SIGINT', 'SIGTERM'] as const;
const SLUG = /^[a-z0-9][a-z0-9-]*$/u;
/**
the routes of `wait`, `reply` and `resolve`, which talk on a page's threads: the catalog answers them as a plan does
*/
const TALK = /\/(?:events|reply|resolve)$/u;
const TEMP_FILES = new Bun.Glob('*/*.tmp');
/**
the status of a daemon that is booting or stopping
*/
const UNAVAILABLE = 503;
/**
the status of a plan that fails validation
*/
const UNPROCESSABLE = 422;
const { flock } = dlopen(process.platform === 'darwin' ? 'libc.dylib' : 'libc.so.6', {
  flock: { args: [FFIType.i32, FFIType.i32], returns: FFIType.i32 },
}).symbols;

function fail(code: string, message: string, status: number): Response {
  return Response.json({ error: { code, message } }, { status });
}
function must(isOk: boolean, code: string, message: string): void {
  if (!isOk) {
    throw new FailError(code, message);
  }
}
function readAs<Shape>(path: string, shape: Schema<Shape>): Shape {
  return decode(JSON.parse(readFileSync(path, 'utf8')), shape);
}
function save(path: string, value: unknown): void {
  writeFileSync(`${path}.tmp`, JSON.stringify(value, undefined, 1));
  renameSync(`${path}.tmp`, path);
}
/**
a request of the page's or the CLI's: the handlers check what they read of the fields left unknown
*/
const bodyShape = loose('body', {
  lines: anything(),
  message: anything(),
  notes: anything(),
  picks: anything(),
  plan: anything(),
  question: anything(),
  session: optional(string()),
  slug: optional(string()),
  target: anything(),
  text: anything(),
  working: optional(boolean()),
});
type Body = Infer<typeof bodyShape>;
async function bodyOf(request: Request): Promise<Body> {
  try {
    return decode(await request.json(), bodyShape);
  } catch {
    return {};
  }
}
/**
the field of a request's loose value, nothing when it is not an object
*/
function field(value: unknown, key: string): unknown {
  return Reflect.get(new Object(value), key);
}
/**
what an answer body says of `question`, each pick and comment checked against the question's choices and kept in
authored order: a value or a choice the question lacks is left out, so the count of picks differs from the count sent
*/
function answerOf(
  question: Asked,
  body: { message?: unknown; notes?: unknown; picks?: unknown },
): Said {
  const choices = choicesOf(question);
  return {
    message: typeof body.message === 'string' ? body.message.trim() : '',
    notes: byChoice(choices, (choice) =>
      Object.fromEntries(
        optionsOf(choice)
          .map((option) => {
            const note = field(field(body.notes, choice.id), option.value);
            return [option.value, typeof note === 'string' ? note.trim() : ''] as const;
          })
          .filter(([, text]) => text !== ''),
      ),
    ),
    picks: byChoice(choices, (choice) =>
      picked(choice, [field(body.picks, choice.id) ?? []].flat()).map((option) => option.value),
    ),
  };
}
/**
whether an answer body asks for more than the question allows or says nothing: a pick the question lacks (the counts
differ), two on a pick-one choice, or nothing at all, his own words alone being a full answer
*/
function isRefused(question: Asked, body: { picks?: unknown }, answer: Said): boolean {
  return (
    Object.values(answer.picks).flat().length !==
      Object.values(new Object(body.picks)).flat().length ||
    choicesOf(question).some(
      (choice) => choice.pick !== 'many' && (answer.picks[choice.id]?.length ?? 0) > 1,
    ) ||
    spoken(question, answer) === ''
  );
}
function now(): string {
  return Temporal.Now.instant().toString({ fractionalSecondDigits: MS_DIGITS });
}
/**
why a reply cannot go out, or nothing when exactly one thread is its target
*/
function refusal({
  found,
  question,
  target,
  text,
}: {
  found: Thread[];
  question?: Asked;
  target: unknown;
  text: unknown;
}): Response | undefined {
  if (typeof text !== 'string' || text.trim() === '') {
    return fail('invalid', 'nothing to say', BAD_REQUEST);
  }
  if (found.length > 1) {
    return fail('ambiguous', `${found.length} threads match ${String(target)}`, CONFLICT);
  }
  return found.length === 0
    ? fail(
        question ? 'no_thread' : 'not_found',
        question
          ? `the owner has not written on ${String(target)} yet`
          : `0 threads match ${String(target)}`,
        NOT_FOUND,
      )
    : undefined;
}

/**
boot the daemon; resolves once it serves, with the handle a test (or the CLI's `serve`) holds
*/
async function serve({ port }: { port?: number } = {}): Promise<{
  inner: string;
  stop: (reason: string) => Promise<void>;
  url: string;
}> {
  type Held = { events: Entry[]; plan: Plan; status: Status };
  type Call = { body: Body; held: Held; slug: string; url: URL };
  type Handler = (call: Call) => Promise<Response> | Response;
  type Act = { body: Body; held: Held; question: Asked; slug: string };
  type Action = (act: Act) => Promise<Response> | Response;

  const { SHOW_PORT } = Bun.env;
  const root = home();
  mkdirSync(root, { mode: DIR_MODE, recursive: true });
  chmodSync(root, DIR_MODE);
  must(statSync(root).uid === process.getuid?.(), 'unsafe', `${root} belongs to another user`);
  const lock = openSync(`${root}/show.lock`, 'a+');
  must(
    flock(lock, LOCK_EX_NB) === 0,
    'running',
    `another show holds ${root}/show.lock (pid ${readFileSync(`${root}/show.lock`, 'utf8')})`,
  );
  ftruncateSync(lock);
  writeSync(lock, String(process.pid));
  const logFile = `${root}/show.log`;
  function log(line: string): void {
    if (Bun.file(logFile).size > LOG_CAP) {
      renameSync(logFile, `${logFile}.1`);
    }
    appendFileSync(logFile, `${now()} ${line}\n`);
  }
  log(`start ${VERSION} pid ${process.pid}`);

  const plans = new Map<string, Held>();
  const waiters = new Set<() => void>();
  /**
  `gone`: hud has exited; `settle`: the pending restart on hud's changed source; `source`: the watch on that source;
  `synced`: the last read of hud's threads, which the next one follows; `threads`: that read; `token`: this boot's
  own, its watch's and its moves'
  */
  const live: {
    build?: Bun.BuildOutput;
    gone: boolean;
    hud?: number;
    settle?: Timer;
    source?: ReturnType<typeof fs.watch>;
    stage: string;
    synced: Promise<void>;
    tcp?: Bun.Server<string>;
    threads: Thread[];
    token: string;
    url: string;
    watch?: WebSocket;
  } = {
    gone: false,
    stage: 'booting',
    synced: Promise.resolve(),
    threads: [],
    token: crypto.randomUUID(),
    url: '',
  };
  /**
  what the page says on hud for each Send, so `heard` does not report it a second time
  */
  const expected = new Set<string>();
  const counts = new Map<string, number>();
  /**
  stands for a plan that is not open, so a handler that needs one always holds a `Held`
  */
  const none: Held = {
    events: [],
    plan: ['', [], {}],
    status: { lines: [], opened: '', resolved: [], session: '', working: [] },
  };
  const shown = catalogOf(readAs(`${DIR}/example.json`, planShape), now());
  /**
  the component catalog: a plan's state held apart from `plans`, so nothing lists it or writes to it; the boot draws
  on its plan as on any other
  */
  const catalog: State = { ...shown, slug: UI, version: VERSION };
  /**
  the catalog as the plan his hud comments on it are recorded to: its own events and status, the page's untouched
  */
  const talk: Held = { ...structuredClone(none), plan: shown.plan };
  function heldOf(slug: string): Held | undefined {
    return slug === UI ? talk : plans.get(slug);
  }
  function eventsOf(directory: string): Entry[] {
    return readFileSync(`${directory}/answers.jsonl`, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => decode(JSON.parse(line), entryShape));
  }
  const building = Bun.build({
    define: { 'process.env.NODE_ENV': '"production"' },
    entrypoints: [`${DIR}/client.tsx`],
    minify: true,
    target: 'browser',
  });

  function wake(): void {
    const ready = [...waiters];
    waiters.clear();
    for (const waiter of ready) {
      waiter();
    }
  }
  function threadsOf(slug: string): Thread[] {
    return live.threads.filter((thread) => thread.page === `/${slug}`);
  }
  function summaries(): Summary[] {
    return [...plans].map(([slug, { plan, status }]) => {
      // each question's turn, as the page sorts it
      const turns = asking(plan).map((question) =>
        turnOf(question, status, threadOf(slug, question, threadsOf(slug))),
      );
      return {
        session: status.session,
        slug,
        title: plan[0],
        url: `${live.url}${slug}`,
        waiting: turns.filter((turn) => turn === 'waiting').length,
        working: turns.filter((turn) => turn === 'working').length,
        yours: turns.filter((turn) => turn === 'yours').length,
      };
    });
  }

  function stateOf(path: string): State {
    const slug = path.slice(1);
    const held = plans.get(slug);
    if (slug === UI) {
      return catalog;
    }
    return held
      ? { ...held, slug, version: VERSION }
      : { plans: summaries(), ...(slug && { missing: slug }), version: VERSION };
  }
  /**
  the state a page is drawn from: its threads, and `bare` (`?states`, for the catalog's state cards alone) to leave
  the overview undrawn
  */
  function withThreads(path: string, isBare: boolean): State {
    return { bare: isBare, threads: threadsOf(path.slice(1)), ...stateOf(path) };
  }
  function publish(slug: string): void {
    live.tcp?.publish(`/${slug}`, JSON.stringify(stateOf(`/${slug}`)));
    live.tcp?.publish('/', JSON.stringify(stateOf('/')));
    wake();
  }
  function questionOf(held: Held, thread?: Thread): Asked | undefined {
    return asking(held.plan).find((question) => selectorOf(question) === thread?.context.selector);
  }
  function asked(held: Held, id: unknown): Asked | undefined {
    return asking(held.plan).find((question) => question.id === id);
  }
  /**
  a changed status, on disk and to every page
  */
  function commit(slug: string, held: Held): void {
    save(`${root}/${slug}/status.json`, held.status);
    publish(slug);
  }
  /**
  after a reply on `thread`: `--working` keeps its question the agent's, a plain reply hands it back to him
  */
  function hand(slug: string, thread: Thread | undefined, isWorking?: boolean): void {
    const held = heldOf(slug) ?? none;
    const id = questionOf(held, thread)?.id;
    held.status.working = [
      ...held.status.working.filter((one) => one !== id),
      ...(isWorking === true && id !== undefined ? [id] : []),
    ];
    commit(slug, held);
  }
  /**
  an owner event: logged for `show wait`, and a question he speaks on is no longer resolved
  */
  function record(slug: string, held: Held, entry: Entry): void {
    held.events.push(entry);
    appendFileSync(`${root}/${slug}/answers.jsonl`, `${JSON.stringify(entry)}\n`);
    held.status.resolved = held.status.resolved.filter((id) => id !== entry[1].question);
    held.status.working = held.status.working.filter((id) => id !== entry[1].question);
    commit(slug, held);
  }
  /**
  hud's threads as just read: the owner's own messages since the last read become events (the ones the page said
  for a Send are `answer`'s); a boot only counts what is there
  */
  function heard(threads: Thread[]): void {
    for (const thread of threads) {
      const slug = thread.page.slice(1);
      const held = heldOf(slug);
      const fresh = thread.messages
        .slice(live.stage === 'booting' ? Infinity : (counts.get(thread.id) ?? 0))
        .filter(
          (message) =>
            message.author === 'user' &&
            !expected.delete(`${thread.page} ${thread.context.selector} ${message.text}`),
        );
      counts.set(thread.id, thread.messages.length);
      if (held) {
        for (const message of fresh) {
          const question = questionOf(held, thread);
          record(slug, held, [
            'comment',
            {
              at: message.at,
              ...(question && { question: question.id }),
              text: message.text,
              thread: thread.id,
            },
          ]);
        }
      }
    }
    publish('');
  }
  /**
  read hud's threads, one read after another so none is heard out of order
  */
  async function sync(): Promise<void> {
    live.synced = (async (before): Promise<void> => {
      await before;
      const response = await fetch(new URL(routes.threads, live.url));
      const threads = decode(await response.json(), list(threadShape));
      Object.assign(live, { threads });
      heard(threads);
    })(live.synced);
    return live.synced;
  }
  /**
  the agent's move on a thread, sent to hud's route under the watch's token
  */
  async function post(move: AgentMove, body: AgentRequest): Promise<Response> {
    return fetch(new URL(routes[move], live.url), {
      body: JSON.stringify(body),
      // the watch's token holds hud's lock: while the watch is connected, hud takes the agent's moves from this alone
      headers: { [token]: live.token },
      method: 'POST',
    });
  }
  /**
  the agent's read of the thread `id` names, only while hud holds his word on it unread (open, the agent's turn, not
  read): hud takes no other move of the agent's there, and refuses a second read
  */
  async function read(id: unknown): Promise<void> {
    const thread = live.threads.find((one) => one.id === id);
    await (thread?.status === 'open' &&
      thread.turn === 'agent' &&
      !thread.read &&
      post('read', { id: thread.id }));
  }
  /**
  the daemon's own move on a thread, one never handed to `show wait` read first, by hud's threads as they now stand
  (his word can be at hud before the watch's line is here), the threads read again after it; hud's refusal is the
  daemon's
  */
  async function hudCall(move: AgentMove, body: AgentRequest): Promise<Response> {
    await sync();
    await read(body.id);
    const response = await post(move, body);
    const reply: unknown = await response.json();
    await sync();
    return response.ok
      ? Response.json(reply)
      : fail('hud', String(field(reply, 'error')), CONFLICT);
  }
  /**
  his Send or Ask on a question: recorded, or refused when the answer is wrong
  */
  function answer({ body, held, question, slug }: Act): Response {
    // `picks` and `notes` are keyed by choice id, each a list of option values: one at most unless the choice picks many
    const said = answerOf(question, body);
    if (isRefused(question, body, said)) {
      const choices = choicesOf(question);
      return fail(
        'invalid',
        choices.length > 0
          ? `choose ${choices.map((choice) => `${choice.id}: ${Object.keys(choice.options).join(', ')}`).join('; ')}, or write a message`
          : 'write a message',
        BAD_REQUEST,
      );
    }
    const { message, notes, picks } = said;
    const at = now();
    expected.add(`/${slug} ${selectorOf(question)} ${spoken(question, said)}`);
    record(slug, held, [
      'answer',
      {
        at,
        question: question.id,
        ...(message && { message }),
        ...(Object.keys(notes).length > 0 && { notes }),
        ...(Object.keys(picks).length > 0 && { picks }),
      },
    ]);
    return Response.json({ at });
  }
  /**
  the agent's `show resolve`: close the question's or the thread's hud threads, and collapse the question
  */
  async function settle(slug: string, held: Held, target: unknown): Promise<Response> {
    const threads = threadsOf(slug);
    const thread = threads.find((one) => one.id.startsWith(String(target)));
    const question = asked(held, target) ?? questionOf(held, thread);
    if (!question && !thread) {
      return fail('not_found', `no question or thread ${String(target)} on ${slug}`, NOT_FOUND);
    }
    await Promise.all(
      threads
        .filter(
          (one) =>
            one.status === 'open' &&
            (one === thread ||
              (question !== undefined && questionOf(held, one)?.id === question.id)),
        )
        .map(async (one) => hudCall('resolve', { id: one.id })),
    );
    const done = new Set(held.status.resolved);
    held.status.resolved = [...done.union(new Set(question ? [question.id] : []))];
    commit(slug, held);
    return Response.json({ resolved: question?.id ?? thread?.id });
  }
  /**
  what the page may POST to `/<slug>/<verb>`; his Resolve is an event for `show wait`, then what `show resolve` does
  */
  const ACTIONS = new Map<string, Action>([
    ['answer', answer],
    [
      'resolve',
      async ({ held, question: { id }, slug }): Promise<Response> => {
        record(slug, held, ['resolve', { at: now(), question: id }]);
        return settle(slug, held, id);
      },
    ],
  ]);
  /**
  the page's POST on the question its body names, or the refusal when the plan has none
  */
  async function act(action: Action, slug: string, request: Request): Promise<Response> {
    // the catalog's Send, Ask and Resolve are refused: only hud's comments on it are recorded
    if (slug === UI) {
      return fail('catalog', 'the component catalog records nothing', CONFLICT);
    }
    const held = plans.get(slug) ?? none;
    const body = await bodyOf(request);
    const question = asked(held, body.question);
    return question
      ? action({ body, held, question, slug })
      : fail('not_found', `no question ${String(body.question)} on ${slug}`, NOT_FOUND);
  }

  async function render(path: string, isBare: boolean): Promise<Response> {
    const state = withThreads(path, isBare);
    const stream = await renderToReadableStream(
      <html lang="en">
        <head>
          <meta charSet="utf-8" />
          <meta content="width=device-width, initial-scale=1" name="viewport" />
          <title>{'plan' in state ? state.plan[0] : 'show'}</title>
          <link href="/style.css" rel="stylesheet" />
        </head>
        <body className={path === `/${UI}` ? UI : undefined}>
          <div id="root">
            <App initial={state} />
          </div>
        </body>
      </html>,
      {
        bootstrapModules: ['/client.js'],
        bootstrapScriptContent: `window.__SHOW__=${JSON.stringify(state).replaceAll('<', String.raw`<`)}`,
      },
    );
    return new Response(stream, {
      headers: { ...NO_STORE, 'content-type': 'text/html; charset=utf-8' },
      status: 'missing' in state ? NOT_FOUND : OK,
    });
  }

  function page(
    request: Request,
    server: Bun.Server<string>,
  ): Promise<Response> | Response | undefined {
    const { pathname, searchParams } = new URL(request.url);
    if (request.headers.get('upgrade') === 'websocket') {
      return server.upgrade(request, { data: pathname })
        ? undefined
        : fail('upgrade', 'not a WebSocket', BAD_REQUEST);
    }
    const [, slug = '', verb] = pathname.split('/', PATH_PARTS);
    const assets: Record<string, [string, Blob | undefined]> = {
      '/client.js': ['text/javascript', live.build?.outputs[0]],
      '/style.css': ['text/css', Bun.file(`${DIR}/style.css`)],
    };
    const asset = assets[pathname];
    if (asset !== undefined) {
      return new Response(asset[1], {
        headers: { ...NO_STORE, 'content-type': `${asset[0]}; charset=utf-8` },
      });
    }
    const action = request.method === 'POST' ? ACTIONS.get(String(verb)) : undefined;
    return action === undefined
      ? render(pathname, searchParams.has('states'))
      : act(action, slug, request);
  }

  /**
  an event handed to `show wait`, read on hud's threads as they now stand: a comment's thread, an answer's
  question's threads
  */
  async function handed(slug: string, [kind, props]: Entry, after: number): Promise<Response> {
    const held = heldOf(slug) ?? none;
    await sync();
    await Promise.all(
      threadsOf(slug)
        .filter((one) =>
          'thread' in props
            ? one.id === props.thread
            : questionOf(held, one)?.id === props.question,
        )
        .map(async (one) => read(one.id)),
    );
    return Response.json([kind, { ...props, [POSITION]: after }]);
  }
  async function nextEvent(slug: string, after: number): Promise<Response> {
    return new Promise((resolve) => {
      // asks again at each wake until an entry, a close or a stop answers
      function ask(): void {
        const held = heldOf(slug);
        const entry = held?.events[after];
        if (entry) {
          resolve(handed(slug, entry, after));
        } else if (!held || live.stage === 'stopping') {
          resolve(
            held
              ? fail('stopping', 'show is stopping', UNAVAILABLE)
              : fail('not_found', `${slug} was closed`, NOT_FOUND),
          );
        } else {
          waiters.add(ask);
        }
      }
      ask();
    });
  }
  /**
  open a plan: its directory, its first state, and what a cold boot re-reads; `shown` says a page of that slug is
  connected, a tab left from before a close
  */
  async function open(slug: string, plan: Plan, session: string): Promise<Response> {
    const held: Held = {
      events: [],
      plan: await lit(plan),
      status: { lines: [], opened: now(), resolved: [], session, working: [] },
    };
    mkdirSync(`${root}/${slug}`, { recursive: true });
    writeFileSync(`${root}/${slug}/answers.jsonl`, '');
    plans.set(slug, held);
    save(`${root}/${slug}/plan.json`, plan);
    log(`open ${slug}`);
    commit(slug, held);
    return Response.json({
      shown: Boolean(live.tcp?.subscriberCount(`/${slug}`)),
      slug,
      url: `${live.url}${slug}`,
    });
  }

  const control: Record<string, Handler> = {
    'DELETE /plans/:slug': ({ slug }) => {
      mkdirSync(`${root}/.closed`, { recursive: true });
      renameSync(`${root}/${slug}`, `${root}/.closed/${slug}-${Date.now()}`);
      plans.delete(slug);
      live.tcp?.publish(`/${slug}`, JSON.stringify({ closed: true, version: VERSION }));
      publish('');
      log(`close ${slug}`);
      return Response.json({ slug });
    },
    'GET /health': () =>
      Response.json({
        hud: live.hud,
        pid: process.pid,
        state: live.stage,
        url: live.url,
        version: VERSION,
      }),
    'GET /plans': () => Response.json(summaries()),
    'GET /plans/:slug/events': async ({ slug, url }) =>
      nextEvent(slug, Number(url.searchParams.get('after'))),
    'POST /plans': async ({
      body: {
        plan,
        session = '',
        slug = String(field(plan, '0'))
          .toLowerCase()
          .replaceAll(/[^a-z0-9]+/gu, '-')
          .replaceAll(/^-|-$/gu, ''),
      },
    }) => {
      const problems = [
        ...validate(plan),
        ...(SLUG.test(slug)
          ? []
          : [`slug ${JSON.stringify(slug)}: lowercase letters, digits and -`]),
        ...(slug === UI ? [`slug "${UI}": taken by the component catalog at /${UI}`] : []),
      ];
      if (problems.length > 0) {
        return fail('invalid', problems.join('\n'), UNPROCESSABLE);
      }
      return plans.has(slug)
        ? fail(
            'exists',
            `${slug} is open: show update ${slug} <plan.json>, or open with --slug`,
            CONFLICT,
          )
        : open(slug, decode(plan, planShape), session);
    },
    'POST /plans/:slug/reply': async ({ body: { target, text, working }, held, slug }) => {
      const threads = threadsOf(slug);
      const question = asked(held, target);
      const found = question
        ? threads.filter((thread) => questionOf(held, thread)?.id === question.id).slice(-1)
        : threads.filter((thread) => thread.id.startsWith(String(target)));
      const refused = refusal({ found, question, target, text });
      if (refused) {
        return refused;
      }
      // past `refusal`: one thread, and words that are a string
      const reply = await hudCall('reply', { id: String(found[0]?.id), text: String(text) });
      if (reply.ok) {
        hand(slug, found[0], working);
      }
      return reply;
    },
    'POST /plans/:slug/resolve': async ({ body: { target }, held, slug }) =>
      settle(slug, held, target),
    'PUT /plans/:slug': async ({ body: { plan }, held, slug }) => {
      const problems = validate(plan);
      if (problems.length > 0) {
        return fail('invalid', problems.join('\n'), UNPROCESSABLE);
      }
      held.plan = await lit(decode(plan, planShape));
      save(`${root}/${slug}/plan.json`, plan);
      publish(slug);
      return Response.json({ slug, url: `${live.url}${slug}` });
    },
    'PUT /plans/:slug/status': ({ body: { lines }, held, slug }) => {
      if (!Array.isArray(lines) || lines.some((line) => typeof line !== 'string')) {
        return fail('invalid', 'lines: expected [string, …]', BAD_REQUEST);
      }
      Object.assign(held.status, { at: now(), lines });
      commit(slug, held);
      return Response.json({ slug });
    },
  };
  /**
  the refusal that comes before any handler runs: the version, the lifecycle, a plan that is not open
  */
  function gate(request: Request, route: string, slug: string): Response | undefined {
    if (route === 'GET /health') {
      return undefined;
    }
    const said = request.headers.get('x-show-version');
    if (said !== VERSION) {
      return fail('version', `daemon runs ${VERSION}, this CLI is ${said}: ${FIX}`, CONFLICT);
    }
    if (['booting', 'stopping'].includes(live.stage)) {
      return fail(live.stage, `show is ${live.stage}`, UNAVAILABLE);
    }
    return route.includes(':slug') && !plans.has(slug) && !(slug === UI && TALK.test(route))
      ? fail('not_found', `no open plan ${slug}`, NOT_FOUND)
      : undefined;
  }
  async function dispatch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const slug = url.pathname.split('/', PATH_PARTS)[2] ?? '';
    const route = `${request.method} ${url.pathname.replace(/^\/plans\/[^/]+/u, '/plans/:slug')}`;
    const handler = control[route];
    if (!handler) {
      return fail('route', `no route ${route}`, NOT_FOUND);
    }
    return (
      gate(request, route, slug) ??
      handler({ body: await bodyOf(request), held: heldOf(slug) ?? none, slug, url })
    );
  }

  const sock = `${root}/show.sock`;
  rmSync(sock, { force: true });
  // a long `wait` must outlive Bun's 10 s idle cut: idleTimeout works on a Unix socket (probed), yet bun-types
  // offers it on the TCP options only
  const idle = { idleTimeout: 0 };
  const unixOptions: { fetch: typeof dispatch; unix: string } = {
    ...idle,
    fetch: dispatch,
    unix: sock,
  };
  const unix = Bun.serve(unixOptions);

  live.build = await building;
  Object.assign(catalog, { plan: await lit(shown.plan) });
  const staleFiles = [...TEMP_FILES.scanSync(root)];
  for (const stale of staleFiles) {
    rmSync(`${root}/${stale}`);
  }
  await Promise.all(
    [...PLAN_FILES.scanSync(root)].map(async (path) => {
      const slug = path.slice(0, -'/plan.json'.length);
      const directory = `${root}/${slug}`;
      // a plan a newer contract refuses stays on disk, unserved and said, never the end of the boot
      const [problem] = validate(JSON.parse(readFileSync(`${directory}/plan.json`, 'utf8')));
      if (problem !== undefined) {
        log(`skip ${slug}: ${problem}`);
        return;
      }
      plans.set(slug, {
        events: eventsOf(directory),
        plan: await lit(readAs(`${directory}/plan.json`, planShape)),
        status: readAs(`${directory}/status.json`, statusShape),
      });
    }),
  );
  // the catalog's directory holds his comments and `wait`'s cursor, and no plan.json: no boot reads it as a plan
  mkdirSync(`${root}/${UI}`, { recursive: true });
  appendFileSync(`${root}/${UI}/answers.jsonl`, '');
  talk.events = eventsOf(`${root}/${UI}`);
  const logs = Array.from(live.build.logs, String);
  must(live.build.success, 'build', logs.join('\n'));
  // hud checks the browser's Host and Origin at its door; behind it, this port takes hud's relay alone: its own Host, and no Origin but the door's
  const tcp = Bun.serve<string>({
    fetch: async (request, server) => {
      const door = live.url.slice(0, -1);
      const origin = request.headers.get('origin') ?? door;
      return request.headers.get('host') === `127.0.0.1:${server.port}` &&
        [door, door.replace('127.0.0.1', 'localhost')].includes(origin)
        ? page(request, server)
        : fail(
            'origin',
            `refused: Host ${request.headers.get('host')}, Origin ${origin}`,
            FORBIDDEN,
          );
    },
    hostname: '127.0.0.1',
    port: 0,
    websocket: {
      message: () => {
        // frames from the page carry nothing the daemon reads
      },
      open: (socket) => {
        socket.subscribe(socket.data);
        socket.send(JSON.stringify(stateOf(socket.data)));
      },
    },
  });
  live.tcp = tcp;
  const inner = `http://127.0.0.1:${tcp.port}`;
  // hud: its own process group, its stdin this process's life (hud.ts), its exit and what it said of it logged
  const hud = Bun.spawn(
    [
      process.execPath,
      `${DIR}/hud.ts`,
      inner,
      '--port',
      String(port ?? SHOW_PORT ?? DEFAULT_PORT),
      '--store',
      `${root}/threads.json`,
    ],
    {
      detached: true,
      env: { ...Bun.env, SHOW_HUD: hudPath() },
      stderr: 'pipe',
      stdin: 'pipe',
      stdout: 'pipe',
    },
  );
  live.hud = hud.pid;
  const ended = (async (): Promise<void> => {
    const said = new Response(hud.stderr);
    const [code, why] = await Promise.all([hud.exited, said.text()]);
    live.gone = true;
    log(`hud exit ${code} ${why}`.replaceAll(/\s+/gu, ' ').trim());
  })();

  /**
  every signal and panic listener, kept so a stop can take them all off
  */
  const listeners = new Map<string, (error: Error) => void>();
  /**
  wait until no request is in flight or the deadline passes
  */
  async function drain(deadline: number): Promise<void> {
    if (tcp.pendingRequests + unix.pendingRequests === 0 || Date.now() >= deadline) {
      return;
    }
    await Bun.sleep(DRAIN_POLL_MS);
    await drain(deadline);
  }
  /**
  the last of a stop: take every listener off, say why, let go of the lock
  */
  function release(reason: string): void {
    for (const [event, listener] of listeners) {
      process.off(event, listener);
    }
    log(`exit ${reason}`);
    closeSync(lock);
  }
  /**
  hear no more of hud and let the last read of it finish, then end it by its process group, unless it is what ended
  */
  async function endHud(): Promise<void> {
    live.watch?.close();
    // settled, not awaited: a read of a hud that died has failed
    await Promise.allSettled([live.synced]);
    if (!live.gone) {
      try {
        process.kill(-hud.pid, 'SIGTERM');
      } catch {
        // a hud dead but not yet known to be leaves a group that refuses the kill, EPERM until it is reaped and ESRCH
        // after ⁅measured 2026-12-23 · 20 of 20 on macOS⁆. Told alone, a dead one is a no-op, and a refusal by a live
        // one still throws
        hud.kill('SIGTERM');
      }
    }
    await ended;
  }
  async function stop(reason: string): Promise<void> {
    if (live.stage === 'stopping') {
      return;
    }
    live.stage = 'stopping';
    live.source?.close();
    clearTimeout(live.settle);
    wake();
    // stop accepting, let in-flight requests finish inside the budget, then close every socket and end hud
    const accepting = tcp.stop();
    await drain(Date.now() + BUDGET_MS);
    await Promise.all([accepting, tcp.stop(true), unix.stop(true), endHud()]);
    release(reason);
  }
  for (const signal of SIGNALS) {
    listeners.set(signal, () => {
      void stop(signal);
    });
  }
  for (const panic of PANICS) {
    listeners.set(panic, (error: Error) => {
      log(`panic ${error.stack ?? error}`);
      process.exitCode = 1;
      void stop('panic');
    });
  }
  for (const [event, listener] of listeners) {
    process.on(event, listener);
  }
  // hud's source changing on disk (its checkout moved) ends the daemon once the burst settles, drained and exit 0:
  // launchd's KeepAlive boots it on the new code, and a daemon started by hand just ends rather than serve stale code.
  // Watched from before hud's boot, never as the last step before ready: macOS delivers nothing written in a new watch's
  // first milliseconds, so a change right after ready went unheard ⁅measured 2026-12-23 · a write right after fs.watch
  // returned never heard in 29 of 60 processes at load 30, one 200 ms after in 30 of 30⁆. A hud not there fails below
  if (existsSync(hudPath())) {
    live.source = fs.watch(dirname(hudPath()), { recursive: true }, (_event, file) => {
      clearTimeout(live.settle);
      live.settle = setTimeout(() => {
        void stop(`hud changed ${file}`);
      }, CHANGE_MS);
    });
  }
  // hud's one line on stdout opens with the URL it serves; a hud that ends without it never started
  const reader = hud.stdout.getReader();
  const { value } = await reader.read();
  reader.releaseLock();
  const decoder = new TextDecoder();
  Object.assign(live, { url: decoder.decode(value).split(' ', 1).join('') });
  if (live.url === '') {
    await ended;
    await stop('hud');
    throw new FailError('hud', `no hud from ${hudPath()}: see ${logFile}`);
  }
  await sync();
  // the watch with a token is hud's actor: while it is connected, hud takes an agent's move from this daemon alone
  live.watch = new WebSocket(
    new URL(`${routes.watch}?token=${live.token}`, live.url.replace('http', 'ws')),
  );
  live.watch.addEventListener('message', () => {
    void sync();
  });
  // a hud that dies under a running daemon ends it, loudly: launchd starts both again
  void (async (): Promise<void> => {
    await ended;
    if (live.stage === 'stopping') {
      return;
    }
    process.exitCode = 1;
    await stop('hud');
  })();
  live.stage = 'ready';
  log(`ready ${live.url} hud ${hud.pid} behind ${inner}`);
  return { inner, stop, url: live.url };
}

export { serve };
