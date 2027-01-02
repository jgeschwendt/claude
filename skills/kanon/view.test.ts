// The kanon command over a small docs/ of its own: what each level prints, whole.
// kanon.ts, the entry, runs as a user runs it, over the docs beside it.
import { afterAll, expect, test } from 'bun:test';
import type { Io } from './passage.ts';
import { run } from './run.ts';

const fs = process.getBuiltinModule('node:fs');
const os = process.getBuiltinModule('node:os');
const root = fs.realpathSync(fs.mkdtempSync(`${os.tmpdir()}/kanon-view-`));
afterAll(() => {
  fs.rmSync(root, { recursive: true });
});

const MANY = 1041;
const PLACES = 41;
const STRONGEST = 3;
const structure = (id: string, family: string, more = {}): Record<string, unknown> => ({
  family,
  id,
  mechanism: `How ${id} works.`,
  name: `The ${id}`,
  sources: 1,
  strength: 1,
  take: `Do ${id}.`,
  works: ['A Work'],
  ...more,
});
const source = (find: string, place: string, more = {}): Record<string, unknown> => ({
  account: 'told',
  checked: 'read',
  find,
  place,
  work: 'A Work',
  ...more,
});
await Bun.write(
  `${root}/kanon.json`,
  JSON.stringify({
    choices: [
      {
        ask: 'Someone knocks: open?',
        decides: 'whether it can wait',
        from: 'A Work, Line 1',
        id: 'open-at-once',
        sides: [
          { guards: 'haste', ids: ['m1', 'oath'], says: 'Wait.' },
          { guards: 'delay', ids: ['m2'], says: 'Open.' },
        ],
      },
      {
        ask: 'The door stands open: go in?',
        id: 'go-in',
        reader: 'who asks',
        sides: [
          { guards: 'theft', ids: ['m3'], says: 'Go in.' },
          { guards: 'zeal', ids: ['m1'], says: 'Stay out.' },
        ],
      },
      {
        ask: 'Nobody speaks: begin?',
        id: 'begin',
        sides: [
          { guards: 'noise', ids: ['m3'], says: 'Keep still.' },
          { guards: 'silence', ids: ['m4'], says: 'Begin.' },
        ],
      },
    ],
    families: [
      { ask: 'Is it done?', id: 'en-done', question: 'ending' },
      { ask: 'Is it open?', id: 'en-open', question: 'ending' },
      { ask: 'How long?', id: 'en-open-wait', question: 'ending', under: 'en-open' },
      { ask: 'Many?', id: 'sh-many', question: 'shape' },
    ],
    questions: [
      { covers: 'closing', id: 'ending', question: 'When does it end?' },
      { covers: 'rings', id: 'shape', question: 'What shape?' },
      { covers: 'nothing yet', id: 'gate', question: 'May it pass?' },
    ],
    structures: [
      structure('bell', 'en-done', { was: ['old-bell'] }),
      structure('oath', 'en-open-wait', {
        alsoIn: ['en-done'],
        breaks: 'It binds.',
        core: { not: 'use bell.', problem: 'ending', when: 'nobody trusts it.' },
        strength: STRONGEST,
      }),
      ...Array.from({ length: MANY }, (_none, at) => structure(`m${at}`, 'sh-many')),
    ],
    texts: [
      { file: 'long/one', part: 'Part 1', whole: true, work: 'Long Work' },
      { file: 'long/two', part: 'Part 2', work: 'Long Work' },
      { file: 'other', work: 'Other' },
    ],
  }),
);
await Bun.write(
  `${root}/texts/long/one.json`,
  JSON.stringify({
    bell: [
      source('rung', 'Book 10', {
        also: ['Book 11, a gong', 'Book 12, a drum'],
        author: 'An Author',
        date: '1900',
        quote: 'the café bell',
      }),
      source('rung', 'Book 2', { scholar: 'Some doubt it.', simile: true, take: 'Ring once.' }),
    ],
    m0: Array.from({ length: PLACES }, (_none, at) => source(`f${at}`, `Line ${at}`)),
  }),
);
await Bun.write(
  `${root}/texts/searched.json`,
  JSON.stringify({ oath: [source('sworn', 'Act 1', { checked: 'recalled' })] }),
);

