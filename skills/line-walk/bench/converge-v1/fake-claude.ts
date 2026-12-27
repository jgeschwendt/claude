// The `claude` fake-rig.ts puts on PATH, spending nothing. A walker finds what its file says is wrong: a line with BAD (a fault) or WORD (a wording). As a judge it accepts each, but of several of one unit and fault the first alone, or the last when `judge-last` is 1; and as a lander mends the unit it is told of, by what the unit's text asks: GONE edits nothing, STUBBORN leaves the check red, SLOW is red the first time, LATER as often as `later-fails` says, LOOSE makes the check pass whatever it finds, SNEAK leaves an ignored file that does, TEST takes a test away; it leaves $HOME/linked when it finds the target's dependencies there. A file in $HOME named `judge-limited`, `judge-loose` (accepted ones called duplicates), `judge-misses`, `lander-fails`, `mender-fails` (a lander told the check is red) or `walker-fails` holds how many answers go wrong first, `walker-stops` how many walkers send their driver SIGTERM; `lander-noise` how many of the checks after the next landing are red whatever the tree (fake-rig.ts); `price` holds what each call costs, and `stray` a path the lander writes outside its clone. It keeps every judge's prompt in $HOME/judged, every lander's in $HOME/landed, and each call's own limit in $HOME/limits.
import { JUDGMENT } from './shapes';

