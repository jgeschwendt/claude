// standing: how a round stands. It walks every file and every walk under its scopes once, a directory only when it is new or
// its rung is, and the code is settled when the newest round was walked whole, began after the last accepted fault landed,
// and no proposal about its scopes waits for a verdict, nor any accepted fault to land, whichever round found it and
// whatever has become of its file. A finding is owed until a verdict or a landing ends it (isOwed, ledger.ts). It is worked
// out from the records and the tree each time, never stored but for that a fault landed (rounds.ts), so a verdict changed
// later counts. A round is of its own tree, never of today's: every line about one names what changed since.
import type { Context } from './context';
import { type Finding, type UnitRecord, isBack, isOpen, isOwed } from './ledger';
import { type Round, isWalked, placeOf } from './rounds';
import { nameOf } from './shown';
import {
  type Unit,
  byCodeUnit,
  isInScope,
  isWalks,
  listedOf,
  pathOf,
  type unitsOf,
  walkNameOf,
} from './units';

// how many changed files a line names, the rest counted
const NAMED = 50;
// what a run's units are, as unitsOf reads them
type Tree = Awaited<ReturnType<typeof unitsOf>>;
/**
how a round stands: `due`, its units not walked yet; `open`, the proposals with no verdict; `owed`, the accepted faults
still to land; `held`, those held back and not judged; `changed`, what is not as it was walked
*/
type Standing = {
  changed: readonly string[];
  due: readonly Unit[];
  held: readonly Finding[];
  open: number;
  owed: number;
  round: Round;
};

/**
the findings of `records` a round of `scopes` answers for: each of a unit there, there still or not, or that cites a place
there, and a walk's that cites none
*/
const aboutIn = (records: readonly UnitRecord[], scopes: readonly string[]): Finding[] =>
  records.flatMap((record) => {
    const isWalk = isWalks(record);
    const isUnder = isWalk
      ? record.unit.endsWith(walkNameOf('', scopes))
      : isInScope(scopes, pathOf(record.unit));
    return record.findings.filter(
      ({ paths }) =>
        isUnder || (paths?.some((cited) => isInScope(scopes, placeOf(cited).path)) ?? isWalk),
    );
  });
/**
whether an accepted `finding` is still to land
*/
const isToLand = (finding: Finding): boolean => finding.verdict !== undefined && isOwed(finding);
/**
each file whose content is not `round`'s
*/
const movedIn = (round: Round, tree: Tree['tree']): string[] =>
  Iterator.concat(round.tree.keys(), tree.keys())
    .filter((path) => round.tree.get(path)?.digest !== tree.get(path))
    .toArray();
/**
what is not as `round` walked it, sorted: each file whose content is not its tree's; one it walked at another content,
changed and changed back; and when neither is there, each walk made over a tree that was not this one
*/
const changedIn = (
  round: Round,
  tree: Tree['tree'],
  walked: readonly (readonly [Unit, UnitRecord?])[],
): string[] => {
  const stale = walked
    .filter(([{ digest, kind }, stored]) => kind !== 'directory' && stored?.digest !== digest)
    .map(([unit]) => unit);
  const files = stale.filter(({ kind }) => kind === 'file').map(({ unit }) => pathOf(unit));
  const changed = new Set(Iterator.concat(movedIn(round, tree), files));
  return changed.size > 0 ? [...changed].toSorted(byCodeUnit) : stale.map(({ unit }) => unit);
};
/**
how `round` stands by the ledger's `records` and the tree now
*/
const standingOf = (
  round: Round,
  records: readonly UnitRecord[],
  { tree, units }: Pick<Tree, 'tree' | 'units'>,
): Standing => {
  const plain = new Map(
    records.filter(({ focus }) => focus === undefined).map((record) => [record.unit, record]),
  );
  // a file or directory made since is the next round's; one gone since is no unit now, so it keeps nothing waiting
  const began = listedOf(round.tree.keys().toArray());
  const { due = [], walked = [] } = Object.groupBy(
    units.filter(({ kind, unit }) => kind === 'walk' || began.has(pathOf(unit))),
    (unit) => (isWalked(plain.get(unit.unit), unit, round.number) ? 'walked' : 'due'),
  );
  const findings = aboutIn(records, round.scopes);
  return {
    changed: changedIn(
      round,
      tree,
      walked.map((unit) => [unit, plain.get(unit.unit)]),
    ),
    due,
    held: findings.filter((finding) => isBack(finding)),
    open: findings.filter((finding) => isOpen(finding)).length,
    owed: findings.filter((finding) => isToLand(finding)).length,
    round,
  };
};
/**
whether the round after `standing`'s is due: that one is walked, or what is left of it erred (pass.ts), and judged, and there is something to walk again, the code
changed since or a fault landed in it, with none left to land
*/
const isSpent = (
  { changed, due, open, owed, round }: Standing,
  { rewalkOpen }: Pick<Context, 'rewalkOpen'>,
): boolean =>
  due.length === 0 &&
  (open === 0 || rewalkOpen) &&
  (changed.length > 0 || (round.hasLanded && owed === 0));
/**
a round's state in a few words: settled only when none of what keeps it open is left
*/
const stateOf = ({ due, open, owed, round: { hasLanded, number } }: Standing): string => {
  const left = [
    [due.length, `${due.length} to walk`],
    [open, `${open} to judge`],
    [owed, `${owed} accepted faults to land`],
    [Number(hasLanded), 'a fault landed since it began, so one more round'],
  ] as const;
  const [, what] = left.find(([count]) => count > 0) ?? [];
  return what === undefined ? `settled at round ${number}` : `round ${number} not settled: ${what}`;
};
/**
how a round stands, as a line: its state, its scopes, what is held back and what changed since
*/
const standingLineOf = (standing: Standing): string => {
  const { changed, held, round } = standing;
  const scopes = round.scopes.map((scope) => nameOf(scope)).join(' ');
  const wording = held.filter(({ weight }) => weight === 'wording').length;
  const split = `${wording} wording, ${held.length - wording} unchanged`;
  const back = held.length > 0 ? ` · held ${held.length} (--held): ${split}` : '';
  const names = changed.slice(0, NAMED).map((path) => nameOf(path));
  const more = changed.length > NAMED ? `, ${changed.length - NAMED} more` : '';
  const since = `${changed.length} files changed since${names.length > 0 ? ': ' : ''}`;
  return `${stateOf(standing)} · ${scopes}${back} · ${since}${names.join(', ')}${more}\n`;
};

export { type Standing, aboutIn, isSpent, isToLand, movedIn, standingLineOf, standingOf };