type Ran = { code: number; failed: string; out: string[] };
const ran = async (argv: string[], more: Partial<Io> = {}): Promise<Ran> => {
  let [failed, out] = ['', ''];
  const code = await run(argv, {
    docs: root,
    env: { HOME: root },
    now: 0,
    stderr: (text) => {
      failed += text;
    },
    stdout: (text) => {
      out += text;
    },
    ...more,
  });
  return { code, failed, out: out.split('\n').slice(0, -1) };
};
const kanon = async (...argv: string[]): Promise<Ran> => ran(argv);
const lines = async (...argv: string[]): Promise<string[]> => {
  const { out } = await kanon(...argv);
  return out;
};

test('alone, the questions with their counts', async () => {
  expect(await kanon()).toEqual({
    code: 0,
    failed: '',
    out: [
      'questions 3 · structures 1,043 · texts read whole 1',
      'id · structures · question (what it covers)',
      'ending · 2 · When does it end? (closing)',
      'shape · 1,041 · What shape? (rings)',
      'gate · 0 · May it pass? (nothing yet)',
      'next: kanon <question id>, two or three if the trouble sits under them · torn between two ways, kanon choices · for a word, kanon find <word>…',
    ],
  });
});

test('a question: its core, then its families, the parts of a split one under it', async () => {
  expect(await lines('ending')).toEqual([
    'ending · When does it end?',
    'core 1 · know these first',
    'oath · The oath · when: nobody trusts it. not: use bell.',
    'families 3 · id · structures · question',
    'en-done · 2 · Is it done?',
    'Is it open?',
    '  en-open-wait · 1 · How long?',
    'choices 0 · kanon choices ending',
    'next: kanon <structure or family id>',
  ]);
});

test('a family: its structures and those that visit it, strongest first; of a split one, its parts', async () => {
  expect(await lines('en-done')).toEqual([
    'en-done · in ending · Is it done?',
    'structures 2 · id: name. mechanism · strongest first',
    'oath: The oath. How oath works.',
    'bell: The bell. How bell works.',
    'choices 1 · id · what is to be chosen',
    'open-at-once · Someone knocks: open?',
    'next: kanon <structure id>',
  ]);
  expect(await lines('en-open')).toEqual([
    'en-open · in ending · Is it open?',
    'families 1 · id · structures · question',
    'en-open-wait · 1 · How long?',
    'next: kanon <family id>',
  ]);
});

test('families: every one on a page, under its question', async () => {
  expect(await lines('families')).toEqual([
    'families 4 · under 3 questions · id · structures · question',
    '',
    'ending · When does it end?',
    'en-done · 2 · Is it done?',
    'Is it open?',
    '  en-open-wait · 1 · How long?',
    '',
    'shape · What shape?',
    'sh-many · 1041 · Many?',
    '',
    'gate · May it pass?',
    '',
    'next: kanon <family id>…, every one that could hold an answer, in one call',
  ]);
});

test('several at once: each asked for once, and what one has printed is only counted in the next', async () => {
  expect(await lines('en-open-wait', 'en-done', 'en-done')).toEqual([
    'en-open-wait · in ending · How long?',
    'structures 1 · id: name. mechanism · strongest first',
    'oath: The oath. How oath works.',
    'choices 1 · id · what is to be chosen',
    'open-at-once · Someone knocks: open?',
    '',
    'en-done · in ending · Is it done?',
    'structures 2 · id: name. mechanism · strongest first',
    'bell: The bell. How bell works.',
    '… 3 more, printed above',
    'next: kanon <structure id>',
  ]);
  const { code, failed } = await kanon('bell', 'nope');
  expect({ code, failed }).toEqual({
    code: 1,
    failed:
      'kanon: nothing has the id nope; kanon find nope searches for it as a word, and for a problem in your own words start at kanon\n',
  });
});

