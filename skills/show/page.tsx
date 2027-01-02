// The page, rendered on the server and hydrated in the browser from the same state: the index of open plans,
// or one plan's questions. Live changes arrive as whole states through `publish`.
import type { Thread as HudThread } from '@jlg/hud';
import {
  type CSSProperties,
  type ReactElement,
  type ReactNode,
  useActionState,
  useState,
  useSyncExternalStore,
} from 'react';
import { flushSync, useFormStatus } from 'react-dom';
import {
  unknown as anything,
  boolean,
  is,
  list,
  literal,
  object,
  optional,
  parse,
  record,
  scalar,
  string,
  tuple,
  union,
} from 'verax';
import { loose } from '#loose';
import {
  type Asked,
  type Choice,
  type Plan,
  REPLIES,
  type Said,
  asking,
  byChoice,
  choicesOf,
  leans,
  optionsOf,
  picked,
  spoken,
} from './catalog.tsx';
import { partOf } from './part.tsx';
import { entryShape, statusShape, summaryShape, tallyShape, threadShape } from './shapes.ts';

/**
what he sent on a question: an answer is his picks, option comments and message
*/
type Answer = Partial<Said> & { at: string; question: string };
/**
an event of his, as `show wait` prints it and answers.jsonl stores it: its kind, then its props
*/
type Entry =
  | ['answer', Answer]
  | ['ask', { at: string; message: string; question: string }]
  | ['comment', { at: string; question?: string; text: string; thread: string }]
  | ['resolve', { at: string; question: string }];
type Status = {
  at?: string;
  lines: string[];
  opened: string;
  resolved: string[];
  session: string;
  working: string[];
};
/**
the fields of hud's thread that show reads: one hud renames or retypes fails the build here
*/
type Thread = Pick<HudThread, 'context' | 'id' | 'messages' | 'page' | 'read' | 'status' | 'turn'>;
/**
where on an element a thread is pinned, from its left and top, in percent of its box
*/
type Aim = { left: number; top: number };
/**
what the page uses of hud's `<hud-link>`: its writes, each resolving once the server took it, and the page's threads,
announced by a `threads` event
*/
type Link = Element & {
  open: (element: Element, text: string, aim: Aim) => Promise<string>;
  reply: (id: string, text: string) => Promise<string>;
  threads: ReadonlyMap<string, unknown>;
};
/**
whose move a question waits on: his, the agent's because he spoke last, the agent's by its own `--working` reply, or
no one's
*/
type Turn = 'resolved' | 'waiting' | 'working' | 'yours';
type Summary = Record<Exclude<Turn, 'resolved'>, number> & {
  session: string;
  slug: string;
  title: string;
  url: string;
};
/**
his answers, by what they took: an option added later, one from the page he first saw, or none, his words alone
*/
type Tally = { added: number; first: number; words: number };
/**
where a Send pins its hud thread on the question
*/
const HUD_LEFT = 98;
const HUD_TOP = 2;
const HUD_AIM = { left: HUD_LEFT, top: HUD_TOP };
/**
the leading characters of a session shown to a person
*/
const SHORT_ID = 8;
/**
the status of a request the daemon could not be asked
*/
const UNAVAILABLE = 503;
/**
how long a Send waits for hud's threads to carry what it said
*/
const SETTLE_MS = 3000;
/**
what a question starts with, its picks, option comments (by `<choice id>:<value>`) and thread: the component catalog
sets them, a plan never
*/
type Preset = {
  chosen?: Record<string, string[]> | undefined;
  notes?: Record<string, string> | undefined;
  thread?: Thread | undefined;
};
/**
what every state carries; `bare` is the page asked for with `?states`, a plan without its overview
*/
type Shared = { bare?: boolean | undefined; closed?: true; threads?: Thread[]; version: string };
type State = Shared &
  (
    | {
        events: Entry[];
        plan: Plan;
        preset?: Record<string, Preset>;
        slug: string;
        status: Status;
      }
    | { missing?: string; plans: Summary[]; tally: Tally }
  );

