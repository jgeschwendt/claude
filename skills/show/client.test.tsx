// The browser side in a happy-dom window on a real daemon: hydrate the served page, Send through the form action,
// say it on a stand-in <hud-link> (hud's socket, as its layer would), follow both sockets, and reload on a new version
// or a close.
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { afterAll, expect, spyOn, test } from 'bun:test';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { unknown as anything, list, parse, record, scalar, string, tuple } from 'verax';
import type { Plan } from './catalog.tsx';
import { run } from './cli.ts';
import { speak } from './owner.ts';
import { App, type State, stateShape } from './page.tsx';
import { serve } from './server.tsx';

const { mkdtempSync } = process.getBuiltinModule('node:fs');

/**
the state the server put in the page, which the client reads from this global
*/
const SHOW_KEY = '__SHOW__';
const MARKER = `window.${SHOW_KEY}=`;
/**
how many times `until` looks before it gives up
*/
const TRIES = 200;
const WAIT_MS = 10;
const fieldsOf = record(anything());
function readJson(text: string): unknown {
  return JSON.parse(text);
}
/**
the field that tells an event its place in the plan's log
*/
const POSITION = 'n';
/**
the checks on a question with a picked pick-one option and two picked pick-many ones
*/
const THREE = 3;

// the daemon here runs the hud the package resolves, no SHOW_HUD; the files after this one find it as it was
const { SHOW_HUD } = Bun.env;
Object.assign(Bun.env, {
  SHOW_NO_BROWSER: '1',
  SHOW_READER: '',
  XDG_STATE_HOME: mkdtempSync('/tmp/show-'),
});
Reflect.deleteProperty(Bun.env, 'CLAUDE_CODE_SESSION_ID');
Reflect.deleteProperty(Bun.env, 'SHOW_HUD');
const daemon = await serve({ port: 0 });
const [, url] = await run(['open', `${import.meta.dir}/example.json`]);
const served = await fetch(url);
const html = await served.text();
const stateAt = html.indexOf(MARKER);
const stateText = html.slice(stateAt + MARKER.length, html.indexOf('</script>', stateAt));
const initial = parse(readJson(stateText), stateShape);
const native = { Headers, Request, Response, fetch };
GlobalRegistrator.register({ url });
// the daemon and the CLI share this process: they keep Bun's HTTP classes, and a Unix-socket call Bun's fetch
const page = fetch;
Object.assign(globalThis, {
  Headers: native.Headers,
  Request: native.Request,
  Response: native.Response,
  fetch: async (input: string, init?: { unix?: string }) =>
    (init?.unix === undefined ? page : native.fetch)(input, init),
});

/**
long enough for the scheduler's task queued by the test's last render
*/
const SETTLE_MS = 100;

afterAll(async () => {
  // React's scheduler reads `window` in a task of its own after the last commit: let it run before the window goes
  await Bun.sleep(SETTLE_MS);
  await GlobalRegistrator.unregister();
  await daemon.stop('test');
  Reflect.deleteProperty(Bun.env, 'SHOW_HUD');
  Object.assign(Bun.env, SHOW_HUD === undefined ? {} : { SHOW_HUD });
});

