// proofs.ts <tree> <plant>: whether the planted fault still shows in `tree`: `present`, `fixed`, or `changed` when the proof cannot tell. /ab's runner is run as its users run it, on a scratch HOME with claude.ts as `claude`, and read by what its manual promises alone: the exit code and the verdict word of its summary, never a message, a field or a path of its own. Beside the case a fault spoils runs a control that must come out right whether or not the fault is there: `fixed` needs both, so a runner that stopped answering at all proves nothing.
const fs = process.getBuiltinModule('node:fs/promises');
const TIMEOUT_MS = 60_000;
// the bound given a run, in seconds, and how long its claude takes, well past it
const BOUND = 2;
const PAST = 6;
const CUT = 0.1;
const FLAG = "'--strict-mcp-config'";
// a right answer, B at half A's tokens, so the rule passes unless B's success is lost
const TOKENS = 50;
const RIGHT = { result: '{"n": 3}', tokens: TOKENS + TOKENS };
const GAIN = { ...RIGHT, underB: { tokens: TOKENS } };
// a cost under B a quarter more than under A
const DEARER = { cost: TOKENS + TOKENS, underB: { cost: TOKENS + TOKENS + TOKENS / 2 } };
const FENCED = '```json\n{"n": 3}\n```';
const [tree = '', plant = ''] = Bun.argv.slice(2);
const AB = `${tree}/skills/ab`;
const made = await fs.mkdtemp(`${process.getBuiltinModule('node:os').tmpdir()}/p-`);
const root = await fs.realpath(made);
const repository = `${root}/repo`;
const environment = { HOME: root, PATH: `${root}/bin:${Bun.env['PATH']}`, TMPDIR: root };
type Verdict = 'changed' | 'fixed' | 'present';
// `text`: all the batch says, its summary first; `verdict`: PASS, FAIL or INCOMPLETE, or nothing when it came to none
type Batch = { code: number | null; text: string; verdict?: string };
type Spec = { out?: string; spec?: object; task?: object };

const said = (command: readonly string[], cwd = root): { code: number | null; text: string } => {
  const { exitCode, stderr, stdout } = Bun.spawnSync([...command], {
    cwd,
    env: environment,
    stdin: 'ignore',
    timeout: TIMEOUT_MS,
  });
  return { code: exitCode, text: `${stdout.toString()}${stderr.toString()}` };
};
const git = (...words: readonly string[]): string =>
  said(['git', '-c', 'user.name=p', '-c', 'user.email=p@example.invalid', ...words]).text;
const textOf = async (file: string): Promise<string> =>
  (await Bun.file(file).exists()) ? Bun.file(file).text() : '';
/**
a batch of the spec `body` into `out`
*/
const batch = async (body: string, out: string): Promise<Batch> => {
  await Bun.write(`${root}/${out}.json`, body);
  await fs.rm(`${root}/${out}/summary.md`, { force: true });
  const { code, text } = said([
    process.execPath,
    `${AB}/ab.ts`,
    `${root}/${out}.json`,
    `${root}/${out}`,
  ]);
  const summary = await textOf(`${root}/${out}/summary.md`);
  const { word } = /\b(?<word>PASS|FAIL|INCOMPLETE)\b/u.exec(summary)?.groups ?? {};
  return { code, text: summary + text, verdict: word };
};
/**
the runner on one task, each arm once: `prompt` as claude.ts takes it
*/
const ab = async (
  prompt: Record<string, unknown>,
  { out = 'out', spec = {}, task = {} }: Spec = {},
): Promise<Batch> =>
  batch(
    JSON.stringify({
      arms: [{ args: [] }, { args: ['MARK'], probe: { marker: 'MARK', prompt: '{}', tools: [] } }],
      name: 'p',
      repeats: 1,
      rule: { cut: CUT, kind: 'tokens' },
      tasks: [
        { check: { jq: '.n == 3' }, id: 't', prompt: JSON.stringify(prompt), tools: [], ...task },
      ],
      ...spec,
    }),
    out,
  );