const shared = {
  bare: optional(boolean()),
  threads: optional(list(threadShape)),
  version: string(),
};
const drawn = tuple([string(), list(anything()), record(anything())]);
const drafts = record(string());
const picks = record(list(string()));
const presetShape = loose('preset', {
  chosen: optional(picks),
  notes: optional(drafts),
  thread: optional(threadShape),
});
const planFrame = loose('plan state', {
  ...shared,
  events: list(entryShape),
  plan: drawn,
  preset: optional(record(presetShape)),
  slug: string(),
  status: statusShape,
});
const indexFrame = loose('index state', {
  ...shared,
  missing: optional(string()),
  plans: list(summaryShape),
  tally: tallyShape,
});
/**
a frame of the server's state: a plan's (drawn on, so only its three parts), the index's or a close frame
*/
const frameShape = union('state', [
  planFrame,
  indexFrame,
  loose('close frame', { closed: literal(true), version: string() }),
]);
const stateShape = scalar('state', (value: unknown): value is State => is(value, frameShape));
const live: { listeners: Set<() => void>; state?: State | undefined } = { listeners: new Set() };
/**
the error a daemon's refusal carries
*/
const refusal = object('refusal', {
  error: object('error', { code: string(), message: string() }),
});
/**
whether `value` is `<hud-link>`, told by its fields: the shell's element is of another realm, which no `instanceof`
here takes
*/
function isLink(value: unknown): value is Link {
  return typeof value === 'object' && value !== null && 'threads' in value;
}
/**
hud's `<hud-link>`: under hud's shell the page is framed and the element is the shell's, in the document around it;
unframed, one on the page itself; none without hud
*/
function linkOf(): Link | undefined {
  // through globalThis: a window that implements no frames has no `frameElement`
  const host: unknown = (globalThis.frameElement?.ownerDocument ?? document).querySelector(
    'hud-link',
  );
  return isLink(host) ? host : undefined;
}
/**
the element's threads that are whole hud threads, cloned into this page's realm first: the shell's objects have its
`Object.prototype`, which no plain-object check here takes
*/
function threadsOf(host: Link): Thread[] {
  return structuredClone(host.threads.values().toArray()).filter((one) => is(one, threadShape));
}
/**
a frame from the socket, which replaces the page's state, or hud's threads, which merge into it
*/
type Update = State | { threads: Thread[] };
function publish(next: Update): void {
  // a frame from the socket carries no threads or `bare`, and a close frame no plan, so what the page last had stays
  const merged = { ...live.state, ...next };
  if ('version' in merged) {
    live.state = merged;
  }
  for (const listener of live.listeners) {
    listener();
  }
}
function subscribe(listener: () => void): () => void {
  live.listeners.add(listener);
  return () => {
    live.listeners.delete(listener);
  };
}
function selectorOf(question: Asked): string {
  return `#question-${question.id}`;
}
/**
the question's newest hud thread on the plan at `slug`
*/
function threadOf(slug: string, question: Asked, threads: Thread[] = []): Thread | undefined {
  return threads.findLast(
    (one) => one.page === `/${slug}` && one.context.selector === selectorOf(question),
  );
}
function turnOf(question: Asked, status: Status, thread?: Thread): Turn {
  if (status.resolved.includes(question.id)) {
    return 'resolved';
  }
  if (status.working.includes(question.id)) {
    return 'working';
  }
  return thread?.messages.at(-1)?.author === 'user' ? 'waiting' : 'yours';
}

/**
a clock time in the reader's zone; the server's render may differ by zone, so the text is not hydrated
*/
function Time({ at }: Readonly<{ at: string }>): ReactNode {
  const time = Temporal.Instant.from(at);
  return (
    <time dateTime={at} suppressHydrationWarning>
      {time.toLocaleString([], { hour: '2-digit', hour12: false, minute: '2-digit' })}
    </time>
  );
}

/**
a button that sends: Send all the whole question, picks, option comments and message; Ask (`verb`) the message alone, as
a question; with `only` (a choice id) the tall ↵ beside a pick-many choice's options just that choice's picks and comments
*/
function Send({
  glyph,
  label,
  off = false,
  only,
  verb = 'answer',
}: Readonly<{
  glyph?: ReactNode;
  label: string;
  off?: boolean;
  only?: string;
  verb?: 'answer' | 'ask';
}>): ReactNode {
  const { pending } = useFormStatus();
  return (
    <button
      aria-label={label}
      disabled={pending || off}
      name={only === undefined ? 'verb' : 'only'}
      type="submit"
      value={only ?? verb}
    >
      {pending ? '…' : (glyph ?? label)}
    </button>
  );
}

