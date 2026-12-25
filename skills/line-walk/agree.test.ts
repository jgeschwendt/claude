// The ledger's readers over generated histories of small alphabets (four files, two texts a rung), so findings meet: a
// repository walked, deepened, judged and forgotten in random order, some walks cut off between their writes, while what
// the ledger outlives changes under it: the ladder's rungs and walks (gained, lost, renamed, moved, back again), the
// scopes, a file's content, its .gitattributes mark and the branch checked out, the driver restarted at each step. Each
// goes through the code that does it in a run (pass.ts, deepen.ts, verdict.ts, ledger.ts), with a walker that answers
// what the case drew. Every brief, as it is given, and every reader, after each step, is held to one account of what was
// judged: each text of a unit has one verdict, its newest, whichever record it was judged in; no duplicate is linked to
// itself or at odds with its original; no open proposal goes but by its verdict, a walk over it (--rewalk-open) or its
// unit leaving the tree; --report, --verdict and the brief agree.
import { expect, spyOn, test } from 'bun:test';
import type { Context } from './context';
import { deepen } from './deepen';
import {
  type Finding,
  type UnitRecord,
  all,
  forgetOpen,
  historyOf,
  identityOf,
  isOpen,
  ledgerOf,
  readListed,
  writesOf,
} from './ledger';
import { pooled } from './pool';
import { type Numbered, numbered, refOf, report } from './report';
import { GIT, commit, scratchDirectory } from './rig';
import { walkStale } from './stale';
import { byCodeUnit } from './units';
import { verdict } from './verdict';

// one history a case, and each record read as seldom as the checks allow: read over at every write, the file took 4.1 s of kernel time quiet, and ten suites of it at once stretched other tests past bun's 5 s; at 64 steps three suites on a busy machine took a case itself past it, and 16 cases of 32 fail for each mutant that 12 of 64 did ⁅measured 2026-12-24⁆
const STEPS = 32;
const CASES = 16;
const SEEDS = Array.from({ length: CASES }, (_unused, at) => at + 1);
// `hops:.` a file beside the walk of that name; the branch `other` holds neither b.ts nor lib
const FILES = ['a.ts', 'b.ts', 'hops:.', 'lib/c.ts'];
const LADDERS = [
  { files: ['line', 'file'], walks: ['stack'] },
  { files: ['file', 'line'], walks: ['stack', 'hops'] },
  { files: ['line', 'token', 'file'], walks: ['hops'] },
  { files: ['token'], walks: ['hops', 'stack'] },
];
const SCOPES = [['.'], ['lib'], ['a.ts', 'b.ts']];
// Park and Miller's minimal standard generator, each case from a fixed seed, so a failure reruns as it failed
const MODULUS = 2_147_483_647;
const MULTIPLIER = 16_807;
const seed = { state: 1 };
const random = (below: number): number => {
  seed.state = (seed.state * MULTIPLIER) % MODULUS;
  return seed.state % below;
};
const pick = <T>(from: readonly T[]): T | undefined => from[random(from.length)];
const isDrawn = (): boolean => random(2) === 0;

// what a step reads and writes: the account of what was judged (by unit and text, its newest verdict and reason as a
// brief tells them), each brief given beside what the account has it tell, whether the step's walks go over open
// proposals, the ledger's records as the step before left them, those whose open proposals it may replace, and what the
// driver last said
type World = {
  account: Map<string, string>;
  briefs: { listed: string[]; told: string[] }[];
  branch: 'main' | 'other';
  context: Context;
  isOver: boolean;
  records: readonly UnitRecord[];
  replaced: Set<string>;
  said: { stderr: string; stdout: string };
};
const unheard = (): void => undefined;
// the ledger's records as its last write left them, by unit and focus, each read once as it is written, and the renames left before the disk refuses one
const disk: { held: Map<string, UnitRecord>; renames: number } = {
  held: new Map(),
  renames: Infinity,
};
const told = ({ reason = '', verdict: word, weight, weighed = weight }: Finding): string =>
  `${word}${word === 'accept' ? ` ${weighed}` : ''}: ${reason}`;
