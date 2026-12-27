// Every word an agent is given: what each kind is asked, of what text, and the shape of its answer, which is both the
// JSON schema claude holds it to and what agents.ts parses. round.ts and run.ts decide who is asked, and when.
import { type Def, type Infer, type Schema, boolean, enums, list, object, string } from 'verax';
import { type Links, type Part, linesIn, meets } from './cut';
import { type Case, type Live, broughtShape, strings } from './state';

type Ask<T> = {
  // what its tools may do unasked, reading in the clone aside
  allowed?: readonly string[];
  label: string;
  prompt: string;
  shape: Schema<T>;
  system: string;
  tools: readonly string[];
};
/**
what a walk knows as a round starts, for every prompt to draw on
*/
type Scene = {
  cases: readonly Case[];
  links: ReadonlyMap<string, Links>;
  needs: Readonly<Record<string, string>>;
  parts: ReadonlyMap<string, Part>;
  texts: ReadonlyMap<string, string>;
  whole: string;
};

const ORDER = `You weigh FORM (is this the best shape for its job?) and PLACE (does it belong here, elsewhere, or nowhere?). What the code does is fixed: behaviour, command line, files written, documented promises. A fault you see goes in \`faults\`, one line, and is not fixed.
A change must win by something you can name: a repeated fact gone, a branch or state gone, a concept or name gone, a falsehood removed, a dependency gone, or a better home. Reading a little nicer is a tie, and a tie keeps what stands; so does symmetry, and splitting what reads whole. WORDS (a comment, a doc, a page, a test's title) change only when a reader can be shown they are FALSE of the code as it is, or when they repeat a fact that has a home: that they could be more exact, could mislead, or leave something out is a tie. A missing or weak test is a fault: it goes in \`faults\`, never in a change; a test's own code is weighed like any code.`;
const ATTACK = `You attack part of a program; someone else defends it, so argue nothing in its favour. ${ORDER}`;
const DEFEND = `You defend the code that stands. For each challenge you either fold, or answer with an argument that beats it. Fold when the change truly wins: being small, or costing an edit, is no defence. Never fold to be agreeable: a claim that is untrue, a gain that is only taste, a change that loses something or moves the cost elsewhere is held. ${ORDER}`;
const QUESTIONS =
  'Put these to each statement, name, type, parameter, comment and test, against its real users: who reads each thing it makes, and all of it or only a part? Does each guard or step stop anything another does not? Is each type or parameter as narrow as its use? Is any text, path, fact or name built more than once? Is each name and comment true where it stands? Does any expression hide an effect, or need decoding far from where it is made? Is there a plainer construct for the same job? Would it stand better elsewhere, or not at all?';
const FROM_NOTHING =
  "Another agent has already questioned each line of what stands. Do the other thing: from its need alone, before weighing the text, work out how you would write it from nothing in this codebase's own style, in the fewest things a reader must hold; then lay that beside what stands and bring each difference where yours wins.";
const CASES =
  'Already ruled (a held one comes back only with an argument its ruling does not answer; a made one is never undone without a new one)';
const OWN_EDITS =
  'none if none; `edits` replace exact text of it (`old` occurs once there); leave `edits` empty when the change needs text outside it, and say in `what` exactly what should happen.';
const RULE_EACH = 'Rule on EVERY one by its id';

// the most text one agent is given whole, some 40,000 tokens
const LIMIT = 120_000;
const READERS = ['Read', 'Grep', 'Glob'];
// the most rulings, and lines of a neighbour, a prompt carries
const RECALLED = 150;
const MET = 12;
const WHAT = 260;
const WHY = 320;

const proposalShape = object('proposal', broughtShape);
const proposals = list(proposalShape);
const needShape = object('need', { need: string(), unit: string() });
const topShape = object('top', { needs: list(needShape), whole: string() });
const answerShape = object('answer', { proposals, unit: string() });
const partsShape = object('parts', { answers: list(answerShape), faults: strings });
const wideShape = object('wide', { faults: strings, proposals });
const ruled = { id: string(), reason: string() };
const defenceShape = object('defence', { ...ruled, ruling: enums(['land', 'hold', 'pass up']) });
const rulingShape = object('defences', { rulings: list(defenceShape) });
const madeShape = object('made', { ...ruled, made: boolean() });
const makerShape = object('maker', { rulings: list(madeShape) });
const foundShape = object('found', { ...broughtShape, where: string() });
const freshShape = object('fresh', { proposals: list(foundShape) });
const verdict = object('verdict', { ...ruled, ruling: enums(['fold', 'hold', 'same']) });
const verdictShape = object('verdicts', { rulings: list(verdict) });