/**
poll until `found` holds: React and the sockets settle on their own schedule; a wait that runs out fails under its
own source, which names it
*/
async function until(found: () => boolean | undefined, tries = 0): Promise<void> {
  if (found() === true) {
    return;
  }
  expect(tries, String(found)).toBeLessThan(TRIES);
  await Bun.sleep(WAIT_MS);
  await until(found, tries + 1);
}
/**
the first match inside `root`, which the test expects to be there
*/
function find(root: ParentNode, selector: string): Element;
function find<Found extends Element>(
  root: ParentNode,
  selector: string,
  kind: abstract new () => Found,
): Found;
function find(
  root: ParentNode,
  selector: string,
  kind: abstract new () => Element = Element,
): Element {
  const only = scalar(kind.name, (value: unknown): value is Element => value instanceof kind);
  return parse(root.querySelector(selector), only);
}
function buttonIn(root: ParentNode, selector: string): HTMLButtonElement {
  return find(root, selector, HTMLButtonElement);
}
function inputIn(root: ParentNode, selector: string): HTMLInputElement {
  return find(root, selector, HTMLInputElement);
}
function question(id: string): HTMLElement {
  return find(document, `[id="question-${id}"]`, HTMLElement);
}
function labels(id: string): (string | null)[] {
  return [...question(id).querySelectorAll('button')].map((button) => button.textContent);
}
/**
each option row of a question, as the parts inside its outline
*/
function rows(id: string): string[][] {
  return [...question(id).querySelectorAll('.pick')].map((row) =>
    [...row.children].map((part) => part.className || part.tagName),
  );
}
function pick(id: string, value: string): void {
  inputIn(question(id), `input[value=${value}]`).click();
}
/**
the values a question has picked, in display order
*/
function checked(id: string): string[] {
  return [...question(id).querySelectorAll<HTMLInputElement>('input:checked')].map(
    (input) => input.value,
  );
}
/**
the comment a picked pick-one option shows
*/
function note(id: string, value: string): HTMLInputElement {
  return inputIn(question(id), `[name^="note:"][name$=":${value}"]`);
}
/**
type into a comment as he would: past React's own `value`, so its onChange hears the input event
*/
function type(input: HTMLInputElement, text: string): void {
  Reflect.set(HTMLInputElement.prototype, 'value', text, input);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
function press(input: HTMLInputElement, key: string): void {
  input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key }));
}
const REPLIES = ['More context', 'Deep compare', 'Show me a picture', 'Your call'];
/**
what every question ends on: the message's own ↵, Ask, the ⋯ with its one-click replies, then Resolve ✓
*/
const TAIL = ['↵', 'Ask', '⋯', ...REPLIES, '✓'];
const AT = '2026-01-01T00:00:00.000Z';
/**
a plan of one question, `duo`, of two choices with no ★: a pick-one, then a pick-many
*/
const DUO: Plan = [
  'Two choices',
  [],
  {
    duo: [
      'Both',
      [
        ['choice', { id: 'first', options: { why: { label: 'Why' }, zed: { label: 'Zed' } } }],
        [
          'choice',
          {
            id: 'second',
            options: { pea: { label: 'Pea' }, queue: { label: 'Queue' } },
            pick: 'many',
          },
        ],
      ],
    ],
  },
];
/**
the state of DUO once he sent `Zed` and then words alone, the agent's edited reply between them on its thread
*/
const ANSWERED: State = {
  events: [
    ['answer', { at: AT, picks: { first: ['zed'] }, question: 'duo' }],
    ['answer', { at: AT, message: 'hm', question: 'duo' }],
  ],
  plan: DUO,
  preset: {
    duo: {
      thread: {
        context: { label: 'Both', selector: '#question-duo', tag: 'article' },
        id: 'thread-duo',
        messages: [
          { at: AT, author: 'user', id: 'm1', text: 'first: Zed' },
          { at: AT, author: 'agent', edited: AT, id: 'm2', text: 'On it.' },
          { at: AT, author: 'user', id: 'm3', text: 'hm' },
        ],
        page: '/lints-canon',
        read: false,
        status: 'open',
        turn: 'agent',
      },
    },
  },
  slug: 'lints-canon',
  status: { lines: [], opened: AT, resolved: [], session: '', working: [] },
  version: 'test',
};
/**
a view of `state`, the plan as served unless told, on the page so focus can land in it: call what it returns to take
it away
*/
function mount(state: State = initial): () => void {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  flushSync(() => {
    root.render(<App initial={state} />);
  });
  return () => {
    root.unmount();
    document.body.replaceChildren();
  };
}
/**
the threads `host` holds, replaced whole and announced, as `<hud-link>`'s socket does
*/
function draw(host: Element, threads: readonly object[]): void {
  Object.assign(host, { threads: new Map(threads.map((one) => [Reflect.get(one, 'id'), one])) });
  host.dispatchEvent(new Event('threads'));
}
/**
a stand-in `<hud-link>`: its `open` (with the element's selector, by id) and `reply` go to `hud`, which answers with
the threads after it, drawn on the element before the write resolves, as a socket's frame can beat the POST's 204
*/
function standIn(
  hud: (action: 'open' | 'reply', fields: Record<string, unknown>) => Promise<object[]>,
): Element {
  const host = document.createElement('hud-link');
  async function take(action: 'open' | 'reply', fields: Record<string, unknown>): Promise<string> {
    draw(host, await hud(action, fields));
    return '';
  }
  return Object.assign(host, {
    open: async (element: Element, text: string, aim: object) =>
      take('open', { ...aim, selector: `#${element.id}`, text }),
    reply: async (id: string, text: string) => take('reply', { id, text }),
    threads: new Map(),
  });
}
/**
the daemon's yes to a POST, a tick later as over the wire
*/
async function accept(): Promise<Response> {
  await Bun.sleep(0);
  return Response.json({});
}
/**
what the page POSTed, a body a call
*/
function bodiesOf(calls: readonly Parameters<typeof fetch>[]): unknown[] {
  return calls.map(([, init]) => readJson(parse(init?.body, string())));
}
function box(id: string): HTMLTextAreaElement {
  return find(question(id), 'textarea', HTMLTextAreaElement);
}
function write(id: string, message: string): void {
  Reflect.set(HTMLTextAreaElement.prototype, 'value', message, box(id));
  box(id).dispatchEvent(new Event('input', { bubbles: true }));
}
/**
write `message` in a question's box and press `name` there: Ask, unless told another button's label
*/
function send(id: string, message: string, name = 'Ask'): void {
  write(id, message);
  buttonIn(question(id), `button[aria-label="${name}"]`).click();
}
/**
what a `wait` printed, as its kind and the props of the event it carries
*/
async function waited(): Promise<Record<string, unknown>> {
  const [, text] = await run(['wait', 'lints-canon']);
  const [kind, own] = parse(readJson(text), tuple([string(), fieldsOf]));
  return { kind, ...own };
}
/**
what a `wait` printed without its place in the log
*/
async function waitedBare(): Promise<Record<string, unknown>> {
  const event = await waited();
  Reflect.deleteProperty(event, POSITION);
  return event;
}

