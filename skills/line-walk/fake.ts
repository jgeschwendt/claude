#!/usr/bin/env bun
// fake.ts <cortex argv…>: the `cortex code -p` stand-in walk.test.ts puts on PATH, spending no model. It appends
// {argv, cwd} to $HOME/calls and answers by the unit its prompt names. A file unit answers by its stem: `fail` exits 3,
// `hang` never ends, `prose` answers no JSON, `wrong` answers for another unit, `bad` breaks the contract, `finding`
// answers line, file and line findings in a fence after prose, `astray` answers a walk's rung. The `stack` walk answers one stack finding. Any other
// unit is kept, after a draft object.
const FAILED = 3;
const argv = Bun.argv.slice(2);
const prompt = argv.at(-1) ?? '';
const { kind = '', unit = '' } =
  /^Unit: (?<unit>.+) \((?<kind>\w+)\)$/mu.exec(prompt)?.groups ?? {};
const { HOME: home = '' } = Bun.env;
const fs = process.getBuiltinModule('node:fs/promises');
await fs.appendFile(`${home}/calls`, `${JSON.stringify({ argv, cwd: process.cwd() })}\n`);
const [stem = ''] =
  kind === 'file'
    ? unit.slice(unit.lastIndexOf('/') + 1).split('.', 1)
    : [`:${unit.split(':', 1).join('')}`];
if (stem === 'fail') {
  process.stderr.write('fake: asked to fail\n');
  process.exit(FAILED);
}
if (stem === 'hang') {
  // the timeout under test kills it within the hour
  const HOUR_MS = 3_600_000;
  setInterval(() => {
    process.stdout.write('');
  }, HOUR_MS);
}
const LINE = 3;
const LATER_LINE = 6;
const answer = (findings: readonly Record<string, unknown>[], about = unit): string =>
  JSON.stringify({ findings, unit: about });
const finding = (rung: string, mark: string): Record<string, string> => ({
  proposal: `p${mark}`,
  rung,
  what: `w${mark}`,
  why: `y${mark}`,
});
const found = [
  { ...finding('line', '1'), line: LINE },
  finding('file', '2'),
  { ...finding('line', '4'), line: LATER_LINE },
];
const replies: Record<string, string> = {
  ':stack': answer([finding('stack', '3')]),
  'astray': answer([finding('stack', '5')]),
  'bad': answer([{ ...finding('line', '1'), line: 'x' }]),
  'finding': `Three:\n\`\`\`json\n${answer(found)}\n\`\`\``,
  'hang': '',
  'prose': 'Looks fine to me.',
  'wrong': answer([], 'elsewhere'),
};
process.stdout.write(replies[stem] ?? `Drafting {"draft": true}\n${answer([])}\n`);