/**
the JSON schema of an answer's shape, which is of objects, lists, enums and scalars alone
*/
const jsonOf = ({ def }: { '~standard': unknown; 'def'?: Def }): object => {
  if (def?.kind === 'object') {
    const properties = Object.fromEntries(
      Object.entries(def.shape).map(([key, value]) => [key, jsonOf(value)]),
    );
    return {
      additionalProperties: false,
      properties,
      required: Object.keys(properties),
      type: 'object',
    };
  }
  if (def?.kind === 'list') {
    return { items: jsonOf(def.of), type: 'array' };
  }
  return def?.kind === 'enum'
    ? { enum: def.values, type: 'string' }
    : { type: def?.kind === 'scalar' ? def.name.toLowerCase() : 'null' };
};

const short = (parts: readonly Part[]): string => parts.map(({ id }) => id).join('; ') || 'nothing';
/**
`part`'s lines of the shared map: its id, then its need, what it uses and is used by
*/
const mapped = ({ links, needs }: Scene, { id }: Part): string => {
  const { usedBy = [], uses = [] } = links.get(id) ?? {};
  return `${id}\n  needed for: ${needs[id] ?? 'unstated'} · uses: ${short(uses)} · used by: ${short(usedBy)}`;
};
const partsIn = ({ parts }: Scene, file: string): Part[] =>
  parts
    .values()
    .filter((part) => part.file === file)
    .toArray();
/**
the parts of other files that `file`'s use or are used by
*/
const metBy = (scene: Scene, file: string): Part[] => {
  const met = partsIn(scene, file).flatMap(({ id }) =>
    Object.values(scene.links.get(id) ?? {}).flat(),
  );
  return [...new Set(met)].filter((part) => part.file !== file);
};
const recalled = ({ cases }: Scene, isAsked: (file: string) => boolean): string =>
  `${CASES}:\n${
    cases
      .filter(({ file }) => isAsked(file))
      .slice(-RECALLED)
      .map(
        ({ state, unit, what, why }) =>
          `- ${unit}: ${what.slice(0, WHAT)} → ${state}: ${why.slice(0, WHY)}`,
      )
      .join('\n') || 'nothing yet'
  }`;
/**
`files` whole, or past the limit their part of the map and the tools to read them with
*/
const given = (
  scene: Scene,
  files: readonly string[],
): { text: string; tools: readonly string[] } => {
  const whole = files.map((file) => `=== ${file}\n${scene.texts.get(file) ?? ''}`).join('\n');
  if (whole.length <= LIMIT) {
    return { text: whole, tools: [] };
  }
  const lines = files.map(
    (file) =>
      `=== ${file}, ${linesIn(scene.texts.get(file) ?? '')} lines\n${partsIn(scene, file)
        .map((part) => mapped(scene, part))
        .join('\n')}`,
  );
  return {
    text: `Too long to give whole: this is its map; read what you need with your tools.\n${lines.join('\n')}`,
    tools: READERS,
  };
};
const challenges = (live: readonly Live[]): string =>
  `Challenges:\n${live.map(({ edits, gain, id, red, state, unit, what, why }) => JSON.stringify({ edits, gain, id, red, state, unit, what, why })).join('\n')}`;
const second = (seen: number, first: string): string => (seen === 1 ? FROM_NOTHING : first);

/**
what the whole is for, then what it needs of each of `parts`
*/
const topAsk = (
  scene: Scene,
  folder: string,
  parts: readonly Part[],
): Ask<Infer<typeof topShape>> => {
  const { text, tools } = given(scene, [...new Set(parts.map(({ file }) => file))]);
  return {
    label: 'needs',
    prompt: `The folder ${folder}.${scene.whole === '' ? '' : ` What it is for: ${scene.whole}`}\n\n${text}\n\nIts parts:\n${parts.map(({ id }) => id).join('\n')}\n\n\`whole\`: what the folder must give, in two sentences. \`needs\`: for EVERY part listed, by its exact id, what the whole needs of it, one short sentence; "nothing" when you find no need.`,
    shape: topShape,
    system: 'You say why each part of a program exists, from what the whole is for.',
    tools,
  };
};

