// kanon find: the questions, families and choices with every word given, then the structures, by where the words stand: in
// what a structure is, in the advice it gives, or in what one of its sources tells. No text of docs/ is passed over, so a
// 0 is true.
import { choiceRow } from './choice.ts';
import type { Choice, Index, Shown, Structure } from './corpus.ts';
import { FOUND, type Sight, allRow, cut, familyRow, numbers } from './view.ts';

type IsIn = (...texts: (string | undefined)[]) => boolean;

/**
lower case and without accents, so `kanon` finds `kanōn`
*/
const plain = (text: string): string =>
  text.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase();
const START = /(?<![\p{L}\p{N}])/u;
/**
an ending left off, where four letters stay: `reviews` finds `review`, `merging` finds `merged`
*/
const ENDING = /(?<=^.{4,})(?:ies|(?<=[sxz]|[cs]h)es|s|ed|ing)$/u;

/**
whether every word stands in the texts, each at the start of a word there
*/
const wanting = (words: string[]): IsIn => {
  const wanted = words.map(
    (word) => new RegExp(START.source + RegExp.escape(plain(word).replace(ENDING, '')), 'u'),
  );
  return (...texts) => {
    const text = plain(texts.join(' '));
    return wanted.every((word) => word.test(text));
  };
};

type Texts = (string | undefined)[];
const ownOf = ({ id, mechanism, name, was = [] }: Structure): Texts => [
  id,
  ...was,
  name,
  mechanism,
];
const adviceOf = ({ breaks, core, take }: Structure): Texts => [
  take,
  breaks,
  core?.when,
  core?.not,
];
const chosenIn = ({ ask, decides, from, id, reader, sides }: Choice): Texts => [
  id,
  ask,
  decides,
  reader,
  from,
  ...sides.flatMap(({ guards, says }) => [says, guards]),
];
const toldIn = (source: Shown): Texts => {
  const { account, also = [], author, date, find, place, quote, scholar, take, work } = source;
  return [find, work, author, date, place, account, quote, scholar, take, ...also];
};

const TIERS = ['own', 'advice', 'source'] as const;
type Placed = { row: string; tier: (typeof TIERS)[number] | 'none' };
/**
a structure's row, and where the words stand: in its own, with its advice, or with its sources
*/
const placedBy = (isIn: IsIn, structure: Structure, sources: Shown[]): Placed => {
  const all = [...ownOf(structure), ...adviceOf(structure)];
  const row = `${structure.id} · ${structure.name}`;
  if (isIn(...ownOf(structure))) {
    return { row, tier: 'own' };
  }
  if (isIn(...all)) {
    return { row: `${row} · in its advice`, tier: 'advice' };
  }
  if (!isIn(...all, ...sources.flatMap((source) => toldIn(source)))) {
    return { row, tier: 'none' };
  }
  // the source named has the words; where they are spread over several, it is the first
  const [first] = [...sources.filter((source) => isIn(...all, ...toldIn(source))), ...sources];
  return { row: `${row} · ${first?.work}, ${first?.place}`, tier: 'source' };
};

/**
the structures with the words, by where they stand, each tier strongest first
*/
const tiersOf = ({ structures }: Index, sources: Shown[], isIn: IsIn): string[][] => {
  const told = Map.groupBy(sources, ({ structure }) => structure);
  const placed = structures
    .toSorted((one, two) => two.strength - one.strength)
    .map((structure) => placedBy(isIn, structure, told.get(structure.id) ?? []));
  const byTier = Map.groupBy(placed, ({ tier }) => tier);
  return TIERS.map((tier) => (byTier.get(tier) ?? []).map(({ row }) => row));
};

/**
the words of whatever was asked, a phrase in quotes too, a possessive as its owner
*/
const wordsOf = (asked: string[]): string[] =>
  asked
    .join(' ')
    .normalize('NFC')
    .replaceAll(/['’]s(?!\p{L})/gu, '')
    .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

/**
so many words are a problem told, which few texts answer in the same ones
*/
const SENTENCE = 4;

const findView = (index: Index, words: string[], { isFull, sources }: Sight): string[] => {
  const isIn = wanting(words);
  const asking = [
    ...index.questions
      .filter(({ covers, id, question }) => isIn(id, question, covers))
      .map((question) => allRow(index, question)),
    ...index.families.filter(({ ask }) => isIn(ask)).map((family) => familyRow(index, family)),
    ...index.choices
      .filter((choice) => isIn(...chosenIn(choice)))
      .map((choice) => `${choiceRow(choice)} (a choice)`),
  ];
  const tiers = tiersOf(index, sources, isIn);
  const rows = tiers.flat();
  const [own, advice, source] = tiers.map((tier) => numbers.format(tier.length));
  const query = words.join(' ');
  const alone = (word: string): string =>
    `${word} ${numbers.format(tiersOf(index, sources, wanting([word])).flat().length)}`;
  return [
    ...(words.length >= SENTENCE
      ? [
          'these match every word, not what you mean: for a problem in your own words start at kanon, for a word give one or two',
        ]
      : []),
    ...(asking.length > 0
      ? [
          `questions, families and choices ${asking.length} with ${query} · id · structures · question`,
        ]
      : []),
    ...asking,
    `structures ${numbers.format(rows.length)} with ${query} · ${own} in their own words, ${advice} in their advice, ${source} in a source · id · name · strongest first`,
    ...(isFull ? rows : cut(rows, FOUND, `kanon find ${query}`)),
    ...(rows.length === 0 && words.length > 1
      ? [`each word alone: ${words.map((word) => alone(word)).join(' · ')}`]
      : []),
    rows.length + asking.length > 0
      ? 'next: kanon <id>'
      : 'next: kanon families, every question on one page; an old text has no modern word',
  ];
};

export { findView, wordsOf };
