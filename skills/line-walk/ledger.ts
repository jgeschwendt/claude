// The ledger under `<Git dir>/line-walk`: one record per (unit, focus) in units/, written beside, flushed to the drive,
// then renamed so it lands whole, a torn one refused by its path, and claims/, the lock (claim.ts) that gives each unit one walker
// in a fleet; what a killed run left is swept as it opens (sweep.ts). A claim is named by the unit's sha256, a record
// by its key's: the unit alone for the plain walk, so a record written before foci reads as that walk. rounds/ is rounds.ts's.
import {
  type Infer,
  type Schema,
  boolean,
  enums,
  int,
  list,
  object,
  optional,
  parse,
  refine,
  string,
} from 'verax';
import { held } from './claim';
import { fullSync } from './libc';
import { FILES_AT_ONCE, pooled } from './pool';
import { sweep } from './sweep';

const VERDICTS = ['accept', 'reject'] as const;
const verdictShape = enums(VERDICTS);
// a duplicate's original: its unit and identity (identityOf), the root of any chain, its verdict and reason copied
const originalShape = object({ identity: string(), unit: string() });
// what a finding is, by brief.md's three questions
const WEIGHTS = ['fault', 'structure', 'wording'] as const;
const weightShape = enums('Weight', WEIGHTS);
const wordsShape = list(string());
const findingShape = object({
  duplicateOf: optional(originalShape),
  // the last line it touches, `line` the first
  end: optional(int()),
  // a repeat walk may not show it (repeat.ts): kept from --report and holding no round open, yet listed by --held and judged like any other
  held: optional(boolean()),
  // the ledger's write count when it was judged or told landed, its verdict's age: none in one judged before it was kept, whose record's count stands in
  judged: optional(int()),
  // its change was told landed
  landed: optional(boolean()),
  line: optional(int()),
  // the lines a directory's or walk's finding cites or would change, each `<file>:<first>-<last>` (repeat.ts)
  paths: optional(wordsShape),
  proposal: string(),
  reason: optional(string()),
  // the round it was found in, on one carried past its record's next walk
  round: optional(int()),
  rung: string(),
  verdict: optional(verdictShape),
  // the judge's weight, which stands over the walker's own
  weighed: optional(weightShape),
  weight: optional(weightShape),
  what: string(),
  why: string(),
  // a fault's: the input, state or two lines that show it
  witness: optional(string()),
  // in history alone: the write count of the record it was judged in, its age there; none before it was kept, the oldest
  written: optional(int()),
});
const recordShape = object({
  digest: string(),
  error: optional(string()),
  findings: list(findingShape),
  // the rung or walk a --forever deepening walked alone; none for the plain walk
  focus: optional(string()),
  // the plain record's, or a deepening's whose plain record is gone: the unit's judged findings carried from earlier walks, so a re-walk is briefed with them; none before history began, read as empty
  history: optional(list(findingShape)),
  // the round of its last walk that answered (rounds.ts), whose tree tells what changed since (repeat.ts), an erring walk since keeping it; none before rounds began
  round: optional(int()),
  // the rungs the plain walk was asked, so one the ladder gains since stales it (rounds.ts); none in a deepening's, nor in one from before they were kept, which reads as asked them all
  rungs: optional(wordsShape),
  // the round the plain walk was a repeat of, which a deepening after it is measured from too (repeat.ts); none in a deepening's, nor for a first walk
  since: optional(int()),
  unit: string(),
  // the ledger's write count when it was walked, its age: none before the count began, the oldest
  written: optional(int()),
});
type Finding = Infer<typeof findingShape>;
type UnitRecord = Infer<typeof recordShape>;
type VerdictWord = Infer<typeof verdictShape>;
type Weight = Infer<typeof weightShape>;
const fs = process.getBuiltinModule('node:fs/promises');
// a unit's judged history keeps its newest 30 findings, the oldest dropped, so its record and every brief stay bounded; nothing owed (isOwed) is read from there
const HISTORY = 30;

