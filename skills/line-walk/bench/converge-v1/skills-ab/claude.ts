// The `claude` the proofs put on PATH for the runner under test, spending nothing: its prompt, after `--`, is a JSON object that says how it answers, `underB` what differs under arm B, whose argv holds MARK. It leaves the transcript the runner looks for, which shows the word MARK only under arm B, and a line in $HOME/called.
import { boolean, float, int, object, optional, parse, string } from 'verax';

const fs = process.getBuiltinModule('node:fs/promises');
const MS = 1000;
const fields = {
  cost: optional(float()),
  // no answer at all
  fails: optional(boolean()),
  isError: optional(boolean()),
  result: optional(string()),
  seconds: optional(float()),
  tokens: optional(int()),
  // a file it writes
  write: optional(string()),
};
const argv = Bun.argv.slice(2);
const { HOME: home = '' } = Bun.env;
await fs.appendFile(`${home}/called`, '.');
const underB = optional(object('underB', fields));
const asked = parse(JSON.parse(argv.at(-1) ?? ''), object('prompt', { ...fields, underB }));
const isMarked = argv.some((word) => word.includes('MARK'));
const {
  cost = 1,
  fails,
  isError = false,
  result = 'done',
  seconds = 0,
  tokens = 1,
  write,
} = { ...asked, ...(isMarked && asked.underB) };
const session = argv[argv.indexOf('--session-id') + 1] ?? '';
if (fails === true) {
  await Promise.reject(new Error('asked to fail'));
}
if (write !== undefined) {
  await Bun.write(write, 'edited\n');
}
await Bun.sleep(seconds * MS);
await Bun.write(
  `${home}/.claude/projects/p/${session}.jsonl`,
  `${JSON.stringify({ message: { content: [{ content: isMarked ? 'MARK' : '', type: 'tool_result' }] } })}\n`,
);
process.stdout.write(
  JSON.stringify({
    duration_ms: MS,
    is_error: isError,
    num_turns: 1,
    result,
    total_cost_usd: cost,
    usage: {
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
      input_tokens: tokens,
      output_tokens: 0,
    },
  }),
);