test('a fresh question starts on its ★, every pick-one option has a ↵, and the picked one alone its focused comment', () => {
  const unmount = mount();
  expect([rows('land'), labels('land')]).toEqual([
    [
      ['option', 'INPUT', 'BUTTON'],
      ['option', 'BUTTON'],
    ],
    ['↵', '↵', ...TAIL],
  ]);
  expect(checked('land')).toEqual(['land']);
  expect(checked('allow')).toEqual(['numeric', 'ascii']);
  pick('land', 'hold');
  expect([rows('land'), labels('land')]).toEqual([
    [
      ['option', 'BUTTON'],
      ['option', 'INPUT', 'BUTTON'],
    ],
    ['↵', '↵', ...TAIL],
  ]);
  expect(document.activeElement).toBe(note('land', 'hold'));
  // a ticked pick-many option opens its comment too, but no ↵ of its own: its choice keeps the one tall ↵, set over the options' rows
  pick('allow', 'docs');
  expect([rows('allow'), labels('allow')]).toEqual([
    [
      ['option', 'INPUT'],
      ['option', 'INPUT'],
      ['option', 'INPUT'],
    ],
    ['↵', ...TAIL],
  ]);
  const picks = find(question('allow'), '.picks', HTMLElement);
  expect([
    picks.style.getPropertyValue('--rows'),
    ...[...picks.querySelectorAll<HTMLElement>('.pick')].map((row) => row.style.gridRow),
    picks.lastElementChild?.getAttribute('aria-label'),
  ]).toEqual(['3', '1', '2', '3', 'Send Allowed rules']);
  unmount();
});