test('all: how the whole is read, then each structure in one part and no other', async () => {
  expect(await lines('all')).toContain('next: kanon all --part 1/24');
  const OF = 7;
  const parts = await Promise.all(
    Array.from({ length: OF }, async (_none, at) => lines('all', '--part', `${at + 1}/${OF}`)),
  );
  expect(parts[0]?.slice(0, OF)).toEqual([
    'structures 149 of 1,043 · part 1 of 7 · id: name. mechanism take · by family',
    '',
    'Is it done?',
    'bell: The bell. How bell works. take: Do bell.',
    '',
    'How long?',
    'oath: The oath. How oath works. take: Do oath.',
  ]);
  expect(parts.map((part) => part.at(-1))).toContain('next: kanon all --part 7/7');
  expect(parts.at(-1)?.at(-1)).toBe('next: kanon <structure id>…');
  const read = parts.flat().filter((line) => line.includes(' take: '));
  expect(read).toHaveLength(MANY + 2);
  expect([...new Set(read)]).toEqual(read);
});

test.each(['0/3', '4/3', '1', 'x/y'])('there is no part %s', async (part) => {
  const { failed } = await kanon('all', '--part', part);
  expect(failed).toBe(`kanon: no part ${part}: --part 1/3 is the first of 3\n`);
});

test('a structure, by an older id too, and the command that opens one of its places', async () => {
  const bell = [
    'bell · strength 1 of 3 · in en-done: Is it done?',
    'The bell. How bell works.',
    'take: Do bell.',
    'breaks: nobody has written where; look for it before you lean on this',
    'sources 2 · find · work, place',
  ];
  expect(await lines('old-bell')).toEqual([
    ...bell,
    'rung · A Work, Book 10',
    'rung · A Work, Book 2 · simile',
    'next: kanon text rung --place "Book 10"',
    "each source's account and quote: kanon bell --full",
  ]);
  expect(await lines('bell', '--full')).toEqual([
    ...bell,
    '',
    'rung · A Work, Book 10 · An Author, 1900',
    'told',
    'quote: the café bell',
    'told also in: Book 11, a gong | Book 12, a drum',
    '',
    'rung · A Work, Book 2 · simile',
    'told',
    'scholar: Some doubt it.',
    'take: Ring once.',
    'next: kanon text rung --place "Book 10"',
  ]);
});

test('a structure in two families names both; one only read about has no text to open', async () => {
  expect(await lines('oath')).toEqual([
    'oath · strength 3 of 3 · in en-open-wait: How long?',
    'also in en-done: Is it done?',
    'The oath. How oath works.',
    'take: Do oath.',
    'breaks: It binds.',
    'core of ending, when: nobody trusts it. not: use bell.',
    'choice open-at-once · Someone knocks: open?',
    '  against it: Open. · m2',
    '  decides: whether it can wait',
    'sources 1 · find · work, place',
    'sworn · A Work, Act 1 · recalled',
    "each source's account and quote: kanon oath --full",
  ]);
});

const CHOICES = [
  'choices 3 · id · what is to be chosen',
  'open-at-once · Someone knocks: open?',
  'go-in · The door stands open: go in?',
  'begin · Nobody speaks: begin?',
];

