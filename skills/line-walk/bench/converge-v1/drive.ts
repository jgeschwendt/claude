// drive: one run, from its clone to its summary: rounds of walk, judgment and landings, then the proofs and the audit. Each step's outcome is kept (ground.ts), so a run killed anywhere and started again takes up at the step it was in, its clone put back to the head that step began from.
import { list, string } from 'verax';
import { pooled } from '#pool';
import type { Start } from './files';
import { type Io, groundOf } from './ground';
import { judgeOf } from './judge';
import { landerOf } from './land';
import { planterOf } from './plant';
import {
  CAPPED,
  type End,
  type Judged,
  type Round,
  endOf,
  isFault,
  isShown,
  openOf,
  placeOf,
  summaryOf,
} from './report';
import { type Landing, type Proposal, scoresShape } from './shapes';
import { walkerOf } from './walk';

const drive = async (directory: string, start: Start, io: Io): Promise<string> => {
  const fs = process.getBuiltinModule('node:fs/promises');
  const ground = groundOf(directory, io);
  const { clone, git, restore, root, spentOf, step, tree } = ground;
  const planter = await planterOf(ground, start.repository);
  const base = await step('planted', string(), planter.plant);
  if (!(await fs.exists(tree))) {
    throw new Error(`the run's clone ${tree} is gone: start another run`);
  }
  const { ranks, stands, tell, walk } = await walkerOf(ground, planter.target.scopes, io);
  const judge = judgeOf(ground);
  const land = landerOf(ground, { planter, repository: start.repository });

  /**
  what `work` comes to, or nothing once a cap cut it short (recorder.ts)
  */
  const orCapped = async <T>(work: Promise<T>): Promise<T | undefined> => {
    try {
      return await work;
    } catch (error) {
      if (Error.isError(error) && error.cause === CAPPED) {
        io.stderr(`capped: ${error.message}`);
        return undefined;
      }
      throw error;
    }
  };
  // `open`: the faults accepted and not landed yet
  type State = {
    head: string;
    landed: readonly string[];
    number: number;
    open: readonly Proposal[];
    since: number;
  };
  // faults first, so the bound on a round's landings never costs one for a wording; then the driver's report order, walks before the rungs from the top down
  const orderOf = (judged: Judged): number =>
    (isFault(judged) ? 0 : ranks.length + 1) + ranks.indexOf(judged.proposal.rung);
  /**
  what a round accepted, landed one at a time: each landing by its proposal's id, and the head after them
  */
  const landAll = async (
    round: string,
    shown: readonly Judged[],
    from: string,
  ): Promise<{ head: string; landings: Map<string, Landing> }> => {
    const accepted = shown
      .filter(({ ruling }) => ruling.verdict === 'accept')
      .toSorted((left, right) => orderOf(left) - orderOf(right));
    const landings = new Map<string, Landing>();
    const headNow = (): string => landings.values().toArray().at(-1)?.head ?? from;
    await pooled(accepted, 1, async (judged) => {
      const { proposal, ruling } = judged;
      const { id, unit } = proposal;
      const head = headNow();
      const landing: Landing =
        landings.size < planter.target.landings
          ? await land(`${round}-land-${landings.size}`, { ...judged, head })
          : { head, id, lines: 0, lost: [], outcome: 'deferred', strays: [] };
      landings.set(id, landing);
      const strays = landing.strays.map(
        (file) => ` · changed meanwhile outside the clone: ${file}`,
      );
      io.stdout(`${round} ${landing.outcome} ${ruling.weight} ${unit}${strays.join('')}\n`);
    });
    // a run resumed after them has the round's first tree, for which the driver refuses each one told landed
    await restore(headNow());
    return { head: headNow(), landings };
  };
  /**
  one round, and the state the next starts from; the open faults are judged again beside what the driver now proposes, and landed again when they still stand. What the driver held back is judged and counted, never landed or told
  */
  const roundOf = async (state: State): Promise<{ next: State; round: Round }> => {
    const { landed, number, open, since } = state;
    const name = `r${number}`;
    await restore(state.head);
    const walked = await walk(name, { at: tree, name: 'driver', since });
    const judged = await judge(name, {
      landed,
      proposals: [...open, ...walked.proposals],
      sha: state.head,
    });
    const shown = judged.filter((each) => isShown(each));
    const { head, landings } = await landAll(name, shown, state.head);
    // the driver was told of an open one in its own round, and again when it keeps what is still to land
    await tell(
      name,
      shown.filter(
        ({ proposal }) => proposal.weight !== undefined || walked.proposals.includes(proposal),
      ),
      landings,
    );
    const round: Round = {
      carried: open.map(({ id }) => id),
      judged,
      landings: landings.values().toArray(),
      number,
      said: await stands(name),
      spent: await spentOf(`${name}-`),
      walks: await spentOf(`${name}-walk`),
    };
    return {
      next: {
        head,
        landed: [
          ...landed,
          ...shown
            .filter(({ proposal: { id } }) => landings.get(id)?.outcome === 'landed')
            .map(({ proposal: { proposal, unit, what } }) =>
              JSON.stringify({ proposal, unit, what }),
            ),
        ],
        number: number + 1,
        open: openOf(round).map(({ proposal }) => proposal),
        since: walked.written,
      },
      round,
    };
  };
  type Ended = { end: End; head: string; number: number; rounds: Round[] };
  const roundsFrom = async (state: State): Promise<Ended> => {
    const went = await orCapped(roundOf(state));
    if (went === undefined) {
      return { end: CAPPED, head: state.head, number: state.number, rounds: [] };
    }
    const { next, round } = went;
    io.stdout(`r${round.number} done: ${round.judged.length - round.carried.length} proposals\n`);
    const end = endOf(round);
    if (end !== undefined) {
      return { end, head: next.head, number: round.number, rounds: [round] };
    }
    const { rounds, ...ended } = await roundsFrom(next);
    return { ...ended, rounds: [round, ...rounds] };
  };
  /**
  the faults the run left: the final tree walked afresh by the auditor, on an empty ledger, and judged as a round is
  */
  const audit = async (head: string): Promise<string[]> => {
    const at = `${root}/audit`;
    // one a kill cut short goes on from its own ledger
    if (!(await fs.exists(`${at}/.git/line-walk`))) {
      await clone(tree, head, at);
    }
    const { proposals } = await walk('audit', { at, name: 'auditor', since: 0 });
    const judged = await judge('audit', { landed: [], proposals, sha: head });
    return judged.filter((each) => isFault(each)).map(({ proposal }) => placeOf(proposal));
  };

  const done = await roundsFrom({ head: base, landed: [], number: 1, open: [], since: 0 });
  await restore(done.head);
  // by its tree: a capped run, resumed, ends on another
  const scores = await step(`scores-${done.head}`, scoresShape, planter.prove);
  const faults = done.end === CAPPED ? undefined : await orCapped(audit(done.head));
  const end = faults === undefined ? CAPPED : done.end;
  // what a landing's own check left out, against the tree every landing began from; last, with nothing left to pay for should it pause
  const gate = await step(`gate-${done.head}`, list(string()), async () => planter.gate(base));
  const result = {
    ...done,
    audit: { faults, spent: await spentOf('audit-') },
    caps: io.caps,
    end,
    gate,
    landings: planter.target.landings,
    plants: planter.target.plants.map(({ id, kind }) => ({
      id,
      kind,
      score: scores[id] ?? 'changed',
    })),
    spent: await spentOf(''),
    start,
  };
  const summary = summaryOf(result);
  await Bun.write(`${directory}/final.patch`, git(tree, 'diff', base, done.head));
  await Bun.write(`${directory}/result.json`, JSON.stringify(result, undefined, 2));
  await Bun.write(`${directory}/summary.part`, summary);
  await fs.rename(`${directory}/summary.part`, `${directory}/summary.txt`);
  return summary;
};

export { drive };