test('⋯ opens the one-click replies, each sent as his words alone, as the message’s own ↵ sends what he wrote', async () => {
  const posted = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(accept, { preconnect: fetch.preconnect }),
  );
  const unmount = mount();
  const more = buttonIn(question('land'), '.compose > .more');
  const replies = find(question('land'), '.compose > [popover=auto]');
  expect([more.getAttribute('popovertarget'), more.type]).toEqual([replies.id, 'button']);
  expect([...replies.children].map((reply) => reply.getAttribute('value'))).toEqual(REPLIES);
  // a send is over once its form is reset
  let resets = 0;
  find(question('land'), 'form').addEventListener('reset', () => {
    resets += 1;
  });
  // the ★ is picked and a comment and a message are written: a one-click reply carries none of them
  type(note('land', 'land'), 'not this');
  write('land', 'nor this');
  buttonIn(replies, '[name=quick][value="Your call"]').click();
  await until(() => resets === 1);
  write('land', ' mine ');
  buttonIn(question('land'), '[aria-label="Send as your own option"]').click();
  await until(() => resets === 2);
  expect(bodiesOf(posted.mock.calls)).toEqual([
    { message: 'Your call', notes: {}, picks: {}, question: 'land' },
    { message: 'mine', notes: {}, picks: {}, question: 'land' },
  ]);
  unmount();
  posted.mockRestore();
});

test('Send all shows with two choices, off with nothing picked as a pick-many ↵ is with nothing ticked', async () => {
  const posted = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(accept, { preconnect: fetch.preconnect }),
  );
  const unmount = mount({ ...ANSWERED, events: [], preset: {} });
  function off(): boolean[] {
    return ['Send all', 'Send second'].map(
      (label) => buttonIn(question('duo'), `[aria-label="${label}"]`).disabled,
    );
  }
  expect(labels('duo')).toEqual(['↵', '↵', '↵', ...TAIL, 'Send↵']);
  expect(off()).toEqual([true, true]);
  pick('duo', 'why');
  expect(off()).toEqual([false, true]);
  pick('duo', 'queue');
  expect(off()).toEqual([false, false]);
  // a send is over once its form is reset
  let resets = 0;
  find(question('duo'), 'form').addEventListener('reset', () => {
    resets += 1;
  });
  buttonIn(question('duo'), '.row > [aria-label="Send all"]').click();
  await until(() => resets === 1);
  expect(bodiesOf(posted.mock.calls)).toEqual([
    { message: '', notes: {}, picks: { first: ['why'], second: ['queue'] }, question: 'duo' },
  ]);
  unmount();
  posted.mockRestore();
});