/**
settles once one of `host`'s threads `isFound`, or SETTLE_MS pass
*/
async function carried(host: Link, isFound: (thread: Thread) => boolean): Promise<void> {
  const hit = new AbortController();
  const done = AbortSignal.any([hit.signal, AbortSignal.timeout(SETTLE_MS)]);
  host.addEventListener(
    'threads',
    () => {
      if (threadsOf(host).some((one) => isFound(one))) {
        hit.abort();
      }
    },
    { signal: done },
  );
  await new Promise((settle) => {
    done.addEventListener('abort', settle);
  });
}
/**
say `text` on the question's hud thread as the owner (the daemon expects it, so it is no second event), through
`<hud-link>`'s `reply`, or `open` on the question when it has none; settle once hud's threads carry it, hud refuses
it, or SETTLE_MS pass
*/
async function say(question: Asked, thread: Thread | undefined, text: string): Promise<void> {
  const host = linkOf();
  const element = document.querySelector(selectorOf(question));
  if (!host || !element) {
    return;
  }
  const heard = carried(
    host,
    (one) =>
      one.page === location.pathname &&
      one.context.selector === selectorOf(question) &&
      one.messages.length > (thread?.messages.length ?? 0),
  );
  const sent = thread ? host.reply(thread.id, text) : host.open(element, text, HUD_AIM);
  try {
    await sent;
    await heard;
  } catch {
    // refused (a thread gone from hud): nothing more will come of it, and `heard` ends on its own
  }
}

/**
one POST to the daemon, a Send's `answer` or his `resolve`; a daemon that is down answers as a refusal would
*/
async function post(verb: string, body: object): Promise<Response> {
  try {
    return await fetch(`${location.pathname}/${verb}`, {
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
      method: 'POST',
    });
  } catch {
    return Response.json(
      { error: { code: 'down', message: 'show is down' } },
      { status: UNAVAILABLE },
    );
  }
}
/**
why the daemon did not take a POST, empty when it did
*/
async function refused(verb: string, body: object): Promise<string> {
  const response = await post(verb, body);
  const reply: unknown = await response.json();
  return response.ok ? '' : `not sent: ${parse(reply, refusal).error.message}`;
}

/**
the owner's last answer on a question, its labels or else his message, set after the title once resolved
*/
function chosenSuffix(question: Asked, events: Entry[]): string {
  const last = events.findLast(
    (entry): entry is ['answer', Answer] =>
      entry[0] === 'answer' && entry[1].question === question.id,
  )?.[1];
  const said =
    choicesOf(question)
      .flatMap((one) => picked(one, last?.picks?.[one.id] ?? []))
      .map((option) => option.label)
      .join(', ') || last?.message;
  return said === undefined || said === '' ? '' : ` · ${said}`;
}
/**
the text of a form field, empty when it is absent or a file
*/
function fieldOf(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === 'string' ? value : '';
}

/**
what a submit of the question's form says: a pick-one option's own ↵ sends `<choice id>:<value>`, a pick-many choice's tall ↵
its choice id, just that much; Send all sends every choice, Ask none
*/
function saidOf(question: Asked, data: FormData): Said {
  const quick = fieldOf(data, 'quick');
  // a one-click reply and an Ask target no choice, so each carries its words alone
  const isWords = quick !== '' || fieldOf(data, 'verb') === 'ask';
  const only = isWords ? 'message' : fieldOf(data, 'only');
  const [target = ''] = only.split(':', 1);
  const value = only.slice(target.length + 1);
  const sent = choicesOf(question).filter((one) => target === '' || one.id === target);
  return {
    // a choice's own ↵ leaves what he is typing in the box
    message: ['', 'message'].includes(only) ? quick || fieldOf(data, 'message').trim() : '',
    // each option's own comment, only the ones he wrote
    notes: byChoice(sent, (one) =>
      Object.fromEntries(
        optionsOf(one)
          .filter((option) => value === '' || option.value === value)
          .map(
            (option) =>
              [option.value, fieldOf(data, `note:${one.id}:${option.value}`).trim()] as const,
          )
          .filter(([, text]) => text !== ''),
      ),
    ),
    picks: byChoice(sent, (one) =>
      value === '' ? data.getAll(`pick:${one.id}`).map(String) : [value],
    ),
  };
}

