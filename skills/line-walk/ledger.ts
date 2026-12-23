// The ledger under `<Git dir>/line-walk`: one record per (unit, focus) in units/, written beside, flushed to the drive,
// then renamed so it lands whole, a torn one refused by its path, and claims/, the lock (claim.ts) that gives each unit one walker
// in a fleet; what a killed run left is swept as it opens (sweep.ts). A claim is named by the unit's sha256, a record
// by its key's: the unit alone for the plain walk, so a record written before foci reads as that walk.
import { type Infer, type Schema, enums, int, list, object, optional, parse, string } from 'verax';
import { held } from './claim';
import { fullSync } from './libc';
import { FILES_AT_ONCE, pooled } from './pool';
import { sweep } from './sweep';

const VERDICTS = ['accept', 'reject'] as const;
const verdictShape = enums('Verdict', VERDICTS);
// a duplicate's original: its unit and identity (identityOf), the root of any chain, its verdict and reason copied
const originalShape = object('Original', { identity: string(), unit: string() });
const findingShape = object('Finding', {
  duplicateOf: optional(originalShape),
  line: optional(int()),
  proposal: string(),
  reason: optional(string()),
  rung: string(),
  verdict: optional(verdictShape),
  what: string(),
  why: string(),
  // in history alone: the write count of the walk that proposed it, its age there; none before it was kept, the oldest
  written: optional(int()),
});
const recordShape = object('Record', {
  digest: string(),
  error: optional(string()),
  findings: list(findingShape),
  // the rung, walk or `structure` a --forever deepening walked alone; none for the plain walk
  focus: optional(string()),
  // the plain record's, or a deepening's whose plain record is gone: the unit's judged findings carried from its records' earlier digests, so a re-walk is briefed with them; none before history began, read as empty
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

const sha256 = (data: string | Uint8Array): string => {
  const hasher = new Bun.CryptoHasher('sha256');
  return hasher.update(data).digest('hex');
};
// a finding's identity: the sha256 of what its walker proposed, which no verdict or renumbering changes
const identityOf = ({ line, proposal, rung, what }: Finding): string =>
  sha256(JSON.stringify([rung, line, what, proposal]));
/**
`findings` each once by identity and verdict, the first of equals kept in place
*/
const distinct = (findings: readonly Finding[]): Finding[] =>
  Map.groupBy(findings, (finding) =>
    JSON.stringify([identityOf(finding), finding.verdict, finding.reason]),
  )
    .values()
    .flatMap((equals) => equals.slice(0, 1))
    .toArray();
/**
a unit's judged history across its `records`: what each carries, then its own judged findings, the oldest walk's
first by its write count, equal ones in the order given, each once where it is newest, the newest HISTORY
*/
const historyOf = (records: readonly UnitRecord[]): Finding[] => {
  const judged = records
    .flatMap(({ findings, history = [], written }) => [
      ...history,
      ...Array.from(
        findings.filter(({ verdict }) => verdict !== undefined),
        (finding) => ({ ...finding, written }),
      ),
    ])
    .toSorted((left, right) => (left.written ?? 0) - (right.written ?? 0));
  return distinct(judged.toReversed()).slice(0, HISTORY).toReversed();
};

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
/**
the file name in units/ of the (unit, focus) record
*/
const recordName = ({ focus, unit }: Pick<UnitRecord, 'focus' | 'unit'>): string =>
  `${sha256(focus === undefined ? unit : `${unit}\0${focus}`)}.json`;
const recordPath = (state: string, unit: string, focus?: string): string =>
  `${state}/units/${recordName({ focus, unit })}`;
const claimPath = (state: string, unit: string): string => `${state}/claims/${sha256(unit)}`;

/**
the ledger directory of `gitDirectory`, its two subdirectories made and what a killed run left swept (sweep.ts)
*/
const ledgerOf = async (gitDirectory: string): Promise<string> => {
  const state = `${gitDirectory}/line-walk`;
  await fs.mkdir(`${state}/units`, { recursive: true });
  await fs.mkdir(`${state}/claims`, { recursive: true });
  await sweep(state);
  return state;
};
/**
the record at `path`, or a throw naming the file: a torn or foreign record refuses every mode until it is removed or
restored, never skipped, since skipping it would drop its verdicts unsaid
*/
const read = async (path: string): Promise<UnitRecord> => {
  const text = await Bun.file(path).text();
  try {
    return parse(JSON.parse(text), recordShape);
  } catch (error) {
    throw new Error(`${path} is no whole record; remove or restore it: ${String(error)}`, {
      cause: error,
    });
  }
};
const load = async (
  state: string,
  unit: string,
  focus?: string,
): Promise<UnitRecord | undefined> => {
  const path = recordPath(state, unit, focus);
  return (await Bun.file(path).exists()) ? read(path) : undefined;
};
/**
the record at `path`, or none when it is gone by the time it is read (a forget or a rival's rename since it was
listed); any other failure thrown, naming the path
*/
const readListed = async (path: string): Promise<UnitRecord[]> => {
  try {
    return [await read(path)];
  } catch (error) {
    if (Error.isError(error) && 'code' in error && error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
};
/**
every record in the ledger, each one listed and still there when read
*/
const all = async (state: string): Promise<UnitRecord[]> => {
  const glob = new Bun.Glob('*.json');
  const names = await Array.fromAsync(glob.scan({ cwd: `${state}/units` }));
  const records = await pooled(names, FILES_AT_ONCE, async (name) =>
    readListed(`${state}/units/${name}`),
  );
  return records.flat();
};
/**
`record` written beside its file and flushed through the drive's cache (F_FULLFSYNC: macOS's fsync stops at the drive),
then renamed over it and the directory synced: a reader sees the old record or the new one, never part, a power loss
included; a refused flush is thrown before the rename
*/
const save = async (state: string, record: UnitRecord): Promise<void> => {
  const target = recordPath(state, record.unit, record.focus);
  const part = `${target}.${process.pid}.part`;
  {
    await using handle = await fs.open(part, 'w');
    await handle.writeFile(`${JSON.stringify(record, undefined, 2)}\n`);
    fullSync(handle.fd, part);
  }
  await fs.rename(part, target);
  await using directory = await fs.open(`${state}/units`, 'r');
  await directory.sync();
};
/**
whether `record` outlives its unit, the memory of what was decided: a finding of it has a verdict, or it carries history
*/
const isJudged = (record: UnitRecord): boolean => historyOf([record]).length > 0;
/**
the (unit, focus) record removed unless it is judged (isJudged), resolving to the open proposals it held, so the
caller tells them
*/
const forgetOpen = async (
  state: string,
  { focus, unit }: Pick<UnitRecord, 'focus' | 'unit'>,
): Promise<number> => {
  const stored = await load(state, unit, focus);
  if (stored === undefined || isJudged(stored)) {
    return 0;
  }
  await fs.rm(recordPath(state, unit, focus), { force: true });
  return stored.findings.length;
};
/**
the highest write count among `records`, 0 for none
*/
const latestOf = (records: readonly UnitRecord[]): number =>
  Math.max(0, ...records.map(({ written = 0 }) => written));
/**
`body` run under `unit`'s claim (claim.ts), let go after whether it resolved or threw; undefined, `body` never run,
while a live process holds it
*/
const claimed = async <T>(
  state: string,
  unit: string,
  body: () => Promise<T>,
): Promise<T | undefined> => {
  const outcome = await held(claimPath(state, unit), body);
  return 'value' in outcome ? outcome.value : undefined;
};

export {
  all,
  answerShapeOf,
  claimed,
  distinct,
  type Finding,
  forgetOpen,
  historyOf,
  identityOf,
  isJudged,
  latestOf,
  ledgerOf,
  load,
  readListed,
  recordName,
  save,
  sha256,
  type UnitRecord,
  type VerdictWord,
  verdictShape,
};
