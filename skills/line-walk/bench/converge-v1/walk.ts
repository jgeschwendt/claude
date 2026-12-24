// walkerOf: a driver run over a clone as its users run it, held to have walked it whole, what it proposed read from its ledger, and the verdicts told back to it.
import { type Infer, type ObjectOf, literal, parse } from 'verax';
import { ladderOf } from '#ladder';
import { identityOf } from '#ledger';
import { pooled } from '#pool';
import { tailOf } from '#shown';
import { byCodeUnit } from '#units';
import { filesIn } from './files';
import { type Ground, type Io, TRIES } from './ground';
import type { Judged } from './report';
import {
  type Landing,
  type Proposal,
  dueShape,
  findingFields,
  recordFields,
  taken,
  walkShape,
} from './shapes';

// walkers at once: this Mac is shared
const JOBS = 4;
const WALK_S = 7200;
const ASK_S = 120;
const ID = 8;

// the clone walked, `driver` or `auditor`, and the write count its ledger's older records end at
type Walk = { at: string; name: string; since: number };
type Walked = Infer<typeof walkShape>;
type UnitRecord = ObjectOf<typeof recordFields>;
type Driver = {
  // the rungs and walks in its report's order
  ranks: readonly string[];
  tell: (
    round: string,
    shown: readonly Judged[],
    landings: ReadonlyMap<string, Landing>,
  ) => Promise<void>;
  walk: (round: string, asked: Walk) => Promise<Walked>;
};

const refusalOf = async (what: string, code: number, log: string): Promise<string> =>
  `${what} exited ${code}: ${tailOf(await Bun.file(`${log}.err`).text())}`;
const keyOf = ({ held, id }: Proposal): string => `${held === undefined ? 0 : 1}${id}`;
/**
the ledger of the clone `at`, none before its first walk
*/
const recordsIn = async (at: string): Promise<UnitRecord[]> => {
  const files = await filesIn(`${at}/.git`, 'line-walk/units/*.json');
  return pooled(files, 1, async (file) =>
    taken(await Bun.file(`${at}/.git/${file}`).json(), recordFields),
  );
};
/**
the proposals of the records written after `since` in the ledger of the clone `at`, each with an id that tells a judge nothing; the shown before the held, in the ids' order
*/
const proposalsIn = async (at: string, since: number): Promise<Walked> => {
  const records = await recordsIn(at);
  const proposals = records
    .filter(({ written }) => written > since)
    .flatMap(({ findings, unit }) =>
      findings.map((raw, index) => {
        const finding = taken(raw, findingFields);
        const ref = `${index + 1}@${identityOf(finding).slice(0, ID)}`;
        return { ...finding, id: crypto.randomUUID().slice(0, ID), ref, unit };
      }),
    )
    .toSorted((left, right) => byCodeUnit(keyOf(left), keyOf(right)));
  return { proposals, written: Math.max(since, ...records.map(({ written }) => written)) };
};

const walkerOf = async (
  { child, directory, logs, recorder, root, step, tree }: Ground,
  scopes: readonly string[],
  { stderr }: Io,
): Promise<Driver> => {
  const ladder = ladderOf(await Bun.file(`${directory}/frozen/driver/SKILL.md`).text());
  /**
  the units of the clone `at` with no clean record at the content they have now, by the driver's own list and its ledger: its exit code cannot tell, since a driver stopped half way exits 0
  */
  const unwalkedOf = async (round: string, { at, name }: Walk): Promise<string[]> => {
    const log = `${logs}/${round}-due`;
    const command = [process.execPath, `${import.meta.dir}/due.ts`];
    const asked = [...command, `${directory}/frozen/${name}`, at, ...scopes];
    const code = await child(asked, { cwd: root, log, seconds: ASK_S });
    if (code !== 0) {
      throw new Error(await refusalOf(`${round}: the driver's list of units`, code, log));
    }
    const due = parse(await Bun.file(log).json(), dueShape);
    const records = await recordsIn(at);
    const isWalked = (unit: string, digest: string): boolean =>
      records.some(
        (record) => record.unit === unit && record.digest === digest && record.error === undefined,
      );
    return due.filter(({ digest, unit }) => !isWalked(unit, digest)).map(({ unit }) => unit);
  };
  /**
  one pass of the driver `name`: why it is no whole walk, or nothing
  */
  const once = async (round: string, asked: Walk): Promise<string | undefined> => {
    const log = `${logs}/${round}-walk`;
    const command = [process.execPath, `${directory}/frozen/${asked.name}/walk.ts`, asked.at];
    const path = await recorder(`${round}-walk`);
    const how = { cwd: root, log, path, seconds: WALK_S };
    const code = await child([...command, ...scopes, '--jobs', String(JOBS)], how);
    if (code !== 0) {
      return refusalOf(`${round}: the driver`, code, log);
    }
    const [first, ...rest] = await unwalkedOf(round, asked);
    return first === undefined
      ? undefined
      : `${round}: the driver exited 0 with ${rest.length + 1} units not walked, ${first} the first`;
  };
  /**
  passes until one is whole: after one stopped or with a walk that erred, the next walks what it left alone
  */
  const pass = async (round: string, asked: Walk, left = TRIES): Promise<void> => {
    const why = await once(round, asked);
    if (why === undefined) {
      return;
    }
    if (left === 1) {
      // a cap reached in this pass is the reason, and is thrown as such
      await recorder(`${round}-walk`);
      throw new Error(why);
    }
    stderr(`${why}; run again`);
    await pass(round, asked, left - 1);
  };
  /**
  the round's walk: every unit the driver finds due in the clone `at`, once
  */
  const walk = async (round: string, asked: Walk): Promise<Walked> =>
    step(`${round}-walk`, walkShape, async () => {
      await pass(round, asked);
      return proposalsIn(asked.at, asked.since);
    });
  /**
  the round's verdicts told to the driver, whose next briefs carry them; an accepted change that did not land is a reject, with why
  */
  const tell = async (
    round: string,
    shown: readonly Judged[],
    landings: ReadonlyMap<string, Landing>,
  ): Promise<void> => {
    await step(`${round}-told`, literal(true), async () => {
      await pooled(shown, 1, async ({ proposal: { id, ref, unit }, ruling }) => {
        const { outcome } = landings.get(id) ?? {};
        const word = outcome === 'landed' ? 'accept' : 'reject';
        const reason = `${outcome === undefined ? 'judged' : `accepted, ${outcome}`}: ${ruling.why}`;
        const command = [process.execPath, `${directory}/frozen/driver/walk.ts`, tree, '--verdict'];
        const how = { cwd: root, log: `${logs}/verdict`, seconds: ASK_S };
        const code = await child([...command, unit, ref, word, reason], how);
        if (code !== 0) {
          throw new Error(await refusalOf(`a verdict on ${unit} ${ref}`, code, how.log));
        }
      });
      return true;
    });
  };
  return { ranks: 'ranks' in ladder ? ladder.ranks : [], tell, walk };
};

export { recordsIn, walkerOf };
