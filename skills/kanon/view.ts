// What each level of kanōn prints, as lines: its count and fields first, long lists cut with how much was cut, and last
// the command that most often follows (skills/agent-cli).
import { choiceRow, choicesBy, choicesOf, otherSides } from './choice.ts';
import type { Family, Index, Question, Shown, Structure, Text } from './corpus.ts';

/**
what a view shows beside the index: the sources read for it, and whether its long lists stand whole
*/
type Sight = { isFull: boolean; sources: Shown[] };
/**
the `part`th of `of` parts, counted from 1
*/
type Part = { of: number; part: number };

const FOUND = 40;
const SOURCES = 10;

const numbers = new Intl.NumberFormat('en-US');
const places = new Intl.Collator('en', { numeric: true });

/**
the rows, or where `most` is passed so many of them, then how many were left out and what shows them
*/
const cut = (rows: string[], most: number, command: string): string[] =>
  rows.length > most
    ? [...rows.slice(0, most), `… ${numbers.format(rows.length - most)} more · ${command} --full`]
    : rows;

/**
the structures a family shows, strongest first: its own and those that visit it; of a split one, its parts'
*/
const membersOf = ({ families, structures }: Index, { id }: Family): Structure[] => {
  const parts = families.filter(({ under }) => under === id).map((part) => part.id);
  const ids = new Set([id, ...parts]);
  return structures
    .filter(({ alsoIn = [], family }) => [family, ...alsoIn].some((each) => ids.has(each)))
    .toSorted((one, two) => two.strength - one.strength);
};
const familyRow = (index: Index, family: Family): string =>
  `${family.id} · ${membersOf(index, family).length} · ${family.ask}`;

const wholeOf = ({ texts }: Index): number => texts.filter(({ whole }) => whole === true).length;

/**
a question with how many structures are at home under it
*/
const allRow = ({ families, structures }: Index, { covers, id, question }: Question): string => {
  const own = new Set(families.filter((family) => family.question === id).map((each) => each.id));
  const count = structures.filter(({ family }) => own.has(family)).length;
  return `${id} · ${numbers.format(count)} · ${question} (${covers})`;
};
const allView = (index: Index): string[] => [
  `questions ${index.questions.length} · structures ${numbers.format(index.structures.length)} · texts read whole ${wholeOf(index)}`,
  'id · structures · question (what it covers)',
  ...index.questions.map((question) => allRow(index, question)),
  'next: kanon <question id>, two or three if the trouble sits under them · torn between two ways, kanon choices · for a word, kanon find <word>…',
];

/**
a question's families, the parts of a split one under what they share
*/
const familyRows = (index: Index, id: string): string[] => {
  const families = index.families.filter((family) => family.question === id);
  return families
    .filter(({ under }) => under === undefined)
    .map((top) => {
      const parts = families.filter(({ under }) => under === top.id);
      return parts.length > 0
        ? `${top.ask}\n${parts.map((part) => `  ${familyRow(index, part)}`).join('\n')}`
        : familyRow(index, top);
    });
};

/**
every family there is, on one page
*/
const familiesView = (index: Index): string[] => [
  `families ${index.families.length} · under ${index.questions.length} questions · id · structures · question`,
  ...index.questions.map(
    ({ id, question }) => `\n${[`${id} · ${question}`, ...familyRows(index, id)].join('\n')}`,
  ),
  '',
  'next: kanon <family id>…, every one that could hold an answer, in one call',
];

const questionView = (index: Index, { id, question }: Question): string[] => {
  const core = index.structures.filter((each) => each.core?.problem === id);
  const families = index.families.filter((family) => family.question === id);
  return [
    `${id} · ${question}`,
    `core ${core.length} · know these first`,
    ...core.map(
      (each) => `${each.id} · ${each.name} · when: ${each.core?.when} not: ${each.core?.not}`,
    ),
    `families ${families.length} · id · structures · question`,
    ...familyRows(index, id),
    `choices ${choicesBy(index).get(id)?.length ?? 0} · kanon choices ${id}`,
    'next: kanon <structure or family id>',
  ];
};

const PARTS = 24;
const wholeRow = ({ id, mechanism, name, take }: Structure): string =>
  `${id}: ${name}. ${mechanism} take: ${take}`;
/**
the whole of it to be read, one part of `of`, by family, each structure once with what it does and what to do
*/
const partView = ({ families, structures }: Index, { of, part }: Part): string[] => {
  const byFamily = Map.groupBy(structures, ({ family }) => family);
  const ordered = families.flatMap(({ id }) => byFamily.get(id) ?? []);
  const from = Math.floor(((part - 1) * ordered.length) / of);
  const mine = ordered.slice(from, Math.floor((part * ordered.length) / of));
  const asks = new Map(families.map(({ ask, id }) => [id, ask]));
  return [
    `structures ${numbers.format(mine.length)} of ${numbers.format(ordered.length)} · part ${part} of ${of} · id: name. mechanism take · by family`,
    ...[...Map.groupBy(mine, ({ family }) => family)].map(
      ([id, own]) => `\n${asks.get(id)}\n${own.map((each) => wholeRow(each)).join('\n')}`,
    ),
    '',
    part < of ? `next: kanon all --part ${part + 1}/${of}` : 'next: kanon <structure id>…',
  ];
};