test('an answered choice stays drawn on his picks, and each Send adds its own line to the thread', async () => {
  const posted = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(accept, { preconnect: fetch.preconnect }),
  );
  // a <hud-link> that takes a reply and hands the thread back with the line added; refused, it says so and adds none
  const heard: unknown[] = [];
  const thread = { ...ANSWERED.preset?.['duo']?.thread, page: location.pathname };
  const refusing = { isOn: false };
  const host = standIn(async (_action, fields) => {
    // over the wire, a tick later
    await Bun.sleep(0);
    heard.push(fields);
    if (refusing.isOn) {
      throw new Error('hud: the server refused the reply, 404');
    }
    thread.messages = [
      ...(thread.messages ?? []),
      { at: AT, author: 'user', id: crypto.randomUUID(), text: String(fields['text']) },
    ];
    return [thread];
  });
  const unmount = mount(ANSWERED);
  document.body.append(host);
  // his answer is a plain line, and both choices stay under the thread, the answered one on what he picked
  expect(
    [...question('duo').querySelectorAll(':scope .thread li')].map((each) =>
      each.textContent.replace(/\d\d:\d\d/u, '00:00'),
    ),
  ).toEqual(['you · 00:00first: Zed', 'agent · 00:00 · editedOn it.', 'you · 00:00hm']);
  expect(question('duo').querySelectorAll(':scope > form > .part fieldset')).toHaveLength(2);
  expect(checked('duo')).toEqual(['zed']);
  /**
  pick `value` and send it with its ↵: hud hears one more line, and the choice stays on that pick
  */
  async function answer(value: string): Promise<void> {
    const sends = heard.length;
    pick('duo', value);
    buttonIn(question('duo'), `button[value="first:${value}"]`).click();
    await until(() => heard.length > sends);
    expect(checked('duo')).toEqual([value]);
  }
  await answer('why');
  await answer('zed');
  // a reply hud refuses (its thread gone) settles the Send at once: nothing more will come of it
  refusing.isOn = true;
  await answer('why');
  await until(() => !buttonIn(question('duo'), 'button[value=ask]').disabled);
  expect(heard).toEqual([
    { id: 'thread-duo', text: 'first: Why' },
    { id: 'thread-duo', text: 'first: Zed' },
    { id: 'thread-duo', text: 'first: Why' },
  ]);
  expect(bodiesOf(posted.mock.calls)).toEqual([
    { message: '', notes: {}, picks: { first: ['why'] }, question: 'duo' },
    { message: '', notes: {}, picks: { first: ['zed'] }, question: 'duo' },
    { message: '', notes: {}, picks: { first: ['why'] }, question: 'duo' },
  ]);
  unmount();
  posted.mockRestore();
});

test('moving the pick moves the comment, and each option keeps its own draft', () => {
  const unmount = mount();
  pick('land', 'hold');
  type(note('land', 'hold'), 'on hold');
  pick('land', 'land');
  expect(rows('land')).toEqual([
    ['option', 'INPUT', 'BUTTON'],
    ['option', 'BUTTON'],
  ]);
  expect(document.activeElement).toBe(note('land', 'land'));
  expect(note('land', 'land').value).toBe('');
  type(note('land', 'land'), 'ship');
  pick('land', 'hold');
  expect(note('land', 'hold').value).toBe('on hold');
  pick('land', 'land');
  expect(note('land', 'land').value).toBe('ship');
  unmount();
});

test('a second tap leaves a pick-one pick and its comment as they are, and takes a pick-many one back', () => {
  const unmount = mount();
  for (const value of ['land', 'hold', 'hold']) {
    pick('land', value);
    expect(checked('land')).toEqual([value]);
    expect(document.activeElement).toBe(note('land', value));
  }
  expect(rows('land')).toEqual([
    ['option', 'BUTTON'],
    ['option', 'INPUT', 'BUTTON'],
  ]);
  pick('allow', 'numeric');
  expect(checked('allow')).toEqual(['ascii']);
  pick('allow', 'ascii');
  expect(checked('allow')).toEqual([]);
  unmount();
});