test('choices: by question, those of one, and one whole, its structures strongest first', async () => {
  const [count = '', ...rows] = CHOICES;
  const page = [
    count,
    '',
    'shape · 3 · What shape?',
    ...rows,
    '',
    'next: kanon <choice id>…, for both sides and what decides',
  ];
  expect(await lines('choices')).toEqual(page);
  expect(await lines('choices', 'shape')).toEqual(page);
  expect(await lines('shape')).toContain('choices 3 · kanon choices shape');
  expect(await lines('choices', 'gate')).toContain('choices 0 · id · what is to be chosen');
  const { code, failed } = await kanon('choices', 'nope');
  expect({ code, failed }).toEqual({
    code: 1,
    failed: 'kanon: no question nope: kanon lists them\n',
  });
  expect(await lines('open-at-once')).toEqual([
    'open-at-once · Someone knocks: open?',
    'side: Wait.',
    '  guards against: haste',
    '  oath: The oath. take: Do oath.',
    '  m1: The m1. take: Do m1.',
    'side: Open.',
    '  guards against: delay',
    '  m2: The m2. take: Do m2.',
    'decides: whether it can wait',
    'shown in: A Work, Line 1',
    'next: kanon <structure id>, one from each side',
  ]);
  expect(await lines('go-in')).toContain(
    'decides: the texts leave it open; a reader suggests: who asks',
  );
  expect(await lines('begin')).toContain('decides: the texts leave it open');
});

test('a structure names the side it does not take; its family, the choices among its own', async () => {
  expect(await lines('m1')).toEqual([
    'm1 · strength 1 of 3 · in sh-many: Many?',
    'The m1. How m1 works.',
    'take: Do m1.',
    'breaks: nobody has written where; look for it before you lean on this',
    'choice open-at-once · Someone knocks: open?',
    '  against it: Open. · m2',
    '  decides: whether it can wait',
    'choice go-in · The door stands open: go in?',
    '  against it: Go in. · m3',
    '  decides: the texts leave it open; a reader suggests: who asks',
    'sources 0 · find · work, place',
    "each source's account and quote: kanon m1 --full",
  ]);
  const family = await lines('sh-many');
  expect(family.slice(-CHOICES.length - 1)).toEqual([...CHOICES, 'next: kanon <structure id>']);
  expect(await lines('find', 'delay')).toContain('open-at-once · Someone knocks: open? (a choice)');
});

test('a long list is cut, and says by how much and what shows the rest', async () => {
  expect(await lines('m0')).toContain('… 31 more · kanon m0 --full');
  expect(await lines('long/one')).toContain('… 3 more · kanon long/one --full');
  expect(await lines('find', 'WORKS')).toContain('… 1,003 more · kanon find WORKS --full');
  const all = await lines('find', 'works', '--full');
  expect(all.filter((line) => line.startsWith('…'))).toEqual([]);
  // every structure and a choice, each with its head, and the next step
  expect(all).toHaveLength(MANY + 2 + 2 + 2);
});

test('the texts, and one by its places in order', async () => {
  expect(await lines('texts')).toEqual([
    'texts 3 with a file of their own · read whole 1 · file · work',
    'long/one · Long Work, Part 1',
    'long/two · Long Work, Part 2 · only searched',
    'other · Other · only searched',
    'next: kanon <file>',
  ]);
  expect(await lines('long')).toEqual([
    'texts 2 with a file of their own · read whole 1 · file · work',
    'long/one · Long Work, Part 1',
    'long/two · Long Work, Part 2 · only searched',
    'next: kanon <file>',
  ]);
  expect(await lines('one')).toEqual(await lines('long/one'));
  expect(await lines('long/one', '--full')).toEqual([
    'long/one · Long Work · sources 43 · place · structure',
    'Book 2 · bell',
    'Book 10 · bell',
    ...Array.from({ length: PLACES }, (_none, at) => `Line ${at} · m0`),
    'next: kanon <structure id>',
  ]);
});

/**
the count line of a find, by where the words stand
*/
const counted = (query: string, [own, advice, told]: number[]): string =>
  `structures ${Number(own) + Number(advice) + Number(told)} with ${query} · ${own} in their own words, ${advice} in their advice, ${told} in a source · id · name · strongest first`;