/**
how the whole is read
*/
const wholeView = ({ structures }: Index): string[] => [
  `structures ${numbers.format(structures.length)} · all of them take about 1,070,000 tokens to read, a part of ${PARTS} about 45,000`,
  'a reader misses some of what fits; two who do not see each other’s list miss about one in 25',
  `next: kanon all --part 1/${PARTS}`,
];

/**
a family's structures; of one that was split, its parts
*/
const familyView = (index: Index, family: Family): string[] => {
  const parts = index.families.filter(({ under }) => under === family.id);
  const members = membersOf(index, family);
  const choices = choicesOf(
    index,
    members.map(({ id }) => id),
  );
  const body =
    parts.length > 0
      ? [
          `families ${parts.length} · id · structures · question`,
          ...parts.map((part) => familyRow(index, part)),
          'next: kanon <family id>',
        ]
      : [
          `structures ${members.length} · id: name. mechanism · strongest first`,
          ...members.map(({ id, mechanism, name }) => `${id}: ${name}. ${mechanism}`),
          ...(choices.length > 0 ? [`choices ${choices.length} · id · what is to be chosen`] : []),
          ...choices.map((choice) => choiceRow(choice)),
          'next: kanon <structure id>',
        ];
  return [`${family.id} · in ${family.question} · ${family.ask}`, ...body];
};

/**
what makes a source weaker than one whose passage was read: only a likeness, read in part, or known from memory
*/
const MARKS = new Set(['simile', 'part', 'recalled']);
const sourceRow = ({ checked, find, place, simile, work }: Shown): string => {
  const marks = [simile === true ? 'simile' : '', checked].filter((mark) => MARKS.has(mark));
  return [find, `${work}, ${place}`, ...marks].join(' · ');
};
const sourceBlock = (source: Shown): string[] => {
  const { account, also, author, date, quote, scholar, take } = source;
  const by = [author, date].filter((each) => each !== undefined).join(', ');
  return [
    '',
    `${sourceRow(source)}${by === '' ? '' : ` · ${by}`}`,
    account,
    ...Object.entries({ quote, scholar, take, 'told also in': also?.join(' | ') })
      .filter(([, text]) => text !== undefined)
      .map(([label, text]) => `${label}: ${text}`),
  ];
};
/**
the command that opens the first source with a text to open; a find with several places needs its place
*/
const opening = (sources: Shown[]): string[] =>
  sources
    .filter(({ checked }) => checked !== 'recalled')
    .slice(0, 1)
    .map(({ find, place }) => {
      const same = sources.filter((source) => source.find === find);
      return `next: kanon text ${find}${same.length > 1 ? ` --place ${JSON.stringify(place)}` : ''}`;
    });

const structureView = (
  index: Index,
  { alsoIn = [], breaks, core, family, id, mechanism, name, strength, take }: Structure,
  { isFull, sources }: Sight,
): string[] => {
  const asks = new Map(index.families.map((each) => [each.id, each.ask]));
  const own = sources.filter(({ structure }) => structure === id);
  const rows = own.map((source) => sourceRow(source));
  return [
    `${id} · strength ${strength} of 3 · in ${family}: ${asks.get(family)}`,
    ...alsoIn.map((other) => `also in ${other}: ${asks.get(other)}`),
    `${name}. ${mechanism}`,
    `take: ${take}`,
    `breaks: ${breaks ?? 'nobody has written where; look for it before you lean on this'}`,
    ...(core === undefined ? [] : [`core of ${core.problem}, when: ${core.when} not: ${core.not}`]),
    ...otherSides(index, id),
    `sources ${own.length} · find · work, place`,
    ...(isFull ? own.flatMap((source) => sourceBlock(source)) : cut(rows, SOURCES, `kanon ${id}`)),
    ...opening(own),
    ...(isFull ? [] : [`each source's account and quote: kanon ${id} --full`]),
  ];
};

const textsView = (index: Index): string[] => [
  `texts ${index.texts.length} with a file of their own · read whole ${wholeOf(index)} · file · work`,
  ...index.texts.map(({ file, part, whole, work }) => {
    const title = part === undefined ? work : `${work}, ${part}`;
    return `${file} · ${title}${whole === true ? '' : ' · only searched'}`;
  }),
  'next: kanon <file>',
];

const textView = ({ file, work }: Text, { isFull, sources }: Sight): string[] => {
  const rows = sources
    .map(({ place, structure }) => `${place} · ${structure}`)
    .toSorted((one, two) => places.compare(one, two));
  return [
    `${file} · ${work} · sources ${rows.length} · place · structure`,
    ...(isFull ? rows : cut(rows, FOUND, `kanon ${file}`)),
    'next: kanon <structure id>',
  ];
};

export {
  allRow,
  allView,
  cut,
  familiesView,
  familyRow,
  familyView,
  FOUND,
  numbers,
  type Part,
  partView,
  questionView,
  type Sight,
  structureView,
  textView,
  textsView,
  wholeView,
};
