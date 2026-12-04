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
Object.assign(Bun.env, { SHOW_NO_BROWSER: '1', XDG_STATE_HOME: mkdtempSync('/tmp/show-') });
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
poll until `found` holds: React and the sockets settle on their own schedule
*/
async function until(found: () => boolean | undefined, tries = 0): Promise<void> {
  if (found() === true) {
    return;
  }
  expect(tries).toBeLessThan(TRIES);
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
        id: 'thread-duo',
        messages: [
          { at: AT, author: 'user', text: 'first: Zed' },
          { at: AT, author: 'agent', edited: AT, text: 'On it.' },
          { at: AT, author: 'user', text: 'hm' },
        ],
        page: '/lints-canon',
        selector: '#question-duo',
        status: 'open',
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
function write(id: string, message: string): void {
  find(question(id), 'textarea', HTMLTextAreaElement).value = message;
}
function send(id: string, message: string, choice?: string): void {
  if (choice !== undefined) {
    pick(id, choice);
  }
  write(id, message);
  buttonIn(question(id), 'button[value=answer]').click();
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
  // a ticked pick-many option opens its comment too, but no ↵ of its own: its choice keeps the one tall ↵, set over
  // the options' rows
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

test('an answered choice folds into its line: Edit reopens it there on its picks, Cancel puts them back, a Send rewrites the line', async () => {
  const posted = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(accept, { preconnect: fetch.preconnect }),
  );
  // a <hud-link> that takes an edit and hands the thread back with the line rewritten
  const host = document.createElement('hud-link');
  const heard: unknown[] = [];
  for (const name of ['edit', 'open', 'reply']) {
    host.addEventListener(`hud:${name}`, (event) => {
      const detail = parse(Reflect.get(event, 'detail'), fieldsOf);
      heard.push([name, detail]);
      const messages = [{ at: AT, author: 'user', text: detail['text'] }];
      const threads = [{ ...ANSWERED.preset?.['duo']?.thread, messages }];
      host.dispatchEvent(new CustomEvent('hud:threads', { detail: { threads } }));
    });
  }
  const unmount = mount(ANSWERED);
  document.body.append(host);
  const lines = [...question('duo').querySelectorAll(':scope .thread li')];
  const [line] = lines;
  function shown(): unknown[] {
    return [
      lines.map((each) => each.querySelector('.edit')?.textContent),
      [...question('duo').querySelectorAll('fieldset')].map(
        (each) => each.closest('li, form')?.tagName,
      ),
      checked('duo'),
      buttonIn(question('duo'), '[aria-label="Send all"]').disabled,
    ];
  }
  /**
  press the line's Edit, or its Cancel, drawn at once
  */
  function toggle(): void {
    flushSync(() => {
      buttonIn(question('duo'), '.thread .edit').click();
    });
  }
  // the pick-one he answered is in its line, behind an Edit; the agent's line and his words alone have none
  expect(lines.map((each) => each.textContent.replace(/\d\d:\d\d/u, '00:00'))).toEqual([
    'you · 00:00Editfirst: Zed',
    'agent · 00:00 · editedOn it.',
    'you · 00:00hm',
  ]);
  const folded = [['Edit', undefined, undefined], ['FORM'], [], true];
  expect(shown()).toEqual(folded);
  // Edit draws the choice in the line's place on the picks it said, and Cancel goes back to the picks before
  toggle();
  const reopened = [['Cancel', undefined, undefined], ['LI', 'FORM'], ['zed'], false];
  expect(shown()).toEqual(reopened);
  expect(line?.textContent).not.toContain('first: Zed');
  pick('duo', 'why');
  toggle();
  expect(shown()).toEqual(folded);
  // sent from the line, the answer is recorded and hud rewrites that message: no new one is said
  toggle();
  expect(shown()).toEqual(reopened);
  buttonIn(question('duo'), 'li button[value="first:why"]').click();
  await until(() => line?.querySelector('.edit')?.textContent === 'Edit');
  expect(heard).toEqual([['edit', { id: 'thread-duo', index: 0, text: 'first: Why' }]]);
  expect(bodiesOf(posted.mock.calls)).toEqual([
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

test('Enter and ↵ send the picked option with its comment, and Ask no draft of an unpicked one', async () => {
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
  for (const key of ['a', 'Enter']) {
    note('land', 'hold').dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key }),
    );
  }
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
  type(note('land', 'land'), 'a draft');
  send('land', 'look first', 'hold');
  expect(await body(THREE)).toEqual({
    message: 'look first',
    notes: {},
    picks: { land: ['hold'] },
    question: 'land',
  });
  await until(() => resets === THREE);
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
  await import('./client.tsx');
  await until(() => Object.keys(question('land')).some((key) => key.startsWith('__react')));

  // a pick-one choice has a ↵ on every option, a pick-many one a single ↵ beside its options; either way the message
  // box and Resolve, and with two choices one Send for all of them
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

  // no <hud-link> yet: a Send records the answer and says nothing
  send('else', 'no hud here');
  expect(await waited()).toMatchObject({
    message: 'no hud here',
    question: 'else',
  });
  await until(() => question('else').textContent?.includes('send again any time'));

  // the lean is chosen from the start; a tap moves a pick-one's pick, and a second leaves it
  expect(checked('land')).toEqual(['land']);
  for (const value of ['hold', 'hold']) {
    pick('land', value);
    expect(checked('land')).toEqual([value]);
  }

  // his own words alone answer an option question with every pick taken back, and the resolved line reads them
  for (const value of ['numeric', 'ascii']) {
    pick('allow', value);
  }
  send('allow', 'both, staged');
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

  // a <hud-link> that sends what the page says over hud's socket as the owner, and hands the threads back
  const host = document.createElement('hud-link');
  document.body.append(host);
  const door = url.replace('lints-canon', '');
  function draw(threads: object[]): void {
    host.dispatchEvent(new CustomEvent('hud:threads', { bubbles: true, detail: { threads } }));
  }
  async function relay(name: 'open' | 'reply', detail: unknown): Promise<void> {
    draw(await speak(door, { ...parse(detail, fieldsOf), name, page: location.pathname }));
  }
  for (const name of ['open', 'reply'] as const) {
    host.addEventListener(`hud:${name}`, (event) => {
      void relay(name, Reflect.get(event, 'detail'));
    });
  }
  send('land', 'look first', 'hold');
  expect(await waited()).toMatchObject({
    message: 'look first',
    picks: { land: ['hold'] },
    question: 'land',
  });
  await until(() =>
    question('land')
      .querySelector('.thread')
      ?.textContent?.includes('land: hold, I want to look — look first'),
  );
  send('land', 'still there?');
  expect(await waited()).toMatchObject({ message: 'still there?' });
  await until(() => question('land').querySelectorAll(':scope .thread li').length === 2);
  // the choice he answered is folded into its line, which alone carries an Edit
  expect(question('land').querySelector('fieldset')).toBeNull();
  expect(
    [...question('land').querySelectorAll(':scope .thread li')].map(
      (line) => line.querySelector('.edit')?.textContent,
    ),
  ).toEqual(['Edit', undefined]);

  // the question he last spoke on waits below the untouched ones; the agent's reply lifts it to the top
  expect(document.querySelector('.waiting article')?.id).toBe('question-land');
  await run(['reply', 'lints-canon', 'land', 'on it']);
  const threads = await native.fetch(`${door}__hud/threads`);
  draw(parse(await threads.json(), list(fieldsOf)));
  await until(() => document.querySelector('main > article')?.id === 'question-land');
  expect(document.querySelector('.waiting')).toBeNull();

  // a pick-many question: picks toggle on and off, and Enter in a ticked option's comment presses its one ↵, which
  // sends them all
  for (const value of ['docs', 'docs']) {
    inputIn(question('allow'), `input[value=${value}]`).click();
  }
  await until(() => question('allow').querySelectorAll('input:checked').length === 2);
  type(note('allow', 'ascii'), 'only these');
  note('allow', 'ascii').dispatchEvent(
    new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter' }),
  );
  expect(await waited()).toMatchObject({
    notes: { rules: { ascii: 'only these' } },
    picks: { rules: ['numeric', 'ascii'] },
  });
  await until(() =>
    question('allow')
      .querySelector('.thread')
      ?.textContent?.includes('Allowed rules: default_numeric_fallback, non_ascii_literal'),
  );

  // a question with two choices: a pick-one's ↵ sends just that option and its comment, a pick-many's tall ↵ just that
  // choice's picks, Ask every choice's picks with the message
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
  // a Send's buttons are disabled until hud has carried what it said; then the choice it answered is folded away, and
  // the pick-many's ↵ waits on a tick
  // (the question is drawn anew as it moves to the agent's turn, so its buttons are found each time)
  function isIdle(): boolean {
    return !buttonIn(question('attribute'), 'button[value=answer]').disabled;
  }
  function tall(): HTMLButtonElement {
    return buttonIn(question('attribute'), '[aria-label="Send Where it applies"]');
  }
  await until(() => question('attribute').querySelector(':scope .thread li') !== null && isIdle());
  expect(question('attribute').querySelectorAll('fieldset')).toHaveLength(1);
  expect(tall().disabled).toBe(true);
  for (const value of ['tests', 'canon']) {
    inputIn(question('attribute'), `input[value=${value}]`).click();
  }
  await until(() => question('attribute').querySelectorAll('input:checked').length === 2);
  tall().click();
  expect(await waitedBare()).toEqual({
    at: expect.any(String),
    kind: 'answer',
    picks: { where: ['canon', 'tests'] },
    question: 'attribute',
  });
  // every choice answered, Ask sends his words alone: the picks and the comment went with their own ↵
  await until(() => question('attribute').querySelector('fieldset') === null && isIdle());
  send('attribute', 'all of it');
  const all = await waited();
  expect(all).toMatchObject({ message: 'all of it' });
  expect(all).not.toHaveProperty('notes');
  expect(all).not.toHaveProperty('picks');

  // the daemon refuses: the question says why
  send('else', ' ');
  await until(
    () =>
      question('else').querySelector('[role=alert]')?.textContent === 'not sent: write a message',
  );

  // the agent's status arrives over show's socket, no reload
  await run(['status', 'lints-canon', 'decided: hold']);
  await until(() => document.querySelector('.tasks li')?.textContent === 'decided: hold');

  // he resolves a question himself: `show wait` hears it, and the question collapses to its line
  buttonIn(question('else'), 'button[value=resolve]').click();
  expect(await waited()).toMatchObject({ kind: 'resolve', question: 'else' });
  await until(() => document.querySelector('.resolved')?.textContent?.includes('✓ Anything else?'));
  // every question is a task: checked once resolved, a link to it either way
  expect(
    ['else', 'land'].map((id) => find(document, `.tasks a[href="#question-${id}"]`).textContent),
  ).toEqual(['☑ Anything else?', '☐ jlg.io harness']);

  // a close reloads the page (as a new daemon version does)
  expect(reload).not.toHaveBeenCalled();
  await run(['close', 'lints-canon']);
  await until(() => reload.mock.calls.length > 0);

  // with the daemon gone, a Send says show is down
  await daemon.stop('test');
  send('land', 'anyone?');
  await until(
    () => question('land').querySelector('[role=alert]')?.textContent === 'not sent: show is down',
  );
});
