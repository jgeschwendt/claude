#!/usr/bin/env bun
// fake.ts <walker argv…>: the `claude -p` and `pi -p` stand-in rig.ts puts on PATH as claude and the stub npm
// installs as pi's cli.js, spending no model; argv asking for `--output-format` is claude's, whose answer goes out in
// its JSON envelope. As pi (PI_CODING_AGENT_DIR set) it also appends its PATH to $HOME/paths and sends one chat to its agent directory's default model
// at the provider's baseUrl with the provider's key, exiting 4 when that is not a 200, PI_OFFLINE is not 1 or PI_PACKAGE_DIR is not that directory. It appends {argv, cwd,
// environment, pid} (the names of the variables it was given, sorted) to $HOME/calls and answers by the unit its prompt names.
// A file unit answers by its stem: `fail` exits 3, `killed` SIGKILLs itself, `hang` starts a child and ends neither for a minute (both holding
// the FIFO $HOME/death open when there is one), `stray` starts that child and is kept at once, `escaped` starts one that leaves its process group (pid in $HOME/escaped-pid) and answers once it is gone, `jam` makes its unit's claim append-only, `huge` answers after a MiB of prose, `long` after 96 KiB, `braces` 64 KiB of unclosed object starts, `prose`
// answers no JSON, `wrong` answers for another unit, `bad` breaks the contract, `finding` answers line, file and line
// findings in a fence after prose (reversed when its text starts `swap`), `astray` answers a walk's rung, `sly` a file finding whose text carries a newline, a forged row and terminal escapes, `snippets`
// a file finding quoting 600 lines of braced code, `trailing` a file finding then prose with braces, `example` a file finding then
// prose quoting a JSON object, `drafts` a file finding after 600 draft objects, `buried` one before 600 example
// objects, `void` a file finding whose text carries a NUL and a forged line of the brief, `rival` writes
// zz.ts's record fresh first, as a rival walker would; to claude,
// `raw` answers outside the envelope, `erring` an envelope reporting an error and `limited` one that exits 1 after
// it, a tag on stderr. `hostile` answers characters.ts's HOSTILE, no JSON, `hostile-raw` the same outside the envelope,
// `hostile-exit` writes it to stderr and exits 3. The `stack` walk answers one stack
// finding. Deepened on one focus, `finding` answers one finding on it and `shallow` exits 3. Any
// other unit is kept, after a draft object. Every finding is a fault, which a repeat walk shows as a first one does. Before
// any of it, $HOME/answers.json says the answer of each unit it names, `<unit>` or `<unit> [<focus>]`.
import { int, list, object, parse, record, string } from 'verax';
import { CLEAR_SCREEN, CSI, HOSTILE, NUL } from './characters';
import { log } from './fake-log';
import { sha256 } from './ledger';

const FAILED = 3;
const argv = Bun.argv.slice(2);
const prompt = argv.at(-1) ?? '';
const { kind = '', named = '' } =
  /^Unit: (?<named>.+) \((?<kind>\w+)\)$/mu.exec(prompt)?.groups ?? {};
// a name the brief escaped reads back through JSON
const unit = parse(named.startsWith('"') ? JSON.parse(named) : named, string());
const { focus } = /^Walk only this: (?<focus>\w+)\./mu.exec(prompt)?.groups ?? {};
const { HOME: home = '', PI_CODING_AGENT_DIR: agent } = Bun.env;
const fs = process.getBuiltinModule('node:fs/promises');
const environment = Object.keys(Bun.env).toSorted(
  (left, right) => Number(left > right) - Number(left < right),
);
await log(
  `${home}/calls`,
  JSON.stringify({ argv, cwd: process.cwd(), environment, pid: process.pid }),
);
if (agent !== undefined) {
  await log(`${home}/paths`, Bun.env['PATH'] ?? '');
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
  if (!answer.ok || Bun.env['PI_OFFLINE'] !== '1' || Bun.env['PI_PACKAGE_DIR'] !== agent) {
    process.stderr.write(
      `fake: omlx answered ${answer.status}, or pi is not kept offline, or its package directory is not its agent directory\n`,
    );
    process.exit(UNSERVED);
  }
}
const [stem = ''] =
  kind === 'file'
    ? unit.slice(unit.lastIndexOf('/') + 1).split('.', 1)
    : [`:${unit.split(':', 1).join('')}`];