const keyOf = (unit: string, finding: Finding): string => `${unit}\0${identityOf(finding)}`;
// the unit and text a duplicate links, as keyOf has them
const rootOf = ({ finding: { duplicateOf: link } }: Numbered): string =>
  `${link?.unit}\0${link?.identity}`;
const recordKeyOf = ({ focus = '', unit }: UnitRecord): string => `${unit}\0${focus}`;
const sorted = (texts: Iterable<string>): string[] => [...texts].toSorted(byCodeUnit);
const isOriginal = ({ finding }: Numbered): boolean =>
  finding.verdict !== undefined && finding.duplicateOf === undefined;
/**
what a brief for `unit` is to tell of what the ledger holds as it is given: each text judged, with its verdict, and each other that is a fault, or for a deepening any other not held back, open
*/
const listedFor = (
  account: World['account'],
  { isDeepened, unit }: { isDeepened: boolean; unit: string },
): string[] => {
  const held = disk.held
    .values()
    .filter((record) => record.unit === unit)
    .flatMap(({ findings, history = [] }) => [history, findings].flat())
    .toArray();
  const texts = new Map(held.map((finding) => [identityOf(finding), finding]));
  const shown = held.filter(
    (finding) => finding.held !== true && (isDeepened || finding.weight === 'fault'),
  );
  const open = new Set(shown.map((finding) => identityOf(finding)));
  return texts
    .entries()
    .map(([identity, finding]) => ({
      finding,
      isTold: open.has(identity),
      ruled: account.get(keyOf(unit, finding)),
    }))
    .filter(({ isTold, ruled }) => isTold || ruled !== undefined)
    .map(
      ({ finding: { proposal, rung }, ruled = 'open' }) => `- [${rung}] w → ${proposal} (${ruled})`,
    )
    .toArray();
};

/**
a repository of FILES, its branch `other` without b.ts and lib, and an empty ledger
*/
const worldOf = async (): Promise<World> => {
  const repository = scratchDirectory();
  await Promise.all(FILES.map(async (path) => Bun.write(`${repository}/${path}`, 'x\n')));
  await Bun.$`${GIT} init -q -b other --template= ${repository} && ${GIT} -C ${repository} add a.ts hops:.`;
  await commit(repository, 'seed');
  await Bun.$`${GIT} -C ${repository} checkout -q -b main && ${GIT} -C ${repository} add -A`;
  await commit(repository, 'rest');
  const state = await ledgerOf(`${repository}/.git`);
  const { signal: lost } = new AbortController();
  const KEPT = 65_536;
  const TIMEOUT = 60;
  const world: Omit<World, 'context'> = {
    account: new Map(),
    branch: 'main',
    briefs: [],
    isOver: false,
    records: [],
    replaced: new Set(),
    said: { stderr: '', stdout: '' },
  };
  const answered = (prompt: string): string[] => {
    const PLACES = 4;
    const [list = '', rungs = '', unit = '', scope = ''] = prompt.split('\n@', PLACES);
    const isDeepened = scope.startsWith('Walk only this:');
    world.briefs.push({
      listed: listedFor(world.account, { isDeepened, unit }),
      told: list.split('\n').filter((line) => line.startsWith('- [')),
    });
    if (world.isOver) {
      world.replaced.add(`${unit}\0${isDeepened ? rungs : ''}`);
    }
    const findings = rungs
      .split(' | ')
      .flatMap((rung) =>
        ['p1', 'p2'].map((proposal) => ({
          paths: ['a.ts:1'],
          proposal,
          rung,
          weight: isDrawn() ? 'fault' : 'structure',
          what: 'w',
          why: 'y',
          witness: 'n',
        })),
      )
      .filter(() => isDrawn());
    return [JSON.stringify({ findings, unit })];
  };
  const context: Context = {
    brief: '{{earlier}}\n@{{rungs}}\n@{{unit}}\n@{{scope}}',
    errored: new Set(),
    io: {
      env: { PATH: `${GIT[0]?.slice(0, -'/git'.length)}:/usr/bin:/bin` },
      now: Date.now,
      skill: '',
      stderr: (text) => {
        world.said.stderr = text;
      },
      stdout: (text) => {
        world.said.stdout = text;
      },
    },
    jobs: 1,
    known: new Map(),
    // its rungs and walks one of LADDERS from the first step on
    ladder: { files: [], ranks: [], text: '', walks: [] },
    repository,
    rewalkOpen: false,
    scopes: ['.'],
    started: 0,
    state,
    thinking: {},
    timeout: TIMEOUT,
    walker: {
      args: answered,
      command: '/bin/echo',
      environment: [],
      isLocal: false,
      jobs: 1,
      kept: KEPT,
      read: (text) => ({ text }),
    },
    watchdog: { add: unheard, delete: unheard, lost },
    writes: { count: 0 },
  };
  return Object.assign(world, { context });
};
/**
the context of a driver just started: nothing erred, no write counted, over open proposals or not
*/
const restarted = (world: World, isOver: boolean): Context => {
  world.isOver = isOver;
  return { ...world.context, errored: new Set(), rewalkOpen: isOver, writes: { count: 0 } };
};