/**
a choice's options: a pick-one's ↵ shows on hover, its comment once picked; a pick-many sends once
*/
function ChoiceView({
  choice,
  chosen,
  notes,
  setChosen,
  setNotes,
}: Readonly<{
  choice: Choice;
  chosen: Record<string, string[]>;
  notes: Record<string, string>;
  setChosen: (picks: Record<string, string[]>) => void;
  setNotes: (notes: Record<string, string>) => void;
}>): ReactNode {
  const isMany = choice.pick === 'many';
  const now = chosen[choice.id] ?? [];
  // how many option rows the grid holds, which a pick-many's tall ↵ spans
  const rows: CSSProperties & { '--rows': number } = {
    '--rows': Object.keys(choice.options).length,
  };
  return (
    <fieldset>
      <div className="picks" style={rows}>
        {optionsOf(choice).map(({ hint, label, lean, value }, row) => (
          // a set row, so a pick-many's ↵ can lie over the cards' ↵ column
          <div className="pick" key={value} style={{ gridRow: row + 1 }}>
            <label className="option">
              <input
                checked={now.includes(value)}
                name={`pick:${choice.id}`}
                // a pick-many option toggles; a pick-one choice holds one, which only another pick moves
                onClick={(event) => {
                  const others = isMany ? now.filter((one) => one !== value) : [];
                  // drawn at once, so the comment a pick-one pick shows is there to focus
                  flushSync(() => {
                    setChosen({
                      ...chosen,
                      [choice.id]: isMany && now.includes(value) ? others : [...others, value],
                    });
                  });
                  event.currentTarget
                    .closest('.pick')
                    ?.querySelector<HTMLElement>(':scope > input')
                    ?.focus();
                }}
                readOnly
                // the form's reset after a send goes back to the attribute, so it follows the pick
                ref={(node) => {
                  node?.toggleAttribute('checked', now.includes(value));
                }}
                type={isMany ? 'checkbox' : 'radio'}
                value={value}
              />
              <span>
                {label}
                {lean ? ' ★' : undefined}
                {hint === undefined ? undefined : <small>{hint}</small>}
              </span>
            </label>
            {/* a picked option of either kind opens its comment */}
            {now.includes(value) ? (
              <input
                aria-label={`Comment on ${label}`}
                name={`note:${choice.id}:${value}`}
                // kept per option, so a comment comes back with its pick
                onInput={(event) => {
                  setNotes({ ...notes, [`${choice.id}:${value}`]: event.currentTarget.value });
                }}
                // Enter would press the form's first button, so press this option's own ↵, or a pick-many's tall one
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') {
                    return;
                  }
                  event.preventDefault();
                  const send =
                    event.currentTarget.nextElementSibling ??
                    event.currentTarget.closest('.picks')?.lastElementChild;
                  event.currentTarget.form?.requestSubmit(
                    send instanceof HTMLElement ? send : undefined,
                  );
                }}
                placeholder={`About ${label}`}
                value={notes[`${choice.id}:${value}`] ?? ''}
              />
            ) : undefined}
            {isMany ? undefined : (
              <>
                {/* on every pick-one option, shown on hover or pick: one click sends it; never disabled: a second option sends while the first is still said on hud */}
                <button
                  aria-label={`Send ${label}`}
                  name="only"
                  type="submit"
                  value={`${choice.id}:${value}`}
                >
                  {'↵'}
                </button>
              </>
            )}
          </div>
        ))}
        {/* in the grid's ↵ column, as tall as the options; nothing ticked, nothing to send: "none of these" is Resolve ✓ */}
        {isMany ? (
          <Send
            glyph="↵"
            label={`Send ${choice.title ?? choice.id}`}
            off={now.length === 0}
            only={choice.id}
          />
        ) : undefined}
      </div>
    </fieldset>
  );
}