const sha256 = (data: string | Uint8Array): string => {
  const hasher = new Bun.CryptoHasher('sha256');
  return hasher.update(data).digest('hex');
};
/**
the bar: whether a finding, accepted or not judged yet, keeps the code from being settled: any fault, by the judge's weight, else the walker's, and one not judged from before findings were weighed, which may be one. The one place that says so, given the whole finding, its reason and witness too
*/
const isBlocking = ({ verdict, weighed, weight }: Finding): boolean => {
  const unsaid = verdict === undefined ? 'fault' : undefined;
  return verdict !== 'reject' && (weighed ?? weight ?? unsaid) === 'fault';
};
/**
whether `finding` is past the bar and not told landed. Only a verdict or a landing ends that: no walk replaces it, no newer verdict evicts it, and its record stays when its unit is gone
*/
const isOwed = (finding: Finding): boolean => isBlocking(finding) && finding.landed !== true;
/**
whether `finding` was held back and no one judged it since
*/
const isBack = (finding: Finding): boolean =>
  finding.verdict === undefined && finding.held === true;
/**
whether `finding` waits for a verdict; one held back waits for none
*/
const isOpen = (finding: Finding): boolean => finding.verdict === undefined && !isBack(finding);
// the age of a verdict, the higher the newer
const ageOf = ({ judged, written }: Finding): number => judged ?? written ?? 0;
// a finding's identity: the sha256 of what its walker proposed, which no verdict or renumbering changes
const identityOf = ({
  line,
  proposal,
  rung,
  what,
}: Pick<Finding, 'line' | 'proposal' | 'rung' | 'what'>): string =>
  sha256(JSON.stringify([rung, line, what, proposal]));
/**
the unit's findings judged across its `records`, by identity: one judged twice, in two records or carried and judged
again, holds its newest verdict alone. The oldest verdict first, by the write count it was judged at, else its walk's,
equal ones in the order given: what each record carries, then its own
*/
const judgedOf = (records: readonly UnitRecord[]): ReadonlyMap<string, Finding> => {
  const judged = records
    .flatMap(({ findings, history = [], written }) => [
      ...history,
      ...Array.from(
        findings.filter(({ verdict }) => verdict !== undefined),
        (finding) => ({ ...finding, written }),
      ),
    ])
    .toSorted((left, right) => ageOf(left) - ageOf(right));
  const newest = new Map<string, Finding>();
  for (const finding of judged) {
    const identity = identityOf(finding);
    // taken out first, so it stands where its newest verdict does
    newest.delete(identity);
    newest.set(identity, finding);
  }
  return newest;
};
/**
a unit's judged history across its `records` (judgedOf), the newest HISTORY
*/
const historyOf = (records: readonly UnitRecord[]): Finding[] =>
  judgedOf(records).values().toArray().slice(-HISTORY);
/**
`findings`' texts, by identity
*/
const textsOf = (findings: readonly Finding[]): ReadonlySet<string> =>
  new Set(findings.map((finding) => identityOf(finding)));
/**
`stored`'s findings past a walk that `found` more, the newest first: what it found but the text of one owed, which stands as it is; then, each stamped with the round it was found in, those owed (isOwed) and the newest HISTORY held back that it did not find again
*/
const keptPast = (stored: UnitRecord | undefined, found: readonly Finding[]): Finding[] => {
  const { findings = [], round } = stored ?? {};
  const owed = findings.filter((finding) => isOwed(finding));
  const [again, standing] = [textsOf(found), textsOf(owed)];
  const back = findings.filter((finding) => isBack(finding) && !again.has(identityOf(finding)));
  return [
    ...found.filter((finding) => !standing.has(identityOf(finding))),
    ...Array.from([owed, back.slice(0, HISTORY)].flat(), (finding) => ({ round, ...finding })),
  ];
};
/**
the highest write count `records` hold, a walk's or a verdict's: the next one counts on from it
*/
const writesOf = (records: readonly UnitRecord[]): number => {
  const highest = { count: 0 };
  // record by record: a wide ledger's counts spread into one call would overflow its arguments
  for (const { findings, history = [], written = 0 } of records) {
    const verdicts = [findings, history].flat().map(({ judged = 0 }) => judged);
    highest.count = Math.max(highest.count, written, ...verdicts);
  }
  return highest.count;
};

