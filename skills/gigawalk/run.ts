// run(argv, io): the walk behind `gigawalk.ts <repo> <folder>`: rounds over what is open in the folder until nothing
// is, their count is reached or the money is; then, when asked, two challengers who saw none of it. Resolves 0 with
// result.patch and report.md written, or a dry run's cut printed; 1 when refused, or when no agent answered though
// there was money for one.
import { agentsOf } from './agents';
import { type Ground, type Io, type Result, openGround, unused } from './clone';
import { linesIn, sum } from './cut';
import { freshAsks, verdictAsk } from './prompts';
import { type Walk, keptOf, walkRound } from './round';
import {
  type Options,
  type State,
  type Store,
  closeFlight,
  openStore,
  optionsOf,
  reportOf,
  restart,
} from './state';
import { type Target, type View, estimate, openIn, viewOf } from './view';

const SHA = 12;
const VERDICTS = { fold: 'won', hold: 'held', same: 'same' } as const;

const openOf = (tier: readonly Target[]): string => `${openIn(tier).length} of ${tier.length}`;
/**
the target as it stands, and nothing known of a part, file or folder that is gone from it
*/
const readView = async (ground: Ground, { state }: Store): Promise<View> => {
  const view = viewOf(ground.folder, await ground.tracked(), state.looks);
  const ids = new Set(Object.values(view.targets).flatMap((tier) => tier.map(({ id }) => id)));
  const stillIn = <T>(known: Record<string, T>): Record<string, T> =>
    Object.fromEntries(Object.entries(known).filter(([id]) => ids.has(id)));
  Object.assign(state, { looks: stillIn(state.looks), needs: stillIn(state.needs) });
  return view;
};

/**
the cut and what is open in it, no model asked
*/
const dryOf = async (ground: Ground, store: Store): Promise<string> => {
  const view = await readView(ground, store);
  const { parts, skipped, targets } = view;
  const dollars = estimate(view, store.state.needs).toFixed(2);
  return [
    `gigawalk ${ground.folder} · open: ${openOf(targets.parts)} parts, ${openOf(targets.files)} files, ${openOf(targets.folders)} folders · a round about $${dollars}`,
    `skipped ${skipped.length}${skipped.map((each) => `\n  ${each}`).join('')}`,
    `looks · lines · part`,
    ...targets.parts.map(({ id, seen }) => `${seen} ${linesIn(parts.get(id)?.code ?? '')} ${id}`),
    '',
  ].join('\n');
};

/**
the owner's setup then his formatter, one command after another, which must leave the start as it is
*/
const makeReady = async (ground: Ground, { format, setup }: Options): Promise<void> => {
  const all = [...setup, ...(format === undefined ? [] : [format])].map(
    (command) => `{ ${command}\n}`,
  );
  const failed = await ground.redsOf(all.length > 0 ? [all.join(' && ')] : []);
  if (failed !== '') {
    throw new Error(`--setup and --format: ${failed}`);
  }
  const changed = await ground.changed();
  if (changed !== '') {
    throw new Error(`--setup or --format changes the start, so commit that first:\n${changed}`);
  }
};
/**
the clone made ready, and the owner's checks, which must pass before any change to judge one
*/
const setUp = async (ground: Ground, options: Options): Promise<void> => {
  await makeReady(ground, options);
  const red = await ground.redsOf(options.check);
  if (red !== '') {
    throw new Error(`red before any change, so none could be judged: ${red}`);
  }
  await ground.exclude();
};

/**
why no round follows, when none does
*/
const endOf = ({ options, store: { state } }: Walk, { targets }: View, next: number): string => {
  const { flight, rounds, spent } = state.run;
  if (flight !== undefined) {
    return '';
  }
  if (openIn(Object.values(targets).flat()).length === 0) {
    return 'ended, nothing open';
  }
  if (rounds.length >= options.rounds) {
    return `stopped after ${rounds.length} rounds`;
  }
  const left = Math.max(options.max - spent, 0);
  return next > left
    ? `stopped, as the next round needs about $${next.toFixed(2)} and $${left.toFixed(2)} is left`
    : '';
};
type Stop = { view: View; why: string };
/**
rounds until one of the walk's ends
*/
const walkRounds = async (walk: Walk): Promise<Stop> => {
  const { ground, options, store } = walk;
  const view = await readView(ground, store);
  const why = endOf(walk, view, estimate(view, store.state.needs) + keptOf(options));
  if (why !== '') {
    return { view, why };
  }
  await walkRound(walk, view);
  return walkRounds(walk);
};

