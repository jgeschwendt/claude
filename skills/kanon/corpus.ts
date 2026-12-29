// The index by question, docs/kanon.json, and each text's sources in docs/texts/, under the id of the structure they show.
// A field not named here is refused, not passed over: 582 lists of parallel places stood in the files and no view showed
// them. scripts/charts.ts holds the files to each other.
import { type Infer, boolean, float, list, object, optional, parse, record, string } from 'verax';

const coreShape = object('core', { not: string(), problem: string(), when: string() });
const strings = list(string());
const structureShape = object('structure', {
  alsoIn: optional(strings),
  breaks: optional(string()),
  core: optional(coreShape),
  family: string(),
  id: string(),
  mechanism: string(),
  name: string(),
  sources: float(),
  strength: float(),
  take: string(),
  was: optional(strings),
  works: strings,
});
const familyShape = object('family', {
  ask: string(),
  id: string(),
  question: string(),
  under: optional(string()),
});
const questionShape = object('question', { covers: string(), id: string(), question: string() });
const textShape = object('text', {
  file: string(),
  part: optional(string()),
  whole: optional(boolean()),
  work: string(),
});
const sideShape = object('side', { guards: string(), ids: strings, says: string() });
/**
one situation with two sides that cannot both be taken; without `decides` no text shows what tells which to take
*/
const choiceShape = object('choice', {
  ask: string(),
  decides: optional(string()),
  from: optional(string()),
  id: string(),
  reader: optional(string()),
  sides: list(sideShape),
});
const indexShape = object('kanon.json', {
  choices: list(choiceShape),
  families: list(familyShape),
  questions: list(questionShape),
  structures: list(structureShape),
  texts: list(textShape),
});
const sourceShape = object('source', {
  account: string(),
  also: optional(strings),
  author: optional(string()),
  checked: string(),
  date: optional(string()),
  find: string(),
  place: string(),
  quote: optional(string()),
  scholar: optional(string()),
  simile: optional(boolean()),
  source: optional(string()),
  take: optional(string()),
  work: string(),
});
const fileShape = record(list(sourceShape));

type Choice = Infer<typeof choiceShape>;
type Family = Infer<typeof familyShape>;
type Index = Infer<typeof indexShape>;
type Question = Infer<typeof questionShape>;
type Source = Infer<typeof sourceShape>;
type Structure = Infer<typeof structureShape>;
type Text = Infer<typeof textShape>;
/**
a source and the id of the structure it shows
*/
type Shown = Source & { structure: string };

const indexOf = async (directory: string): Promise<Index> =>
  parse(await Bun.file(`${directory}/kanon.json`).json(), indexShape);

/**
the sources in one text's file, or in all of them
*/
const sourcesOf = async (directory: string, file = '**/*'): Promise<Shown[]> => {
  const glob = new Bun.Glob(`${file}.json`);
  const paths = glob.scan({ absolute: true, cwd: `${directory}/texts` });
  const files = await Array.fromAsync(paths, async (path) => {
    const held = parse(await Bun.file(path).json(), fileShape);
    return Object.entries(held).flatMap(([structure, sources]) =>
      sources.map((source) => ({ ...source, structure })),
    );
  });
  return files.flat();
};

export {
  type Choice,
  type Family,
  type Index,
  indexOf,
  type Question,
  type Shown,
  type Source,
  sourcesOf,
  type Structure,
  type Text,
};
