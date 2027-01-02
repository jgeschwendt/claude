import type { On } from 'claude-code';
import { type Engine, expect, mock, test } from 'claude-code/testing';

const SKILLS = '/home/test/.claude/skills';
const FILES: Record<string, string> = {
  '/r/plain.rs': 'fn main() {}',
  '/r/quit.rs': 'libc::signal(SIGTERM, quit)',
  [`${SKILLS}/agent-cli/SKILL.md`]: '---\nname: agent-cli\n---\n# CLIs\n',
  [`${SKILLS}/daemons/SKILL.md`]: '---\nname: daemons\n---\n# Daemons\n',
};
const UNREAD =
  'subether: not written yet. This code falls under a skill you have not loaded; hold the change to it, then send the same call again.';
const CLI = 'the agent-cli skill:\n# CLIs\n';
const DAEMONS = 'the daemons skill:\n# Daemons\n';
const DENIED = `${UNREAD}\n\n${DAEMONS}`;

/**
A typed fixture from JSON, which keeps the tool's names in their own notation
*/
const fixture: <T>(json: string) => T = JSON.parse;

/**
The engine beneath, holding `files`: the log lines. Every call that reaches the tool answers `ran`, but a Skill given `refused`, which is denied
*/
const engine = (on: On, files = FILES): string[] => {
  const logs: string[] = [];
  mock.clock(on, { now: 0 });
  mock.env(on, { HOME: '/home/test' });
  on('fs.exists', () => ({ value: false }));
  on('fs.read', ($, e) => {
    const text = files[e.path];
    return text === undefined ? { deny: 'missing' } : { value: text };
  });
  on('process.run', () => ({
    value: {
      exitCode: 0,
      isStderrTruncated: false,
      isStdoutTruncated: false,
      stderr: '',
      stdout: '',
    },
  }));
  on('session.compact', ($, e) => ({ messages: e.messages }));
  on('session.cwd', () => ({ value: '/r' }));
  on('session.id', () => ({ value: 's1' }));
  on('tool.call', ($, e) =>
    e.tool === 'Skill' && e.args === 'refused' ? { deny: 'refused' } : { result: 'ran' },
  );
  on('ui.log', ($, e) => {
    logs.push(e.text);
    return { value: undefined };
  });
  return logs;
};

/**
The deny of an Edit of `path` to `text` by the main loop, or by `agentId`; or `ran`
*/
const edit = async (
  $: Engine,
  path: string,
  { agentId = '', text = 'x' } = {},
): Promise<unknown> => {
  const agent = agentId === '' ? '' : `"agentId":"${agentId}",`;
  const call: Parameters<Engine['tool']['call']>[0] = fixture(
    `{${agent}"file_path":"${path}","new_string":"${text}","old_string":"y","tool":"Edit"}`,
  );
  const { deny, result } = await $.tool.call(call);
  return deny ?? result;
};

const write = async ($: Engine, path: string, content: string): Promise<unknown> => {
  const { deny, result } = await $.tool.call({ content, file_path: path, tool: 'Write' });
  return deny ?? result;
};

test('a first edit of daemon code is denied with the skill, and goes through sent again; each loop its own, and again after a compaction', async ($, on) => {
  engine(on);
  const agent = { agentId: 'agent' };
  const ran = [
    await edit($, '/r/quit.rs'),
    await edit($, '/r/quit.rs'),
    await edit($, '/r/quit.rs', agent),
  ];
  await $.session.compact({
    messages: [{ role: 'user', text: 'hi', toolUses: [] }],
    trigger: 'manual',
  });
  ran.push(await edit($, '/r/quit.rs'), await edit($, '/r/quit.rs', agent));
  expect(ran).toEqual([DENIED, 'ran', DENIED, DENIED, 'ran']);
});

/**
each way code shows it is a daemon's: the new text of an edit, a new file's text, its path alone
*/
const MARKED: Record<string, (engine: Engine) => Promise<unknown>> = {
  'a new file': async ($) => write($, '/r/new.ts', 'launchctl bootstrap'),
  'an edit that adds it': async ($) => edit($, '/r/plain.rs', { text: 'UnixListener::bind' }),
  'the path': async ($) => write($, '/r/daemon/a.rs', 'fn a() {}'),
};

for (const [what, call] of Object.entries(MARKED)) {
  test(`daemon code is known by ${what}`, async ($, on) => {
    engine(on);
    expect(await call($)).toBe(DENIED);
  });
}

test('code that is a CLI and a daemon is denied once, with both skills', async ($, on) => {
  engine(on);
  const text = 'for a in std::env::args() { flock(a) }';
  expect([await write($, '/r/a.rs', text), await write($, '/r/a.rs', text)]).toEqual([
    [UNREAD, CLI, DAEMONS].join('\n\n'),
    'ran',
  ]);
});

test('other code, prose, a test and a scratch file about a daemon go through', async ($, on) => {
  engine(on);
  const paths = ['/r/a.md', '/r/a.test.ts', '/r/tests/a.rs', '/tmp/a.ts', '/var/folders/x/T/a.ts'];
  const writes = paths.map(async (path) => write($, path, 'launchctl'));
  const ran = await Promise.all([edit($, '/r/plain.rs'), ...writes]);
  expect(ran).toEqual(['ran', ...paths.map(() => 'ran')]);
});

test('a loop that loaded the skill is not stopped, one whose load was refused is', async ($, on) => {
  engine(on);
  await $.tool.call({ args: 'refused', skill: 'daemons', tool: 'Skill' });
  expect(await edit($, '/r/quit.rs', { agentId: 'agent' })).toBe(DENIED);
  await $.tool.call({ skill: 'daemons', tool: 'Skill' });
  expect(await edit($, '/r/quit.rs')).toBe('ran');
});

test('a skill that does not read stops nothing and is one log line', async ($, on) => {
  const logs = engine(on, { '/r/quit.rs': 'flock' });
  expect(await edit($, '/r/quit.rs')).toBe('ran');
  expect(logs).toEqual([expect.stringContaining('skill daemons: ')]);
});