test('Enter and ↵ send the picked option with its comment, and Ask his words alone, every draft kept', async () => {
  const posted = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(accept, { preconnect: fetch.preconnect }),
  );
  /**
  the body of the page's latest POST, once there are `count`
  */
  async function body(count: number): Promise<unknown> {
    await until(() => posted.mock.calls.length === count);
    return readJson(parse(posted.mock.calls.at(-1)?.[1]?.body, string()));
  }
  const unmount = mount();
  // a send is over once its form is reset
  let resets = 0;
  find(question('land'), 'form').addEventListener('reset', () => {
    resets += 1;
  });
  pick('land', 'hold');
  type(note('land', 'hold'), 'only this');
  press(note('land', 'hold'), 'a');
  press(note('land', 'hold'), 'Enter');
  expect(await body(1)).toEqual({
    message: '',
    notes: { land: { hold: 'only this' } },
    picks: { land: ['hold'] },
    question: 'land',
  });
  // sent, the comment goes as the message does; the pick stays, checked through the form's reset
  await until(() => resets === 1);
  expect(note('land', 'hold').value).toBe('');
  expect(inputIn(question('land'), 'input:checked').value).toBe('hold');
  type(note('land', 'hold'), 'kept back');
  pick('land', 'land');
  type(note('land', 'land'), 'later');
  buttonIn(question('land'), 'button[name=only]').click();
  expect(await body(2)).toEqual({
    message: '',
    notes: { land: { land: 'later' } },
    picks: { land: ['land'] },
    question: 'land',
  });
  await until(() => resets === 2);
  // the option sent leaves his comment on the other one
  pick('land', 'hold');
  expect(note('land', 'hold').value).toBe('kept back');
  send('land', ' why hold? ');
  expect(await body(THREE)).toEqual({
    message: 'why hold?',
    notes: {},
    picks: {},
    question: 'land',
  });
  expect(posted.mock.calls.at(-1)?.[0]).toEndWith('/ask');
  await until(() => resets === THREE);
  expect([box('land').value, note('land', 'hold').value]).toEqual(['', 'kept back']);
  expect(checked('land')).toEqual(['hold']);
  // an option's own ↵ leaves the words in the box, still his to send
  write('land', 'half a thought');
  buttonIn(question('land'), 'button[name=only][value="land:hold"]').click();
  await until(() => resets === THREE + 1);
  expect(box('land').value).toBe('half a thought');
  unmount();
  posted.mockRestore();
});

test('the ↵ of an unpicked option sends that option alone, with no comment and without picking it', async () => {
  const posted = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(accept, { preconnect: fetch.preconnect }),
  );
  const unmount = mount();
  // the picked option's draft stays behind
  pick('land', 'land');
  type(note('land', 'land'), 'not this');
  buttonIn(question('land'), 'button[name=only][value="land:hold"]').click();
  await until(() => posted.mock.calls.length === 1);
  const body = parse(posted.mock.calls[0]?.[1]?.body, string());
  expect(readJson(body)).toEqual({
    message: '',
    notes: {},
    picks: { land: ['hold'] },
    question: 'land',
  });
  expect(inputIn(question('land'), 'input:checked').value).toBe('land');
  // the send over before the view goes, or its say lands on the next test's hud
  await Bun.sleep(SETTLE_MS);
  await until(() => !buttonIn(question('land'), 'button[value=ask]').disabled);
  unmount();
  posted.mockRestore();
});

