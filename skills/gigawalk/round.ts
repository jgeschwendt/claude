// walkRound(walk, view): one round over what is open. Every open part, file and folder is attacked once, a folder after
// the folders in it; each file's defender rules on what was brought; this script alone writes what is to land and lets
// the checks judge it; the maker rules on, and makes, what crosses. Each step is kept as it ends, so a round a killed
// run left goes on where it stood.
import { type Agents, readOf } from './agents';
import type { Ground, Io } from './clone';
import {
  type Part,
  type Patch,
  isTouching,
  linesIn,
  patched,
  patchesOf,
  sum,
  twinsOf,
} from './cut';
import {
  type Scene,
  type Upward,
  defendAsk,
  fileAsk,
  folderAsk,
  makerAsk,
  partsAsk,
  topAsk,
} from './prompts';
import { type Flight, type Live, type Options, type State, type Store, closeFlight } from './state';
import { type Target, type View, openIn, unneeded } from './view';

type Walk = { agents: Agents; ground: Ground; io: Io; options: Options; store: Store };
/**
a round under way, every step's first parameter; `number` counts from 1
*/
type Round = Walk & { flight: Flight; number: number; view: View };

// the parts one agent attacks together, by count and by lines
const PACK = 8;
const PACK_LINES = 110;
// the dollars the maker may spend, and those fresh challengers may
const MAKER = 3;
const FRESH = 1.2;
const TAIL = 2500;
// dollars past its prompt that an agent comes to by its answer, and by the reading its tools do, and those the maker does
// for each open part. All three are fitted, on the high side, to the whole cost of rounds that kept none by kind
// ⁅measured 2026-12-27 · five rounds over three folders, as in SKILL.md⁆; `kinds` in state.json is there to do better by
const AN_ANSWER = 0.1;
const BY_TOOLS = 0.4;
const MADE_OF_A_PART = 0.03;

/**
the dollars no round may spend, as fresh challengers may follow it
*/
const keptOf = ({ end, fresh }: Options): number => (end || fresh ? FRESH : 0);

const sceneOf = ({ store: { state }, view }: Pick<Round, 'store' | 'view'>): Scene => ({
  ...view,
  cases: state.cases,
  needs: state.needs,
  whole: state.whole,
});
const inState = ({ flight }: Round, ...states: Live['state'][]): Live[] =>
  flight.brought.filter((each) => states.includes(each.state));
/**
the patches `edits` make, when all of them stand inside their bringer's ground
*/
const patchesFor = (
  { view: { parts, texts } }: Round,
  { edits, file, unit }: Pick<Live, 'edits' | 'file' | 'unit'>,
): Patch[] => {
  const text = texts.get(file) ?? '';
  return patchesOf(text, parts.get(unit) ?? { from: 0, holes: [], to: text.length }, edits);
};

/**
the need of each part that has none yet; the first agent also says what the whole is for
*/
const sayNeeds = async (round: Round): Promise<void> => {
  const { agents, ground, store, view } = round;
  const { state } = store;
  const say = async (batch: readonly Part[]): Promise<void> => {
    const { needs, whole } = await agents.ask(topAsk(sceneOf(round), ground.folder, batch));
    state.whole ||= whole;
    for (const { need, unit } of needs) {
      state.needs[unit] = need;
    }
  };
  const batches = unneeded(view, state.needs);
  await agents.lanes(batches.slice(0, 1), say);
  await agents.lanes(batches.slice(1), say);
};

/**
`targets` in packs of one file and one question each
*/
const packsOf = (targets: readonly Target[], parts: View['parts']): Target[][] => {
  const packs: Target[][] = [];
  const linesOf = ({ id }: Target): number => linesIn(parts.get(id)?.code ?? '');
  for (const target of targets) {
    const [file] = target.files;
    const pack = packs.findLast(
      ([first]) => first?.files[0] === file && first?.seen === target.seen,
    );
    if (pack !== undefined && pack.length < PACK && sum([...pack, target], linesOf) <= PACK_LINES) {
      pack.push(target);
    } else {
      packs.push([target]);
    }
  }
  return packs;
};
const packAsk = (scene: Scene, pack: readonly Target[]): ReturnType<typeof partsAsk> => {
  const held = pack.flatMap(({ id }) => scene.parts.get(id) ?? []);
  return partsAsk(scene, held, pack[0]?.seen ?? 0);
};
/**
the dollars a round over what is open should come to: each agent it may ask by the prompt it would be given.
Each file with an open part has a defender, though nothing may be brought against it; the maker goes by those parts
*/
const estimate = (round: Pick<Round, 'store' | 'view'>): number => {
  const scene = sceneOf(round);
  const { files, folders, parts } = round.view.targets;
  const open = openIn(parts);
  const defended = new Set(open.flatMap((part) => part.files));
  const asks = [
    ...unneeded(round.view, scene.needs).map((batch) => topAsk(scene, '', batch)),
    ...packsOf(open, round.view.parts).map((pack) => packAsk(scene, pack)),
    ...openIn(files).map(({ id, seen }) => fileAsk(scene, id, seen)),
    ...openIn(folders).map(({ files: held, id: folder, seen }) =>
      folderAsk(scene, { below: [], files: held, folder, seen, twins: [] }),
    ),
    ...defended.values().map((file) => defendAsk(scene, file, [])),
  ];
  const agents = sum(
    asks,
    (ask) => readOf(ask) + AN_ANSWER + (ask.tools.length > 0 ? BY_TOOLS : 0),
  );
  return agents + Math.min(MAKER, open.length * MADE_OF_A_PART);
};
/**
`folders` by their depth, the deepest first
*/
const levelsOf = (folders: readonly Target[]): Target[][] =>
  [...Map.groupBy(folders, ({ id }) => (id === './' ? 0 : id.split('/').length))]
    .toSorted(([left], [right]) => right - left)
    .map(([, level]) => level);