/**
two challengers who saw none of the rounds, and a defender's rulings on what they bring; nothing is applied
*/
const challenge = async (
  { agents: { ask, lanes }, store: { state } }: Walk,
  view: View,
): Promise<void> => {
  const { cases, needs, run: ran, whole } = state;
  const scene = { ...view, cases, needs, whole };
  // one who answered before a kill is not asked again
  const due = freshAsks(scene)
    .entries()
    .filter(([index]) => !ran.challenged.includes(index));
  await lanes(due, async ([index, each]) => {
    const { proposals } = await ask(each);
    ran.challenged.push(index);
    for (const { what, where, why } of proposals) {
      ran.fresh.push({ id: `f${ran.fresh.length + 1}`, ruling: 'unruled', what, where, why });
    }
  });
  const unruled = ran.fresh.filter(({ ruling }) => ruling === 'unruled');
  await lanes(unruled.length > 0 ? [unruled] : [], async (found) => {
    const { rulings } = await ask(verdictAsk(scene, found));
    for (const { id, reason, ruling } of rulings) {
      const each = found.find((one) => one.id === id);
      Object.assign(each ?? {}, { ruling: VERDICTS[ruling], why: reason });
    }
  });
};

/**
the run in one line: why it stopped, what it came to, what is open, and where its patch and report are
*/
const lineOf = ({ base, folder }: Ground, { run }: State, { view, why }: Stop): string => {
  const [brought, made, held] = (['brought', 'made', 'held'] as const).map(
    (key) => `${sum(run.rounds, (round) => round[key])} ${key}`,
  );
  const won = run.fresh.filter(({ ruling }) => ruling === 'won').length;
  const fresh = run.fresh.length > 0 ? ` · fresh: ${won} of ${run.fresh.length} won` : '';
  return `gigawalk ${folder}: ${why} · ${brought}, ${made}, ${held}${fresh} · ${openOf(view.targets.parts)} parts open · $${run.spent.toFixed(2)} · ${base}/{result.patch,report.md}\n`;
};

const resultOf = (ground: Ground, state: State): Result => ({
  head: state.head,
  report: reportOf(ground.folder, state),
  start: state.start,
});
/**
the run's end: its patch and report
*/
const finish = async (walk: Walk, stop: Stop): Promise<void> => {
  const { ground, io, options, store } = walk;
  const { keep, state } = store;
  if (options.fresh || (options.end && stop.why.startsWith('ended'))) {
    await challenge(walk, stop.view);
  }
  await ground.deliver(resultOf(ground, state), 'result.patch', 'report.md');
  state.run.isDone = true;
  keep();
  io.stdout(lineOf(ground, state, stop));
};

/**
the state begun anew when the repository has moved from its start: the result it had
*/
const leftBehind = async (ground: Ground, { state }: Store): Promise<Result | undefined> => {
  if (state.start === ground.start) {
    return undefined;
  }
  closeFlight(state);
  const old = resultOf(ground, state);
  restart(state, ground.start, await ground.isIn(old));
  return old;
};
/**
`old`, a result from a start before this one, kept in files no other has, and said to be
*/
const keepOld = async (ground: Ground, io: Io, old?: Result): Promise<void> => {
  if (old === undefined) {
    return;
  }
  const { base, deliver, folder } = ground;
  const sha = old.start.slice(0, SHA);
  const name = unused(base, sha, 'patch');
  await deliver(old, `${name}.patch`, `${name}.md`);
  io.stdout(
    `gigawalk ${folder}: begun anew, as HEAD was ${sha} before; its patch and report are ${base}/${name}.patch and .md\n`,
  );
};
/**
the run, from checks that pass; `old` is what it leaves behind
*/
const walkAll = async (walk: Walk, old?: Result): Promise<void> => {
  const { ground, io, options, store } = walk;
  await setUp(ground, options);
  await keepOld(ground, io, old);
  store.keep();
  await ground.checkout(store.state.head);
  const stop = await walkRounds(walk);
  await finish(walk, stop);
};
const walkOnce = async (options: Options, io: Io): Promise<void> => {
  using ground = await openGround(options.target.join('/'), io);
  const store = await openStore(ground.base, ground.start);
  await ground.adopt(store.state.head);
  const old = await leftBehind(ground, store);
  await ground.checkout(store.state.head);
  if (options.dry) {
    io.stdout(await dryOf(ground, store));
    return;
  }
  const agents = agentsOf(ground, { ...store, max: options.max }, io);
  await walkAll({ agents, ground, io, options, store }, old);
};

/**
one invocation: its exit code
*/
const run = async (argv: readonly string[], io: Io): Promise<number> => {
  try {
    await walkOnce(optionsOf(argv), io);
  } catch (error) {
    io.stderr(`gigawalk: ${String(error).replace(/^\w*Error: /u, '')}\n`);
    return 1;
  }
  return 0;
};

export { run };