/**
a file walked at a digest of its own over its open proposals, plain or on one focus of the ladder, now and then killed at one of its writes
*/
const walked = async (world: World, step: number): Promise<void> => {
  const context = restarted(world, true);
  const { files: rungs } = context.ladder;
  const [unit, focus] = [pick(['a.ts', 'b.ts']) ?? '', pick([undefined, ...rungs])];
  const { records } = world;
  context.writes.count = writesOf(records);
  disk.renames = pick([0, 1, Infinity, Infinity]) ?? 0;
  const walk = { digest: `d${step}`, kind: 'file', marked: [], rungs, unit } as const;
  const known = records.filter((record) => record.unit === unit);
  // a round of its own, past every one before it, of a tree no one kept
  const at = {
    number: 1 + Math.max(0, ...records.map(({ round = 0 }) => round)),
    rounds: [],
    tree: new Map(),
  };
  expect(['error', 'walked']).toContain(await walkStale(walk, context, { at, focus, known }));
  disk.renames = Infinity;
};
/**
a run's turn over the tree as it stands: one pass, then one deepening
*/
const ran = async (world: World): Promise<void> => {
  await deepen(restarted(world, random(FILES.length) === 0), { rest: 'go' });
};
/**
what the next run is given changed: the ladder, the scopes, a file's content or mark, or the branch
*/
const changed = async (world: World, step: number): Promise<void> => {
  const { context } = world;
  const { repository } = context;
  if (isDrawn()) {
    Object.assign(context.ladder, pick(LADDERS));
    context.scopes = pick(SCOPES) ?? [];
    return;
  }
  const changes = [
    async (): Promise<void> => {
      world.branch = world.branch === 'main' ? 'other' : 'main';
      await Bun.$`${GIT} -C ${repository} checkout -q ${world.branch}`;
    },
    // the one file both branches hold alike, so a checkout carries its change
    async (): Promise<unknown> => Bun.write(`${repository}/a.ts`, `${step}\n`),
    async (): Promise<unknown> => {
      const marked = isDrawn() ? `${pick(FILES)} linguist-generated\n` : '';
      return Bun.write(`${repository}/.gitattributes`, marked);
    },
  ];
  await pick(changes)?.();
};
/**
the finding just judged, as it now stands `among` them all: linked to its own unit and text, that is a twin's, an
original; the one of its text, it is linked to nothing its duplicates are, and each has its verdict
*/
const linkHeld = (settled: Numbered, among: readonly Numbered[]): void => {
  const { finding, record } = settled;
  const key = keyOf(record.unit, finding);
  const twins = among.filter((each) => keyOf(each.record.unit, each.finding) === key);
  const linked = among.filter((each) => rootOf(each) === key);
  if (linked.some((each) => each.finding === finding)) {
    expect(twins.filter((twin) => isOriginal(twin))).not.toEqual([]);
  }
  const duplicates = twins.length === 1 ? linked : [];
  expect(duplicates.map((each) => each.finding.verdict)).toEqual(
    duplicates.map(() => (finding.duplicateOf === undefined ? finding.verdict : undefined)),
  );
};
const namedOf = ({
  finding,
  number: index,
  record: { unit },
}: Numbered): { identity: string; index: number; unit: string } => ({
  identity: refOf(index, finding).split('@', 2)[1] ?? '',
  index,
  unit,
});
/**
a finding judged, named as --report names it, or made a duplicate of any other; refused, it changes nothing
*/
const judged = async (world: World, step: number): Promise<void> => {
  const { account, context, records: before, replaced, said } = world;
  const findings = numbered(before);
  // half the time the finding a duplicate links and that duplicate, for a link to meet what it is to; always when that one is open, walked away and proposed again
  const open = new Set(
    findings
      .filter(({ finding }) => finding.verdict === undefined)
      .map(({ finding, record }) => keyOf(record.unit, finding)),
  );
  const duplicates = findings.filter(({ finding }) => finding.duplicateOf !== undefined);
  const stranded = duplicates.filter((each) => open.has(rootOf(each)));
  const duplicate = pick(stranded) ?? (isDrawn() ? pick(duplicates) : undefined);
  const root = duplicate === undefined ? '' : rootOf(duplicate);
  const linked = findings.findIndex(({ finding, record }) => keyOf(record.unit, finding) === root);
  const at = linked === -1 ? random(findings.length) : linked;
  // most often one judged, as only that can be an original
  const originals = findings.filter((each) => isOriginal(each));
  const named = random(FILES.length) === 0 ? undefined : pick(originals);
  const [found, original] = [findings[at], duplicate ?? named ?? pick(findings)];
  if (found === undefined || original === undefined) {
    return;
  }
  const word = isDrawn() ? 'accept' : 'reject';
  const ruling = isDrawn()
    ? ({ reason: `r${step}`, verdict: word } as const)
    : ({ original: namedOf(original), verdict: 'dup' } as const);
  const code = await verdict(context, { ...namedOf(found), ...ruling });
  const after = await all(context.state);
  if (code === 1) {
    const [was, is] = [before, after].map((records) =>
      sorted(records.map((record) => JSON.stringify(record))),
    );
    expect(is).toEqual(was);
    expect(said.stderr).toMatch(/ is the original of |duplicate of itself|is not judged/u);
    return;
  }
  const now = numbered(after);
  // a verdict renumbers nothing
  const settled = now[at] ?? found;
  expect(settled.finding.verdict).toBeDefined();
  account.set(keyOf(settled.record.unit, settled.finding), told(settled.finding));
  replaced.add(recordKeyOf(settled.record));
  linkHeld(settled, now);
};
/**
one record's unit gone from the tree: forgotten, unless judged
*/
const forgotten = async ({ context: { state }, records, replaced }: World): Promise<void> => {
  const record = pick(records);
  if (record === undefined) {
    return;
  }
  replaced.add(recordKeyOf(record));
  await forgetOpen(state, record);
};
/**
each open finding of `records`, by its record and text
*/
const openIn = (
  records: readonly UnitRecord[],
): { isFault: boolean; key: string; record: string; text: string }[] =>
  records.flatMap((record) =>
    record.findings
      .filter((finding) => isOpen(finding))
      .map((finding) => ({
        isFault: finding.weight === 'fault',
        key: `${recordKeyOf(record)}\0${identityOf(finding)}`,
        record: recordKeyOf(record),
        text: keyOf(record.unit, finding),
      })),
  );