const fs = process.getBuiltinModule('node:fs/promises');
const FAILED = 3;
const { HOME: home = '' } = Bun.env;
const argv = Bun.argv.slice(2);
const orderOf = async (name: string): Promise<number> => {
  const file = Bun.file(`${home}/${name}`);
  return (await file.exists()) ? Number(await file.text()) : 0;
};
/**
whether $HOME/`name` still asks for a failure: it holds how many, one fewer after each
*/
const didTake = async (name: string): Promise<boolean> => {
  const left = await orderOf(name);
  await (left > 0 ? Bun.write(`${home}/${name}`, String(left - 1)) : undefined);
  return left > 0;
};
const say = async (result: string, structured?: unknown): Promise<void> => {
  const price = (await orderOf('price')) || 1;
  const envelope = { duration_ms: 1, is_error: result === 'limited', result };
  const said = { ...envelope, [JUDGMENT]: structured, total_cost_usd: price };
  process.stdout.write(JSON.stringify(said));
};
const findingsOf = async (unit: string): Promise<unknown[]> => {
  const file = Bun.file(unit);
  const text = unit.endsWith('.ts') && (await file.exists()) ? await file.text() : '';
  // SHIFT is found once a judge has ruled, ahead of the rest, so they are renumbered
  const isLater = await fs.exists(`${home}/judged`);
  return [...(isLater ? ['SHIFT'] : []), 'BAD', 'WORD']
    .filter((word) => text.includes(word))
    .map((word) => ({
      end: 1,
      line: 1,
      paths: [`${unit}:1`],
      proposal: 'mend it',
      rung: 'file',
      weight: word === 'BAD' ? 'fault' : 'wording',
      what: word,
      why: 'it is',
      witness: word === 'BAD' ? 'any input' : undefined,
    }));
};
const judge = async (prompt: string): Promise<void> => {
  if ((await fs.exists('.git')) || !(await fs.exists('src/alpha.ts'))) {
    throw new Error('a judge is to have the tree, and no Git directory');
  }
  await fs.appendFile(`${home}/judged`, prompt);
  const seen = prompt
    .matchAll(
      /^\{(?:"end":1,)?"id":"(?<id>\w+)".*"unit":"(?<unit>[^"]+)","what":"(?<what>[^"]+)"/gmu,
    )
    .map(({ groups: { id = '', unit = '', what = '' } = {} }) => ({ id, key: unit + what, what }))
    .toArray();
  const isLast = (await orderOf('judge-last')) > 0;
  const isLoose = await didTake('judge-loose');
  const rulings = seen.map(({ id, key, what }) => {
    const same = seen.filter((each) => each.key === key);
    const taken = isLast ? same.at(-1)?.id : same[0]?.id;
    return {
      duplicates: isLoose || taken !== id ? taken : '',
      id,
      reverses: false,
      stands: true,
      verdict: taken === id ? 'accept' : 'reject',
      weight: what === 'BAD' ? 'fault' : 'wording',
      why: 'it is so',
    };
  });
  const isLimited = await didTake('judge-limited');
  const isShort = await didTake('judge-misses');
  await say(isLimited ? 'limited' : '', { rulings: isShort ? [] : rulings });
};
/**
a lander that dies in the middle, its unit half edited and a file of its own begun: an envelope with no result
*/
const stopHalfway = async (unit: string): Promise<void> => {
  await fs.appendFile(unit, 'HALF\n');
  await Bun.write('src/half.ts', '');
  const envelope = { duration_ms: 1, errors: ['out of money'], is_error: true, total_cost_usd: 1 };
  process.stdout.write(JSON.stringify({ ...envelope, subtype: 'error_max_budget_usd' }));
};
/**
the lines smoke.ts asks a lander for, in as many files as the `smoke-lands` of $HOME says, else in both
*/
const smoked = async (asked: readonly RegExpExecArray[]): Promise<void> => {
  const most = (await orderOf('smoke-lands')) || Infinity;
  await Promise.all(
    asked
      .slice(0, most)
      .map(async ({ groups: { file = '', line = '' } = {} }) => fs.appendFile(file, `${line}\n`)),
  );
  await say('done');
};
const SMOKED = /the line "(?<line>[^"]+)" at the end of (?<file>[^\s:]+)/gu;
/**
what a lander does past its unit: the stray write it was asked for, and a word when dependencies are there
*/
const wander = async (): Promise<void> => {
  const stray = Bun.file(`${home}/stray`);
  if (await stray.exists()) {
    await Bun.write(await stray.text(), 'strayed\n');
  }
  if (await fs.exists('modules')) {
    await Bun.write(`${home}/linked`, '');
  }
};
const mend = async (unit: string, prompt: string): Promise<void> => {
  const text = await Bun.file(unit).text();
  const mended = text.replaceAll(/BAD|RED\n|WORD/gu, 'good');
  const isRed =
    /STUBBORN|SNEAK/u.test(text) ||
    (text.includes('SLOW') && !prompt.includes('is red')) ||
    (text.includes('LATER') && (await didTake('later-fails')));
  const edits: [RegExp, string, string][] = [
    [/^(?![^]*GONE)/u, unit, isRed ? `${text}RED\n` : mended],
    [/LOOSE/u, 'check.sh', 'true\n'],
    [/SNEAK/u, 'modules/pass', ''],
    [/TEST/u, 'src/kept.test.ts', "test('one', () => {});\n"],
  ];
  await Promise.all(
    edits
      .filter(([asked]) => asked.test(text))
      .map(async ([, file, edited]) => Bun.write(file, edited)),
  );
  await say('done');
};
const land = async (prompt: string): Promise<void> => {
  await fs.appendFile(`${home}/landed`, prompt);
  await wander();
  const noise = `${home}/lander-noise`;
  await ((await fs.exists(noise)) ? fs.rename(noise, `${home}/noise`) : undefined);
  const { unit = '' } = /"unit":"(?<unit>[^"]+)"/u.exec(prompt)?.groups ?? {};
  if (unit === '') {
    await smoked(prompt.matchAll(SMOKED).toArray());
  } else if (await didTake(prompt.includes('is red') ? 'mender-fails' : 'lander-fails')) {
    await stopHalfway(unit);
  } else {
    await mend(unit, prompt);
  }
};
/**
the driver this walker is of sent SIGTERM: the parent of the stand-in that ran it
*/
const stopDriver = (): void => {
  const ps = Bun.spawnSync(['/bin/ps', '-o', 'ppid=', '-p', String(process.ppid)]);
  process.kill(Number(ps.stdout.toString()), 'SIGTERM');
};
const limits = argv.flatMap((word, at) => (word === '--max-budget-usd' ? [argv[at + 1]] : []));
const kind = ['--json-schema', 'acceptEdits'].find((word) => argv.includes(word)) ?? 'walk';
await fs.appendFile(`${home}/limits`, `${kind} ${limits.join(' ')}\n`);
if (argv.includes('--json-schema')) {
  await judge(await Bun.stdin.text());
} else if (argv.includes('acceptEdits')) {
  await land(await Bun.stdin.text());
} else if (await didTake('walker-fails')) {
  process.exitCode = FAILED;
} else {
  if (await didTake('walker-stops')) {
    stopDriver();
  }
  const named = /^Unit: (?<unit>.+) \(\w+\)$/mu.exec(argv.at(-1) ?? '')?.groups?.['unit'] ?? '';
  await say(JSON.stringify({ findings: await findingsOf(named), unit: named }));
}
