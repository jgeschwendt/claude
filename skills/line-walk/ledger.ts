// The ledger under `<Git dir>/line-walk`: one record per (unit, focus) in units/, written beside then renamed so it
// lands whole, and claims/, the lock that gives each unit one walker in a fleet. A claim is named by the unit's sha256,
// a record by its key's: the unit alone for the plain walk, so a record written before foci reads as that walk.
import { type Infer, type Schema, enums, int, list, object, optional, parse, string } from 'verax';

const VERDICTS = ['accept', 'reject'] as const;
const verdictShape = enums('Verdict', VERDICTS);
const findingShape = object('Finding', {
  line: optional(int()),
  proposal: string(),
  reason: optional(string()),
  rung: string(),
  verdict: optional(verdictShape),
  what: string(),
  why: string(),
});
const recordShape = object('Record', {
  digest: string(),
  error: optional(string()),
  findings: list(findingShape),
  // the rung, walk or `structure` a --forever deepening walked alone; none for the plain walk
  focus: optional(string()),
  // the plain record's alone: the unit's judged findings carried from its records' earlier digests, so a re-walk is
  // briefed with them; none before history began, read as empty
  history: optional(list(findingShape)),
  unit: string(),
  // the ledger's write count when it was walked, its age: none before the count began, the oldest
  written: optional(int()),
});
type Finding = Infer<typeof findingShape>;
type UnitRecord = Infer<typeof recordShape>;
type VerdictWord = Infer<typeof verdictShape>;
const fs = process.getBuiltinModule('node:fs/promises');
// a unit's judged history keeps its newest 30 findings, the oldest dropped, so its record and every brief stay bounded
const HISTORY = 30;

const identityOf = ({ line, proposal, reason, rung, verdict, what }: Finding): string =>
  JSON.stringify([rung, line, what, proposal, verdict, reason]);
/**
`findings` each once, the first of equals kept in place
*/
const distinct = (findings: readonly Finding[]): Finding[] =>
  Map.groupBy(findings, identityOf)
    .values()
    .flatMap((equals) => equals.slice(0, 1))
    .toArray();
/**
a unit's judged history across its `records`: the plain record's carried history, then every judged finding of each
record, each once, the newest HISTORY
*/
const historyOf = (records: readonly UnitRecord[]): Finding[] =>
  distinct([
    ...records.flatMap(({ history = [] }) => history),
    ...records.flatMap(({ findings }) => findings.filter(({ verdict }) => verdict !== undefined)),
  ]).slice(-HISTORY);

/**
what a walker answers for `unit`: one object, its findings on the unit's own `rungs`, an empty list meaning keep
*/
const answerShapeOf = (
  unit: string,
  rungs: readonly string[],
): Schema<{ findings: Finding[]; unit: string }> => {
  const proposalShape = object('Proposal', {
    line: optional(int()),
    proposal: string(),
    rung: enums('Rung', rungs),
    what: string(),
    why: string(),
  });
  return object('Answer', { findings: list(proposalShape), unit: enums('Unit', [unit]) });
};
const sha256 = (data: string | Uint8Array): string => {
  const hasher = new Bun.CryptoHasher('sha256');
  return hasher.update(data).digest('hex');
};
const recordPath = (state: string, unit: string, focus?: string): string =>
  `${state}/units/${sha256(focus === undefined ? unit : `${unit}\0${focus}`)}.json`;
const claimPath = (state: string, unit: string): string => `${state}/claims/${sha256(unit)}`;
const isCode = (error: unknown, code: string): boolean =>
  Error.isError(error) && 'code' in error && error.code === code;
/**
`promise`'s value, or `fallback` when it failed with `code`; any other failure stands
*/
const unless = async <T>(promise: Promise<T>, code: string, fallback: T): Promise<T> => {
  try {
    return await promise;
  } catch (error) {
    if (isCode(error, code)) {
      return fallback;
    }
    throw error;
  }
};
/**
the pid a claim names, empty when nothing claims it
*/
const holderOf = async (target: string): Promise<string> =>
  unless(Bun.file(target).text(), 'ENOENT', '');

