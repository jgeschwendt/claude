// planterOf: the target made ready and scored: the clone at its pin with every fault in it, the target's check, and each plant's proof run on it.
import { parse } from 'verax';
import { pooled } from '#pool';
import { checkerOf } from './check';
import type { Ground } from './ground';
import { type Scores, type Target, targetShape } from './shapes';

const PROOFS_AT_ONCE = 4;
const PROOF_S = 120;
// the clones are where every user of this Mac may look
const PRIVATE = 0o700;

type Planter = {
  // the reasons the landing on the commit `before` is red
  blame: (before: string) => Promise<string[]>;
  // the reasons the target's whole gate is red on the clone, and not on the commit `before`
  gate: (before: string) => Promise<string[]>;
  plant: () => Promise<string>;
  prove: () => Promise<Scores>;
  seed: () => Promise<void>;
  target: Target;
};

const planterOf = async (ground: Ground, repository: string): Promise<Planter> => {
  const { calm, child, clone, directory, git, logs, root, tree } = ground;
  const fs = process.getBuiltinModule('node:fs/promises');
  const from = `${directory}/frozen/target`;
  const target = parse(await Bun.file(`${from}/target.json`).json(), targetShape);

  const { blame, check, installed } = checkerOf(ground, target);
  const full = { gate: target.full };

  /**
  each plant's proof run on the clone (proofs.ts); one that says neither, or not in time, no longer applies
  */
  const proofs = async (): Promise<Scores> =>
    installed(tree, async () => {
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
  const prove = async (): Promise<Scores> => calm('the proofs', proofs);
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
  the clone seeded, its check and its whole gate green and each proof showing its fault, else no run could be read; its head
  */
  const plant = async (): Promise<string> => {
    await seed();
    const reds = await check({ ...target.check, ...full });
    const scores = await prove();
    const hidden = Object.keys(scores).filter((id) => scores[id] !== 'present');
    if (reds.length + hidden.length > 0) {
      throw new Error(
        `no baseline: red (${root}/check): ${reds.join('; ') || 'none'}; plants whose proof does not show them: ${hidden.join(', ') || 'none'}`,
      );
    }
    return git(tree, 'rev-parse', 'HEAD');
  };
  return {
    blame: async (before) => blame(target.check, before),
    gate: async (before) => blame(full, before),
    plant,
    prove,
    seed,
    target,
  };
};

export { type Planter, planterOf };
