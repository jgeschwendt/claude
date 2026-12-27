// The agents: each a fresh `claude -p` that holds only its prompt, started once its worst cost is set aside from what
// the run may spend, six at a time.
import { type Infer, float, optional, parse, unknown } from 'verax';
import { loose } from '#loose';
import type { Ground, Io } from './clone';
import { type Ask, jsonOf } from './prompts';
import type { Store } from './state';

type Agents = {
  ask: <T>(asked: Ask<T>, budget?: number) => Promise<T>;
  isOut: () => boolean;
  lanes: <T>(items: Iterable<T>, job: (item: T) => Promise<void>) => Promise<void>;
};

const LANES = 6;
// the most an answer puts out, and the dollars a token of it ⁅measured 2026-12-26 · claude's own cost on four probes⁆
const MOST_OUT = 16_000;
const OUT = 20e-6;
const ANSWER = MOST_OUT * OUT;
// characters claude adds to a prompt, and dollars a reader with tools may spend past its own
const ADDED = 7500;
const TOOLS = 1;
// dollars a token an agent reads, and the characters of one ⁅measured 2026-12-26 · claude's own cost on four probes⁆
const READ = 8e-6;
const CHARS = 3;
const TAIL = 2500;
// the exit codes of a command that may not be run, and of one not found
const BARRED = 126;
const MISSING = 127;
const UNBEGUN = new Set([1, BARRED, MISSING]);
const TOLD = 400;

// what `claude -p --output-format json` prints, the fields read of it
const resultShape = loose('result', {
  structured_output: optional(unknown()),
  total_cost_usd: optional(float()),
});

/**
the dollars it takes an agent to read all it is given
*/
const readOf = ({ prompt, system }: Pick<Ask<unknown>, 'prompt' | 'system'>): number =>
  ((prompt.length + system.length + ADDED) / CHARS) * READ;
/**
the `claude` command line of one agent, nothing of the owner's setup in it: its prompt goes by stdin
*/
const commandOf = <T>(
  { allowed = [], shape, system, tools }: Ask<T>,
  dollars: number,
): string[] => {
  const bare = '--safe-mode --strict-mcp-config --disable-slash-commands --no-session-persistence';
  const fixed = `claude -p --model opus ${bare} --permission-mode dontAsk --output-format json`;
  const given = {
    '--json-schema': JSON.stringify(jsonOf(shape)),
    '--max-budget-usd': String(dollars),
    '--setting-sources': '',
    '--system-prompt': system,
    '--tools': tools.join(','),
  };
  const grant = allowed.length > 0 ? ['--allowedTools', ...allowed] : [];
  return [
    // the one limit claude reads only from its environment
    'env',
    `CLAUDE_CODE_MAX_OUTPUT_TOKENS=${MOST_OUT}`,
    ...fixed.split(' '),
    ...Object.entries(given).flat(),
    ...grant,
  ];
};

/**
claude's own word on what it answered and what that cost; nothing when it said no such thing
*/
const resultOf = (text: string): Infer<typeof resultShape> => {
  try {
    return parse(JSON.parse(text), resultShape);
  } catch {
    return {};
  }
};

type Purse = Pick<Store, 'keep' | 'state'> & { max: number };
/**
the run's agents on `ground`, which may spend `max` dollars in all
*/
const agentsOf = (ground: Ground, { keep, max, state }: Purse, { stderr }: Io): Agents => {
  const { run } = state;
  let isOut = false;
  let running = 0;
  let freed = Promise.withResolvers<number>();
  const hold = (count: number, dollars: number): void => {
    running += count;
    run.held += dollars;
  };
  /**
  `worst` set aside, on disk before its agent starts, as a killed run's is paid by the next; what does not fit now may
  once another agent has cost less than it could
  */
  const reserve = async (worst: number): Promise<void> => {
    const left = max - run.spent - run.held;
    // claude stops at its budget only between answers, so one more is always set aside
    const isFit = worst > ANSWER && worst <= left;
    isOut = !isFit && running === 0;
    if (isOut) {
      throw new Error(`no agent fits the $${Math.max(left, 0).toFixed(2)} left to spend`);
    }
    if (isFit) {
      hold(1, worst);
      keep();
    } else {
      await freed.promise;
      await reserve(worst);
    }
  };
  const settle = (worst: number, cost: number): void => {
    run.spent += cost;
    hold(-1, -worst);
    freed.resolve(worst);
    freed = Promise.withResolvers<number>();
  };
  const note = (label: string, cost: number): void => {
    const { kinds = {} } = run.flight ?? {};
    const kind = label.replace(/ .*$/u, '');
    kinds[kind] = (kinds[kind] ?? 0) + cost;
  };
  const answerOf = async <T>(asked: Ask<T>, worst: number): Promise<T> => {
    await reserve(worst);
    const { code, text, told } = await ground.child(commandOf(asked, worst - ANSWER), asked.prompt);
    const { structured_output: answer, total_cost_usd: cost } = resultOf(text);
    // one that gave up, or was not there to run, with nothing printed never began; any other that does not say its cost is
    // taken to have cost its worst, as (a timeout, a kill) it may have
    const paid = cost ?? (text === '' && UNBEGUN.has(code) ? 0 : worst);
    settle(worst, paid);
    note(asked.label, paid);
    if (answer === undefined) {
      throw new Error(`claude exited ${code} with no answer: ${told.slice(-TOLD)}`);
    }
    return parse(answer, asked.shape);
  };
  return {
    /**
    one agent's answer, for `budget` dollars at most, or what its prompt and two full answers would come to
    */
    ask: async <T>(asked: Ask<T>, budget?: number): Promise<T> => {
      const worst =
        budget ?? readOf(asked) + ANSWER + ANSWER + (asked.tools.length > 0 ? TOOLS : 0);
      try {
        return await answerOf(asked, worst);
      } catch (error) {
        throw new Error(`${asked.label}: ${String(error)}`, { cause: error });
      }
    },
    /**
    whether an agent was refused for want of money
    */
    isOut: (): boolean => isOut,
    /**
    `job` on each of `items`, six at once, what each learned kept as it ends; a failure is told and the rest run on
    */
    lanes: async <T>(items: Iterable<T>, job: (item: T) => Promise<void>): Promise<void> => {
      const queue = Iterator.from(items);
      const next = async (): Promise<void> => {
        const { done, value } = queue.next();
        if (done === true) {
          return;
        }
        try {
          await job(value);
        } catch (error) {
          stderr(`✘ ${String(error).slice(0, TAIL)}\n`);
        }
        keep();
        await next();
      };
      await Promise.all(Array.from({ length: LANES }, next));
    },
  };
};

export { type Agents, agentsOf, readOf };
