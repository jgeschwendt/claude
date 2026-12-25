// A small driver for the harness's tests, with walk.ts's arguments, ledger and exit codes: it walks each changed file of its scope, one at a time. A file in $HOME makes it hide what its walkers find: `silent` drops the findings, `holds` keeps them back and says so in its ledger. `repeats` makes each later pass propose again what it found in the files unchanged since, held back when it says `held`. `driver-stops` holds how many passes end after one walk, exit 0, as a driver sent SIGTERM ends. `verdict-fails` refuses every verdict, and `landing-fails` each fault told landed, its ledger then telling weights; else they are kept in $HOME/verdicts. Its --report says nothing of rounds: it has none.
import {
  type Infer,
  boolean,
  float,
  int,
  list,
  object,
  parse,
  record,
  string,
  unknown,
} from 'verax';
import { type Unit, hashOf, unitsOf } from './units';

const fs = process.getBuiltinModule('node:fs');
const { HOME: home = '' } = Bun.env;
const [clone = '', scope = '', ...rest] = Bun.argv.slice(2);
const refusesLandings = fs.existsSync(`${home}/landing-fails`);
const kept = `${clone}/.git/line-walk/units`;
const findingsShape = list(record(unknown()));
const recordShape = object('record', {
  digest: string(),
  findings: findingsShape,
  unit: string(),
  written: int(),
});
const envelopeShape = object('envelope', {
  duration_ms: float(),
  is_error: boolean(),
  result: string(),
  total_cost_usd: float(),
});
const answerShape = object('answer', { findings: findingsShape, unit: string() });

/**
of what a walker found, what this driver's ledger tells: no weight, as one from before findings were weighed
*/
const toldOf = (findings: readonly Record<string, unknown>[]): unknown[] => {
  if (fs.existsSync(`${home}/silent`)) {
    return [];
  }
  const held = fs.existsSync(`${home}/holds`) ? { held: 'quiet' } : {};
  const weight = refusesLandings ? {} : { weight: undefined };
  return findings.map((finding) => Object.assign(finding, weight, held));
};
/**
`unit` walked and its record kept, a failed walk's told instead
*/
const walk = ({ digest, unit }: Unit, written: number): void => {
  const child = Bun.spawnSync(['claude', '-p', `Unit: ${unit} (file)`], { cwd: clone });
  if (child.exitCode !== 0) {
    process.stderr.write(`${unit}: its walker exited ${child.exitCode}\n`);
    process.exitCode = 1;
    return;
  }
  const { result } = parse(JSON.parse(child.stdout.toString()), envelopeShape);
  const answer = parse(JSON.parse(result), answerShape);
  const findings = toldOf(answer.findings);
  const text = JSON.stringify({ digest, findings, unit, written });
  fs.writeFileSync(`${kept}/${hashOf(unit)}.json`, text);
};
/**
how many units this pass walks before it stops
*/
const boundOf = (): number => {
  const file = `${home}/driver-stops`;
  const left = fs.existsSync(file) ? Number(fs.readFileSync(file, 'utf8')) : 0;
  if (left === 0) {
    return Infinity;
  }
  fs.writeFileSync(file, String(left - 1));
  return 1;
};
/**
what the records `before` propose, proposed again when $HOME/repeats asks it
*/
const repeat = (before: readonly Infer<typeof recordShape>[], written: number): void => {
  const order = `${home}/repeats`;
  const again = fs.existsSync(order) ? before : [];
  for (const { digest, findings: found, unit } of again) {
    const held = fs.readFileSync(order, 'utf8') === 'held' ? { held: 'quiet' } : {};
    const findings = found.map((finding) => Object.assign(finding, held));
    const text = JSON.stringify({ digest, findings, unit, written });
    fs.writeFileSync(`${kept}/${hashOf(unit)}.json`, text);
  }
};
const pass = async (): Promise<void> => {
  const { units } = await unitsOf({ repository: clone, scopes: [scope] });
  fs.mkdirSync(kept, { recursive: true });
  const records = fs
    .readdirSync(kept)
    .map((name) => parse(JSON.parse(fs.readFileSync(`${kept}/${name}`, 'utf8')), recordShape));
  const last = Math.max(0, ...records.map(({ written }) => written));
  const due = units.filter(({ digest, unit }) =>
    records.every((each) => each.unit !== unit || each.digest !== digest),
  );
  for (const [at, unit] of due.slice(0, boundOf()).entries()) {
    walk(unit, last + at + 1);
  }
  const again = records.filter(({ unit }) => due.every((each) => each.unit !== unit));
  repeat(again, last + units.length + 1);
};

if (scope === '--report') {
  process.stdout.write('proposals 0\n');
} else if (scope !== '--verdict') {
  await pass();
} else if (
  fs.existsSync(`${home}/verdict-fails`) ||
  (refusesLandings && rest.at(-1) === 'landed')
) {
  process.stderr.write('no such finding\n');
  process.exitCode = 1;
} else {
  fs.appendFileSync(`${home}/verdicts`, `${rest.join(' ')}\n`);
}
