// summaryOf: a finished run told: how it ended, which planted faults it fixed, what it accepted and never landed, what its audit still found, then each round's counts.
import type { Start } from './files';
import { type Landing, type Proposal, type Ruling, type Scores, WEIGHTS, sum } from './shapes';

// `settled`: a whole walk after which no fault stands accepted, an earlier one whose landing failed among them; `stalled`: faults stand accepted and nothing of the round landed, so another would only try the same again; `unsettled`: the last round allowed still accepted one; `capped`: the run's walks or dollars ran out in a round or in the audit, whatever the rounds before it came to
const CAPPED = 'capped';
type End = 'settled' | 'stalled' | 'unsettled' | typeof CAPPED;
type Caps = { dollars: number; walks: number };
// what one call may take, in dollars: claude stops it at the end of the turn that passes this
const WALK_LIMIT = 5;
const ASK_LIMIT = 10;
// `lost`: the calls that left no envelope, each charged its limit; `waited`: the minutes waited for a quiet Mac, not in `minutes`
type Spent = {
  calls: number;
  dollars: number;
  lost: number;
  minutes: number;
  seconds: number;
  waited: number;
};
type Judged = { proposal: Proposal; ruling: Ruling };
type Round = {
  // the ids of the faults that stood open before it, judged again among `judged`
  carried: readonly string[];
  judged: readonly Judged[];
  landings: readonly Landing[];
  number: number;
  // how the driver itself says it stands after its verdicts, empty of one that says nothing
  said: string;
  spent: Spent;
  walks: Spent;
};
type Result = {
  // no `faults`: the audit was not done
  audit: { faults?: readonly string[]; spent: Spent };
  caps: Caps;
  end: End;
  // why the target's whole gate is red on the last tree and not on the planted one
  gate: readonly string[];
  // a round's at most
  landings: number;
  // the round it ended in, which a cap may have cut short
  number: number;
  plants: readonly { id: string; score: Scores[string] }[];
  rounds: readonly Round[];
  spent: Spent;
  start: Start;
};
// a round's row: the weights are the judge's, of the proposals it accepted and the driver showed
const COLUMNS = [
  'round',
  'proposals',
  'carried',
  'held',
  ...WEIGHTS,
  'held faults',
  'rejected',
  'reversals',
  'landed',
  'lines',
  'not landed',
  'walks',
  'walker s',
  'min',
  'waited min',
  '$',
  'settled?',
  "settled, by the driver's word?",
];
const CENTS = 2;
const ROUNDS = 6;

/**
the limit of the call whose file among a run's calls is `name`: a walker's, or a judge's or lander's
*/
const limitOf = (name: string): number => (name.includes('-walk-') ? WALK_LIMIT : ASK_LIMIT);
/**
whether the driver showed the proposal, not held it back
*/
const isShown = ({ proposal }: Judged): boolean => proposal.held === undefined;
/**
whether the judge accepted it as a fault
*/
const isFault = ({ ruling: { verdict, weight } }: Judged): boolean =>
  verdict === 'accept' && weight === 'fault';
const placeOf = ({ line, unit, what }: Proposal): string =>
  [unit, line, what].filter(Boolean).join(' ');
/**
the ids of the proposals that landed in `rounds`, themselves or by the one the judge named them a duplicate of
*/
const mendedIn = (rounds: readonly Round[]): Set<string> => {
  const landed = rounds
    .flatMap(({ landings }) => landings)
    .filter(({ outcome }) => outcome === 'landed');
  const mended = new Set(landed.map(({ id }) => id));
  // from the last ruling back: what one repeats was accepted then, and lands then or later
  const latest = rounds.flatMap(({ judged }) => judged).toReversed();
  for (const { ruling } of latest) {
    if (mended.has(ruling.duplicates)) {
      mended.add(ruling.id);
    }
  }
  return mended;
};
/**
whether what it describes is still in the code: only the judge's word that it is gone says otherwise, never that it is a duplicate
*/
const isStanding = ({ ruling: { duplicates, stands, verdict } }: Judged): boolean =>
  stands || duplicates !== '' || verdict === 'accept';