function QuestionView({
  events,
  preset,
  question,
  thread,
}: Readonly<{
  events: Entry[];
  preset: Preset | undefined;
  question: Asked;
  thread: Thread | undefined;
}>): ReactNode {
  // every choice stays drawn, on his latest picks, and one he has sent no pick on on the agent's leans, the ★ options
  const answers = events.flatMap((entry) =>
    entry[0] === 'answer' && entry[1].question === question.id ? [entry[1]] : [],
  );
  const sent = events.findLast(
    ([kind, own]) => ['answer', 'ask'].includes(kind) && own.question === question.id,
  )?.[1];
  const [chosen, setChosen] = useState(
    () =>
      preset?.chosen ?? {
        ...leans(question),
        ...Object.fromEntries(answers.flatMap((one) => Object.entries(one.picks ?? {}))),
      },
  );
  // each pick-one option's comment, by `<choice id>:<value>`, so it outlives its pick
  const [notes, setNotes] = useState(preset?.notes ?? {});
  // held here, since React resets a form after every send, a refused one and another control's included
  const [draft, setDraft] = useState('');
  const [problem, action] = useActionState(async (_previous: string, data: FormData) => {
    const said = saidOf(question, data);
    // the button pressed names the verb; a ↵, which names what it sends instead, is an answer
    const verb = fieldOf(data, 'verb') || 'answer';
    const why = await refused(verb, { question: question.id, ...said });
    if (why !== '') {
      return why;
    }
    // what was sent goes, and only that: the rest stays his draft
    setNotes((held) =>
      Object.fromEntries(
        Object.entries(held).filter(([key]) => {
          const [choice = '', value = ''] = key.split(':', 2);
          return said.notes[choice]?.[value] === undefined;
        }),
      ),
    );
    setDraft((held) => (held.trim() === said.message ? '' : held));
    // a resolve says nothing on hud: it closes the question's threads instead
    if (verb !== 'resolve') {
      await say(question, thread, spoken(question, said));
    }
    return '';
  }, '');
  return (
    <article className="question" id={`question-${question.id}`}>
      <h2>{question.title}</h2>
      <form action={action}>
        {/* the context, then the thread growing down under it, then the form that adds to it */}
        {question.body.map((item, index) =>
          item[0] === 'choice' ? undefined : (
            <div className="part" key={index}>
              {item[1].title === undefined ? undefined : <h3>{item[1].title}</h3>}
              {partOf(item)}
            </div>
          ),
        )}
        {thread === undefined ? undefined : (
          <ol className="thread">
            {thread.messages.map((message, at) => (
              <li className={message.author} key={`${at}`}>
                <small>
                  {message.author === 'agent' ? 'agent' : 'you'}
                  {' · '}
                  <Time at={message.at} />
                  {message.edited === undefined ? undefined : ' · edited'}
                </small>
                {message.text}
              </li>
            ))}
          </ol>
        )}
        {/* every choice, answered or not: a Send adds a line to the thread, the newest answer on a choice wins */}
        {choicesOf(question).map((one) => (
          <div className="part" key={one.id}>
            {one.title === undefined ? undefined : <h3>{one.title}</h3>}
            <ChoiceView
              choice={one}
              chosen={chosen}
              notes={notes}
              setChosen={setChosen}
              setNotes={setNotes}
            />
          </div>
        ))}
        {/* ↵ sends the words as his own option, Ask as a question; neither carries a pick */}
        <div className="compose">
          <textarea
            aria-label={`Message about ${question.title}`}
            name="message"
            onInput={(event) => {
              setDraft(event.currentTarget.value);
            }}
            placeholder="Your own option, or a question"
            rows={2}
            value={draft}
          />
          <Send glyph="↵" label="Send as your own option" only="message" />
          <Send label="Ask" verb="ask" />
          {/* ⋯ opens the one-click replies: each sends its words alone, no picks */}
          <button
            aria-label="More replies"
            className="more"
            popoverTarget={`replies-${question.id}`}
            type="button"
          >
            {'⋯'}
          </button>
          <div className="replies" id={`replies-${question.id}`} popover="auto">
            {REPLIES.map((reply) => (
              <button key={reply} name="quick" type="submit" value={reply}>
                {reply}
              </button>
            ))}
          </div>
        </div>
        <div className="row">
          <button
            aria-label="Resolve"
            className="settle"
            formNoValidate
            name="verb"
            title="Resolve"
            type="submit"
            value="resolve"
          >
            {'✓'}
          </button>
          {sent ? (
            <span>
              {'sent '}
              <Time at={sent.at} />
              {' · send again any time'}
            </span>
          ) : undefined}
          {/* each choice sends on its own; with two or more, one send for all of them and the message */}
          {choicesOf(question).length > 1 ? (
            <Send
              glyph={
                <>
                  <span>{'Send'}</span>
                  <span>{'↵'}</span>
                </>
              }
              label="Send all"
              off={Object.values(chosen).every((values) => values.length === 0)}
            />
          ) : undefined}
        </div>
        {problem === '' ? undefined : <p role="alert">{problem}</p>}
      </form>
    </article>
  );
}

/**
the questions of one of the agent's turns under their heading, nothing when there are none
*/
function headed(name: string, heading: string, views: ReactElement[]): ReactElement[] {
  return views.length === 0
    ? []
    : [
        <h2 className={`turn ${name}`} key={`# ${name}`}>
          {`${heading} · ${views.length}`}
        </h2>,
        ...views,
      ];
}

