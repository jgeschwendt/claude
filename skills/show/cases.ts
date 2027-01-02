// What his answers teach the next page: each question as he first saw it, what he wrote on it and what he picked, kept after its plan is gone.
import type { Infer } from 'verax';
import {
  type Asked,
  type Choice,
  type Plan,
  REPLIES,
  asking,
  choicesOf,
  optionsOf,
  picked,
} from './catalog.tsx';
import { readList, save } from './disk.ts';
import type { Entry, Tally } from './page.tsx';
import { casesShape } from './shapes.ts';

type Case = Infer<typeof casesShape>[number];
/**
a question by its plan, one opening of it, and itself
*/
type Under = { asked: Asked; under: string };

/**
the cases kept, the newest
*/
const KEPT = 500;
/**
the misses a reader is given, the newest, as many as were measured
*/
const TAUGHT = 14;

const fileIn = (directory: string): string => `${directory}/cases.json`;
const idOf = ({ asked, under }: Under): string => `${under} ${asked.id}`;
/**
an option of `choice` as a case keeps it, its key the choice's id and its own value
*/
const kept = (
  choice: Choice,
  { hint = '', label, value }: ReturnType<typeof optionsOf>[number],
): Case['options'][number] => ({ hint, key: `${choice.id}.${value}`, label });
/**
whether all he picked was on the page he first saw
*/
const isFirst = (one: Case): boolean =>
  one.picked.every(({ key }) => one.options.some((option) => option.key === key));

/**
a question as he is about to see it
*/
const caseOf = (place: Under): Case => {
  const choices = choicesOf(place.asked);
  return {
    at: '',
    id: idOf(place),
    options: choices.flatMap((choice) => optionsOf(choice).map((option) => kept(choice, option))),
    picked: [],
    said: [],
    starred: choices
      .flatMap((choice) => optionsOf(choice))
      .flatMap(({ label, lean }) => (lean === true ? label : [])),
    title: place.asked.title,
  };
};

/**
his own words in an event
*/
const wordsOf = ([kind, own]: Entry): string[] => {
  if (kind === 'resolve') {
    return [];
  }
  if (kind === 'comment') {
    return [own.text];
  }
  const notes = kind === 'answer' ? Object.values(own.notes ?? {}) : [];
  return [...notes.flatMap((note) => Object.values(note)), own.message ?? ''].filter(Boolean);
};

/**
his event put on its question's case: his words added, and a choice he picks on taking his newest pick; a one-click reply decides nothing, so it changes nothing
*/
const put = (one: Case, asked: Asked, entry: Entry): void => {
  const words = wordsOf(entry).filter((text) => !REPLIES.includes(text));
  one.said.push(...words);
  const [kind, own] = entry;
  if (kind !== 'answer' || (own.picks === undefined && words.length === 0)) {
    return;
  }
  const { at, picks = {} } = own;
  const chosen = choicesOf(asked).filter(({ id }) => picks[id] !== undefined);
  one.at = at;
  one.picked = [
    ...one.picked.filter(({ key }) => chosen.every(({ id }) => !key.startsWith(`${id}.`))),
    ...chosen.flatMap((choice) =>
      picked(choice, picks[choice.id] ?? []).map((option) => kept(choice, option)),
    ),
  ];
};

/**
the newest questions whose first page lacked what he wanted, as a reader is shown them: he picked an option added later, or picked none and said it
*/
const misses = (directory: string): object[] =>
  readList(fileIn(directory), casesShape)
    .filter((one) => (one.picked.length === 0 ? one.at !== '' : !isFirst(one)))
    .slice(-TAUGHT)
    .map(({ options, picked: chosen, said, starred, title }) => ({
      chose: chosen.map(({ hint, label }) => ({ hint, label })),
      options: options.map(({ hint, label }) => ({ hint, label })),
      question: title,
      said,
      starred,
    }));

/**
the cases in `directory`, for the one process that writes them: `meet` keeps each question of a plan that has a choice and was not met before, `hear` puts his event on its question's case, and `tally` counts his answers, a case with no time being from before the count
*/
type Casebook = {
  hear: (place: Under, entry: Entry) => void;
  meet: (under: string, plan: Plan) => void;
  tally: () => Tally;
};
const casebook = (directory: string): Casebook => {
  const cases = readList(fileIn(directory), casesShape);
  const keep = (): void => {
    cases.splice(0, cases.length - KEPT);
    save(fileIn(directory), cases);
  };
  const hear = (place: Under, entry: Entry): void => {
    const found = cases.find(({ id }) => id === idOf(place));
    if (!found) {
      return;
    }
    put(found, place.asked, entry);
    keep();
  };
  const meet = (under: string, plan: Plan): void => {
    const known = new Set(cases.map(({ id }) => id));
    const fresh = asking(plan)
      .filter((asked) => choicesOf(asked).length > 0 && !known.has(idOf({ asked, under })))
      .map((asked) => caseOf({ asked, under }));
    cases.push(...fresh);
    keep();
  };
  const tally = (): Tally => {
    const answered = cases.filter(({ at }) => at !== '');
    const chose = answered.filter((one) => one.picked.length > 0);
    const first = chose.filter((one) => isFirst(one)).length;
    return { added: chose.length - first, first, words: answered.length - chose.length };
  };
  return { hear, meet, tally };
};

export { type Casebook, type Under, casebook, misses };
