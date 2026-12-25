// verdict: one finding judged, its (unit, focus) record rewritten whole under the unit's claim: accept or reject with
// its reason, or a duplicate of another finding, taking the root original's verdict and reason with a link to it by
// identity (when that root is the finding itself, walked away and proposed again, it is the original again, unlinked). Or
// an accepted finding told landed: the judge's word, refused only while nothing its round walked has changed.
// Findings are named as --report names them, `<n>@<id>`: numbered across a unit's records, and a prefix of the
// identity. Refused: an unknown unit or index, a number whose finding no longer has that identity (a re-walk since
// --report), named, an unjudged original, a finding as its own duplicate (itself by unit and number: two of one text
// are two findings), an original whose duplicates would keep another verdict than its new one (they are re-judged
// first), and a unit a walker holds.
import type { Ruling } from './invocation';
import {
  type Finding,
  type UnitRecord,
  type VerdictWord,
  all,
  claimed,
  identityOf,
  isBlocking,
  isOwed,
  put,
  save,
  writesOf,
} from './ledger';
import { pooled } from './pool';
import { type Numbered, type Reported, lineOf, numbered, refOf } from './report';
import { type Round, newestOf, roundsIn } from './rounds';
import { escaped, nameOf } from './shown';
import { aboutIn, movedIn } from './standing';
import { unitsOf } from './units';

type Named = { identity: string; index: number; unit: string };
type Judged = Named & Ruling;
type Verdict = Named & Exclude<Ruling, { verdict: 'landed' }>;
type Ruled = Pick<Finding, 'duplicateOf' | 'weighed'> & { reason: string; verdict: VerdictWord };

/**
finding #`index` of `unit` as a line names it, `<unit> #<index>`, the unit's name escaped as --report's is
*/
const citedOf = ({ index, unit }: Pick<Named, 'index' | 'unit'>): string =>
  `${nameOf(unit)} #${index}`;
/**
finding #`index` of `unit` among `records` when its identity starts with `identity`, or why not: none by that number,
or one a re-walk put there since --report, named
*/
const foundOf = (
  records: readonly UnitRecord[],
  { identity, index, unit }: Named,
): Numbered | string => {
  const findings = numbered(records.filter((record) => record.unit === unit));
  const found = findings[index - 1];
  if (found === undefined) {
    return `${nameOf(unit)} has no finding #${index} (${findings.length} findings): see --report`;
  }
  return identityOf(found.finding).startsWith(identity)
    ? found
    : `${citedOf({ index, unit })} is now #${refOf(index, found.finding)} ${lineOf(found.finding)}, not @${identity}: see --report`;
};
/**
whether `link`, a duplicate's, is to `found`'s unit and text
*/
const isLinkTo = ({ finding, record }: Numbered, link: Ruled['duplicateOf']): boolean =>
  link?.unit === record.unit && link.identity === identityOf(finding);
/**
whether `finding` is judged and no duplicate, so can be one's original
*/
const isOriginal = ({ duplicateOf, verdict }: Finding): boolean =>
  verdict !== undefined && duplicateOf === undefined;
/**
whether a link to `found`'s unit and text is to `found` alone: no other finding there with that text, a twin, is an
original. So it is once the original was walked away and proposed again
*/
const isSole = (records: readonly UnitRecord[], { finding, record }: Numbered): boolean =>
  records
    .filter(({ unit }) => unit === record.unit)
    .flatMap(({ findings }) => findings)
    .every(
      (other) =>
        other === finding || !isOriginal(other) || identityOf(other) !== identityOf(finding),
    );
