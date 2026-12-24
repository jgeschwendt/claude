// landerOf: one accepted change made in the clone by a lander with no shell, the target's formatter and check run after it, kept as a commit when green and put back when not.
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
one lander asked for `change` in the clone, on top of what is there: its own earlier edits when `isRed`, which a call that fails before it answers leaves as they were
*/
const editing =
  ({ ask, git, root, tree }: Ground, gate: readonly string[]) =>
  async (name: string, change: string, isRed = false): Promise<void> => {
    git(tree, 'add', '-A');
    const had = git(tree, 'write-tree');
    const red = `\nIt is in the tree already, and the check is red: search ${root}/check/out and ${root}/check/out.err for the failure, then mend it.\n`;
    await ask(name, {
      cwd: tree,
      flags: [...FLAGS, '--add-dir', `${root}/check`],
      prompt: await filled('land.md', { change, gate: gate.join('\n'), red: isRed ? red : '' }),
      read: () => true,
      undo: () => {
        git(tree, 'add', '-A');
        git(tree, 'read-tree', '--reset', '-u', had);
        git(tree, 'clean', '-ffdqx');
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
    const ledger = `${git(repository, 'rev-parse', '--absolute-git-dir')}/line-walk/units`;
    const status = git(repository, 'status', '--porcelain', '-z', '--no-renames', '-uall');
    const changed = status.split('\0').filter(Boolean);
    const records = fs.existsSync(ledger) ? await filesIn(ledger, '*') : [];
    const files = [
      ...changed.map((entry) => `${repository}/${entry.slice(STATUS)}`),
      ...records.map((name) => `${ledger}/${name}`),
    ];
    const stamped = files.map((file): [string, string] => {
      const at = fs.statSync(file, { throwIfNoEntry: false });
      return [file, `${at?.size} ${at?.mtimeMs}`];
    });
    return new Map([['HEAD', git(repository, 'rev-parse', 'HEAD')], ...stamped]);
  };
  /**
  the files the clone holds changed, of those `paths` name when given
  */
  const editedIn = (...paths: readonly string[]): string => {
    git(tree, 'add', '-A');
    return git(tree, 'diff', '--cached', '--name-only', '--', ...paths);
  };
  /**
  one lander's edits, formatted and checked, and another's on top with the check's output while it is red; one that changes nothing ends it, and so does one that changes what the check is made of, before any of that is run
  */
  const attempt = async (
    name: string,
    change: string,
    left = TRIES,
  ): Promise<Landing['outcome']> => {
    await edit(name, change, left < TRIES);
    if (editedIn(...gate) !== '') {
      return 'loosened';
    }
    if (editedIn() === '') {
      return left === TRIES ? 'nothing' : 'unlandable';
    }
    if ((await planter.check()) === 0) {
      // the formatter may have undone all of it
      return editedIn() === '' ? 'nothing' : 'landed';
    }
    return left === 1 ? 'unlandable' : attempt(name, change, left - 1);
  };
  /**
  the proposal landed on `head` alone, as a commit with the last one's message, or not at all
  */
  return async (name, { head, proposal, ruling }) =>
    step(name, landingShape, async () => {
      await restore(head);
      const before = await stamps();
      const { id, line, proposal: change, unit, what, why } = proposal;
      const told = { change, judge: ruling.why, line, unit, weight: ruling.weight, what, why };
      const outcome = await attempt(name, JSON.stringify(told));
      if (outcome === 'landed') {
        git(tree, 'commit', '-q', '-C', 'HEAD');
      }
      const diffed = (how: string): string => git(tree, 'diff', how, head, 'HEAD');
      const lines = diffed('--shortstat').match(/\d+(?= (?:del|ins))/gu);
      return {
        head: git(tree, 'rev-parse', 'HEAD'),
        id,
        lines: sum((lines ?? []).map(Number)),
        lost: lostIn(diffed('--unified=0')),
        outcome,
        strays: movedOf(before, await stamps()),
      };
    });
};

export { editing, landerOf };