/**
where his answers came from, nothing before the first
*/
function Tallied({ tally: { added, first, words } }: Readonly<{ tally: Tally }>): ReactNode {
  const all = added + first + words;
  return all === 0 ? undefined : (
    <p className="meta">
      {`Your answers: ${all} · ${first} picked from the first page · ${added} from an option added later · ${words} in your own words`}
    </p>
  );
}

type AppProps = Readonly<{ initial: State }>;
function App({ initial }: AppProps): ReactNode {
  const state = useSyncExternalStore(
    subscribe,
    () => live.state ?? initial,
    () => initial,
  );
  if (!('plan' in state)) {
    return (
      <main>
        <a className="back" href="/ui">
          {'Components →'}
        </a>
        {state.missing === undefined || state.missing === '' ? undefined : (
          <p className="meta">{`No open plan at /${state.missing}.`}</p>
        )}
        <ul className="plans">
          {state.plans.map((one) => (
            <li className="question" key={one.slug}>
              <a href={`/${one.slug}`}>
                <strong>{one.title}</strong>
                <span className="meta">
                  {`${one.yours} your turn · ${one.waiting} waiting on the agent · ${one.working} agent working · session ${one.session.slice(0, SHORT_ID)}`}
                </span>
              </a>
            </li>
          ))}
        </ul>
        {state.plans.length === 0 ? <p>{'No open plans.'}</p> : undefined}
        <Tallied tally={state.tally} />
      </main>
    );
  }
  const { events, plan, preset, slug, status } = state;
  const questions = asking(plan);
  function thread(question: Asked): Thread | undefined {
    return preset?.[question.id]?.thread ?? threadOf(slug, question, state.threads);
  }
  function view(question: Asked): ReactElement {
    return (
      <QuestionView
        events={events}
        key={question.id}
        preset={preset?.[question.id]}
        question={question}
        thread={thread(question)}
      />
    );
  }
  function replied(question: Asked): number {
    return Number(thread(question)?.messages.at(-1)?.author === 'agent');
  }
  const {
    resolved = [],
    waiting = [],
    working = [],
    yours = [],
  } = Object.groupBy(questions, (question) => turnOf(question, status, thread(question)));
  return (
    <main>
      <header>
        <a className="back" href="/">
          {'← All plans'}
        </a>
        <h1>{plan[0]}</h1>
        <p className="meta">{'Tap a choice, write to the agent, send any question at any time.'}</p>
      </header>
      <section className="overview">
        {(state.bare === true ? [] : plan[1]).map((item, index) => (
          <figure key={index}>
            {item[1].title === undefined ? undefined : <h2>{item[1].title}</h2>}
            {partOf(item)}
          </figure>
        ))}
      </section>
      {/* where things stand, then every question as a task: a link to it, checked once resolved */}
      <section className="tasks">
        <h2>
          {`Tasks · ${resolved.length}/${questions.length} `}
          {status.at === undefined ? undefined : <Time at={status.at} />}
        </h2>
        <ul className="meta">
          {status.lines.map((line, index) => (
            <li key={`${index}`}>{line}</li>
          ))}
        </ul>
        <ul>
          {questions.map((question) => (
            <li key={question.id}>
              <a href={`#question-${question.id}`}>
                {`${resolved.includes(question) ? '☑' : '☐'} ${question.title}`}
              </a>
            </li>
          ))}
        </ul>
      </section>
      {/* his turn first, a fresh reply on top; then the questions that are the agent's, either way: one list, so a
          question that changes turn moves with what he has picked and typed on it, never drawn anew */}
      {[
        ...yours
          .toSorted((one, two) => replied(two) - replied(one))
          .map((question) => view(question)),
        ...headed(
          'working',
          'Agent working',
          working.map((question) => view(question)),
        ),
        ...headed(
          'waiting',
          'Waiting on the agent',
          waiting.map((question) => view(question)),
        ),
      ]}
      {resolved.length > 0 ? (
        <section className="resolved">
          <h2>{`Resolved · ${resolved.length}`}</h2>
          {resolved.map((question) => (
            <details key={question.id}>
              <summary>
                {`✓ ${question.title}`}
                {chosenSuffix(question, events)}
              </summary>
              {view(question)}
            </details>
          ))}
        </section>
      ) : undefined}
    </main>
  );
}

export { App, linkOf, publish, selectorOf, stateShape, threadOf, threadsOf, turnOf };
export type {
  Aim,
  Answer,
  AppProps,
  Entry,
  Link,
  Preset,
  Shared,
  State,
  Status,
  Summary,
  Tally,
  Thread,
  Turn,
  Update,
};
