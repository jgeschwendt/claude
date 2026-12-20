#!/usr/bin/env bun
// fake.ts <walker argv…>: the `claude -p` and `pi -p` stand-in walk.test.ts puts on PATH as claude and the stub npm
// installs as pi's cli.js, spending no model; argv asking for `--output-format` is claude's, whose answer goes out in
// its JSON envelope. As pi (PI_CODING_AGENT_DIR set) it first sends one chat to its agent directory's default model
// at the provider's baseUrl with the provider's key, exiting 4 when that is not a 200. It appends {argv, cwd} to
// $HOME/calls and answers by the unit its prompt names. A file unit answers by its stem: `fail` exits 3,
// `hang` never ends, `prose` answers no JSON, `wrong` answers for another unit, `bad` breaks the contract, `finding`
// answers line, file and line findings in a fence after prose, `astray` answers a walk's rung, `shaped` a structure
// finding; to claude, `raw` answers outside the envelope and `erring` an envelope reporting an error. The `stack` walk
// answers one stack finding. Deepened on one focus, `finding` answers one finding on it and `shallow` exits 3. Any
// other unit is kept, after a draft object.
import { int, list, object, parse, record, string } from 'verax';

const FAILED = 3;
const argv = Bun.argv.slice(2);
const prompt = argv.at(-1) ?? '';
const { kind = '', unit = '' } =
  /^Unit: (?<unit>.+) \((?<kind>\w+)\)$/mu.exec(prompt)?.groups ?? {};
const { focus } = /^Walk only this: (?<focus>\w+)\./mu.exec(prompt)?.groups ?? {};
const { HOME: home = '', PI_CODING_AGENT_DIR: agent } = Bun.env;
const fs = process.getBuiltinModule('node:fs/promises');
await fs.appendFile(`${home}/calls`, `${JSON.stringify({ argv, cwd: process.cwd() })}\n`);
if (agent !== undefined) {
  const UNSERVED = 4;
  const modelShape = object('Model', {
    contextWindow: int(),
    id: string(),
    maxTokens: int(),
    name: string(),
  });
  const providerShape = object('Provider', {
    api: string(),
    apiKey: string(),
    baseUrl: string(),
    compat: record(string()),
    models: list(modelShape),
    name: string(),
  });
  const { providers } = parse(
    await Bun.file(`${agent}/models.json`).json(),
    object('Models', { providers: record(providerShape) }),
  );
  const settings = parse(await Bun.file(`${agent}/settings.json`).json(), record(string()));
  const {
    apiKey = '',
    baseUrl = '',
    models = [],
  } = providers[settings['defaultProvider'] ?? ''] ?? {};
  const model = models.find(({ id }) => id === settings['defaultModel']);
  const answer = await fetch(`${baseUrl}/chat/completions`, {
    body: JSON.stringify({ max_tokens: model?.maxTokens, model: model?.id }),
    headers: { authorization: `Bearer ${Bun.env[apiKey.slice(1)] ?? ''}` },
    method: 'POST',
  });
  if (!answer.ok) {
    process.stderr.write(`fake: omlx answered ${answer.status}\n`);
    process.exit(UNSERVED);
  }
}
const [stem = ''] =
  kind === 'file'
    ? unit.slice(unit.lastIndexOf('/') + 1).split('.', 1)
    : [`:${unit.split(':', 1).join('')}`];
if (stem === 'fail') {
  process.stderr.write('fake: asked to fail\n');
  process.exit(FAILED);
}
if (stem === 'shallow' && focus !== undefined) {
  process.stderr.write('fake: too deep\n');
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
  'erring': 'API Error: overloaded',
  'finding':
    focus === undefined
      ? `Three:\n\`\`\`json\n${answer(found)}\n\`\`\``
      : answer([finding(focus, focus)]),
  'hang': '',
  'prose': 'Looks fine to me.',
  'raw': 'Looks fine to me.',
  'shaped': answer([finding('structure', '6')]),
  'wrong': answer([], 'elsewhere'),
};
const reply = replies[stem] ?? `Drafting {"draft": true}\n${answer([])}\n`;
const envelope = { is_error: stem === 'erring', result: reply, subtype: 'success', type: 'result' };
const isEnveloped = argv.includes('--output-format') && stem !== 'raw';
process.stdout.write(isEnveloped ? `${JSON.stringify(envelope)}\n` : reply);
