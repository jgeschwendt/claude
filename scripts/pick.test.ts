import { expect, test } from 'bun:test';
import { type Step, pick } from './pick.ts';

const STEPS: Step[] = [
  ['ab', ['bun', 'test', '--cwd', 'skills/ab']],
  ['docs', ['bun', 'scripts/charts.ts']],
  ['fmt', ['bun', 'fmt', '--check']],
  ['lint', ['bun', '--bun', 'oxlint']],
  ['test', ['claude', 'plugin', 'test', 'plugins/subether']],
  ['tsc', ['bunx', 'tsc', '-p', '.']],
  ['unit', ['bun', 'test', '--path-ignore-patterns=skills/ab/**', './scripts', './skills']],
];
const names = (...folders: string[]): string[] =>
  pick(STEPS, folders, () => true).map(([name]) => name);

test('no folder leaves the checks of form', () => {
  expect(names()).toEqual(['fmt', 'lint', 'tsc']);
});

test('a folder adds the step that reads it, whether it is the folder, lies in it or holds it', () => {
  expect(names('skills/ab')).toEqual(['ab', 'fmt', 'lint', 'tsc']);
  expect(names('plugins/subether/hooks')).toEqual(['fmt', 'lint', 'test', 'tsc']);
  expect(names('scripts')).toEqual(['docs', 'fmt', 'lint', 'tsc', 'unit']);
  // tested and checked from scripts
  expect(names('workflows')).toEqual(names('scripts'));
  // a name's prefix is not its folder
  expect(names('skills/abacus')).toEqual(['fmt', 'lint', 'tsc', 'unit']);
});

test('format and lint read only the folders given', () => {
  const words = pick(STEPS, ['rules', 'scripts'], () => false).map(([, argv]) => argv.join(' '));
  expect(words).toContain('bun fmt --check --no-error-on-unmatched-pattern rules scripts');
  expect(words).toContain('bun --bun oxlint --no-error-on-unmatched-pattern rules scripts');
});

test('unit runs only the folders given that have tests and no step of their own', () => {
  const picked = pick(STEPS, ['skills/ab', 'skills/end', 'rules'], (folder) => folder !== 'rules');
  expect(picked.at(-1)).toEqual([
    'unit',
    ['bun', 'test', '--path-ignore-patterns=skills/ab/**', './skills/end'],
  ]);
});
