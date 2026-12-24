// verdict: one finding judged, its (unit, focus) record rewritten whole under the unit's claim: accept or reject with
// its reason, or a duplicate of another finding, taking the root original's verdict and reason with a link to it by
// identity (when that root is the finding itself, walked away and proposed again, it is the original again, unlinked).
// Findings are named as --report names them, `<n>@<id>`: numbered across a unit's records, and a prefix of the
// identity. Refused: an unknown unit or index, a number whose finding no longer has that identity (a re-walk since
// --report), named, an unjudged original, a finding as its own duplicate (itself by unit and number: two of one text
// are two findings), an original whose duplicates would keep another verdict than its new one (they are re-judged
// first), and a unit a walker holds.
import type { Io } from './context';
import type { Ruling } from './invocation';
import {
  type Finding,
  type UnitRecord,
  type VerdictWord,
  all,
  claimed,
  identityOf,
  save,
  writesOf,
} from './ledger';
import { type Numbered, lineOf, numbered, refOf } from './report';
import { escaped, nameOf } from './shown';

type Named = { identity: string; index: number; unit: string };
type Judged = Named & Ruling;
type Ruled = Pick<Finding, 'duplicateOf'> & { reason: string; verdict: VerdictWord };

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
  const { reason, verdict } = ruled;
  // a duplicate's copy of the reason starts with its link to this finding, by whatever number it had
  const link = `duplicate of ${nameOf(found.record.unit)} #`;
  const own = reason.startsWith(link) ? reason.indexOf(': ', link.length) + 2 : 0;
  return { duplicateOf: undefined, reason: reason.slice(own), verdict };
};
/**
what `judged` rules: a verdict and its reason, or a duplicate's, its original's verdict and reason linked to the root
original, a duplicate's own link when the original named is one
*/
const ruledOf = (records: readonly UnitRecord[], judged: Judged): Ruled | string => {
  if (judged.verdict !== 'dup') {
    return { duplicateOf: undefined, reason: judged.reason, verdict: judged.verdict };
  }
  const original = foundOf(records, judged.original);
  if (typeof original === 'string') {
    return original;
  }
  const { duplicateOf, reason = '', verdict } = original.finding;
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
      };
};
/**
the finding `judged` names and what it is ruled, or why it is refused
*/
const rulingFor = (
  records: readonly UnitRecord[],
  judged: Judged,
): string | { found: Numbered; ruled: Ruled } => {
  const found = foundOf(records, judged);
  if (typeof found === 'string') {
    return found;
  }
  const named = ruledOf(records, judged);
  if (typeof named === 'string') {
    return named;
  }
  const ruled = rootedOf(records, found, named);
  const stranded = strandedOf(records, found, ruled);
  return stranded.length === 0
    ? { found, ruled }
    : `${citedOf(judged)} is the original of ${stranded.join(', ')}; re-judge them first`;
};
/**
the verdict written, the claim held
*/
const judge = async (state: string, judged: Judged, io: Io): Promise<number> => {
  const records = await all(state);
  const ruling = rulingFor(records, judged);
  if (typeof ruling === 'string') {
    io.stderr(ruling);
    return 1;
  }
  const {
    found: { at, finding, record },
    ruled,
  } = ruling;
  // the next write count, so of two verdicts on one text the newer is known, whichever record each is in
  await save(state, {
    ...record,
    findings: record.findings.with(at, { ...finding, ...ruled, judged: writesOf(records) + 1 }),
  });
  const link = ruled.duplicateOf === undefined ? '' : ` · ${escaped(ruled.reason)}`;
  io.stdout(`${citedOf(judged)} ${ruled.verdict}${link}\n`);
  return 0;
};

const verdict = async (state: string, judged: Judged, io: Io): Promise<number> => {
  const code = await claimed(state, judged.unit, async () => judge(state, judged, io));
  if (code === undefined) {
    io.stderr(`${nameOf(judged.unit)} is held by a walk or another verdict; judge it after`);
    return 1;
  }
  return code;
};

export { verdict };