/**
an attack on the parts of `pack`, all of one file and looked at `seen` times as they stand
*/
const partsAsk = (
  scene: Scene,
  pack: readonly Part[],
  seen: number,
): Ask<Infer<typeof partsShape>> => {
  const file = pack[0]?.file ?? '';
  const own = new Set(pack.map(({ id }) => id));
  const around = pack
    .flatMap((part) => meets(part, scene.links.get(part.id)))
    .filter(({ part, text }) => !own.has(part.id) && text !== '')
    .map(({ part, text }) => {
      const lines = text.split('\n');
      const more = lines.length > MET ? `\n… ${lines.length - MET} more lines` : '';
      return `--- ${mapped(scene, part)}\n${lines.slice(0, MET).join('\n')}${more}`;
    });
  const code = pack.map((part) => `### ${mapped(scene, part)}\n${part.code}`).join('\n\n');
  const isLong = code.length > LIMIT;
  return {
    label: `part ${pack[0]?.id ?? ''}`,
    prompt: `The whole: ${scene.whole}\n\nYour parts, all in ${file}. ⟨name⟩ marks an inner part another agent holds.\n${isLong ? given(scene, [file]).text : code}\n\nWhat of theirs they meet, to read only: the face of what they use, the lines that name them in what uses them.\n${[...new Set(around)].join('\n') || 'nothing'}\n\n${recalled(scene, (each) => each === file)}\n\nAnswer for EVERY part of yours, by its exact id, its \`###\` line. ${second(seen, QUESTIONS)} \`proposals\`: each change to the part that wins, ${OWN_EDITS}`,
    shape: partsShape,
    system: ATTACK,
    tools: isLong ? READERS : [],
  };
};

/**
an attack on what only the whole of `file` shows
*/
const fileAsk = (scene: Scene, file: string, seen: number): Ask<Infer<typeof wideShape>> => {
  const { text, tools } = given(scene, [file]);
  const met = metBy(scene, file).map((part) => mapped(scene, part));
  return {
    label: `file ${file}`,
    prompt: `The whole: ${scene.whole}\n\n${text}\n\nThe parts of other files it uses or is used by:\n${met.join('\n') || 'none'}\n\n${recalled(scene, (each) => each === file)}\n\nOthers hold each part alone. Ask only what the whole file shows: one job or fact in two of its parts, a wrong order, a part that belongs in another file or in no file, parts that should be one or one that should be two, a header that misstates it. ${second(seen, '')} \`proposals\`: each change to the file that wins, ${OWN_EDITS}`,
    shape: wideShape,
    system: ATTACK,
    tools,
  };
};

type FolderView = {
  below: readonly Live[];
  files: readonly string[];
  folder: string;
  seen: number;
  twins: readonly (readonly [Part, Part])[];
};
/**
an attack on what only `folder` shows, told what was brought below it this round and which of its parts look alike
*/
const folderAsk = (
  scene: Scene,
  { below, files, folder, seen, twins }: FolderView,
): Ask<Infer<typeof wideShape>> => {
  const { text, tools } = given(scene, files);
  return {
    label: `folder ${folder}`,
    prompt: `The whole: ${scene.whole}\n\nThe folder ${folder}:\n${text}\n\nPairs of its parts that share their rarest words, likely twins; judge whether each pair does one job twice:\n${twins.map(([one, other]) => `- ${one.id} ~ ${other.id}`).join('\n') || 'none'}\n\nAlready brought below this round, not to repeat:\n${below.map(({ unit, what }) => `- ${unit}: ${what.slice(0, WHAT)}`).join('\n') || 'nothing'}\n\n${recalled(scene, (file) => folder === '.' || `${file}/`.startsWith(`${folder}/`))}\n\nOthers hold each part and each file alone. Ask only what the folder shows: one job or fact with two homes, code and its page or skill text that disagree, a thing in the wrong file, a file that should not be or should be two, a dependency that points the wrong way. ${second(seen, '')} \`proposals\`: each change that wins, none if none; \`edits\` always empty, \`what\` says exactly what should happen and where.`,
    shape: wideShape,
    system: ATTACK,
    tools,
  };
};

