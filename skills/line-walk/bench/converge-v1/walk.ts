// walkerOf: a driver run over a clone as its users run it, held to have walked it whole, what it proposed read from its ledger, and the verdicts told back to it.
import { type Infer, type ObjectOf, literal, parse, string } from 'verax';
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
  stands: (round: string) => Promise<string>;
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
the finding `raw`, the `index`th of its unit's record, and `ref`, how the driver's --verdict names it
*/
const namedOf = (
  raw: unknown,
  index: number,
): ObjectOf<typeof findingFields> & Pick<Proposal, 'ref'> => {
  const finding = taken(raw, findingFields);
  return { ...finding, ref: `${index + 1}@${identityOf(finding).slice(0, ID)}` };
};
/**
of the units `due` in the clone `at`, those with no clean record at the content they have now, or of the newest round of a driver that has them, which walks a directory once
*/
const leftOf = async (at: string, due: Infer<typeof dueShape>): Promise<string[]> => {
  const records = await recordsIn(at);
  const rounds = await filesIn(`${at}/.git/line-walk`, 'rounds/*.json');
  const newest = Math.max(0, ...rounds.map((file) => Number(/\d+/u.exec(file)?.[0])));
  const isWalked = ({ digest, kind, unit }: (typeof due)[number]): boolean =>
    records.some(
      ({ error, round, ...record }) =>
        record.unit === unit &&
        error === undefined &&
        (newest === 0 ? record.digest === digest : kind === 'directory' || round === newest),
    );
  return due.filter((each) => !isWalked(each)).map(({ unit }) => unit);
};
/**
the proposals of the records written after `since` in the ledger of the clone `at`, but those carried from an earlier round, proposed then, each with an id that tells a judge nothing; the shown before the held, in the ids' order
*/
const proposalsIn = async (at: string, since: number): Promise<Walked> => {
  const records = await recordsIn(at);
  const proposals = records
    .filter(({ written }) => written > since)
    .flatMap(({ findings, unit }) =>
      findings
        .map((raw, index) => namedOf(raw, index))
        .filter(({ round }) => round === undefined)
        .map((finding) =>
          Object.assign(finding, {
            id: crypto.randomUUID().slice(0, ID),
            unit,
            // a witness of its own would tell a judge the walker called it a fault
            why: [finding.why, finding.witness].filter(Boolean).join(' '),
          }),
        ),
    )
    .toSorted((left, right) => byCodeUnit(keyOf(left), keyOf(right)));
  return { proposals, written: Math.max(since, ...records.map(({ written }) => written)) };
};
/**
what a ruling is told the driver as, one call each: its verdict and the judge's weight, then what landed; to a driver that has no weights, an accepted change that did not land is a reject, with why
*/
const wordsOf = (
  weight: string | undefined,
  ruling: Judged['ruling'],
  outcome?: Landing['outcome'],
): string[][] => {
  const reason = `${outcome === undefined ? 'judged' : `accepted, ${outcome}`}: ${ruling.why}`;
  const isIn = outcome === 'landed';
  return weight === undefined
    ? [[isIn ? 'accept' : 'reject', reason]]
    : [[ruling.verdict, reason, '--weight', ruling.weight], ...(isIn ? [['landed']] : [])];
};
/**
how the driver names `proposal` now in the ledger of the clone `at`, since a walk may have renumbered it, or nothing once it has let it go: a fault judged something less, or a duplicate, that was then walked over
*/
const refNow = async (at: string, { ref, unit }: Proposal): Promise<string | undefined> => {
  const records = await recordsIn(at);
  const refs = records
    .filter((record) => record.unit === unit)
    .flatMap(({ findings }) => findings.map((raw, index) => namedOf(raw, index).ref));
  const identity = ref.slice(ref.indexOf('@'));
  return refs.includes(ref) ? ref : refs.find((each) => each.endsWith(identity));
};

const walkerOf = async (
  { child, directory, logs, recorder, root, step, tree }: Ground,
  scopes: readonly string[],
  { stderr }: Io,
): Promise<Driver> => {
  const ladder = ladderOf(await Bun.file(`${directory}/frozen/driver/SKILL.md`).text());
  /**
  the units of the clone `at` not walked (leftOf), by the driver's own list and its ledger: its exit code cannot tell, since a driver stopped half way exits 0
  */
  const unwalkedOf = async (round: string, { at, name }: Walk): Promise<string[]> => {
    const log = `${logs}/${round}-due`;
    const command = [process.execPath, `${import.meta.dir}/due.ts`];
    const asked = [...command, `${directory}/frozen/${name}`, at, ...scopes];
    const code = await child(asked, { cwd: root, log, seconds: ASK_S });
    if (code !== 0) {
      throw new Error(await refusalOf(`${round}: the driver's list of units`, code, log));
    }
    return leftOf(at, parse(await Bun.file(log).json(), dueShape));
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
  the driver asked `what` with `words`: what it said. It may refuse a landing, one that touched nothing it walked: that is told here, and shows in how it says it stands; any other refusal is thrown
  */
  const asked = async (what: string, ...words: readonly string[]): Promise<string> => {
    const command = [process.execPath, `${directory}/frozen/driver/walk.ts`, tree, ...words];
    const log = `${logs}/asked`;
    const code = await child(command, { cwd: root, log, seconds: ASK_S });
    if (code !== 0) {
      const refusal = await refusalOf(what, code, log);
      if (words.at(-1) !== 'landed') {
        throw new Error(refusal);
      }
      stderr(refusal);
    }
    return Bun.file(log).text();
  };
  /**
  how the driver itself says the round stands, its --report's word: nothing of a driver that has no rounds
  */
  const stands = async (round: string): Promise<string> =>
    step(`${round}-stands`, string(), async () => {
      const text = await asked(`${round}: the driver's report`, '--report');
      return /^(?:settled at|round \d+ not settled).*?(?= · )/mu.exec(text)?.[0] ?? '';
    });
  /**
  the round's verdicts told to the driver, whose next briefs carry them. The rejected first, so a copy of an accepted one, the same text, never undoes its verdict
  */
  const tell = async (
    round: string,
    shown: readonly Judged[],
    landings: ReadonlyMap<string, Landing>,
  ): Promise<void> => {
    await step(`${round}-told`, literal(true), async () => {
      const ordered = shown.toSorted((left, right) =>
        byCodeUnit(right.ruling.verdict, left.ruling.verdict),
      );
      await pooled(ordered, 1, async ({ proposal, ruling }) => {
        const { id, ref, unit, weight, what } = proposal;
        const now = weight === undefined ? ref : await refNow(tree, proposal);
        if (now === undefined) {
          stderr(`${round}: the driver let go of ${unit} ${what}, so it is not told of it`);
          return;
        }
        const told = wordsOf(weight, ruling, landings.get(id)?.outcome);
        const named = `a verdict on ${unit} ${now}`;
        await pooled(told, 1, async (words) => asked(named, '--verdict', unit, now, ...words));
      });
      return true;
    });
  };
  return { ranks: 'ranks' in ladder ? ladder.ranks : [], stands, tell, walk };
};

export { recordsIn, walkerOf };