/**
what a walker answers for `unit`: one object, its findings on the unit's own `rungs`, each weighed, a fault with its witness and a directory's or walk's (`isAcross`) with the lines it cites; an empty list meaning keep
*/
const answerShapeOf = (
  unit: string,
  rungs: readonly string[],
  isAcross = false,
): Schema<{ findings: Finding[]; unit: string }> => {
  const weighedShape = object({
    end: optional(int()),
    line: optional(int()),
    paths: optional(wordsShape),
    proposal: string(),
    rung: enums('Rung', rungs),
    weight: weightShape,
    what: string(),
    why: string(),
    witness: optional(string()),
  });
  const provenShape = refine(
    weighedShape,
    'a fault with its witness',
    ({ weight, witness = '' }) => weight !== 'fault' || witness.trim() !== '',
  );
  const proposalShape = refine(
    provenShape,
    'a finding across files with its paths',
    ({ paths = [] }) => !isAcross || paths.length > 0,
  );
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
the ledger directory of `gitDirectory`, its subdirectories made and what a killed run left swept (sweep.ts)
*/
const ledgerOf = async (gitDirectory: string): Promise<string> => {
  const state = `${gitDirectory}/line-walk`;
  await Promise.all(
    ['claims', 'rounds', 'units'].map(async (part) =>
      fs.mkdir(`${state}/${part}`, { recursive: true }),
    ),
  );
  await sweep(state);
  return state;
};
/**
the file at `path` by `shape`, or a throw naming it: a torn or foreign one refuses every mode until it is removed or
restored, never skipped, since skipping it would drop its verdicts unsaid
*/
const readAs = async <T>(path: string, shape: Schema<T>): Promise<T> => {
  const text = await Bun.file(path).text();
  try {
    return parse(JSON.parse(text), shape);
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
  return (await Bun.file(path).exists()) ? readAs(path, recordShape) : undefined;
};
/**
the file at `path` by `shape`, or none when it is gone by the time it is read (a forget or a rival's rename since it was
listed); any other failure thrown, naming the path
*/
const readThere = async <T>(path: string, shape: Schema<T>): Promise<T[]> => {
  try {
    return [await readAs(path, shape)];
  } catch (error) {
    if (Error.isError(error) && 'code' in error && error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
};
const readListed = async (path: string): Promise<UnitRecord[]> => readThere(path, recordShape);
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
`value` written beside `target` and flushed through the drive's cache (F_FULLFSYNC: macOS's fsync stops at the drive): the part file, for its writer to put in place; a refused flush is thrown before it can
*/
const besideOf = async (target: string, value: unknown): Promise<string> => {
  const part = `${target}.${process.pid}.part`;
  await using handle = await fs.open(part, 'w');
  await handle.writeFile(`${JSON.stringify(value, undefined, 2)}\n`);
  fullSync(handle.fd, part);
  return part;
};
/**
`value` written beside `target` (besideOf), then renamed over it and its directory synced: a reader sees the old file
or the new one, never part, a power loss included
*/
const put = async (target: string, value: unknown): Promise<void> => {
  await fs.rename(await besideOf(target, value), target);
  await using directory = await fs.open(target.slice(0, target.lastIndexOf('/')), 'r');
  await directory.sync();
};
const save = async (state: string, record: UnitRecord): Promise<void> =>
  put(recordPath(state, record.unit, record.focus), record);
/**
whether `record` outlives its unit: a finding of it has a verdict or may be a fault (isOwed), or it carries history
*/
const isKept = (record: UnitRecord): boolean =>
  historyOf([record]).length > 0 || record.findings.some((finding) => isOwed(finding));
/**
the (unit, focus) record removed, resolving to the open proposals it held, so the caller tells them, or to nothing when
it is kept (isKept)
*/
const forgetOpen = async (
  state: string,
  { focus, unit }: Pick<UnitRecord, 'focus' | 'unit'>,
): Promise<number | undefined> => {
  const stored = await load(state, unit, focus);
  if (stored !== undefined && isKept(stored)) {
    return undefined;
  }
  await fs.rm(recordPath(state, unit, focus), { force: true });
  return (stored?.findings ?? []).filter((finding) => isOpen(finding)).length;
};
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
  besideOf,
  claimed,
  type Finding,
  forgetOpen,
  historyOf,
  identityOf,
  isBack,
  isBlocking,
  isKept,
  isOpen,
  isOwed,
  judgedOf,
  keptPast,
  ledgerOf,
  load,
  put,
  readListed,
  readThere,
  recordName,
  save,
  sha256,
  type UnitRecord,
  type VerdictWord,
  verdictShape,
  type Weight,
  weightShape,
  writesOf,
};