/**
the account against the ledger: each judged text once in its unit's history, with its newest verdict; each proposal open before the step still so, unless its record was judged, walked or forgotten, a fault unless judged; --report listing each open finding by the reference --verdict takes, and each brief the step gave telling what it was to
*/
const agreed = async (world: World): Promise<void> => {
  const { account, briefs, context, records: before, replaced, said } = world;
  const records = await all(context.state);
  Object.assign(world, { records });
  const histories = Map.groupBy(records, ({ unit }) => unit)
    .entries()
    .toArray()
    .flatMap(([unit, held]) =>
      historyOf(held).map((finding) => `${keyOf(unit, finding)} ${told(finding)}`),
    );
  const accounts = account.entries().map(([key, ruled]) => `${key} ${ruled}`);
  expect(sorted(histories)).toEqual(sorted(accounts));
  const still = new Set(openIn(records).map(({ key }) => key));
  // a fault goes by its verdict alone, whatever its record went through
  const lost = openIn(before).filter(
    ({ isFault, key, record, text }) =>
      !still.has(key) && (isFault ? !account.has(text) : !replaced.has(record)),
  );
  expect(lost).toEqual([]);
  expect(briefs.map((brief) => sorted(brief.told))).toEqual(
    briefs.map(({ listed }) => sorted(listed)),
  );
  await report(context, false);
  const open = numbered(records)
    .filter(({ finding }) => isOpen(finding))
    .map(({ finding, number, record }) => `${record.unit} #${refOf(number, finding)}`);
  const [listed = ''] = said.stdout.split('\nto land ', 1);
  const rows = listed.split('\n').filter((line) => line.includes(' #'));
  expect(sorted(rows.map((row) => row.split(' [', 1).join('')))).toEqual(sorted(open));
  replaced.clear();
  briefs.length = 0;
};

