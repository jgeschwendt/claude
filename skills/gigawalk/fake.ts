#!/usr/bin/env bun
// fake.ts <claude argv…>: the `claude -p --output-format json` stand-in gigawalk.test.ts puts on PATH, spending no
// tokens. It appends its argv and prompt to $HOME/calls and answers what --json-schema asks for: a need for each part,
// nothing brought against any, and on a challenge what the first word of its `what` says: `land`, `hold`, `same`, `up`,
// or `skip` for no ruling. A maker makes one with `make <path> <text>` in it, writing that file, and holds the rest,
// though it writes for `slip <path> <text>` too.
// $HOME/rules.json holds what else is to happen, each to the first prompt `when` finds, or to all when `isAlways`.
import { boolean, float, list, object, optional, parse, record, string, unknown } from 'verax';
import { loose } from '#loose';

const strings = list(string());
const things = list(unknown());
const texts = record(string());
const ruleShape = object('rule', {
  cost: optional(float()),
  faults: optional(strings),
  isAlways: optional(boolean()),
  // it kills the walk that asked
  isKilling: optional(boolean()),
  // brought against `unit`, or the file or folder asked about
  proposals: optional(things),
  // printed in place of an answer; when it is nothing, the exit code is 1
  says: optional(string()),
  unit: optional(string()),
  when: string(),
  // files, and the text it writes in each before it answers
  writes: optional(texts),
});
const schemaShape = loose('schema', { properties: record(unknown()) });
const challengeShape = loose('challenge', { id: string(), what: string() });
const COST = 0.01;

const fs = process.getBuiltinModule('node:fs');
const { HOME: home = '' } = Bun.env;
const argv = Bun.argv.slice(2);
const prompt = await Bun.stdin.text();
fs.appendFileSync(`${home}/calls`, `${JSON.stringify({ argv, prompt })}\n`);

const isFirst = (index: number): boolean => {
  try {
    fs.mkdirSync(`${home}/used-${index}`);
    return true;
  } catch {
    return false;
  }
};
const rules = parse(await Bun.file(`${home}/rules.json`).json(), list(ruleShape));
const rule = rules.find(
  ({ isAlways, when }, index) =>
    prompt.search(new RegExp(when, 'mu')) >= 0 && (isAlways === true || isFirst(index)),
);
const { cost = COST, faults = [], isKilling, proposals = [], says, unit: about } = rule ?? {};
const written = Object.entries(rule?.writes ?? {});
for (const [file, text] of written) {
  fs.writeFileSync(file, text);
}
if (isKilling === true) {
  process.kill(process.ppid, 'SIGKILL');
}
if (says !== undefined) {
  process.stdout.write(says);
  process.exit(says === '' ? 1 : 0);
}

const isMaker = argv.some((word) => word.startsWith('Edit('));
const isMade = (what: string): boolean => {
  const groups = /(?<verb>make|slip) (?<file>\S+) (?<text>.*)/u.exec(what)?.groups ?? {};
  const { file = '', text, verb } = groups;
  if (file !== '') {
    fs.writeFileSync(file, `${text}\n`);
  }
  return verb === 'make';
};
const rulings = (prompt.match(/^\{.*"what".*\}$/gmu) ?? [])
  .map((line) => parse(JSON.parse(line), challengeShape))
  .filter(({ what }) => !what.startsWith('skip'))
  .map(({ id, what }) => {
    const verb = what.replace(/ .*$/u, '').replace('up', 'pass up');
    return Object.assign(isMaker ? { made: isMade(what) } : { ruling: verb }, {
      id,
      reason: 'ruled',
    });
  });
const { ids = '' } = /\nIts parts:\n(?<ids>[^]*?)\n\n/u.exec(prompt)?.groups ?? {};
const answers = (prompt.match(/^### .*$/gmu) ?? []).map((line) => {
  const unit = line.replace('### ', '');
  return { proposals: unit === about ? proposals : [], unit };
});
const replies: Record<string, unknown> = {
  answers,
  faults,
  needs: ids.split('\n').map((unit) => ({ need: `needs ${unit}`, unit })),
  proposals,
  rulings,
  whole: 'It adds.',
};
const schema = parse(JSON.parse(argv[argv.indexOf('--json-schema') + 1] ?? ''), schemaShape);
const answer = Object.fromEntries(Object.keys(schema.properties).map((key) => [key, replies[key]]));
process.stdout.write(JSON.stringify({ structured_output: answer, total_cost_usd: cost }));
