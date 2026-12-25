// due.ts <driver dir> <clone> <scope>…: every unit that driver walks there, each with its digest now, as JSON: the ledger is held against it (walk.ts), since a driver stopped half way exits as one that finished does. A process of its own, as the code it asks is the driver's.
import { ladderOf } from '#ladder';
import type { unitsOf } from '#units';

const isLister = (module: unknown): module is { unitsOf: typeof unitsOf } =>
  typeof module === 'object' && module !== null && 'unitsOf' in module;

const [driver = '', repository = '', ...scopes] = Bun.argv.slice(2);
const lister: unknown = await import(`${driver}/units.ts`);
const ladder = ladderOf(await Bun.file(`${driver}/SKILL.md`).text());
if ('refusal' in ladder || !isLister(lister)) {
  throw new Error(`${driver} is no line-walk directory`);
}
const TIMEOUT_S = 60;
const tell = (text: string): void => {
  process.stderr.write(text);
};
const listed = await lister.unitsOf({
  io: { env: Bun.env, now: Date.now, skill: driver, stderr: tell, stdout: tell },
  ladder,
  repository,
  scopes,
  timeout: TIMEOUT_S,
});
const due = listed.units.map(({ digest, kind, unit }) => ({ digest, kind, unit }));
process.stdout.write(JSON.stringify(due));
