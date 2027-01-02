// The second reader: a clean Claude works each new question of a plan out once, before the owner sees it, and beside it another that is shown the questions whose first page lacked what he wanted.
import { type Infer, list, object, parse, string } from 'verax';
import { loose } from '#loose';
import { misses } from './cases.ts';
import { type Asked, type Plan, asking, choicesOf, planShape, validate } from './catalog.tsx';
import { messageOf } from './cli.ts';
import { readList, save } from './disk.ts';

const { mkdirSync } = process.getBuiltinModule('node:fs');
const { dirname } = process.getBuiltinModule('node:path');

/**
the questions read at once
*/
const AT_ONCE = 4;
/**
the questions remembered as read, the newest kept: one that falls off is only read again
*/
const KEPT = 1000;
/**
how long one reader may take; a read takes about half a minute
*/
const LIMIT_MS = 180_000;
/**
what a reader is asked, in the words that were measured ⁅measured 2027-01-01 · two reads each of 20 old questions: the owner's later pick, on none of 14 pages, added in 17 of 28; a star that held kept in 12 of 12; with five questions to one reader, 16 and 11⁆
*/
const BRIEF = `This is a page drafted for the owner of a system, with a question on it, the options drafted so far and the one its author stars (lean).

You are its second reader, before the owner sees it. Work the question out for yourself first, as if nothing had been drafted. Then hold the draft against that:
- add: an option it lacks that could well be the better choice here: often one that takes away what every drafted option assumes, or that is right where two of them are each half right. At most three, each a short label and how it works in one or two sentences. A variant of a drafted one is none.
- star: the label you would star, drafted or added, when it is not the one starred; else "".
- missing: each fact the page does not give and the choice turns on, as a question its author can look up. At most three.
Empty is the right answer wherever the draft holds: a plain yes or no needs nothing added.`;
/**
what the taught reader is asked besides; only its `add` is used ⁅measured 2027-01-02 · six reads each of the 14 old questions whose first page lacked his later pick, each taught by the other 13: added in 57 of 84, untaught in 39; but taught it kept a star that held in 10 of 18, untaught in 17⁆
*/
const TAUGHT = `${BRIEF}

"before" holds earlier questions whose first page lacked what he chose in the end: the question, the options he was shown, what he said on it and what he chose; where he chose none, what he said is his answer. Learn from them how his better option tends to differ from a draft's, then look for that here. They are about other matters: never carry their answers over.`;
const TEXT = { type: 'string' };
const OPTION = {
  properties: { how: TEXT, label: TEXT },
  required: ['how', 'label'],
  type: 'object',
};
/**
the reading's shape as `claude --json-schema` takes it; `reading` checks what comes back
*/
const SCHEMA = JSON.stringify({
  properties: {
    add: { items: OPTION, type: 'array' },
    missing: { items: TEXT, type: 'array' },
    star: TEXT,
  },
  required: ['add', 'missing', 'star'],
  type: 'object',
});
const ARGUMENTS =
  '-p --safe-mode --no-session-persistence --model opus --effort high --output-format json';
const option = object('option', { how: string(), label: string() });
const reading = object('reading', {
  add: list(option),
  missing: list(string()),
  star: string(),
});
/**
the field of claude's answer that holds what the schema asked for
*/
const OUTPUT = 'structured_output';
const answered = loose('answer', { [OUTPUT]: reading });

/**
what came of one question, known by its `key` once read: `said`, the reading's lines for the agent, none where the draft holds, or `failed`, a line on why it went unread
*/
type Outcome = { failed: string[]; key: string; said: string[] };
/**
a question is the same one while its plan's title, its id and its own title are
*/
const keyOf = (title: string, asked: Asked): string =>
  String(Bun.hash(`${title}\0${asked.id}\0${asked.title}`));

/**
what a reading says to the agent, a line each, under its question
*/
const told = ({ id, title }: Asked, { add, missing, star }: Infer<typeof reading>): string[] => {
  const lines = [
    ...add.map(({ how, label }) => `  add · ${label}: ${how}`),
    ...(star === '' ? [] : [`  star · ${star}`]),
    ...missing.map((fact) => `  missing · ${fact}`),
  ];
  return lines.length > 0 ? [`${id} · ${title}`, ...lines] : [];
};

