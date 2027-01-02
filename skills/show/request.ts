// What a request to the daemon says, the page's or the CLI's, the refusals it can get back, and what hud answers the daemon.
import { type Infer, unknown as anything, boolean, list, optional, parse, string } from 'verax';
import { loose } from '#loose';
import {
  type Asked,
  type Said,
  byChoice,
  choicesOf,
  optionsOf,
  picked,
  spoken,
} from './catalog.tsx';
import type { Thread } from './page.tsx';
import { threadShape } from './shapes.ts';

/**
the status of a request that could not be understood
*/
const BAD_REQUEST = 400;
/**
the status of a request the plan's current state refuses
*/
const CONFLICT = 409;
/**
the status of a request from a Host or Origin that is not ours
*/
const FORBIDDEN = 403;
/**
the status of a question, plan or route that is not there
*/
const NOT_FOUND = 404;
/**
the status of a daemon that is booting or stopping
*/
const UNAVAILABLE = 503;
/**
the status of a plan that fails validation
*/
const UNPROCESSABLE = 422;

const fail = (code: string, message: string, status: number): Response =>
  Response.json({ error: { code, message } }, { status });
/**
a request of the page's or the CLI's: the handlers check what they read of the fields left unknown
*/
const bodyShape = loose('body', {
  lines: anything(),
  message: anything(),
  notes: anything(),
  picks: anything(),
  plan: anything(),
  question: anything(),
  session: optional(string()),
  slug: optional(string()),
  target: anything(),
  text: anything(),
  working: optional(boolean()),
});
type Body = Infer<typeof bodyShape>;
const bodyOf = async (request: Request): Promise<Body> => {
  try {
    return parse(await request.json(), bodyShape);
  } catch {
    return {};
  }
};
/**
every page's threads, as hud answers them
*/
const threadsIn = async (response: Response): Promise<Thread[]> =>
  parse(await response.json(), list(threadShape));
/**
the field of a request's loose value, nothing when it is not an object
*/
const field = (value: unknown, key: string): unknown => Reflect.get(new Object(value), key);
/**
what an answer body says of `question`, each pick and comment checked against the question's choices and kept in
authored order: a value or a choice the question lacks is left out, so the count of picks differs from the count sent
*/
const answerOf = (question: Asked, body: Body): Said => {
  const choices = choicesOf(question);
  return {
    message: typeof body.message === 'string' ? body.message.trim() : '',
    notes: byChoice(choices, (choice) =>
      Object.fromEntries(
        optionsOf(choice)
          .map((option) => {
            const note = field(field(body.notes, choice.id), option.value);
            return [option.value, typeof note === 'string' ? note.trim() : ''] as const;
          })
          .filter(([, text]) => text !== ''),
      ),
    ),
    picks: byChoice(choices, (choice) =>
      picked(choice, [field(body.picks, choice.id) ?? []].flat()).map((option) => option.value),
    ),
  };
};
/**
whether an answer body asks for more than the question allows or says nothing: a pick the question lacks (the counts
differ), two on a pick-one choice, or nothing at all, his own words alone being a full answer
*/
const isRefused = (question: Asked, body: Body, answer: Said): boolean =>
  Object.values(answer.picks).flat().length !==
    Object.values(new Object(body.picks)).flat().length ||
  choicesOf(question).some(
    (choice) => choice.pick !== 'many' && (answer.picks[choice.id]?.length ?? 0) > 1,
  ) ||
  spoken(question, answer) === '';
type Reply = { found: Thread[]; question?: Asked; target: unknown; text: unknown };
/**
why a reply cannot go out, or nothing when exactly one thread is its target
*/
const refusal = ({ found, question, target, text }: Reply): Response | undefined => {
  if (typeof text !== 'string' || text.trim() === '') {
    return fail('invalid', 'nothing to say', BAD_REQUEST);
  }
  if (found.length > 1) {
    return fail('ambiguous', `${found.length} threads match ${String(target)}`, CONFLICT);
  }
  return found.length === 0
    ? fail(
        question ? 'no_thread' : 'not_found',
        question
          ? `the owner has not written on ${String(target)} yet`
          : `0 threads match ${String(target)}`,
        NOT_FOUND,
      )
    : undefined;
};

export {
  BAD_REQUEST,
  CONFLICT,
  FORBIDDEN,
  NOT_FOUND,
  UNAVAILABLE,
  UNPROCESSABLE,
  answerOf,
  bodyOf,
  fail,
  field,
  isRefused,
  refusal,
  threadsIn,
};
export type { Body, Reply };