/**
`file`'s defender on what was brought against it, with the files it meets to check a claim against
*/
const defendAsk = (
  scene: Scene,
  file: string,
  live: readonly Live[],
): Ask<Infer<typeof rulingShape>> => {
  const met = metBy(scene, file).map((part) => part.file);
  const { text, tools } = given(scene, [...new Set([file, ...met])]);
  return {
    label: `defend ${file}`,
    prompt: `The whole: ${scene.whole}\n\nYou defend ${file}; the other files are what it meets, to check a claim against.\n${text}\n\n${recalled(scene, (each) => each === file)}\n\n${challenges(live)}\n\n${RULE_EACH}: \`land\` when you fold and its edits are right as written (\`own\` ones only; of two that ask the same or touch the same text, land the better and hold the other as "same as <id>"); \`pass up\` when you fold but it needs other text than its edits; \`hold\` with the argument that beats it. \`reason\`: one or two sentences: why the new form stands, or why the old one does.`,
    shape: rulingShape,
    system: DEFEND,
    tools,
  };
};

type Rulings = Infer<typeof makerShape>;
type Upward = {
  // the try before this one, and what was wrong with it
  first?: Rulings & { wrong: string };
  folder: string;
  live: readonly Live[];
  script: string;
};
/**
the maker on what was passed up: it rules on each, and makes what it folds on, or mends what a first one made
*/
const makerAsk = (scene: Scene, { first, folder, live, script }: Upward): Ask<Rulings> => ({
  // a repository's root is `.`, whose files are `./**`; the owner's checks are never in a rule, which may read as one
  // that allows more than they do
  allowed: [
    ...['Edit', 'Write'].map((tool) => `${tool}(${folder === '.' ? '' : './'}${folder}/**)`),
    `Bash(${script})`,
  ],
  label: 'make',
  prompt: `The whole: ${scene.whole}\n\n${recalled(scene, () => true)}\n\nPassed up to you (one with \`red\` broke a check as written; one brought by a folder no one has defended against yet).\n${challenges(live)}\n\nRead the files you need; the parts' own changes are already in. ${RULE_EACH}: \`made\` true once you folded and made it, else false; \`reason\`, one or two sentences: why the new form stands, or the argument that beats the challenge. Alike ones are answered alike. Make nothing nobody asked for. Before you answer, the checks must pass: run \`${script}\`, just so, the one command you may.${
    first === undefined
      ? ''
      : `\n\nA maker before you ruled as below, and what it made is in the files as they stand, but it ${first.wrong}\n\nMend that, or take back only the change that causes it, and leave the rest as made. Then rule on every one again, \`made\` by how the files stand once you are done. Its rulings:\n${first.rulings.map((each) => JSON.stringify(each)).join('\n')}`
  }`,
  shape: makerShape,
  system: `${DEFEND}\nYou alone make the changes that cross the parts of ${folder}, and write in it alone. Leave no trace of an old form: its tests, docs and every reference move with it.`,
  tools: [...READERS, 'Edit', 'Write', 'Bash'],
});

const WAYS = [
  'Read every file line by line and function by function.',
  'Read from the top: why does each thing exist, then is it the best shape for that?',
];
/**
two challengers who know nothing of the rounds
*/
const freshAsks = (scene: Scene): Ask<Infer<typeof freshShape>>[] => {
  const { text, tools } = given(scene, scene.texts.keys().toArray());
  return WAYS.map((way) => ({
    label: 'fresh challenger',
    prompt: `${text}\n\n${way} ${QUESTIONS} \`proposals\`: every change that wins, at any level from a line to the folder; \`where\`: file and part; \`edits\` may be empty when \`what\` says exactly what should happen.`,
    shape: freshShape,
    system: ATTACK,
    tools,
  }));
};
const verdictAsk = (
  scene: Scene,
  found: readonly { id: string; what: string; where: string; why: string }[],
): Ask<Infer<typeof verdictShape>> => {
  const { text, tools } = given(scene, scene.texts.keys().toArray());
  return {
    label: 'fresh defender',
    prompt: `${text}\n\n${recalled(scene, () => true)}\n\nChallenges:\n${found.map((each) => JSON.stringify(each)).join('\n')}\n\n${RULE_EACH}: \`fold\` or \`hold\`, a second one asking the same as an earlier is \`same\`; \`reason\` in one or two sentences, saying when a challenge was already ruled on.`,
    shape: verdictShape,
    system: DEFEND,
    tools,
  };
};

export {
  type Ask,
  type Scene,
  type Upward,
  defendAsk,
  fileAsk,
  folderAsk,
  freshAsks,
  jsonOf,
  makerAsk,
  partsAsk,
  topAsk,
  verdictAsk,
};