/**
who reads, and the earlier questions the taught one learns from
*/
type Readers = { before: object[]; reader: string };
/**
what `reader` makes of `input` under `brief`
*/
const ask = async (
  reader: string,
  brief: string,
  input: object,
): Promise<Infer<typeof reading>> => {
  const texts = ['--tools', '', '--system-prompt', brief, '--json-schema', SCHEMA];
  const child = Bun.spawn([reader, ...ARGUMENTS.split(' '), ...texts], {
    stderr: 'pipe',
    stdin: new Blob([JSON.stringify(input)]),
    timeout: LIMIT_MS,
  });
  const [out, problem] = [new Response(child.stdout), new Response(child.stderr)];
  const [answer, trouble] = await Promise.all([out.text(), problem.text(), child.exited]);
  if (child.exitCode !== 0) {
    const end = child.exitCode ?? child.signalCode;
    throw new Error(`${reader} ended on ${end} ${trouble}`.trim());
  }
  return parse(JSON.parse(answer), answered)[OUTPUT];
};
/**
what both readers say of one question, given with the overview it stands under: the taught one only what to add
*/
const askBoth = async (
  { before, reader }: Readers,
  overview: unknown,
  question: Asked,
): Promise<string[]> => {
  const [own, taught] = await Promise.all([
    ask(reader, BRIEF, { overview, question }),
    before.length > 0 ? ask(reader, TAUGHT, { before, overview, question }) : { add: [] },
  ]);
  return told(question, { ...own, add: [...own.add, ...taught.add] });
};

/**
each question read, AT_ONCE side by side, their outcomes in the plan's order
*/
const readAll = async (readers: Readers, plan: Plan, questions: Asked[]): Promise<Outcome[]> => {
  const [title, overview] = plan;
  const readOne = async (asked: Asked): Promise<Outcome> => {
    const key = keyOf(title, asked);
    try {
      return { failed: [], key, said: await askBoth(readers, overview, asked) };
    } catch (error) {
      return { failed: [`${asked.id} had no second read: ${messageOf(error)}`], key, said: [] };
    }
  };
  const now = questions.slice(0, AT_ONCE).map(async (asked) => readOne(asked));
  const outcomes = await Promise.all(now);
  const later = questions.slice(AT_ONCE);
  return later.length === 0 ? outcomes : [...outcomes, ...(await readAll(readers, plan, later))];
};

/**
the newest `keys` in `file`, its directory made where no daemon has run yet
*/
const keep = (file: string, keys: string[]): void => {
  mkdirSync(dirname(file), { recursive: true });
  save(file, keys.slice(-KEPT));
};

/**
what the second reader `said`, a line a question, and why each that `failed` went unread
*/
type Reading = { failed: string[]; said: string[] };
/**
what the second reader says of the questions in `input` it has not read, each kept in `directory`'s read.json once it has, the directory made where no daemon has run yet
A plan that does not check is left to the daemon to refuse, and only a question with a pick-one choice is read. SHOW_READER names another reader, or none when empty.
*/
const secondRead = async (input: unknown, directory: string): Promise<Reading> => {
  const { SHOW_READER: reader = 'claude' } = Bun.env;
  if (reader === '' || validate(input).length > 0) {
    return { failed: [], said: [] };
  }
  const plan = parse(input, planShape);
  const file = `${directory}/read.json`;
  const known = readList(file, list(string()));
  const fresh = asking(plan).filter(
    (asked) =>
      !known.includes(keyOf(plan[0], asked)) &&
      choicesOf(asked).some(({ pick }) => pick !== 'many'),
  );
  const outcomes = await readAll({ before: misses(directory), reader }, plan, fresh);
  keep(file, [
    ...known,
    ...outcomes.flatMap(({ failed, key }) => (failed.length === 0 ? key : [])),
  ]);
  return {
    failed: outcomes.flatMap(({ failed }) => failed),
    said: outcomes.flatMap(({ said }) => said),
  };
};

export { type Reading, secondRead };