/**
the ledger directory of `gitDirectory`, its two subdirectories made
*/
const ledgerOf = async (gitDirectory: string): Promise<string> => {
  const state = `${gitDirectory}/line-walk`;
  await fs.mkdir(`${state}/units`, { recursive: true });
  await fs.mkdir(`${state}/claims`, { recursive: true });
  return state;
};
const load = async (
  state: string,
  unit: string,
  focus?: string,
): Promise<UnitRecord | undefined> => {
  const file = Bun.file(recordPath(state, unit, focus));
  return (await file.exists()) ? parse(await file.json(), recordShape) : undefined;
};
/**
every record in the ledger
*/
const all = async (state: string): Promise<UnitRecord[]> => {
  const glob = new Bun.Glob('*.json');
  const names = await Array.fromAsync(glob.scan({ cwd: `${state}/units` }));
  return Promise.all(
    names.map(async (name) => parse(await Bun.file(`${state}/units/${name}`).json(), recordShape)),
  );
};
/**
`record` written beside its file, then renamed over it: a reader sees the old record or the new one, never part
*/
const save = async (state: string, record: UnitRecord): Promise<void> => {
  const target = recordPath(state, record.unit, record.focus);
  const part = `${target}.${process.pid}.part`;
  await Bun.write(part, `${JSON.stringify(record, undefined, 2)}\n`);
  await fs.rename(part, target);
};
/**
the (unit, focus) record removed while no finding of it has a verdict and it carries no history; a judged one stays,
the history of its verdicts
*/
const forgetOpen = async (
  state: string,
  { focus, unit }: Pick<UnitRecord, 'focus' | 'unit'>,
): Promise<void> => {
  const stored = await load(state, unit, focus);
  if (stored !== undefined && historyOf([stored]).length === 0) {
    await fs.rm(recordPath(state, unit, focus), { force: true });
  }
};
/**
the highest write count among `records`, 0 for none
*/
const latestOf = (records: readonly UnitRecord[]): number =>
  Math.max(0, ...records.map(({ written = 0 }) => written));
const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: alive, another user's
    return isCode(error, 'EPERM');
  }
};
const didWriteClaim = async (target: string): Promise<boolean> => {
  await fs.writeFile(target, String(process.pid), { flag: 'wx' });
  return true;
};
const moveAside = async (target: string, aside: string): Promise<string> => {
  await fs.rename(target, aside);
  return Bun.file(aside).text();
};
/**
a claim whose pid `holder` is dead, moved aside by rename so one reaper wins; one that turns out to hold another pid
(claimed afresh since it was read) is put back
*/
const reap = async (target: string, holder: string): Promise<void> => {
  const aside = `${target}.${process.pid}.reaped`;
  const moved = await unless(moveAside(target, aside), 'ENOENT', holder);
  await (moved === holder ? fs.rm(aside, { force: true }) : fs.rename(aside, target));
};
/**
`unit` claimed for this process: true when it is ours, false when a live process holds it. A claim whose pid is dead
(a killed walker) is taken over.
*/
const didClaim = async (state: string, unit: string): Promise<boolean> => {
  const target = claimPath(state, unit);
  if (await unless(didWriteClaim(target), 'EEXIST', false)) {
    return true;
  }
  const holder = await holderOf(target);
  if (holder !== '' && isAlive(Number(holder))) {
    return false;
  }
  await reap(target, holder);
  return unless(didWriteClaim(target), 'EEXIST', false);
};
/**
the claim removed, only while it is still this process's
*/
const release = async (state: string, unit: string): Promise<void> => {
  const target = claimPath(state, unit);
  if ((await holderOf(target)) === String(process.pid)) {
    await fs.rm(target, { force: true });
  }
};
/**
`body` run under `unit`'s claim, let go after whether it resolved or threw; undefined, `body` never run, while a live
process holds it
*/
const claimed = async <T>(
  state: string,
  unit: string,
  body: () => Promise<T>,
): Promise<T | undefined> => {
  if (!(await didClaim(state, unit))) {
    return undefined;
  }
  try {
    return await body();
  } finally {
    await release(state, unit);
  }
};

export {
  all,
  answerShapeOf,
  claimed,
  distinct,
  type Finding,
  forgetOpen,
  historyOf,
  latestOf,
  ledgerOf,
  load,
  save,
  sha256,
  type UnitRecord,
  type VerdictWord,
  verdictShape,
};
