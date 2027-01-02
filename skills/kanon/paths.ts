// The way each lookup went, kept in this machine's state as it is walked: the ids a session opened, never its words.
// A question shows where those who began there ended, once two sessions agree.
import { type Infer, float, list, object, parse, string } from 'verax';
import type { Index } from './corpus.ts';
import { type Io, messageOf } from './passage.ts';

const fs = process.getBuiltinModule('node:fs');

const stepShape = object('step', { at: float(), id: string(), session: string() });
const stepsShape = list(stepShape);
type Step = Infer<typeof stepShape>;
type Opened = { id: string; index: Index; io: Io };

/**
the step that opens the questions themselves, where a lookup begins anew
*/
const START = 'kanon';
const AGREED = 2;
const MOST_BYTES = 1_048_576;
const PAUSE = 1_800_000;

const pathOf = ({ env }: Io): string => {
  const { HOME = '', XDG_STATE_HOME = `${HOME}/.local/state` } = env;
  return `${XDG_STATE_HOME}/kanon/paths.jsonl`;
};

const stepsOf = async (io: Io): Promise<Step[]> => {
  const file = Bun.file(pathOf(io));
  return (await file.exists()) ? parse(Bun.JSONL.parse(await file.text()), stepsShape) : [];
};

/**
adds a step in one short append, so sessions may walk at once; a full file first loses its older half
*/
const record = async (io: Io, step: Step): Promise<void> => {
  const path = pathOf(io);
  fs.mkdirSync(path.slice(0, path.lastIndexOf('/')), { recursive: true });
  if (Bun.file(path).size > MOST_BYTES) {
    const steps = await stepsOf(io);
    const newer = steps.slice(Math.floor(steps.length / 2));
    const beside = `${path}.${process.pid}`;
    await Bun.write(beside, newer.map((each) => `${JSON.stringify(each)}\n`).join(''));
    fs.renameSync(beside, path);
  }
  fs.appendFileSync(path, `${JSON.stringify(step)}\n`);
};

/**
each session's steps, parted where it opened the questions again or paused for half an hour
*/
const lookupsOf = (steps: Step[]): Step[][] =>
  Map.groupBy(steps, ({ session }) => session)
    .values()
    .toArray()
    .flatMap((own) => {
      const lookups: Step[][] = [];
      for (const step of own) {
        const last = lookups.at(-1);
        const isNew = step.id === START || step.at - (last?.at(-1)?.at ?? 0) > PAUSE;
        if (last === undefined || isNew) {
          lookups.push([]);
        }
        lookups.at(-1)?.push(step);
      }
      return lookups.map((lookup) => lookup.filter(({ id }) => id !== START));
    });

/**
the families an id stands for: itself, or those a structure is in, its own first
*/
const familiesOf = ({ families, structures }: Index, id: string): Index['families'] => {
  const structure = structures.find((each) => each.id === id || each.was?.includes(id) === true);
  const ids = structure === undefined ? [id] : [structure.family, ...(structure.alsoIn ?? [])];
  return ids.flatMap((each) => families.filter((family) => family.id === each));
};

/**
the families a lookup ended in: those of the last family or structure it opened
*/
const endOf = (index: Index, lookup: Step[]): Index['families'] =>
  lookup.map(({ id }) => familiesOf(index, id)).findLast(({ length }) => length > 0) ?? [];

/**
where lookups that began at a question ended, if under another: that question, the sessions, the families
*/
const endsOf = (index: Index, steps: Step[], question: string): string[] => {
  const ends = lookupsOf(steps)
    .filter(([first]) => first?.id === question)
    .map((lookup) => ({ families: endOf(index, lookup), session: lookup[0]?.session }))
    .filter(({ families }) => families.every((family) => family.question !== question))
    .flatMap(({ families, session }) =>
      families.slice(0, 1).map(({ id, question: under }) => ({ id, session, under })),
    );
  return Map.groupBy(ends, ({ under }) => under)
    .entries()
    .map(([id, own]) => {
      const sessions = new Set(own.map(({ session }) => session));
      return { families: [...new Set(own.map((end) => end.id))], id, sessions: sessions.size };
    })
    .filter(({ sessions }) => sessions >= AGREED)
    .toArray()
    .toSorted((one, two) => two.sessions - one.sessions || one.id.localeCompare(two.id))
    .map(
      ({ families, id, sessions }) =>
        `began here, ended under ${id} · ${sessions} sessions · ${families.join(', ')}`,
    );
};

const step = async ({ id, index, io }: Opened): Promise<string[]> => {
  const session = io.env['CLAUDE_CODE_SESSION_ID'];
  if (session !== undefined) {
    await record(io, { at: io.now, id, session });
  }
  return index.questions.some((question) => question.id === id)
    ? endsOf(index, await stepsOf(io), id)
    : [];
};

/**
keeps that a session opened an id, and gives the lines its view gains; what went wrong is a line, for no lookup fails by it
*/
const walk = async (opened: Opened): Promise<string[]> => {
  try {
    return await step(opened);
  } catch (error) {
    return [`this step was not kept: ${messageOf(error)}`];
  }
};

export { type Opened, START, walk };