test('hydrates, sends, says it on hud and follows both sockets', async () => {
  const reload = spyOn(location, 'reload').mockImplementation(() => {
    // the page does not reload under test: the call is what is counted
  });
  const parser = new DOMParser();
  const fragment = parser.parseFromString(
    html.slice(html.indexOf('<div id="root">'), html.indexOf('<script')),
    'text/html',
  );
  document.body.replaceChildren(...fragment.body.childNodes);
  Reflect.set(globalThis, SHOW_KEY, initial);
  // a <hud-link> that writes what the page says to hud as the owner, through its way in, and hands the threads back:
  // there when the page starts, as the shell's is, so the page follows its threads
  const door = url.replace('lints-canon', '');
  const host = standIn(async (action, fields) =>
    speak(
      door,
      action === 'open'
        ? {
            action,
            page: location.pathname,
            selector: String(fields['selector']),
            text: String(fields['text']),
          }
        : {
            action,
            id: String(fields['id']),
            page: location.pathname,
            text: String(fields['text']),
          },
    ),
  );
  document.body.append(host);
  await import('./client.tsx');
  await until(() => Object.keys(question('land')).some((key) => key.startsWith('__react')));

  // a pick-one choice has a ↵ on every option, a pick-many one a single ↵ beside its options; either way the message box and Resolve, and with two choices one Send for all of them
  expect([labels('land'), labels('allow'), labels('attribute'), labels('else')]).toEqual([
    ['↵', '↵', ...TAIL],
    ['↵', ...TAIL],
    ['↵', '↵', '↵', ...TAIL, 'Send↵'],
    TAIL,
  ]);

  // a tabbed code context: the first tab shows, a click selects another, the plain one shows its text
  const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role=tab]')];
  const panel = find(document, '[role=tabpanel]');
  expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
  expect(panel.querySelector('.lit')).not.toBeNull();
  tabs[2]?.click();
  await until(() => tabs[2]?.getAttribute('aria-selected') === 'true');
  expect(panel.querySelector('.lit')).toBeFalsy();
  expect(panel.textContent).toBe('plain notes, no highlighting');

  // no <hud-link> on the page: a Send records the answer and says nothing
  host.remove();
  send('else', 'no hud here');
  expect(await waited()).toMatchObject({
    message: 'no hud here',
    question: 'else',
  });
  await until(() => question('else').textContent.includes('send again any time'));

  // the lean is chosen from the start; a tap moves a pick-one's pick, and a second leaves it
  expect(checked('land')).toEqual(['land']);
  pick('land', 'hold');
  expect(checked('land')).toEqual(['hold']);
  pick('land', 'hold');
  expect(checked('land')).toEqual(['hold']);

  // his own words alone answer an option question with every pick taken back, and the resolved line reads them
  pick('allow', 'numeric');
  pick('allow', 'ascii');
  send('allow', 'both, staged', 'Send as your own option');
  const alone = await waited();
  expect(alone).toMatchObject({ kind: 'answer', message: 'both, staged', question: 'allow' });
  expect(alone).not.toHaveProperty('picks');
  await run(['resolve', 'lints-canon', 'allow']);
  await until(
    () =>
      document.querySelector('.resolved summary')?.textContent ===
      '✓ Allow in canon · both, staged',
  );
  // a choice he sent no pick on is back on its ★s when the question is drawn anew
  expect(checked('allow')).toEqual(['numeric', 'ascii']);

  // hud back on the page
  document.body.append(host);
  // an Ask with an option picked and commented is a question, never that pick: his words alone, as an event of its own
  pick('land', 'hold');
  type(note('land', 'hold'), 'not yet');
  send('land', 'still there?');
  expect(await waitedBare()).toEqual({
    at: expect.any(String),
    kind: 'ask',
    message: 'still there?',
    question: 'land',
  });
  await until(() =>
    question('land').querySelector('.thread')?.textContent.includes('still there?'),
  );
  expect(question('land').querySelector('.thread')?.textContent).not.toContain('I want to look');

  // the question he last spoke on waits below the untouched ones; the agent's reply lifts it to the top, and neither move takes the pick, the comment or the words he has not sent
  await until(() => document.querySelector('.waiting + article')?.id === 'question-land');
  write('land', 'half a thought');
  expect(checked('land')).toEqual(['hold']);
  await run(['reply', 'lints-canon', 'land', 'on it']);
  const threads = await native.fetch(`${door}__hud/threads`);
  draw(host, parse(await threads.json(), list(fieldsOf)));
  await until(() => document.querySelector('main > article')?.id === 'question-land');
  expect(document.querySelector('.waiting')).toBeNull();
  expect([checked('land'), note('land', 'hold').value, box('land').value]).toEqual([
    ['hold'],
    'not yet',
    'half a thought',
  ]);

  // a pick-many question: picks toggle on and off, and Enter in a ticked option's comment presses its one ↵, which sends them all
  pick('allow', 'docs');
  pick('allow', 'docs');
  await until(() => question('allow').querySelectorAll('input:checked').length === 2);
  type(note('allow', 'ascii'), 'only these');
  press(note('allow', 'ascii'), 'Enter');
  expect(await waited()).toMatchObject({
    notes: { rules: { ascii: 'only these' } },
    picks: { rules: ['numeric', 'ascii'] },
  });
  await until(() =>
    question('allow')
      .querySelector('.thread')
      ?.textContent.includes('Allowed rules: default_numeric_fallback, non_ascii_literal'),
  );

  // a question with two choices: a pick-one's ↵ sends just that option and its comment, a pick-many's tall ↵ just that choice's picks, Send all every choice's picks with the message
  pick('attribute', 'drop');
  type(note('attribute', 'drop'), 'why keep it');
  buttonIn(question('attribute'), 'button[name=only][value="keep:drop"]').click();
  expect(await waitedBare()).toEqual({
    at: expect.any(String),
    kind: 'answer',
    notes: { keep: { drop: 'why keep it' } },
    picks: { keep: ['drop'] },
    question: 'attribute',
  });
  // a Send's buttons are disabled until hud has carried what it said; then the choice it answered stays drawn on its
  // pick, and the pick-many's ↵ waits on a tick
  // (the question is drawn anew as it moves to the agent's turn, so its buttons are found each time)
  function isIdle(): boolean {
    return !buttonIn(question('attribute'), 'button[value=ask]').disabled;
  }
  function tall(): HTMLButtonElement {
    return buttonIn(question('attribute'), '[aria-label="Send Where it applies"]');
  }
  await until(() => question('attribute').querySelector(':scope .thread li') !== null && isIdle());
  expect(question('attribute').querySelectorAll('fieldset')).toHaveLength(2);
  expect([checked('attribute'), tall().disabled]).toEqual([['drop'], true]);
  pick('attribute', 'tests');
  pick('attribute', 'canon');
  await until(() => checked('attribute').join(' ') === 'drop canon tests');
  tall().click();
  expect(await waitedBare()).toEqual({
    at: expect.any(String),
    kind: 'answer',
    picks: { where: ['canon', 'tests'] },
    question: 'attribute',
  });
  // every choice answered stays drawn, so Send all sends his words with its picks again; the comment went with its own ↵
  await until(isIdle);
  send('attribute', 'all of it', 'Send all');
  const all = await waited();
  expect(all).toMatchObject({
    message: 'all of it',
    picks: { keep: ['drop'], where: ['canon', 'tests'] },
  });
  expect(all).not.toHaveProperty('notes');

  // the daemon refuses: the question says why, and happy-dom logs the page's 400 as a browser would
  const refused = spyOn(console, 'error').mockReturnValue();
  send('else', ' ');
  await until(
    () =>
      question('else').querySelector('[role=alert]')?.textContent === 'not sent: write a question',
  );
  expect(refused.mock.calls.join('\n')).toContain('400 (Bad Request)');
  refused.mockRestore();

  // the agent's status arrives over show's socket, no reload
  await run(['status', 'lints-canon', 'decided: hold']);
  await until(() => document.querySelector('.tasks li')?.textContent === 'decided: hold');

  // he resolves a question himself: `show wait` hears it, and the question collapses to its line
  buttonIn(question('else'), 'button[value=resolve]').click();
  expect(await waited()).toMatchObject({ kind: 'resolve', question: 'else' });
  await until(() => document.querySelector('.resolved')?.textContent.includes('✓ Anything else?'));
  // every question is a task: checked once resolved, a link to it either way
  expect(
    ['else', 'land'].map((id) => find(document, `.tasks a[href="#question-${id}"]`).textContent),
  ).toEqual(['☑ Anything else?', '☐ jlg.io harness']);

  // a close reloads the page (as a new daemon version does)
  expect(reload).not.toHaveBeenCalled();
  await run(['close', 'lints-canon']);
  await until(() => reload.mock.calls.length > 0);

  // with the daemon gone, a Send says show is down, and happy-dom logs the refused connection
  const down = spyOn(console, 'error').mockReturnValue();
  await daemon.stop('test');
  send('land', 'anyone?');
  await until(
    () => question('land').querySelector('[role=alert]')?.textContent === 'not sent: show is down',
  );
  expect(down.mock.calls.join('\n')).toContain('ECONNREFUSED');
  down.mockRestore();

  // the page leaving stops following hud's element, which outlives it in the shell
  dispatchEvent(new Event('pagehide'));
  draw(host, []);
  await Bun.sleep(SETTLE_MS);
  expect(question('land').querySelector('.thread')).not.toBeNull();
});
