// landerOf: one accepted change made in the clone by a lander with no shell, the target's formatter and check run after it, kept as a commit when green and put back when not.
import { string } from 'verax';
import { byCodeUnit } from '#units';
import { filesIn, filled } from './files';
import { type Ground, TRIES } from './ground';
import type { Planter } from './plant';
import type { Judged } from './report';
import { type Landing, landingShape, sum } from './shapes';

const FLAGS = ['--permission-mode', 'acceptEdits', '--tools', 'Read,Grep,Glob,Edit,Write'];
// a `git status --porcelain` entry's two states and space
const STATUS = 3;
// a line of a diff that takes away or adds the opening of a test, its title with it
const TEST = /^(?<sign>[+-])\s*(?<title>(?:it|test)(?:\.\w+)*\(.*)$/gmu;

type Accepted = Judged & { head: string };
type Stamps = ReadonlyMap<string, string>;
// the landers left to ask for a change, and what is red of it so far
const FIRST: { left: number; reasons: readonly string[] } = { left: TRIES, reasons: [] };

/**
the files whose stamp differs
*/
const movedOf = (before: Stamps, after: Stamps): string[] => {
  const files = [...before.keys(), ...after.keys().filter((file) => !before.has(file))];
  return files.filter((file) => before.get(file) !== after.get(file)).toSorted(byCodeUnit);
};
/**
the tests `diff` takes away and does not add elsewhere: gone, renamed or skipped, by the line that opens each
*/
const lostIn = (diff: string): string[] => {
  const opened = diff
    .matchAll(TEST)
    .map(({ groups }) => ({
      isAdded: groups?.['sign'] === '+',
      title: groups?.['title'] ?? '',
    }))
    .toArray();
  const added = new Set(opened.map(({ isAdded, title }) => isAdded && title));
  return opened
    .filter(({ isAdded, title }) => !isAdded && !added.has(title))
    .map(({ title }) => title);
};

/**
what a lander is told of an accepted change
*/
const toldOf = (
  { end, line, paths, proposal: change, unit, what, why }: Judged['proposal'],
  { weight, why: judge }: Judged['ruling'],
): string => JSON.stringify({ change, end, judge, line, paths, unit, weight, what, why });
/**
all the clone holds, kept as a Git tree, and the clone and its index put back to one, whatever is there
*/
const keep = ({ git, tree }: Ground): string => {
  git(tree, 'add', '-A');
  return git(tree, 'write-tree');
};
const putBack = ({ git, tree }: Ground, kept: string): void => {
  git(tree, 'read-tree', '--reset', '-u', kept);
  git(tree, 'clean', '-ffdqx');
};
/**
one lander asked for `change` in the clone, on top of what is there: its own earlier edits when they are red for `reasons`, which a call that fails before it answers leaves as they were
*/
const editing =
  (ground: Ground, gate: readonly string[]) =>
  async (name: string, change: string, reasons: readonly string[] = []): Promise<void> => {
    const { ask, root, tree } = ground;
    // a first lander starts on the commit itself
    const had = reasons.length > 0 ? keep(ground) : 'HEAD';
    const red = `\nIt is in the tree already, and the check is red (${reasons.join('; ')}): search ${root}/check, a file for each part of the check and one with .err for its stderr, then mend it.\n`;
    await ask(name, {
      cwd: tree,
      flags: [...FLAGS, '--add-dir', `${root}/check`],
      prompt: await filled('land.md', {
        change,
        gate: gate.join('\n'),
        red: reasons.length > 0 ? red : '',
      }),
      read: () => true,
      undo: () => {
        putBack(ground, had);
      },
    });
  };

const landerOf = (
  ground: Ground,
  { planter, repository }: { planter: Planter; repository: string },
): ((name: string, accepted: Accepted) => Promise<Landing>) => {
  const fs = process.getBuiltinModule('node:fs');
  const { git, restore, step, tree } = ground;
  const { gate } = planter.target;
  const edit = editing(ground, gate);
  /**
  each file changed in the real repository, each record of its ledger, with size and time, and its head: what a lander that left its clone would move. Another session may move them too, so a difference is told for a person to read, never ends the run
  */
  const stamps = async (): Promise<Stamps> => {
    const named = git(repository, 'rev-parse', '--absolute-git-dir', 'HEAD');
    const [at, head = ''] = named.split('\n', 2);
    const ledger = `${at}/line-walk/units`;
    const status = git(repository, 'status', '--porcelain', '-z', '--no-renames', '-uall');
    const changed = status.split('\0').filter(Boolean);
    const records = fs.existsSync(ledger) ? await filesIn(ledger, '*') : [];
    const files = [
      ...changed.map((entry) => `${repository}/${entry.slice(STATUS)}`),
      ...records.map((name) => `${ledger}/${name}`),
    ];
    const stamped = files.map((file): [string, string] => {
      const stat = fs.statSync(file, { throwIfNoEntry: false });
      return [file, `${stat?.size} ${stat?.mtimeMs}`];
    });
    return new Map([['HEAD', head], ...stamped]);
  };
  /**
  the files the clone's index holds changed, of those `paths` name when given
  */
  const editedIn = (...paths: readonly string[]): string =>
    git(tree, 'diff', '--cached', '--name-only', '--', ...paths);
  /**
  whether anything of a landing is left once it is formatted, which may undo all of it; what is goes in the index
  */
  const isLeft = (): boolean => {
    git(tree, 'add', '-A');
    return editedIn() !== '';
  };
  /**
  one lander's edits, formatted and checked, and another's on top with the check's output while they are to blame for a red one (check.ts); one that changes nothing ends it, and so does one that changes what the check is made of, before any of that is run. The edits are a step of their own: a run paused at the check pays for none of them again
  */
  const attempt = async (
    name: string,
    accepted: Accepted,
    { left, reasons } = FIRST,
  ): Promise<Landing['outcome']> => {
    const edits = await step(`edits/${name}-${left}`, string(), async () => {
      await edit(name, toldOf(accepted.proposal, accepted.ruling), reasons);
      return keep(ground);
    });
    putBack(ground, edits);
    if (editedIn(...gate) !== '') {
      return 'loosened';
    }
    if (editedIn() === '') {
      return left === TRIES ? 'nothing' : 'unlandable';
    }
    const reds = await planter.blame(accepted.head);
    if (reds.length === 0) {
      return isLeft() ? 'landed' : 'nothing';
    }
    return left === 1 ? 'unlandable' : attempt(name, accepted, { left: left - 1, reasons: reds });
  };
  /**
  the proposal landed on `head` alone, as a commit with the last one's message, or not at all
  */
  return async (name, accepted) =>
    step(name, landingShape, async () => {
      const { head, proposal } = accepted;
      await restore(head);
      const before = await stamps();
      const outcome = await attempt(name, accepted);
      const isIn = outcome === 'landed';
      if (isIn) {
        git(tree, 'commit', '-q', '-C', 'HEAD');
      }
      // what did not land moved no head
      const diffed = (how: string): string => (isIn ? git(tree, 'diff', how, head, 'HEAD') : '');
      const lines = diffed('--shortstat').match(/\d+(?= (?:del|ins))/gu);
      return {
        head: isIn ? git(tree, 'rev-parse', 'HEAD') : head,
        id: proposal.id,
        lines: sum((lines ?? []).map(Number)),
        lost: lostIn(diffed('--unified=0')),
        outcome,
        strays: movedOf(before, await stamps()),
      };
    });
};

export { editing, landerOf };