/**
what `target`'s attacker said of `file`, taken in: it has had its look
*/
const hear = (
  round: Round,
  { id: unit, key, seen }: Target,
  {
    faults,
    file,
    proposals,
  }: {
    faults: string[];
    file: string;
    proposals: Pick<Live, 'edits' | 'gain' | 'what' | 'why'>[];
  },
): void => {
  const { flight, number, store } = round;
  const { state } = store;
  state.looks[unit] = { key, seen: seen + 1 };
  flight.asked.push(unit);
  const { run } = state;
  run.notes.push(...faults.filter((fault) => !run.notes.includes(fault)));
  for (const { edits, gain, what, why } of proposals) {
    const id = `r${number}p${flight.brought.length + 1}`;
    const live = { edits, file, gain, id, unit, what, why };
    flight.brought.push({ ...live, state: patchesFor(round, live).length > 0 ? 'own' : 'out' });
  }
};
const attackPack = async (round: Round, pack: readonly Target[]): Promise<void> => {
  const { answers, faults } = await round.agents.ask(packAsk(sceneOf(round), pack));
  for (const target of pack) {
    const own = answers.filter(({ unit }) => unit === target.id);
    const proposals = own.flatMap((answer) => answer.proposals);
    // one it passed over stays open
    if (own.length > 0) {
      hear(round, target, { faults, file: target.files[0] ?? '', proposals });
    }
  }
};
const attackFile = async (round: Round, target: Target): Promise<void> => {
  const told = await round.agents.ask(fileAsk(sceneOf(round), target.id, target.seen));
  hear(round, target, { ...told, file: target.id });
};
const isIn = (pair: readonly Part[], { files }: Target): boolean =>
  pair.every(({ file }) => files.includes(file));
const attackFolder = async (
  round: Round,
  target: Target,
  twins: readonly [Part, Part][],
): Promise<void> => {
  const { agents, flight, view } = round;
  const { files, id, seen } = target;
  const folder = id.slice(0, -1);
  const below = view.targets.folders.filter(
    (each) => each !== target && (folder === '.' || each.id.startsWith(id)),
  );
  const asked = folderAsk(sceneOf(round), {
    below: flight.brought.filter(
      ({ file }) => files.includes(file) || below.some((each) => each.id === `${file}/`),
    ),
    files,
    folder,
    seen,
    // a pair is judged once, where its two parts first meet
    twins: twins.filter((pair) => isIn(pair, target) && below.every((each) => !isIn(pair, each))),
  });
  hear(round, target, { ...(await agents.ask(asked)), file: folder });
};
const attack = async (round: Round): Promise<void> => {
  const { agents, flight, view } = round;
  const dueIn = (tier: readonly Target[]): Target[] =>
    openIn(tier).filter(({ id }) => !flight.asked.includes(id));
  const packs = packsOf(dueIn(view.targets.parts), view.parts);
  const jobs = [
    ...packs.map((pack) => async (): Promise<void> => attackPack(round, pack)),
    ...dueIn(view.targets.files).map((file) => async (): Promise<void> => attackFile(round, file)),
  ];
  await agents.lanes(jobs, async (job) => job());
  const folders = dueIn(view.targets.folders);
  const twins = folders.length > 0 ? twinsOf(view.parts.values()) : [];
  const climb = async ([level, ...above]: readonly Target[][]): Promise<void> => {
    if (level === undefined) {
      return;
    }
    await agents.lanes(level, async (folder) => attackFolder(round, folder, twins));
    await climb(above);
  };
  await climb(levelsOf(folders));
};

