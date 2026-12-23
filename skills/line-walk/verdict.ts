// verdict: one finding judged, its (unit, focus) record rewritten whole under the unit's claim: accept or reject with
// its reason, or a duplicate of another finding, taking the root original's verdict and reason with a link to it by
// identity. Findings are named as --report names them, `<n>@<id>`: numbered across a unit's records, and a prefix of
// the identity. Refused: an unknown unit or index, a number whose finding no longer has that identity (a re-walk
// since --report), named, an unjudged original, a finding as its own duplicate, a re-judged original that has duplicates (they would
// keep its old verdict, so they are re-judged first), and a unit a walker holds.
import type { Io } from './context';
import type { Ruling } from './invocation';
import { type Finding, type UnitRecord, all, claimed, identityOf, save } from './ledger';
import { type Numbered, lineOf, numbered, refOf } from './report';
import { escaped, nameOf } from './shown';

type Named = { identity: string; index: number; unit: string };
type Judged = Named & Ruling;
type Ruled = Pick<Finding, 'duplicateOf' | 'reason' | 'verdict'>;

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
the findings across `records` that are duplicates of `found`, each as --report numbers it
*/
const duplicatesOf = (records: readonly UnitRecord[], found: Numbered): string[] => {
  const identity = identityOf(found.finding);
  return numbered(records)
    .filter(
      ({ finding: { duplicateOf } }) =>
        duplicateOf?.unit === found.record.unit && duplicateOf.identity === identity,
    )
    .map(({ number, record }) => citedOf({ index: number, unit: record.unit }));
};
/**
what `found` is ruled: a verdict and its reason, or a duplicate's, its original's verdict and reason linked to the root
original, a duplicate's own link when the original named is one
*/
const ruledOf = (
  records: readonly UnitRecord[],
  found: Numbered,
  judged: Judged,
): Ruled | string => {
  if (judged.verdict !== 'dup') {
    return { duplicateOf: undefined, reason: judged.reason, verdict: judged.verdict };
  }
  const original = foundOf(records, judged.original);
  if (typeof original === 'string') {
    return original;
  }
  const { duplicateOf, reason = '', verdict } = original.finding;
  if (verdict === undefined) {
    return `${citedOf(judged.original)} is not judged; judge it before its duplicates`;
  }
  const root = duplicateOf ?? {
    identity: identityOf(original.finding),
    unit: original.record.unit,
  };
  return root.unit === judged.unit && root.identity === identityOf(found.finding)
    ? `${citedOf(judged)} cannot be a duplicate of itself`
    : {
        duplicateOf: root,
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
  const duplicates = duplicatesOf(records, found);
  if (duplicates.length > 0) {
    return `${citedOf(judged)} is the original of ${duplicates.join(', ')}; re-judge them first`;
  }
  const ruled = ruledOf(records, found, judged);
  return typeof ruled === 'string' ? ruled : { found, ruled };
};
/**
the verdict written, the claim held
*/
const judge = async (state: string, judged: Judged, io: Io): Promise<number> => {
  const ruling = rulingFor(await all(state), judged);
  if (typeof ruling === 'string') {
    io.stderr(ruling);
    return 1;
  }
  const {
    found: { at, finding, record },
    ruled,
  } = ruling;
  await save(state, { ...record, findings: record.findings.with(at, { ...finding, ...ruled }) });
  const link = ruled.duplicateOf === undefined ? '' : ` · ${escaped(ruled.reason ?? '')}`;
  io.stdout(`${citedOf(judged)} ${ruled.verdict ?? ''}${link}\n`);
  return 0;
};

const verdict = async (state: string, judged: Judged, io: Io): Promise<number> => {
  const code = await claimed(state, judged.unit, async () => judge(state, judged, io));
  if (code === undefined) {
    io.stderr(`${nameOf(judged.unit)} is being walked; judge it after`);
    return 1;
  }
  return code;
};

export { verdict };