test('find: every word, at the start of one, without case, accents or its ending, and where it stands', async () => {
  expect(await lines('find', 'oath')).toEqual([
    counted('oath', [1, 0, 0]),
    'oath · The oath',
    'next: kanon <id>',
  ]);
  expect(await lines('find', 'binding')).toEqual([
    counted('binding', [0, 1, 0]),
    'oath · The oath · in its advice',
    'next: kanon <id>',
  ]);
  expect(await lines('find', 'Cafe', 'bells')).toEqual([
    counted('Cafe bells', [0, 0, 1]),
    'bell · The bell · A Work, Book 10',
    'next: kanon <id>',
  ]);
  expect(await lines('find', 'gong')).toContain('bell · The bell · A Work, Book 10');
  expect(await lines('find', 'old-bell')).toContain('bell · The bell');
});

test('find: a phrase in quotes is its words, which may be spread over a structure and its sources', async () => {
  const told = await lines('find', "how the bell's works");
  expect(told[0]).toStartWith('these match every word, not what you mean');
  expect(told).toContain('bell · The bell');
  // the gong is in Book 10, the doubt in Book 2
  expect(await lines('find', 'gong', 'doubt')).toEqual([
    counted('gong doubt', [0, 0, 1]),
    'bell · The bell · A Work, Book 10',
    'next: kanon <id>',
  ]);
  // where one source has them, it is the one named
  expect(await lines('find', 'doubt', 'do')).toContain('bell · The bell · A Work, Book 2');
  const { code, failed } = await kanon('find', '—');
  expect(code).toBe(1);
  expect(failed).toStartWith('kanon: usage: ');
});

test('find names what asks with the words, and where no structure has them all, the count of each', async () => {
  expect(await lines('find', 'is', 'done')).toEqual([
    'questions, families and choices 1 with is done · id · structures · question',
    'en-done · 2 · Is it done?',
    counted('is done', [0, 0, 0]),
    'each word alone: is 0 · done 0',
    'next: kanon <id>',
  ]);
  expect(await lines('find', 'rings')).toContain('shape · 1,041 · What shape? (rings)');
  // one that was split counts what its parts hold
  expect(await lines('find', 'open')).toContain('en-open · 1 · Is it open?');
  expect(await lines('find', 'ath')).toEqual([
    counted('ath', [0, 0, 0]),
    'next: kanon families, every question on one page; an old text has no modern word',
  ]);
});

const state = `${root}/state`;
const PATHS = `${state}/kanon/paths.jsonl`;
const MINUTE = 60_000;
/**
a session's lookup: each id opened a minute after the last, '' for the questions themselves
*/
const walkedBy = async (session: string, ids: string[], from = 1): Promise<Ran[]> =>
  Array.fromAsync(ids.entries(), async ([at, id]) =>
    ran(id === '' ? [] : [id], {
      env: { CLAUDE_CODE_SESSION_ID: session, XDG_STATE_HOME: state },
      now: (from + at) * MINUTE,
    }),
  );
/**
what a question says of the lookups that began at it, to a reader who is no session
*/
const pointers = async (question: string): Promise<string[]> => {
  const { out } = await ran([question], { env: { XDG_STATE_HOME: state } });
  return out.filter((line) => /^(?:began|this)/u.test(line));
};

test('a question says where lookups that began there ended, once two sessions agree', async () => {
  await walkedBy('one', ['', 'gate', 'en-done', 'old-bell']);
  await walkedBy('one', ['', 'gate', 'bell']);
  expect(await pointers('gate')).toEqual([]);
  await walkedBy('two', ['gate', 'shape', 'm1', 'oath', 'long/one']);
  expect(await pointers('gate')).toEqual([
    'began here, ended under ending · 2 sessions · en-done, en-open-wait',
  ]);
  const { out } = await ran(['gate'], { env: { XDG_STATE_HOME: state } });
  expect(out.at(-1)).toBe('next: kanon <structure or family id>');
  expect(await Bun.file(PATHS).text()).toStartWith(
    '{"at":60000,"id":"kanon","session":"one"}\n{"at":120000,"id":"gate","session":"one"}\n',
  );
});

