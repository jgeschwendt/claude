#!/usr/bin/env bun
// fake.ts <claude argv…>: the `claude -p --output-format json` stand-in ab.test.ts puts on PATH, spending no tokens.
// It appends its argv to $HOME/calls, writes a transcript under the config home's projects/ for its --session-id (a
// Read, a Bash the allow list did not name and that failed, a plain-text line), and acts on the prompt after `--`:
// `answer <json>` answers it in a fence, `write <path>` creates the file, `lock <worktree>` locks it so it outlives the
// run, `untraced` leaves no transcript, `fail` exits 1 with no result. An argv word holding MARK is the change under
// test: the Read's result carries MARK-SEEN and the run costs fewer tokens.
const { CLAUDE_CONFIG_DIR: configHome, HOME: home = '' } = Bun.env;
const argv = Bun.argv.slice(2);
const session = argv[argv.indexOf('--session-id') + 1] ?? '';
const prompt = argv.slice(argv.indexOf('--') + 1).join(' ');
const isMarked = argv.some((word) => word.includes('MARK'));
const fs = process.getBuiltinModule('node:fs/promises');
await fs.appendFile(`${home}/calls`, `${JSON.stringify(argv)}\n`);
// as the real CLI: a variadic tool list with no value swallows the prompt
if (argv[argv.indexOf('--allowedTools') + 1] === '--') {
  process.stderr.write('fake: the prompt was read as a value of --allowedTools\n');
  process.exit(1);
}
if (prompt === 'fail') {
  process.stderr.write('fake: asked to fail\n');
  process.exit(1);
}
const [verb = '', ...rest] = prompt.split(' ');
const operand = rest.join(' ');
if (verb === 'write') {
  await Bun.write(operand, 'edited\n');
} else if (verb === 'lock') {
  Bun.spawnSync(['git', '-C', operand, 'worktree', 'lock', operand]);
}
const lines = [
  {
    message: {
      content: [
        { id: 'r', name: 'Read', type: 'tool_use' },
        { id: 'b', name: 'Bash', type: 'tool_use' },
      ],
    },
  },
  { message: { content: [{ content: isMarked ? 'MARK-SEEN' : 'plain', type: 'tool_result' }] } },
  { message: { content: [{ content: 'denied', is_error: true, type: 'tool_result' }] } },
  { message: { content: prompt } },
];
if (verb !== 'untraced') {
  await Bun.write(
    `${configHome ?? `${home}/.claude`}/projects/fake/${session}.jsonl`,
    lines.map((line) => `${JSON.stringify(line)}\n`).join(''),
  );
}
const CREATION = 100;
const INPUT = 10;
const OUTPUT = 50;
const READ = 1000;
const READ_MARKED = 600;
const TURNS = 3;
const TURNS_MARKED = 2;
const MS = 1500;
const COST = 0.25;
const usage = {
  cache_creation_input_tokens: CREATION,
  cache_read_input_tokens: isMarked ? READ_MARKED : READ,
  input_tokens: INPUT,
  output_tokens: OUTPUT,
};
const result = verb === 'answer' ? `\`\`\`json\n${operand}\n\`\`\`` : 'done';
const turns = isMarked ? TURNS_MARKED : TURNS;
const reply = {
  duration_ms: MS,
  is_error: false,
  num_turns: turns,
  result,
  total_cost_usd: COST,
  usage,
};
process.stdout.write(JSON.stringify(reply));