/**
the duplicates across `records` that `ruled` would leave at odds with `found`, their original, each as --report numbers
it: all of them when it is judged; when it is not, or a duplicate itself, those that stand from before it was walked
away and proposed again, unless `ruled` is the verdict they took from it. None while a twin is their original
*/
const strandedOf = (records: readonly UnitRecord[], found: Numbered, ruled: Ruled): string[] => {
  const isJudged = isOriginal(found.finding);
  if (!isJudged && !isSole(records, found)) {
    return [];
  }
  return numbered(records)
    .filter(
      ({ finding }) =>
        finding !== found.finding &&
        isLinkTo(found, finding.duplicateOf) &&
        (isJudged || ruled.duplicateOf !== undefined || finding.verdict !== ruled.verdict),
    )
    .map(({ number, record }) => citedOf({ index: number, unit: record.unit }));
};
/**
`ruled`, or when the root it links is `found` itself (isSole), the original again: that verdict and its own reason, no
link
*/
const rootedOf = (records: readonly UnitRecord[], found: Numbered, ruled: Ruled): Ruled => {
  if (!isLinkTo(found, ruled.duplicateOf) || !isSole(records, found)) {
    return ruled;
  }
  const { reason } = ruled;
  // a duplicate's copy of the reason starts with its link to this finding, by whatever number it had
  const link = `duplicate of ${nameOf(found.record.unit)} #`;
  const own = reason.startsWith(link) ? reason.indexOf(': ', link.length) + 2 : 0;
  return { ...ruled, duplicateOf: undefined, reason: reason.slice(own) };
};
/**
what `judged` rules: a verdict, its reason and the judge's weight if given, or a duplicate's, its original's verdict,
reason and weight linked to the root original, a duplicate's own link when the original named is one
*/
const ruledOf = (records: readonly UnitRecord[], judged: Verdict): Ruled | string => {
  if (judged.verdict !== 'dup') {
    return {
      duplicateOf: undefined,
      reason: judged.reason,
      verdict: judged.verdict,
      weighed: judged.weight,
    };
  }
  const original = foundOf(records, judged.original);
  if (typeof original === 'string') {
    return original;
  }
  const { duplicateOf, reason = '', verdict, weight, weighed = weight } = original.finding;
  const isSame = judged.original.unit === judged.unit && judged.original.index === judged.index;
  // a duplicate named as its own original keeps the root it links
  if (isSame && duplicateOf === undefined) {
    return `${citedOf(judged)} cannot be a duplicate of itself`;
  }
  return verdict === undefined
    ? `${citedOf(judged.original)} is not judged; judge it before its duplicates`
    : {
        duplicateOf: duplicateOf ?? {
          identity: identityOf(original.finding),
          unit: original.record.unit,
        },
        reason:
          duplicateOf === undefined
            ? `duplicate of ${citedOf(judged.original)}: ${reason}`
            : reason,
        verdict,
        weighed,
      };
};
/**
why `ruled` cannot stand on `found`, as the end of a line naming it, or nothing when it can: its duplicates would be stranded, or it is accepted with no
weight, as one walked before findings were weighed has none, and a fault left unsaid would let its round settle
*/
const refusalOf = (
  records: readonly UnitRecord[],
  found: Numbered,
  { duplicateOf, verdict, weighed, ...ruled }: Ruled,
): string | undefined => {
  const { weight } = found.finding;
  if (verdict === 'accept' && duplicateOf === undefined && (weighed ?? weight) === undefined) {
    return 'was walked before findings were weighed: accept it with --weight fault, structure or wording';
  }
  const stranded = strandedOf(records, found, { ...ruled, duplicateOf, verdict });
  return stranded.length === 0
    ? undefined
    : `is the original of ${stranded.join(', ')}; re-judge them first`;
};
/**
`found` as `judged` leaves it, or why it is refused. A new verdict is a change not landed yet, and keeps the judge's last weight unless it gives one; a fault stays one as the duplicate of something less
*/
const judgedAs = (
  records: readonly UnitRecord[],
  found: Numbered,
  judged: Verdict,
): Finding | string => {
  const named = ruledOf(records, judged);
  if (typeof named === 'string') {
    return named;
  }
  const { finding } = found;
  const { weighed = finding.weighed, ...rooted } = rootedOf(records, found, named);
  const isFault = isBlocking({ ...finding, verdict: 'accept' });
  const isLess = rooted.duplicateOf !== undefined && isFault;
  const ruled: Ruled = { ...rooted, weighed: isLess ? 'fault' : weighed };
  const refusal = refusalOf(records, found, ruled);
  return refusal === undefined
    ? { ...finding, ...ruled, judged: writesOf(records) + 1, landed: undefined }
    : `${citedOf(judged)} ${refusal}`;
};
/**
why the finding cannot be told landed, or nothing when it can: it is not accepted, or nothing its round walked has changed since, so no fix is in
*/
const unlandedOf = async (
  { finding, record }: Numbered,
  rounds: readonly Round[],
  context: Reported,
): Promise<string | undefined> => {
  if (finding.verdict !== 'accept') {
    return 'is not accepted, so nothing of it lands';
  }
  const round = rounds.find(({ number }) => number === (finding.round ?? record.round));
  if (round === undefined) {
    return undefined;
  }
  const { tree } = await unitsOf({ ...context, scopes: round.scopes });
  const scopes = round.scopes.map((scope) => nameOf(scope)).join(' ');
  return movedIn(round, tree).length > 0
    ? undefined
    : `has not landed: nothing under ${scopes} changed since round ${round.number}, which found it; if its fix is elsewhere, reject it and say where`;
};
/**
`found` told landed, or why it is refused. A fault still to land first marks the newest round of each scopes it is about
(rounds.ts), which began before it landed; a kill between the two leaves it to land. A rival's round begun after these are read
needs no mark: its walkers start later still, over the fix this verdict tells is in
*/
const landedAs = async (
  found: Numbered,
  judged: Named,
  context: Reported,
): Promise<Finding | string> => {
  const { finding, record } = found;
  const rounds = await roundsIn(context.state);
  const refusal = await unlandedOf(found, rounds, context);
  if (refusal !== undefined) {
    return `${citedOf(judged)} ${refusal}`;
  }
  const about = [{ ...record, findings: isOwed(finding) ? [finding] : [] }];
  const newest = newestOf(rounds).values().toArray();
  const open = newest.filter(({ scopes }) => aboutIn(about, scopes).length > 0);
  await pooled(open, 1, async ({ number }) =>
    put(`${context.state}/rounds/${number}.landed`, record.unit),
  );
  return { ...finding, landed: true };
};
/**
the record `judged`'s finding is in, that finding as it leaves it, a verdict at the next write count, so of two on one text
the newer is known, whichever record each is in; or why it is refused
*/
const writtenFor = async (
  records: readonly UnitRecord[],
  judged: Judged,
  context: Reported,
): Promise<string | { finding: Finding; record: UnitRecord }> => {
  const found = foundOf(records, judged);
  if (typeof found === 'string') {
    return found;
  }
  const { at, record } = found;
  const finding =
    judged.verdict === 'landed'
      ? await landedAs(found, judged, context)
      : judgedAs(records, found, judged);
  return typeof finding === 'string'
    ? finding
    : { finding, record: { ...record, findings: record.findings.with(at, finding) } };
};
/**
the verdict or landing written, the claim held
*/
const judge = async (context: Reported, judged: Judged): Promise<number> => {
  const { io, state } = context;
  const written = await writtenFor(await all(state), judged, context);
  if (typeof written === 'string') {
    io.stderr(written);
    return 1;
  }
  await save(state, written.record);
  const { duplicateOf, landed, reason = '', verdict: word = '' } = written.finding;
  const link = duplicateOf === undefined ? '' : ` · ${escaped(reason)}`;
  io.stdout(`${citedOf(judged)} ${landed === true ? 'landed' : word}${link}\n`);
  return 0;
};

const verdict = async (context: Reported, judged: Judged): Promise<number> => {
  const { io, state } = context;
  const code = await claimed(state, judged.unit, async () => judge(context, judged));
  if (code === undefined) {
    io.stderr(`${nameOf(judged.unit)} is held by a walk or another verdict; judge it after`);
    return 1;
  }
  return code;
};

export { verdict };
