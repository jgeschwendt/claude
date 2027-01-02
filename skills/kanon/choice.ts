// The choices: a situation with two sides that cannot both be taken, the structures on each, and what decides.
import type { Choice, Index } from './corpus.ts';

const choiceRow = ({ ask, id }: Choice): string => `${id} · ${ask}`;

/**
the choices in which one of these structures takes a side
*/
const choicesOf = ({ choices }: Index, structures: string[]): Choice[] => {
  const wanted = new Set(structures);
  return choices.filter(({ sides }) => sides.some(({ ids }) => ids.some((id) => wanted.has(id))));
};

const decidedBy = ({ decides, reader }: Choice): string => {
  if (decides !== undefined) {
    return `decides: ${decides}`;
  }
  return `decides: the texts leave it open${reader === undefined ? '' : `; a reader suggests: ${reader}`}`;
};

/**
the choices by the question most of their structures are at home under, the first of those that tie
*/
const choicesBy = ({ choices, families, questions, structures }: Index): Map<string, Choice[]> => {
  const asks = new Map(families.map(({ id, question }) => [id, question]));
  const homes = new Map(structures.map(({ family, id }) => [id, asks.get(family)]));
  const homeOf = ({ sides }: Choice): string => {
    const at = sides.flatMap(({ ids }) => ids.map((id) => homes.get(id)));
    const counted = questions.map(({ id }) => ({
      count: at.filter((each) => each === id).length,
      id,
    }));
    return counted.toSorted((one, two) => two.count - one.count)[0]?.id ?? '';
  };
  return Map.groupBy(choices, (choice) => homeOf(choice));
};

/**
every choice there is, by question, or those of one question
*/
const choicesView = (index: Index, asked?: string): string[] => {
  const questions = index.questions.filter(({ id }) => asked === undefined || id === asked);
  if (questions.length === 0) {
    throw new Error(`no question ${asked}: kanon lists them`);
  }
  const by = choicesBy(index);
  const groups = questions.map(({ id, question }) => {
    const held = by.get(id) ?? [];
    const rows = held.map((choice) => choiceRow(choice)).join('\n');
    return { held, text: `\n${id} · ${held.length} · ${question}\n${rows}` };
  });
  return [
    `choices ${groups.flatMap(({ held }) => held).length} · id · what is to be chosen`,
    ...groups.filter(({ held }) => held.length > 0).map(({ text }) => text),
    '',
    'next: kanon <choice id>…, for both sides and what decides',
  ];
};

/**
a choice whole: each side with its structures, strongest first
*/
const choiceView = ({ structures }: Index, choice: Choice): string[] => {
  const ranked = structures.toSorted((one, two) => two.strength - one.strength);
  const sides = choice.sides.flatMap(({ guards, ids, says }) => {
    const rows = ranked
      .filter(({ id }) => ids.includes(id))
      .map(({ id, name, take }) => `  ${id}: ${name}. take: ${take}`);
    return [`side: ${says}`, `  guards against: ${guards}`, rows].flat();
  });
  return [
    choiceRow(choice),
    ...sides,
    decidedBy(choice),
    ...(choice.from === undefined ? [] : [`shown in: ${choice.from}`]),
    'next: kanon <structure id>, one from each side',
  ];
};

/**
the side a structure does not take, in each choice it stands in
*/
const otherSides = (index: Index, structure: string): string[] =>
  choicesOf(index, [structure]).flatMap((choice) => {
    const against = choice.sides
      .filter(({ ids }) => !ids.includes(structure))
      .map(({ ids, says }) => `  against it: ${says} · ${ids.join(', ')}`);
    return [`choice ${choiceRow(choice)}`, against, `  ${decidedBy(choice)}`].flat();
  });

export { choiceRow, choicesBy, choicesOf, choicesView, choiceView, otherSides };