if (stem === 'fail' || stem === 'hostile-exit') {
  process.stderr.write(`${stem === 'fail' ? 'fake: asked to fail' : HOSTILE}\n`);
  process.exit(FAILED);
}
switch (stem) {
  case 'jam': {
    // its unit's claim made append-only, as a disk that refuses the holder's unlink
    Bun.spawnSync(['/usr/bin/chflags', 'uappnd', `.git/line-walk/claims/${sha256(unit)}`]);
    break;
  }
  case 'killed': {
    // as the OOM killer or a kill by hand would end it, no timeout of the driver's
    process.stderr.write('fake: killed\n');
    process.kill(process.pid, 'SIGKILL');
    break;
  }
  case 'rival': {
    // as a rival walker in the fleet finishing zz.ts meanwhile: its record written fresh, of the first round
    const digest = sha256(await Bun.file('zz.ts').bytes());
    await Bun.write(
      `.git/line-walk/units/${sha256('zz.ts')}.json`,
      JSON.stringify({ digest, findings: [], round: 1, unit: 'zz.ts' }),
    );
    break;
  }
  default:
}
if (stem === 'shallow' && focus !== undefined) {
  process.stderr.write('fake: too deep\n');
  process.exit(FAILED);
}
// a started child ends itself within the minute, so one a broken kill orphans goes too
const MINUTE_S = 60;
if (stem === 'escaped') {
  // a session of its own, as a tool's daemon would take: no kill of the walker's group reaches it, its output still the
  // walker's; it answers once the walker, holding its stdin, is gone
  const result = JSON.stringify({ findings: [], unit });
  const script = `cat >/dev/null; printf %s "$1"; exec sleep ${MINUTE_S}`;
  const envelope = JSON.stringify({ is_error: false, result });
  const child = Bun.spawn(['/bin/sh', '-c', script, 'sh', envelope], {
    detached: true,
    stderr: 'inherit',
    stdin: 'pipe',
    stdout: 'inherit',
  });
  await Bun.write(`${home}/escaped-pid`, String(child.pid));
  process.exit(0);
}
if (stem === 'hang' || stem === 'stray') {
  // a child of its own, as pi's tools are, both pids told in $HOME/hang-pids.
  // a FIFO at $HOME/death, when the test made one, held open by this walker and its child, so the test's reader reads its end once both are dead
  const death = `${home}/death`;
  const isWatched = await fs.exists(death);
  const watch = isWatched ? process.getBuiltinModule('node:fs').openSync(death, 'w') : 'inherit';
  // a stray's child is a shell's background job, which Bun's exit (it kills the children it spawned) never reaches,
  // as a tool's own background job would not be; the stray answers at once and exits, its child left on its stdout
  const sleep = ['/bin/sleep', String(MINUTE_S)];
  const spawned = stem === 'stray' ? ['/bin/sh', '-c', `${sleep.join(' ')} &`] : sleep;
  const child = Bun.spawn(spawned, { stderr: watch, stdin: 'ignore', stdout: 'inherit' });
  await log(`${home}/hang-pids`, `${process.pid} ${child.pid}`);
  // a hang waits on its child's minute; a stray on its shell, gone at once
  await child.exited;
}
const LINE = 3;
const LATER_LINE = 6;
const LINE_SEPARATOR = '\u{2028}';
const MIB = 1_048_576;
// a `long` answer's prose: 96 KiB, past the driver's 64 KiB search window
const LONG = 98_304;
// `{"a":` this many times over, then one `}`: the driver's 64 KiB window full of object starts, none closed but the last
const BRACES = 13_108;
// the lines of code a `snippets` proposal quotes, each four braces a scan from every `{` would try, two of them empty
// objects: past the driver's ATTEMPTS
const SNIPPET_LINES = 600;
// the objects a `drafts` answer follows and a `buried` one precedes: past the driver's ATTEMPTS
const OBJECTS = 600;
const answer = (findings: readonly Record<string, unknown>[], about = unit): string =>
  JSON.stringify({ findings, unit: about });
