// smoke: what only real calls can show, at the least cost: one walk, one judge and one lander, each asked once on the target's own planted tree, each told as it is confirmed. The first that fails ends it.
import { type Start, filesIn } from './files';
import { type Io, groundOf } from './ground';
import { judgeOf } from './judge';
import { editing } from './land';
import { planterOf } from './plant';
import { answerIn } from './shapes';
import { recordsIn } from './walk';

const WALK_S = 1800;
const CENTS = 2;

const smoke = async (directory: string, start: Start, io: Io): Promise<string> => {
  const fs = process.getBuiltinModule('node:fs/promises');
  const ground = await groundOf(directory, { ...io, tries: 1 });
  const { child, git, logs, recorder, root, spentOf, tree } = ground;
  const { seed, target } = await planterOf(ground, start.repository);
  await seed();
  const say = (line: string): void => {
    io.stdout(`${line}\n`);
  };

  // the driver as a round runs it; every walker after the first is refused by the cap, so its exit code says nothing
  const log = `${logs}/smoke-walk`;
  const driver = [process.execPath, `${directory}/frozen/driver/walk.ts`, tree, ...target.scopes];
  const path = await recorder('smoke-walk');
  await child([...driver, '--jobs', '1'], { cwd: root, log, path, seconds: WALK_S });
  const [envelope] = await filesIn(`${directory}/calls`, 'smoke-walk-*');
  if (envelope === undefined) {
    throw new Error(`walk: the driver called no claude: ${log}.err`);
  }
  await answerIn(`${directory}/calls/${envelope}`, () => true);
  say('walk: claude is logged in with the environment a run gives it, and answered in an envelope');
  const records = await recordsIn(tree);
  const walked = records.find(({ error }) => error === undefined);
  if (walked === undefined) {
    throw new Error(`walk: the driver kept no clean record of it: ${log}.err`);
  }
  say(`walk: the driver read the answer and kept its record of ${walked.unit}`);

  const [plant] = target.plants;
  const planted = { proposal: 'mend it', unit: plant?.at ?? '', what: plant?.shows ?? '' };
  const proposal = { ...planted, id: 'smoke', ref: '1@smoke', rung: 'file', why: 'as it says' };
  const sha = git(tree, 'rev-parse', 'HEAD');
  const judged = await judgeOf(ground)('smoke', { landed: [], proposals: [proposal], sha });
  const ruled = judged.map(({ ruling: { verdict, weight } }) => `${verdict}, ${weight}`);
  say(`judge: its structured_output holds a ruling as asked for: ${ruled.join('')}`);

  const files = git(tree, 'ls-files', '--', ...target.scopes).split('\n');
  const wanted = ['.ts', '.md'].map(
    (kind) => files.find((file) => file.endsWith(kind) && !file.endsWith('.test.ts')) ?? kind,
  );
  const change = `Add the line "// smoke" at the end of ${wanted[0]} and the line "<!-- smoke -->" at the end of ${wanted[1]}: both, and nothing else. No test is wanted.`;
  await editing(ground, target.gate)('smoke-land', change);
  git(tree, 'add', '-A');
  const edited = git(tree, 'diff', '--cached', '--name-only').split('\n');
  const missing = wanted.filter((file) => !edited.includes(file));
  if (missing.length > 0) {
    throw new Error(`lander: it answered, and left ${missing.join(' and ')} unedited`);
  }
  say(`lander: its edits of ${wanted.join(' and ')} were accepted`);

  const { calls, dollars } = await spentOf('');
  const summary = `smoke passed · ${calls} calls, $${dollars.toFixed(CENTS)} of $${io.caps.dollars}\n`;
  await Bun.write(`${directory}/summary.part`, summary);
  await fs.rename(`${directory}/summary.part`, `${directory}/summary.txt`);
  return summary;
};

export { smoke };
