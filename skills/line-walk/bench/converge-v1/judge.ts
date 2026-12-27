// judgeOf: every proposal of a round ruled on by one judge, blind: in a copy of the tree with no Git directory, so no ledger, told neither the driver, nor what it held back or claimed, nor that faults were planted.
import { byCodeUnit } from '#units';
import { LESSONS, filled } from './files';
import type { Ground } from './ground';
import { type Judged, isShown } from './report';
import {
  ANSWER,
  JUDGMENT,
  type Proposal,
  type Ruling,
  answerFields,
  rulingsShape,
  taken,
} from './shapes';

const FLAGS = [
  '--permission-mode',
  'dontAsk',
  '--tools',
  'Read,Grep,Glob',
  '--json-schema',
  JSON.stringify(ANSWER),
];

type Asked = { landed: readonly string[]; proposals: readonly Proposal[]; sha: string };

/**
whether each duplicate is a rejected proposal, of one accepted
*/
const areDuplicatesSound = (rulings: readonly Ruling[]): boolean => {
  const accepted = new Set(
    rulings.filter(({ verdict }) => verdict === 'accept').map(({ id }) => id),
  );
  return rulings.every(
    ({ duplicates, id }) => duplicates === '' || (accepted.has(duplicates) && !accepted.has(id)),
  );
};
/**
the rulings, a held proposal's acceptance given to the first shown one the judge called its duplicate: only a shown one lands, so what the driver held back never hides what stands in the open, in whatever order the two were listed
*/
const shownFirst = (judged: readonly Judged[]): Judged[] => {
  const held = new Set(judged.filter((each) => !isShown(each)).map(({ ruling }) => ruling.id));
  // each held one's heir
  const heirs = new Map<string, Ruling>();
  for (const each of judged) {
    const { duplicates } = each.ruling;
    if (isShown(each) && held.has(duplicates) && !heirs.has(duplicates)) {
      heirs.set(duplicates, each.ruling);
    }
  }
  return judged.map(({ proposal, ruling }) => {
    const { duplicates, id } = ruling;
    const heir = heirs.get(duplicates) ?? heirs.get(id);
    if (heir === undefined) {
      return { proposal, ruling };
    }
    const source = judged.find((each) => each.ruling.id === heir.duplicates)?.ruling ?? ruling;
    const passed: Ruling =
      heir.id === id ? { ...source, id } : { ...ruling, duplicates: heir.id, verdict: 'reject' };
    return { proposal, ruling: passed };
  });
};

const judgeOf =
  ({ ask, git, root, step, tree }: Ground) =>
  async (round: string, { landed, proposals, sha }: Asked): Promise<Judged[]> => {
    const fs = process.getBuiltinModule('node:fs/promises');
    const ids = proposals.map(({ id }) => id).toSorted(byCodeUnit);
    const rulings = await step(`${round}-judge`, rulingsShape, async () => {
      if (ids.length === 0) {
        return [];
      }
      const cwd = `${root}/judged`;
      await fs.rm(cwd, { force: true, recursive: true });
      // the index to `sha`, then its files alone: no clone made to drop its Git directory
      git(tree, 'read-tree', sha);
      git(tree, 'checkout-index', '-a', `--prefix=${cwd}/`);
      const seen = proposals.map(({ end, id, line, paths, proposal, rung, unit, what, why }) =>
        JSON.stringify({ end, id, line, paths, proposal, rung, unit, what, why }),
      );
      const prompt = await filled('judge.md', {
        landed: landed.join('\n') || 'nothing yet',
        lessons: await Bun.file(LESSONS).text(),
        proposals: seen.join('\n'),
      });
      return ask(`${round}-judge`, {
        cwd,
        flags: FLAGS,
        prompt,
        read: (envelope) => {
          const answer = taken(envelope[JUDGMENT], answerFields);
          const ruled = answer.rulings.map(({ id }) => id).toSorted(byCodeUnit);
          if (!Bun.deepEquals(ruled, ids)) {
            throw new Error('it did not rule once on each id');
          }
          if (!areDuplicatesSound(answer.rulings)) {
            throw new Error('it named a duplicate of what it did not accept');
          }
          return answer.rulings;
        },
      });
    });
    return shownFirst(
      proposals.flatMap((proposal) =>
        rulings.filter(({ id }) => id === proposal.id).map((ruling) => ({ proposal, ruling })),
      ),
    );
  };

export { judgeOf };
