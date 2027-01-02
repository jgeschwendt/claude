// run(argv, io): the kanon command. The first word is a verb, or the id of whatever is to be opened. Resolves 0, or 1 with
// what failed on stderr.
import { choiceView, choicesView } from './choice.ts';
import { type Index, type Structure, type Text, indexOf, sourcesOf } from './corpus.ts';
import { findView, wordsOf } from './find.ts';
import { type Io, messageOf, passageOf } from './passage.ts';
import { START, walk } from './paths.ts';
import {
  allView,
  familiesView,
  familyView,
  partView,
  questionView,
  structureView,
  textView,
  textsView,
  wholeView,
} from './view.ts';

type Verb = (argv: string[], io: Io) => Promise<string[]> | string[];

const { parseArgs } = process.getBuiltinModule('node:util');

const USAGE = `usage: kanon                    the questions, with their counts
       kanon <id>… [--full]     a question, a family, a choice, a structure or a text, or several
       kanon families           every family's question, on one page
       kanon choices [question]   every choice between two ways, or one question's
       kanon all [--part <n>/<of>]   every structure, a part at a time
       kanon find <word>… [--full]
       kanon text <find> [--place <text>] [--around <lines>] [--whole]
       kanon texts`;
const FULL = { full: { default: false, type: 'boolean' } } as const;
const PART = { part: { type: 'string' } } as const;
const TEXT = {
  around: { default: '15', type: 'string' },
  place: { default: '', type: 'string' },
  whole: { default: false, type: 'boolean' },
} as const;

const isCalled = ({ id, was = [] }: Structure, asked: string): boolean =>
  [id, ...was].includes(asked);

/**
a view with what its own step adds, above the next command
*/
const walked = async (view: string[], opened: Parameters<typeof walk>[0]): Promise<string[]> =>
  view.toSpliced(-1, 0, ...(await walk(opened)));

/**
the text of this name, or those a part of whose name it is: `job` is bible/job, `bible` every book of it
*/
const textsAt = ({ texts }: Index, name: string): Text[] =>
  texts.filter(({ file }) => [file, ...file.split('/')].includes(name));

/**
whatever has this id, or had it before
*/
const viewOf = async (
  id: string,
  { index, io, isFull }: { index: Index; io: Io; isFull: boolean },
): Promise<string[]> => {
  const sight = async (file?: string): Promise<Parameters<typeof textView>[1]> => ({
    isFull,
    sources: await sourcesOf(io.docs, file),
  });
  const [view] = [
    ...index.questions
      .filter((question) => question.id === id)
      .map((question) => (): string[] => questionView(index, question)),
    ...index.families
      .filter((family) => family.id === id)
      .map((family) => (): string[] => familyView(index, family)),
    ...index.choices
      .filter((choice) => choice.id === id)
      .map((choice) => (): string[] => choiceView(index, choice)),
    ...index.structures
      .filter((structure) => isCalled(structure, id))
      .map(
        (structure) => async (): Promise<string[]> =>
          structureView(index, structure, await sight()),
      ),
    ...textsAt(index, id).map(
      (each, _at, texts) => async (): Promise<string[]> =>
        texts.length > 1 ? textsView({ ...index, texts }) : textView(each, await sight(each.file)),
    ),
  ];
  if (view === undefined) {
    throw new Error(
      `nothing has the id ${id}; kanon find ${id} searches for it as a word, and for a problem in your own words start at kanon`,
    );
  }
  return walked(await view(), { id, index, io });
};

/**
several views as one: what an earlier one printed is not printed again but counted, and the last names the next command
*/
const joined = (views: string[][]): string[] => {
  const seen = new Set<string>();
  return views.flatMap((view, at) => {
    const body = at < views.length - 1 ? [...view.slice(0, -1), ''] : view;
    const fresh = body.filter((line) => line === '' || !seen.has(line));
    const again = body.length - fresh.length;
    for (const line of body) {
      seen.add(line);
    }
    const note = again > 0 ? [`… ${again} more, printed above`] : [];
    return [...fresh.slice(0, -1), ...note, ...fresh.slice(-1)];
  });
};

const open: Verb = async (argv, io) => {
  const { positionals, values } = parseArgs({ allowPositionals: true, args: argv, options: FULL });
  if (positionals.length === 0) {
    throw new Error(USAGE);
  }
  const index = await indexOf(io.docs);
  const ids = [...new Set(positionals)].values();
  return joined(
    await Array.fromAsync(ids, async (id) => viewOf(id, { index, io, isFull: values.full })),
  );
};

/**
the whole reference to be read, a part at a time; without a part, how
*/
const all: Verb = async (argv, { docs: directory }) => {
  const { values } = parseArgs({ args: argv, options: PART });
  const index = await indexOf(directory);
  if (values.part === undefined) {
    return wholeView(index);
  }
  const [part = 0, of = 0] = /^\d{1,3}\/\d{1,3}$/u.test(values.part)
    ? values.part.split('/').map(Number)
    : [];
  if (part < 1 || part > of) {
    throw new Error(`no part ${values.part}: --part 1/3 is the first of 3`);
  }
  return partView(index, { of, part });
};

const find: Verb = async (argv, { docs: directory }) => {
  const { positionals, values } = parseArgs({ allowPositionals: true, args: argv, options: FULL });
  const words = wordsOf(positionals);
  if (words.length === 0) {
    throw new Error(USAGE);
  }
  const sources = await sourcesOf(directory);
  return findView(await indexOf(directory), words, { isFull: values.full, sources });
};

const text: Verb = async (argv, io) => {
  const { positionals, values } = parseArgs({ allowPositionals: true, args: argv, options: TEXT });
  const [source, ...extra] = positionals;
  if (source === undefined || extra.length > 0 || !/^\d{1,4}$/u.test(values.around)) {
    throw new Error(USAGE);
  }
  return passageOf(source, { ...values, around: Number(values.around) }, io);
};

const VERBS: Record<string, Verb> = {
  '--help': () => [USAGE],
  all,
  'choices': async ([question], io) => choicesView(await indexOf(io.docs), question),
  'families': async (_argv, io) => familiesView(await indexOf(io.docs)),
  find,
  text,
  'texts': async (_argv, io) => textsView(await indexOf(io.docs)),
};
const answer: Verb = async (argv, io) => {
  const [first, ...rest] = argv;
  if (first === undefined) {
    const index = await indexOf(io.docs);
    return walked(allView(index), { id: START, index, io });
  }
  const verb = Object.hasOwn(VERBS, first) ? VERBS[first] : undefined;
  return verb === undefined ? open(argv, io) : verb(rest, io);
};

const run = async (argv: string[], io: Io): Promise<number> => {
  try {
    const lines = await answer(argv, io);
    io.stdout(`${lines.join('\n')}\n`);
    return 0;
  } catch (error) {
    io.stderr(`kanon: ${messageOf(error)}\n`);
    return 1;
  }
};

export { run };
