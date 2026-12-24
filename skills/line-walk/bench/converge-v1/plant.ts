// planterOf: the target made ready and scored: the clone at its pin with every fault in it, the target's check, and each plant's proof run on it.
import { type Infer, parse } from 'verax';
import { pooled } from '#pool';
import type { Ground } from './ground';
import { type Scores, targetShape } from './shapes';

const PROOFS_AT_ONCE = 4;
const CHECK_S = 900;
const INSTALL_S = 300;
const PROOF_S = 120;
// the clones are where every user of this Mac may look
const PRIVATE = 0o700;

type Planter = {
  check: () => Promise<number>;
  plant: () => Promise<string>;
  prove: () => Promise<Scores>;
  seed: () => Promise<void>;
  target: Infer<typeof targetShape>;
};

const planterOf = async (ground: Ground, repository: string): Promise<Planter> => {
  const { child, clone, directory, git, logs, root, tree } = ground;
  const fs = process.getBuiltinModule('node:fs/promises');
  const from = `${directory}/frozen/target`;
  const target = parse(await Bun.file(`${from}/target.json`).json(), targetShape);

  /**
  `work` with the target's dependencies installed afresh, from the lock and Bun's cache alone, and taken away after: nothing a lander left among them is run, and no link among them out of the clone is there for a claude to write through
  */
  const installed = async <T>(work: () => Promise<T>): Promise<T> => {
    git(tree, 'clean', '-ffdqX');
    const log = `${logs}/install`;
    const code = await child(target.install, { cwd: tree, log, seconds: INSTALL_S });
    if (code !== 0) {
      throw new Error(`the target's install exited ${code}: ${log}.err`);
    }
    const done = await work();
    git(tree, 'clean', '-ffdqX');
    return done;
  };
  /**
  the clone formatted, then the target's check: its exit code, all it said in a directory a lander may read. A formatter that fails has met a file the check refuses too
  */
  const check = async (): Promise<number> =>
    installed(async () => {
      await child(target.fix, { cwd: tree, seconds: INSTALL_S });
      return child(target.check, { cwd: tree, log: `${root}/check/out`, seconds: CHECK_S });
    });
  /**
  each plant's proof run on the clone (proofs.ts); one that says neither, or not in time, no longer applies
  */
  const prove = async (): Promise<Scores> =>
    installed(async () => {
      const scores = await pooled(target.plants, PROOFS_AT_ONCE, async ({ id }) => {
        const log = `${logs}/proof-${id}`;
        const command = [process.execPath, `${from}/proofs.ts`, tree, id];
        await child(command, { cwd: root, log, seconds: PROOF_S });
        const said = await Bun.file(log).text();
        const word = said.trim();
        return [id, word === 'fixed' || word === 'present' ? word : 'changed'] as const;
      });
      return Object.fromEntries(scores);
    });
  /**
  the clone at the pin with every plant in it, folded into the pin's own commit, so no history tells them
  */
  const seed = async (): Promise<void> => {
    await fs.rm(root, { force: true, recursive: true });
    await fs.mkdir(`${root}/check`, { mode: PRIVATE, recursive: true });
    await clone(repository, target.pin, tree);
    if (git(tree, 'ls-files', '*converge*') !== '') {
      throw new Error(
        `${target.pin} holds this bench, which a walker would read: pin a commit from before it`,
      );
    }
    for (const { id } of target.plants) {
      git(tree, 'apply', '--index', `${from}/plants/${id}.patch`);
    }
    git(tree, 'commit', '-q', '--amend', '--no-edit');
  };
  /**
  the clone seeded, its check green and each proof showing its fault, else no run could be read; its head
  */
  const plant = async (): Promise<string> => {
    await seed();
    const code = await check();
    const scores = await prove();
    const hidden = Object.keys(scores).filter((id) => scores[id] !== 'present');
    if (code !== 0 || hidden.length > 0) {
      throw new Error(
        `no baseline: the check exited ${code} (${root}/check/out); plants whose proof does not show them: ${hidden.join(', ') || 'none'}`,
      );
    }
    return git(tree, 'rev-parse', 'HEAD');
  };
  return { check, plant, prove, seed, target };
};

export { type Planter, planterOf };
