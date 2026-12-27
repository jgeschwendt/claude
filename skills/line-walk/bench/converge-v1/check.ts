// checkerOf: the target's commands run on a clone, and what of a red one the last change is to blame for. A red check costs a mend or loses a landing only once the same commands are green on the tree before it and red again on the tree after, for a reason it was red for the first time; anything else is this Mac's doing, tried again and in the end a pause.
import { pooled } from '#pool';
import type { Ground } from './ground';
import { pausedBy } from './quiet';
import type { Target } from './shapes';

const CHECK_S = 900;
const INSTALL_S = 300;
const TRIES = 3;
// a test Bun failed, or a step the target's own gate did, without how long it took
const RED = /^(?:\(fail\)|✘) (?<what>.+?)(?: \[[\d.]+m?s\])?$/gmu;

type Commands = Record<string, readonly string[]>;
type Checker = {
  // the reasons a change on the commit `before` is red, none when it is green
  blame: (commands: Commands, before: string) => Promise<string[]>;
  // the reasons the clone is red
  check: (commands: Commands) => Promise<string[]>;
  installed: <T>(at: string, work: () => Promise<T>) => Promise<T>;
};

/**
why the command `name` was red: what its output names, else its exit code
*/
const reasonsIn = (name: string, said: string, code: number): string[] => {
  const named = said.matchAll(RED).map(({ groups }) => `${name}: ${groups?.['what']}`);
  const reasons = [...new Set(named)];
  return reasons.length > 0 ? reasons : [`${name}: exit ${code}`];
};

/**
the clone's commit `before` in `control`: cloned, or put back when this process left it there, as at a mend's red check and at the next landing's on the same head
*/
const controlOf = (
  { clone, git, tree }: Ground,
  control: string,
): ((before: string) => Promise<void>) => {
  let at = '';
  return async (before) => {
    const isThere = at === before;
    at = before;
    if (isThere) {
      git(control, 'reset', '-q', '--hard', before);
      git(control, 'clean', '-ffdqx');
      return;
    }
    await clone(tree, before, control);
  };
};

const checkerOf = (ground: Ground, { fix, install }: Target): Checker => {
  const { calm, child, git, logs, root, stderr, tree } = ground;
  const fs = process.getBuiltinModule('node:fs/promises');
  // the clone at the commit a landing began from
  const control = `${root}/control`;
  const controlAt = controlOf(ground, control);

  /**
  `work` with the dependencies of the clone `at` installed afresh, from the lock and Bun's cache alone, and taken away after: nothing a lander left among them is run, and no link among them out of the clone is there for a claude to write through
  */
  const installed = async <T>(at: string, work: () => Promise<T>): Promise<T> => {
    git(at, 'clean', '-ffdqX');
    const log = `${logs}/install`;
    const code = await child(install, { cwd: at, log, seconds: INSTALL_S });
    if (code !== 0) {
      throw new Error(`the target's install exited ${code}: ${log}.err`);
    }
    const done = await work();
    git(at, 'clean', '-ffdqX');
    return done;
  };
  /**
  the clone `at` formatted, then each command one after another, what each said in a file of `<root>/check`, which a lander may read, or of the control's own. A formatter that fails has met a file the check refuses too
  */
  const run = async (commands: Commands, at: string): Promise<string[]> =>
    installed(at, async () => {
      const said = at === tree ? `${root}/check` : `${at}.check`;
      await fs.rm(said, { force: true, recursive: true });
      await fs.mkdir(said);
      await child(fix, { cwd: at, seconds: INSTALL_S });
      const reasons = await pooled(Object.entries(commands), 1, async ([name, command]) => {
        const log = `${said}/${name}`;
        const code = await child(command, { cwd: at, log, seconds: CHECK_S });
        const texts = [await Bun.file(log).text(), await Bun.file(`${log}.err`).text()];
        return code === 0 ? [] : reasonsIn(name, texts.join('\n'), code);
      });
      return reasons.flat();
    });
  const check = async (commands: Commands, at = tree): Promise<string[]> =>
    calm(
      `the check (${Object.keys(commands).join(', ')})`,
      async () => run(commands, at),
      (reasons) => reasons.length === 0,
    );
  /**
  the check, and while it is red the same on the commit `before` and once more on the clone: the reasons it was red for both times, or why its red tells nothing of the change
  */
  const proven = async (commands: Commands, before: string): Promise<string[] | string> => {
    const first = await check(commands);
    if (first.length === 0) {
      return [];
    }
    await controlAt(before);
    const held = await check(commands, control);
    if (held.length > 0) {
      return `the tree before the change is red too: ${held.join('; ')}`;
    }
    const again = await check(commands);
    const both = again.filter((reason) => first.includes(reason));
    return again.length === 0 || both.length > 0
      ? both
      : `red for another reason each time: ${first.join('; ')}, then ${again.join('; ')}`;
  };
  const blame = async (commands: Commands, before: string, left = TRIES): Promise<string[]> => {
    const found = await proven(commands, before);
    if (typeof found !== 'string') {
      return found;
    }
    if (left === 1) {
      throw pausedBy(`a red check is not the change's doing, ${TRIES} times: ${found}`);
    }
    stderr(`${found}; checked again`);
    return blame(commands, before, left - 1);
  };
  return { blame, check: async (commands) => check(commands), installed };
};

export { type Commands, checkerOf };