test('no pointer from a lookup that ended where it began, that opened no more, or that began after a pause', async () => {
  const PAUSED = 60;
  await Array.fromAsync(['three', 'four'], async (session) => {
    await walkedBy(session, ['ending', 'm1', 'bell']);
    await walkedBy(session, ['shape'], PAUSED);
    await walkedBy(session, ['bell'], PAUSED + PAUSED);
  });
  expect(await pointers('ending')).toEqual([]);
  expect(await pointers('shape')).toEqual([]);
});

test('the question most sessions ended under comes first', async () => {
  await walkedBy('three', ['', 'gate', 'm1']);
  await walkedBy('four', ['', 'gate', 'm2']);
  await walkedBy('five', ['', 'gate', 'm1']);
  await walkedBy('six', ['', 'gate', 'sh-many']);
  expect(await pointers('gate')).toEqual([
    'began here, ended under shape · 4 sessions · sh-many',
    'began here, ended under ending · 2 sessions · en-done, en-open-wait',
  ]);
});

const step = (at: number): string => `{"at":${at},"id":"bell","session":"old"}\n`;
test('a full record loses its older half; one that cannot be written says so and answers all the same', async () => {
  const MANY_STEPS = 30_000;
  await Bun.write(PATHS, Array.from({ length: MANY_STEPS }, (_none, at) => step(at)).join(''));
  await walkedBy('new', ['bell']);
  const kept = await Bun.file(PATHS).text();
  expect(kept).toStartWith(step(MANY_STEPS / 2));
  expect(kept).toEndWith('{"at":60000,"id":"bell","session":"new"}\n');
  const { code, out } = await ran(['gate'], {
    env: { CLAUDE_CODE_SESSION_ID: 'x', XDG_STATE_HOME: `${root}/kanon.json` },
  });
  expect(code).toBe(0);
  expect(out[0]).toBe('gate · May it pass?');
  expect(out.join('\n')).toMatch(/\nthis step was not kept: .+\nnext: .+$/u);
});

test('--help is the usage; a bad call fails with it', async () => {
  const { code, out } = await kanon('--help');
  expect({ code, first: out[0] }).toEqual({
    code: 0,
    first: 'usage: kanon                    the questions, with their counts',
  });
  const usage = `kanon: ${out.join('\n')}\n`;
  expect(await kanon('find')).toEqual({ code: 1, failed: usage, out: [] });
  expect(await kanon('--full')).toEqual({ code: 1, failed: usage, out: [] });
  expect(await kanon('nope')).toEqual({
    code: 1,
    failed:
      'kanon: nothing has the id nope; kanon find nope searches for it as a word, and for a problem in your own words start at kanon\n',
    out: [],
  });
});

test('a field the command does not know is refused, not hidden', async () => {
  const directory = `${root}/odd`;
  await Bun.write(
    `${directory}/kanon.json`,
    JSON.stringify({ families: [], more: 1, questions: [], structures: [], texts: [] }),
  );
  const { code, failed } = await ran([], { docs: directory });
  expect(code).toBe(1);
  expect(failed).toContain('more');
});

test('kanon.ts reads the docs beside it', async () => {
  const entry = Bun.spawn([process.execPath, `${import.meta.dir}/kanon.ts`], {
    env: { HOME: root },
    stdout: 'pipe',
  });
  const out = new Response(entry.stdout);
  expect(await out.text()).toStartWith('questions ');
  expect(await entry.exited).toBe(0);
  const bad = Bun.spawn([process.execPath, `${import.meta.dir}/kanon.ts`, 'nope'], {
    env: { HOME: root },
    stderr: 'pipe',
  });
  const refused = new Response(bad.stderr);
  expect(await refused.text()).toStartWith('kanon: nothing has the id nope;');
  expect(await bad.exited).toBe(1);
});