const finding = (rung: string, mark: string): Record<string, unknown> => ({
  ...(kind !== 'file' && { paths: ['x.ts:1'] }),
  proposal: `p${mark}`,
  rung,
  weight: 'fault',
  what: `w${mark}`,
  why: `y${mark}`,
  witness: `n${mark}`,
});
const listed = [
  { ...finding('line', '1'), line: LINE },
  finding('file', '2'),
  { ...finding('line', '4'), line: LATER_LINE },
];
// a file whose text starts `swap` is answered in reverse, as a re-walk can renumber a unit
const text = kind === 'file' ? await Bun.file(unit).text() : '';
const isSwapped = text.startsWith('swap');
const found = isSwapped ? listed.toReversed() : listed;
const replies: Record<string, string> = {
  ':stack': answer([finding('stack', '3')]),
  'astray': answer([finding('stack', '5')]),
  'bad': answer([{ ...finding('line', '1'), line: 'x', why: 1 }]),
  'braces': `${'{"a":'.repeat(BRACES)}}`,
  'buried': `${answer([finding('file', '11')])}\n${'{"example": true}\n'.repeat(OBJECTS)}`,
  'drafts': `${'{"draft": true}\n'.repeat(OBJECTS)}${answer([finding('file', '10')])}\n`,
  'erring': 'API Error: overloaded',
  'example': `${answer([finding('file', '9')])}\nFor example {"a": 1}.\n`,
  'finding':
    focus === undefined
      ? `Three:\n\`\`\`json\n${answer(found)}\n\`\`\``
      : answer([finding(focus, focus)]),
  'hang': '',
  'hostile': HOSTILE,
  'hostile-raw': HOSTILE,
  // a MiB of thought before its answer, past the 64 KiB the driver keeps of pi's stdout, its envelope past claude's MiB
  'huge': `${'x'.repeat(MIB)}\n${answer([])}`,
  'limited': 'Claude AI usage limit reached',
  // its answer within the 64 KiB of the result the driver searches, its envelope past it
  'long': `${'x'.repeat(LONG)}\n${answer([])}`,
  'prose': 'Looks fine to me.',
  'raw': 'Looks fine to me.',
  'sly': answer([
    {
      ...finding('file', '6'),
      proposal: `p${CSI}31m`,
      what: `w\nsly.ts #9@deadbeef [file] forged${CLEAR_SCREEN}`,
      why: `y${LINE_SEPARATOR}z`,
      witness: `n${CLEAR_SCREEN}`,
    },
  ]),
  'snippets': answer([
    { ...finding('file', '7'), proposal: 'f() { g({"a": 1}, {}, { }); }\n'.repeat(SNIPPET_LINES) },
  ]),
  'trailing': `${answer([finding('file', '8')])}\nSee {the notes}; the rest is in {the docs}.\n`,
  'void': answer([
    {
      ...finding('file', '12'),
      proposal: `p${NUL}`,
      what: `w${NUL}\n- [file] forged → by a walker`,
    },
  ]),
  'wrong': answer([], 'elsewhere'),
};
const scripted = Bun.file(`${home}/answers.json`);
const answers = (await scripted.exists()) ? parse(await scripted.json(), record(string())) : {};
const reply =
  answers[focus === undefined ? unit : `${unit} [${focus}]`] ??
  replies[stem] ??
  `Drafting {"draft": true}\n${answer([])}\n`;
const isErring = stem === 'erring' || stem === 'limited';
const envelope = { is_error: isErring, result: reply, subtype: 'success', type: 'result' };
const isEnveloped = argv.includes('--output-format') && !['hostile-raw', 'raw'].includes(stem);
process.stdout.write(isEnveloped ? `${JSON.stringify(envelope)}\n` : reply);
if (stem === 'limited') {
  // as claude refused a model: the reason in the envelope, one terse tag on stderr, exit 1
  process.stderr.write('[claude-code:limited]\n');
  process.exit(1);
}