test.each(SEEDS)(
  'each text of a unit has one verdict, its newest, and each proposal stays open until judged, walked over or its unit gone, whatever is walked, judged or forgotten while the ladder, scopes, attributes and branch change: the history, each brief, --report and --verdict agree (seed %d)',
  async (first) => {
    seed.state = first;
    // no flush through the drive's cache, which each write would wait on
    using flushed = spyOn(await import('./libc'), 'fullSync').mockImplementation(unheard);
    const fs = process.getBuiltinModule('node:fs/promises');
    const { rename } = fs;
    using renamed = spyOn(fs, 'rename').mockImplementation(async (from, to) => {
      disk.renames -= 1;
      if (disk.renames < 0) {
        throw new Error('EIO');
      }
      await rename(from, to);
      const written = await readListed(String(to));
      for (const record of written) {
        disk.held.set(recordKeyOf(record), record);
      }
    });
    const world = await worldOf();
    const steps = Array.from({ length: STEPS }, (_unused, step) => step);
    // every other history walks two files alone, a process a step, on one rung, so their findings meet; the rest whole rounds of the tree
    const isNarrow = first % 2 === 0;
    Object.assign(world.context.ladder, LADDERS.at(isNarrow ? -1 : 0));
    const acts = isNarrow
      ? [walked, walked, walked, judged, judged, judged, judged, judged, forgotten]
      : [walked, walked, walked, judged, judged, judged, changed, changed, ran];
    // one at a time, so the draws come in one order
    await pooled(steps, 1, async (step) => {
      disk.held = new Map(world.records.map((record) => [recordKeyOf(record), record]));
      await pick(acts)?.(world, step);
      await agreed(world);
    });
    const { length: flushes } = flushed.mock.calls;
    expect(renamed.mock.calls.length).toBeLessThanOrEqual(flushes);
    expect(flushes).toBeGreaterThan(FILES.length);
  },
);