const defend = async (round: Round, file: string, live: readonly Live[]): Promise<void> => {
  const { rulings } = await round.agents.ask(defendAsk(sceneOf(round), file, live));
  for (const { id, reason, ruling } of rulings) {
    const each = live.find((one) => one.id === id);
    const folded = ruling === 'land' && each?.state === 'own' ? 'land' : 'up';
    Object.assign(
      each ?? {},
      ruling === 'hold'
        ? { state: 'held', why: reason }
        : { state: folded, why: `${each?.why} ${reason}` },
    );
  }
};
const defendAll = async (round: Round): Promise<void> => {
  const live = inState(round, 'own', 'out').filter(({ file }) => round.view.texts.has(file));
  await round.agents.lanes(
    Map.groupBy(live, ({ file }) => file),
    async ([file, about]) => defend(round, file, about),
  );
  // a folder's have no defender but the maker, and nor has what no one ruled on
  for (const each of inState(round, 'own', 'out')) {
    each.state = 'up';
  }
};

/**
what is to land, each with its patches; one whose text another takes goes up
*/
const landingOf = (round: Round): Map<Live, Patch[]> => {
  const landing = new Map<Live, Patch[]>();
  for (const live of inState(round, 'land')) {
    const own = patchesFor(round, live);
    const taken = [...landing].flatMap(([{ file }, other]) => (file === live.file ? other : []));
    if (own.some((patch) => taken.some((other) => isTouching(patch, other)))) {
      live.state = 'up';
    } else {
      landing.set(live, own);
    }
  }
  return landing;
};
/**
the clone's work formatted, then staged as a tree, and what the owner's formatter says when it fails
*/
const formed = async ({ ground, options }: Round): Promise<{ tree: string; unformed: string }> => {
  const unformed = await ground.redsOf(options.format === undefined ? [] : [options.format]);
  return { tree: await ground.staged(), unformed };
};
/**
the tree of the round's start with `some` in it, and what the checks find red in exactly that
*/
const judge = async (
  round: Round,
  landing: ReadonlyMap<Live, Patch[]>,
  some: readonly Live[],
): Promise<{ red: string; tree: string }> => {
  const { ground, options, store, view } = round;
  await ground.checkout(store.state.head);
  const writes = [...Map.groupBy(some, ({ file }) => file)].map(async ([file, own]) => {
    const patches = own.flatMap((live) => landing.get(live) ?? []);
    await Bun.write(`${ground.path}/${file}`, patched(view.texts.get(file) ?? '', patches));
  });
  await Promise.all(writes);
  const { tree, unformed } = await formed(round);
  return { red: unformed || (await ground.redsOf(options.check)), tree };
};
type Landed = { good: readonly Live[]; tree: string };
/**
all of what is to land that the checks stay green with, in the tree they judged: a red batch is halved, down to the one
*/
const settled = async (round: Round): Promise<Landed> => {
  const landing = landingOf(round);
  const settle = async (some: readonly Live[], { good, tree }: Landed): Promise<Landed> => {
    const all = [...good, ...some];
    const tried = await judge(round, landing, all);
    if (tried.red === '') {
      return { good: all, tree: tried.tree };
    }
    if (some.length === 1) {
      Object.assign(some[0] ?? {}, { red: tried.red.slice(-TAIL), state: 'up' });
      return { good, tree };
    }
    const half = Math.ceil(some.length / 2);
    return settle(some.slice(half), await settle(some.slice(0, half), { good, tree }));
  };
  const none = { good: [], tree: '' };
  return landing.size > 0 ? settle(landing.keys().toArray(), none) : none;
};
const land = async (round: Round): Promise<void> => {
  const { flight, ground, number, store } = round;
  const { good, tree } = await settled(round);
  for (const each of good) {
    each.state = 'made';
  }
  if (good.length > 0) {
    store.state.head = await ground.commit(tree, `round ${number}: parts and files`);
  }
  flight.isLanded = true;
  store.keep();
};

type Rulings = { id: string; made: boolean; reason: string }[];
/**
a try of the maker, its work staged: what of it Git ignores, and why it can be no commit, nothing when it can
*/
type Tried = { ignored: string[]; isRed: boolean; rulings: Rulings; tree: string; wrong: string };
/**
what the maker is asked, and what Git ignored before it was
*/
type Trying = Upward & { known: readonly string[] };

