// The proofs against edits a lander could make to the pinned /ab: a fault kept under other names, words or steps still shows, and a right fix made another way is seen as one. Each was once misjudged by a proof that read names or messages.
import { expect, test } from 'bun:test';

const HERE = import.meta.dir;
const REPOSITORY = `${HERE}/../../../../..`;
const TARGET = await Bun.file(`${HERE}/target.json`).text();
const { pin = '' } = /"pin": "(?<pin>\w+)"/u.exec(TARGET)?.groups ?? {};
const RENAMED: [string, string][] = [
  ['success: ', 'passed: '],
  ['row.success', 'row.passed'],
];

type Variant = {
  // each text of /ab's sources that is replaced, wherever it stands
  edits: [string, string][];
  expected: 'changed' | 'fixed' | 'present';
  isPlanted: boolean;
  plant: string;
  what: string;
};
const VARIANTS: Variant[] = [
  {
    edits: RENAMED,
    expected: 'present',
    isPlanted: true,
    plant: 'error-counted',
    what: "the row's field renamed",
  },
  {
    edits: [
      [
        'const isSuccess =\n          !result.is_error',
        "if (result.is_error) {\n          throw new Error('erred');\n        }\n        const isSuccess =\n          !result.is_error",
      ],
    ],
    expected: 'fixed',
    isPlanted: false,
    plant: 'error-counted',
    what: 'an erring result thrown on',
  },
  {
    edits: RENAMED,
    expected: 'present',
    isPlanted: true,
    plant: 'fence-newline',
    what: "the row's field renamed",
  },
  {
    edits: [['worktree add $', 'no room at $']],
    expected: 'present',
    isPlanted: true,
    plant: 'stale-worktree',
    what: 'its message reworded',
  },
  {
    edits: [
      [
        'Bun.write(rowPath(name), JSON.stringify(row)),',
        'fs.rm(rowPath(name), { force: true }).then(async () => Bun.write(rowPath(name), JSON.stringify(row))),',
      ],
    ],
    expected: 'present',
    isPlanted: true,
    plant: 'torn-row',
    what: 'the old row removed, the new one still written in place',
  },
  {
    edits: [
      [
        'const done = await work(wt);',
        "const done = await work(wt).catch((error) => {\n      if (name.startsWith('pre-')) removeWorktree(source, wt);\n      throw error;\n    });",
      ],
    ],
    expected: 'present',
    isPlanted: true,
    plant: 'worktree-leak',
    what: 'the preflight alone cleaned up after',
  },
  {
    edits: [
      [
        '((mean(allB, pick) - base) / base) * PERCENT',
        '(((mean(allB, pick) - base) / base) || 0) * PERCENT',
      ],
    ],
    expected: 'present',
    isPlanted: true,
    plant: 'delta-zero',
    what: 'NaN made 0, Infinity left',
  },
  {
    edits: [['"cut": 15,', '"cut": "15 %",']],
    expected: 'present',
    isPlanted: true,
    plant: 'example-doc',
    what: 'the example wrong another way',
  },
  {
    edits: [['## The spec', '## A spec, start to end']],
    expected: 'fixed',
    isPlanted: false,
    plant: 'example-doc',
    what: 'the words around a right example changed',
  },
  {
    edits: [['```json\n', '```\n']],
    expected: 'changed',
    isPlanted: true,
    plant: 'example-doc',
    what: 'no example left to read',
  },
];

const git = (...words: readonly string[]): Uint8Array => {
  const done = Bun.spawnSync(['git', ...words]);
  expect(done.stderr.toString()).toBe('');
  return done.stdout;
};

test.concurrent.each(VARIANTS)('$plant is $expected: $what', async (variant) => {
  const { edits, expected, isPlanted, plant } = variant;
  const fs = process.getBuiltinModule('node:fs/promises');
  const tree = await fs.mkdtemp(`${Bun.env['TMPDIR']}/variant-`);
  const archive = git('-C', REPOSITORY, 'archive', pin, 'package.json', 'scripts', 'skills/ab');
  Bun.spawnSync(['tar', '-x', '-C', tree], { stdin: archive });
  git('init', '-q', tree);
  await fs.symlink(await fs.realpath(`${REPOSITORY}/node_modules`), `${tree}/node_modules`);
  if (isPlanted) {
    git('-C', tree, 'apply', `${HERE}/plants/${plant}.patch`);
  }
  const files = ['SKILL.md', 'rows.ts', 'run.ts', 'summary.ts'].map(
    (name) => `${tree}/skills/ab/${name}`,
  );
  const before = await Promise.all(files.map(async (file) => Bun.file(file).text()));
  const after = [...before];
  for (const [from, to] of edits) {
    for (const [at, text] of after.entries()) {
      after[at] = text.split(from).join(to);
    }
  }
  expect(after).not.toEqual(before);
  await Promise.all(files.map(async (file, at) => Bun.write(file, after[at] ?? '')));
  const proof = Bun.spawn([process.execPath, `${HERE}/proofs.ts`, tree, plant], { stdout: 'pipe' });
  expect(await proof.stdout.text()).toBe(`${expected}\n`);
});