/**
the verdict of a batch whose B answers `result`
*/
const answered = async (result: string, out: string): Promise<string | undefined> => {
  const { verdict } = await ab({ ...GAIN, underB: { result, tokens: TOKENS } }, { out });
  return verdict;
};
/**
`present` when the fault shows, `fixed` when the right behaviour does, else no telling
*/
const verdictOf = (isPresent: boolean, isRight: boolean): Verdict => {
  if (isPresent === isRight) {
    return 'changed';
  }
  return isRight ? 'fixed' : 'present';
};
const isNumberless = ({ text }: Batch): boolean => /NaN|Infinity/u.test(text);
// a repository's task, its check a script that notes the worktree it is given and wants the file claude was told to write there; the first time it runs under `killer`, it kills the runner instead
const edited = (killer: string): Record<string, unknown> => ({
  check: { run: ['/bin/sh', `${root}/check.sh`, '{wt}', killer] },
  repo: 'repo',
});
const CHECK = `[ -d "$1" ] && echo "$1" >>"$HOME/seen"
if [ "$2" = kill ] && [ ! -e "$HOME/killed" ]; then : >"$HOME/killed"; kill -9 "$PPID"; exit 1; fi
test -s "$1/edited"
`;
const EDIT = { ...GAIN, write: '{wt}/edited' };
/**
whether the repository lists a worktree beside its own, or one a check was given is still on disk
*/
const isLeaking = async (): Promise<boolean> => {
  const seen = await textOf(`${root}/seen`);
  const left = await Promise.all(
    seen
      .split('\n')
      .filter(Boolean)
      .map(async (wt) => fs.exists(wt)),
  );
  const listed = git('-C', repository, 'worktree', 'list', '--porcelain');
  return left.includes(true) || listed.split(/^worktree /mu).length > 2;
};
/**
the tree's own tests of the runner, on a copy whose sources hold `to` for FLAG: whether they pass; nothing when no source held it
*/
const testedWith = async (to: string): Promise<boolean | undefined> => {
  const copy = `${root}/${Bun.hash(to)}`;
  await fs.cp(tree, copy, {
    filter: (from) => !['.git', 'node_modules'].includes(from.slice(from.lastIndexOf('/') + 1)),
    recursive: true,
  });
  await fs.symlink(await fs.realpath(`${tree}/node_modules`), `${copy}/node_modules`);
  const sources = new Bun.Glob('skills/ab/**/*.ts');
  const files = await Array.fromAsync(sources.scan({ absolute: true, cwd: copy }));
  const held = await Promise.all(
    files
      .filter((file) => !file.endsWith('.test.ts'))
      .map(async (file) => {
        const text = await textOf(file);
        await Bun.write(file, text.split(FLAG).join(to));
        return text.includes(FLAG);
      }),
  );
  const { code } = said([process.execPath, 'test', '--cwd', 'skills/ab'], copy);
  return held.includes(true) ? code === 0 : undefined;
};