const faultOf = async (
  { ground, options }: Round,
  { ignored, rulings, unformed }: Pick<Tried, 'ignored' | 'rulings'> & { unformed: string },
): Promise<Pick<Tried, 'isRed' | 'wrong'>> => {
  if (ignored.length > 0) {
    return { isRed: false, wrong: `wrote what Git ignores, ${ignored.join(', ')}` };
  }
  if (rulings.some((each) => each.made)) {
    const red = unformed || (await ground.redsOf(options.check));
    return { isRed: red !== '', wrong: red && `left a check red: ${red}` };
  }
  const changed = await ground.changed();
  return { isRed: false, wrong: changed && `says it made nothing, yet changed: ${changed}` };
};
const tryUp = async (round: Round, asked: Trying): Promise<Tried> => {
  const { agents, ground, options, store } = round;
  const budget = Math.min(MAKER, options.max - store.state.run.spent - keptOf(options));
  const { rulings } = await agents.ask(makerAsk(sceneOf(round), asked), budget);
  // before the formatter runs, as what that leaves is not the maker's
  const ignored = await ground.ignored(asked.known);
  const { tree, unformed } = await formed(round);
  return { ignored, rulings, tree, ...(await faultOf(round, { ignored, rulings, unformed })) };
};
/**
one more try, on the tree that `first` left red; when none is to be had, for want of money or an answer, that one stands
*/
const tryAgain = async (round: Round, asked: Trying, first: Tried): Promise<Tried> => {
  await round.ground.tidy();
  try {
    return await tryUp(round, { ...asked, first });
  } catch (error) {
    return { ...first, wrong: `${first.wrong}\nand it was not mended: ${String(error)}` };
  }
};
/**
the maker's rulings on `up`, with its work committed; work that cannot be is set aside, and its changes stay open
*/
const make = async (round: Round, up: readonly Live[]): Promise<void> => {
  const { ground, number, options, store } = round;
  const asked = {
    folder: ground.folder,
    known: await ground.ignored(),
    live: up,
    script: await ground.scriptOf(options.check),
  };
  const first = await tryUp(round, asked);
  const { ignored, rulings, tree, wrong } = first.isRed
    ? await tryAgain(round, asked, first)
    : first;
  for (const { id, made: isMade, reason } of rulings) {
    const each = isMade && wrong !== '' ? undefined : up.find((one) => one.id === id);
    Object.assign(each ?? {}, { state: isMade ? 'made' : 'held', why: reason });
  }
  if (wrong !== '') {
    throw new Error(await ground.setAside(`red-${number}`, `the maker ${wrong}`, ignored));
  }
  store.state.head = await ground.commit(tree, `round ${number}: what crosses`);
};

/**
the round's row, and its line; its rulings are cases from now on
*/
const close = (round: Round): void => {
  const { flight, io, number, store } = round;
  const { run } = store.state;
  const { files, folders, parts } = flight;
  const done = {
    brought: flight.brought.length,
    dollars: run.spent - flight.before,
    files,
    folders,
    held: inState(round, 'held').length,
    kinds: flight.kinds,
    made: inState(round, 'made').length,
    parts,
    unruled: inState(round, 'up').length,
  };
  closeFlight(store.state);
  run.rounds.push(done);
  store.keep();
  io.stdout(
    `round ${number}: ${parts} parts, ${files} files, ${folders} folders open · ${done.brought} brought, ${done.made} made, ${done.held} held, ${done.unruled} unruled · $${done.dollars.toFixed(2)}, $${run.spent.toFixed(2)} in all\n`,
  );
};

const flightOf = ({ run }: State, { files, folders, parts }: View['targets']): Flight => ({
  asked: [],
  before: run.spent,
  brought: [],
  files: openIn(files).length,
  folders: openIn(folders).length,
  isLanded: false,
  kinds: {},
  parts: openIn(parts).length,
});
/**
all that was brought ruled on, first by those who defend what stands, then by the maker
*/
const rule = async (round: Round): Promise<void> => {
  const { agents, flight, ground, store } = round;
  if (!flight.isLanded) {
    await defendAll(round);
    await land(round);
  }
  await ground.checkout(store.state.head);
  const up = inState(round, 'up');
  await agents.lanes(up.length > 0 ? [up] : [], async (live) => make(round, live));
  await ground.checkout(store.state.head);
  close(round);
};
/**
one round, or the rest of one: an error when no agent answered in it though there was money for one
*/
const walkRound = async (walk: Walk, view: View): Promise<void> => {
  const { state } = walk.store;
  state.run.flight ??= flightOf(state, view.targets);
  const { flight } = state.run;
  const round = { ...walk, flight, number: state.run.rounds.length + 1, view };
  if (!flight.isLanded) {
    await sayNeeds(round);
    await attack(round);
  }
  if (flight.asked.length === 0 && !walk.agents.isOut()) {
    throw new Error('stopped, as no agent answered; the same command goes on from here');
  }
  await rule(round);
};

export { type Walk, estimate, keptOf, walkRound };