/**
the faults a round leaves open: each it accepted, or was carried and still stands, that no landing of it mended
*/
const openOf = (round: Round): Judged[] => {
  const mended = mendedIn([round]);
  return round.judged.filter(
    (each) =>
      isShown(each) &&
      !mended.has(each.proposal.id) &&
      (isFault(each) || (round.carried.includes(each.proposal.id) && isStanding(each))),
  );
};
/**
why the run ends with a round, or nothing when another follows
*/
const endOf = (round: Round): End | undefined => {
  const { judged, landings, number } = round;
  const hasFault = judged.some((each) => isShown(each) && isFault(each));
  if (!hasFault && openOf(round).length === 0) {
    return 'settled';
  }
  if (landings.every(({ outcome }) => outcome !== 'landed')) {
    return 'stalled';
  }
  return number === ROUNDS ? 'unsettled' : undefined;
};
/**
each fault accepted in some round and mended in none: how its last landing failed, and whether it still stands or a later judge found it gone
*/
const refusedOf = (rounds: readonly Round[]): string[] => {
  const landings = rounds.flatMap((round) => round.landings);
  const mended = mendedIn(rounds);
  const judged = rounds.flatMap((round) => round.judged).filter((each) => isShown(each));
  const ids = new Set(judged.filter((each) => isFault(each)).map(({ proposal: { id } }) => id));
  return [...ids]
    .filter((id) => !mended.has(id))
    .map((id) => {
      const last = judged.findLast(({ proposal }) => proposal.id === id);
      const { outcome } = landings.findLast((landing) => landing.id === id) ?? {};
      const stands = last !== undefined && isStanding(last) ? 'stands' : 'later judged gone';
      return `never landed (${outcome}, ${stands}): ${last === undefined ? id : placeOf(last.proposal)}`;
    });
};
const lostOf = ({ judged, landings, number }: Round): string[] =>
  landings
    .filter(({ lost }) => lost.length > 0)
    .map(({ id, lost }) => {
      const landed = judged.find(({ proposal }) => proposal.id === id);
      return `r${number} landed fewer or other tests for ${landed?.proposal.unit}: ${lost.join(' · ')}`;
    });
/**
what a round accepted past its bound on landings: a baseline lands all of it, so this one is no whole measure
*/
const boundIn = ({ judged, landings, number }: Round, bound: number): string[] => {
  const past = landings.filter(({ outcome }) => outcome === 'deferred').map(({ id }) => id);
  const faults = judged.filter((each) => isFault(each) && past.includes(each.proposal.id));
  return past.length === 0
    ? []
    : [
        `r${number} reached the bound of ${bound} landings: ${past.length} accepted not tried, ${faults.length} of them faults, which wait for the next round`,
      ];
};
const countOf = (from: readonly Judged[], weight: string): number =>
  from.filter(({ ruling }) => ruling.weight === weight).length;
const rowOf = (round: Round): string => {
  const { carried, judged, landings, number, said, spent, walks } = round;
  const accepted = judged.filter(({ ruling }) => ruling.verdict === 'accept');
  const shown = accepted.filter((each) => isShown(each));
  const landed = landings.filter(({ outcome }) => outcome === 'landed');
  return [
    number,
    judged.length - carried.length,
    carried.length,
    judged.filter((each) => !isShown(each)).length,
    ...WEIGHTS.map((weight) => countOf(shown, weight)),
    countOf(accepted, 'fault') - countOf(shown, 'fault'),
    judged.length - accepted.length,
    judged.filter(({ ruling }) => ruling.reverses).length,
    landed.length,
    sum(landed.map(({ lines }) => lines)),
    landings.length - landed.length,
    walks.calls,
    walks.seconds.toFixed(0),
    spent.minutes.toFixed(0),
    spent.waited.toFixed(0),
    spent.dollars.toFixed(CENTS),
    endOf(round) === 'settled' ? 'yes' : 'no',
    said || 'says nothing',
  ].join(' | ');
};
const summaryOf = (result: Result): string => {
  const { audit, caps, end, gate, landings, number, plants, rounds, spent, start } = result;
  const whole = gate.length === 0 ? 'green' : `red (${gate.join('; ')})`;
  const ended = end === CAPPED ? 'capped at' : `${end} after`;
  const left = audit.faults === undefined ? 'not done' : `${audit.faults.length} faults left`;
  const scores = (['fixed', 'present', 'changed'] as const).map((score) => {
    const ids = plants.filter((plant) => plant.score === score).map(({ id }) => id);
    return `${score} ${[ids.length, ...ids].join(' ')}`;
  });
  const quiet =
    rounds.find(({ carried, judged }) => judged.length === carried.length)?.number ?? 'none';
  const lost = spent.lost > 0 ? ` (${spent.lost} left no envelope, charged at the limit)` : '';
  const refused = refusedOf(rounds);
  return [
    `${ended} round ${number} · plants ${scores.join(' · ')} · ${refused.length} accepted faults never landed · audit ${left} · whole gate ${whole} · ${start.driver}@${start.driverDigest}`,
    `first round with no proposals: ${quiet} · ${spent.calls} claude calls${lost} · ${spent.minutes.toFixed(0)} min and ${spent.waited.toFixed(0)} waiting for a quiet Mac · $${spent.dollars.toFixed(CENTS)}, the audit's $${audit.spent.dollars.toFixed(CENTS)} in it · caps ${caps.walks} walks, $${caps.dollars} · passed at most by the last turn of each call in flight, a walk's limit $${WALK_LIMIT}, another call's $${ASK_LIMIT} · frozen ${start.digest}`,
    COLUMNS.join(' | '),
    ...rounds.map((round) => rowOf(round)),
    ...rounds.flatMap((round) => boundIn(round, landings)),
    ...refused,
    ...rounds.flatMap((round) => lostOf(round)),
    ...(audit.faults ?? []).map((fault) => `audit: ${fault}`),
    '',
  ].join('\n');
};

export {
  CAPPED,
  type Caps,
  type End,
  type Judged,
  type Round,
  type Spent,
  endOf,
  isFault,
  isShown,
  limitOf,
  openOf,
  placeOf,
  summaryOf,
};