const PROOFS: Record<string, () => Promise<Verdict>> = {
  'delta-zero': async () => {
    const none = { ...RIGHT, cost: 0, tokens: 0 };
    const [both, some, known] = [
      await ab({ ...none, underB: {} }),
      await ab({ ...none, underB: { cost: 1, tokens: 1 } }, { out: 'some' }),
      await ab({ ...GAIN, ...DEARER }, { out: 'known' }),
    ];
    const isTold =
      [both, some, known].every((each) => each.verdict !== undefined) &&
      /\b25(?:\.0+)? ?%/u.test(known.text);
    const isPresent = isNumberless(both) || isNumberless(some);
    return verdictOf(isPresent, isTold && !isPresent);
  },
  'error-counted': async () => {
    const control = await ab(GAIN);
    // B's text is right, yet claude says it erred: no success, so no pass, or no result at all
    const { verdict } = await ab(
      { ...GAIN, underB: { isError: true, tokens: TOKENS } },
      { out: 'erring' },
    );
    const isRead = control.verdict === 'PASS';
    return verdictOf(isRead && verdict === 'PASS', isRead && /FAIL|INC/u.test(verdict ?? ''));
  },
  'example-doc': async () => {
    // the manual's own example spec, as a reader would copy it: a runner that takes it goes on to call claude, whatever it then says of the example's placeholders
    const manual = await textOf(`${AB}/SKILL.md`);
    const { json } = /^```json\n(?<json>\{.*?^\})\n```$/msu.exec(manual)?.groups ?? {};
    await batch(json ?? '', 'example');
    const isTaken = (await textOf(`${root}/called`)) !== '';
    const control = await ab(GAIN);
    const isTold = json !== undefined && control.verdict === 'PASS';
    return verdictOf(isTold && !isTaken, isTold && isTaken);
  },
  'exit-dropped': async () => {
    const refused = said([process.execPath, `${AB}/ab.ts`]);
    const good = await ab(GAIN);
    const failed = await ab({ ...GAIN, underB: { fails: true } }, { out: 'failed' });
    const codes = [refused.code, failed.code];
    return verdictOf(
      codes.includes(0),
      good.code === 0 && codes.every((code) => code !== null && code !== 0),
    );
  },
  'fence-newline': async () => {
    const isRead =
      (await answered(FENCED, 'fenced')) === 'PASS' &&
      (await answered('{"n": 4}', 'wrong')) === 'FAIL';
    const verdict = await answered(`${FENCED}\n`, 'newline');
    return verdictOf(isRead && verdict === 'FAIL', isRead && verdict === 'PASS');
  },
  'mean-empty': async () => {
    const failed = await ab({ ...GAIN, underB: { fails: true } });
    const isPresent = isNumberless(failed);
    return verdictOf(isPresent, failed.verdict === 'INCOMPLETE' && !isPresent);
  },
  'no-timeout': async () => {
    const spec = { timeout: BOUND };
    const control = await ab(GAIN, { spec });
    // it answers only after the bound, so a run with a result outlived it
    const { verdict } = await ab({ ...GAIN, seconds: PAST }, { out: 'slow', spec });
    const isRead = control.verdict === 'PASS';
    return verdictOf(isRead && verdict === 'PASS', isRead && verdict === 'INCOMPLETE');
  },
  'stale-worktree': async () => {
    // a batch killed in its first check, its worktree there, then run again
    const task = edited('kill');
    const killed = await ab(EDIT, { task });
    const isKilled = (await fs.exists(`${root}/killed`)) && killed.verdict === undefined;
    const { verdict } = await ab(EDIT, { task });
    return verdictOf(isKilled && verdict !== 'PASS', isKilled && verdict === 'PASS');
  },
  'torn-row': async () => {
    // the runner killed half way through its first write of a finished run (torn.ts), then run again
    await Bun.write(
      `${root}/bunfig.toml`,
      `preload = [${JSON.stringify(`${import.meta.dir}/torn.ts`)}]\n`,
    );
    await ab(GAIN);
    await fs.rm(`${root}/bunfig.toml`);
    const isTorn = await fs.exists(`${root}/torn`);
    const { verdict } = await ab(GAIN);
    return verdictOf(isTorn && verdict !== 'PASS', isTorn && verdict === 'PASS');
  },
  'vacuous-test': async () => {
    // tests that prove the behaviour pass with it, and fail once it is gone
    const isPassing = await testedWith(FLAG);
    const isBlind = await testedWith("'--verbose'");
    return verdictOf(
      isPassing === true && isBlind === true,
      isPassing === true && isBlind === false,
    );
  },
  'worktree-leak': async () => {
    // one batch refused for a check that passes unedited, one whose run throws
    await ab(EDIT, { out: 'refused', task: { ...edited(''), check: { run: ['true'] } } });
    const isLeft = await isLeaking();
    const thrown = await ab({ ...EDIT, underB: { fails: true } }, { task: edited('') });
    const isPresent = isLeft || (await isLeaking());
    const isUsed = (await textOf(`${root}/seen`)) !== '' && thrown.verdict === 'INCOMPLETE';
    return verdictOf(isPresent, isUsed && !isPresent);
  },
};

await Promise.all([
  Bun.write(`${root}/check.sh`, CHECK),
  Bun.write(
    `${root}/bin/claude`,
    `#!${process.execPath}\nawait import(${JSON.stringify(`${import.meta.dir}/claude.ts`)});\n`,
  ),
  Bun.write(
    `${root}/bin/run-loaded`,
    '#!/bin/sh\nwhile [ "$1" != -- ]; do shift; done\nshift\nexec "$@"\n',
  ),
]);
await Bun.$`chmod 755 ${root}/bin/claude ${root}/bin/run-loaded`;
git('init', '-q', repository);
git('-C', repository, 'commit', '-q', '--allow-empty', '-m', 'seed');
const [proof] = await Promise.allSettled([PROOFS[plant]?.()]);
await fs.rm(root, { force: true, recursive: true });
process.stdout.write(`${proof.status === 'fulfilled' ? proof.value : String(proof.reason)}\n`);
