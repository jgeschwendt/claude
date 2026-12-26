#!/usr/bin/env bun
// fake.ts <claude argv…>: the `claude -p --output-format json` stand-in ab.test.ts puts on PATH, spending no tokens.
// It appends its argv to $HOME/calls, writes a transcript under $HOME/.claude/projects/ for its --session-id (a
// Read, a Bash the allow list did not name and that failed, a plain-text line), and acts on the prompt after `--`:
// `answer <json>` answers it in a fence, `error <json>` does too but reports an error, `write <path>` creates the file,
// `lock <worktree>` locks it so it outlives the run, `untraced` leaves no transcript, `fail` exits 1 with no result,
// `hang` answers only after HANG_MS, so a run that gets a result from it was not timed out, `leave <path>` answers at once
// but leaves a child that holds its stdout and stderr open for 6 s and then creates the file. An argv word holding MARK is
// the change under test: the Read's result carries MARK-SEEN and the run costs fewer tokens and turns.
const { HOME: home = '' } = Bun.env;
const argv = Bun.argv.slice(2);
const session = argv[argv.indexOf('--session-id') + 1] ?? '';
const prompt = argv[argv.indexOf('--') + 1] ?? '';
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
        { name: 'Read', type: 'tool_use' },
        { name: 'Bash', type: 'tool_use' },
      ],
    },
  },
  { message: { content: [{ content: isMarked ? 'MARK-SEEN' : 'plain', type: 'tool_result' }] } },
  { message: { content: [{ content: 'denied', is_error: true, type: 'tool_result' }] } },
  { message: { content: prompt } },
];
if (verb !== 'untraced') {
  await Bun.write(
    `${home}/.claude/projects/fake/${session}.jsonl`,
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
const DURATION_MS = 1500;
const COST = 0.25;
const reply = {
  duration_ms: DURATION_MS,
  is_error: verb === 'error',
  num_turns: isMarked ? TURNS_MARKED : TURNS,
  result: verb === 'answer' || verb === 'error' ? `\`\`\`json\n${operand}\n\`\`\`` : 'done',
  total_cost_usd: COST,
  usage: {
    cache_creation_input_tokens: CREATION,
    cache_read_input_tokens: isMarked ? READ_MARKED : READ,
    input_tokens: INPUT,
    output_tokens: OUTPUT,
  },
};
if (verb === 'hang') {
  const HANG_MS = 15_000;
  await Bun.sleep(HANG_MS);
} else if (verb === 'leave') {
  // a shell's background job, as a tool's own would be: Bun, exiting, kills only the shell
  Bun.spawnSync(['/bin/sh', '-c', '{ /bin/sleep 6; : >"$0"; } &', operand], {
    stdio: ['ignore', 'inherit', 'inherit'],
  });
}
process.stdout.write(JSON.stringify(reply));
