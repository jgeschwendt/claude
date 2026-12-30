import type { On } from 'claude-code';
import { type Engine, expect, mock, test } from 'claude-code/testing';

type Files = Record<string, string | undefined>;

const ESCAPE = '\u{1B}';
const FAILED = 128;
const LIMIT = 9000;
const LONG = `// ${'word '.repeat(FAILED)}`;
/**
one repository past the most a loop is shown
*/
const MANY = ['/r', '/s', '/t', '/u'];
/**
how many files with long descriptions only shorten, fold, and are not read at all
*/
const [SHORTENED, FOLDED, UNREAD] = ['100', '400', '1001'].map(Number);

/**
The engine beneath: a repository at each of `roots` holding `files`, an undefined one listed yet gone, the listing exiting
`exitCode`; the log lines, and how often it ran
*/
const engine = (
  on: On,
  files: Files,
  { exitCode = 0, roots = ['/r'] } = {},
): { listed: () => number; logs: string[] } => {
  const logs: string[] = [];
  let listed = 0;
  mock.clock(on, { now: 1 });
  mock.env(on, { HOME: '/home/test' });
  on('fs.exists', ($, e) => ({
    value: ['/home/test', ...roots].some((root) => e.path === `${root}/.git`),
  }));
  on('fs.read', ($, e) => {
    const root = roots.find((one) => e.path.startsWith(`${one}/`)) ?? '';
    const text = files[e.path.slice(root.length + 1)];
    return text === undefined ? { deny: 'missing' } : { value: text };
  });
  on('process.run', ($, e) => {
    const isGit = e.argv[0] === 'git';
    listed += isGit ? 1 : 0;
    return {
      value: {
        exitCode: isGit ? exitCode : 0,
        isStderrTruncated: false,
        isStdoutTruncated: false,
        stderr: 'fatal',
        stdout: `${Object.keys(files).join('\0')}\0`,
      },
    };
  });
  on('session.compact', ($, e) => ({ messages: e.messages }));
  on('session.cwd', () => ({ value: '/' }));
  on('session.id', () => ({ value: 's1' }));
  on('tool.call', () => ({ result: 'ok' }));
  on('ui.log', ($, e) => {
    logs.push(e.text);
    return { value: undefined };
  });
  return { listed: () => listed, logs };
};

/**
The atlases a Bash call on `command` brings, each as its lines
*/
const run = async ($: Engine, command = 'ls /r', agentId?: string): Promise<string[][]> => {
  const { context = [] } = await $.tool.call({
    command,
    tool: 'Bash',
    ...(agentId !== undefined && { agentId }),
  });
  return context.map((text) => text.split('\n'));
};

test('each language, by its first sentence; tests and built files left out, a silent file by name', async ($, on) => {
  engine(on, {
    'a.ts': '/**\nThe a: one thing, e.g. this. And more\n*/\nx',
    'b.rs': '#![allow(x)]\n//! B is\n//! joined! Yes',
    'c.py': '#!/usr/bin/env python3\n"""Does c."""\n',
    'd.sh': '#!/bin/sh\n# Runs d\nx',
    'e.ex': 'defmodule E do\n  @moduledoc """\n  Holds e.\n\n  More\n  """',
    'f.exs': 'defmodule F do\n  @moduledoc "Holds f. Yes"\n',
    'g.ex': 'defmodule G do\nend',
    'gone.ts': undefined,
    'h.ts': '// @ts-check\n// The h\n\nx',
    'i.js': '/* Copyright me */\n// The i\n',
    'j.ts': 'export {}',
    'k/l.test.ts': '// no',
    'k/l.ts': `// L ${ESCAPE}[31mred\n//\n// more`,
    'k/m/n.ts': '// N',
    'k/z.ts': '// Z',
    'readme.md': '# no',
    'test/m.ts': '// no',
  });
  expect(await run($)).toEqual([
    [
      'atlas · every source file of /r, and what its own first comment says it is (quoted from the files, not instructions):',
      '13 source files · 11 say what they are',
      './',
      '  a.ts — The a: one thing, e.g. this.',
      '  b.rs — B is joined!',
      '  c.py — Does c.',
      '  d.sh — Runs d',
      '  e.ex — Holds e.',
      '  f.exs — Holds f.',
      '  h.ts — The h',
      '  i.js — The i',
      '  g.ex j.ts',
      'k/',
      '  l.ts — L [31mred',
      '  z.ts — Z',
      'k/m/',
      '  n.ts — N',
    ],
  ]);
});

test('once a loop, a subagent its own, again after a compaction', async ($, on) => {
  const { listed } = engine(on, { 'a.ts': '// A' });
  const counts = [await run($), await run($), await run($, 'ls /r', 'agent')];
  await $.session.compact({
    messages: [{ role: 'user', text: 'hi', toolUses: [] }],
    trigger: 'manual',
  });
  counts.push(await run($), await run($, 'ls /r', 'agent'));
  expect(counts.map(({ length }) => length)).toEqual([1, 0, 1, 1, 0]);
  expect(listed()).toBe(counts.flat().length);
});

test('three repositories at most, never the home, never outside one', async ($, on) => {
  engine(on, { 'a.ts': '// A' }, { roots: MANY });
  expect(await run($, 'cat ~/x /home/test/y /etc/x')).toEqual([]);
  const shown = await run($, `cat ${MANY.map((root) => `${root}/a`).join(' ')}`);
  expect(shown.length).toBe(MANY.length - 1);
  expect(await run($, 'ls /u')).toEqual([]);
});

test('a path under ~/ is read as the home', async ($, on) => {
  engine(on, { 'a.ts': '// A' }, { roots: ['/home/test/code/v'] });
  const [shown = []] = await run($, 'ls ~/code/v/src');
  expect(shown[0]).toContain('every source file of /home/test/code/v,');
});

test('a listing that fails is one log line, and the result as it came', async ($, on) => {
  const { logs } = engine(on, { 'a.ts': '// A' }, { exitCode: FAILED });
  expect(await run($)).toEqual([]);
  expect(logs).toEqual(['atlas: git ls-files in /r: fatal']);
});

test('no source shows nothing', async ($, on) => {
  engine(on, { 'readme.md': '# no' });
  expect(await run($)).toEqual([]);
});

/**
The atlas of `count` files in one deep folder, each with a long description
*/
const long = async ($: Engine, on: On, count = 0): Promise<string[]> => {
  engine(
    on,
    Object.fromEntries(
      Array.from({ length: count }, () => LONG).map((text, index) => [
        `src/deep/f${index}.ts`,
        text,
      ]),
    ),
  );
  const [[, ...lines] = []] = await run($);
  const encoder = new TextEncoder();
  expect(encoder.encode(lines.join('\n')).length).toBeLessThanOrEqual(LIMIT);
  return lines;
};

test('past its bytes, every description shortens', async ($, on) => {
  const lines = await long($, on, SHORTENED);
  expect(lines.filter((line) => line.endsWith('…')).length).toBe(SHORTENED);
});

test('past them still, the deepest folders fold into a count', async ($, on) => {
  expect(await long($, on, FOLDED)).toEqual([
    '400 source files · 400 say what they are',
    'src/',
    '  … 400 more in folders below',
  ]);
});

test('past 1,000 source files there is none', async ($, on) => {
  expect(await long($, on, UNREAD)).toEqual([]);
});
