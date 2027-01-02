import type { On } from 'claude-code';
import { type Engine, expect, mock, test } from 'claude-code/testing';

const FILE = '/r/a.md';
const TEXT = 'one two\n- three é four\n- five four\nsix\n';
const RAN = { exitCode: 0, isStderrTruncated: false, isStdoutTruncated: false };

/**
A typed fixture from JSON, which keeps the tool's names in their own notation
*/
const fixture: <T>(json: string) => T = JSON.parse;

/**
The engine beneath, `FILE` holding `TEXT` and no other file there: every Edit that reached the tool, as its two strings
*/
const engine = (on: On): { edits: unknown[] } => {
  const edits: unknown[] = [];
  mock.clock(on, { now: 0 });
  mock.env(on, { HOME: '/home/test' });
  on('fs.exists', () => ({ value: false }));
  on('fs.read', ($, e) => (e.path === FILE ? { value: TEXT } : { deny: 'missing' }));
  on('process.run', () => ({ value: { ...RAN, stderr: '', stdout: '' } }));
  on('session.cwd', () => ({ value: '/r' }));
  on('session.id', () => ({ value: 's1' }));
  on('tool.call', ($, e) => {
    if (e.tool === 'Edit') {
      edits.push([e.old_string, e.new_string]);
    }
    return { result: 'ran' };
  });
  on('ui.log', () => ({ value: undefined }));
  return { edits };
};

/**
An Edit of `path`, from JSON for the tool's snake_case field names
*/
const edit = async (
  $: Engine,
  [from, to]: [string, string],
  { isAll = false, path = FILE } = {},
): Promise<unknown> => {
  const strings = `"new_string":${JSON.stringify(to)},"old_string":${JSON.stringify(from)}`;
  const call: Parameters<Engine['tool']['call']>[0] = fixture(
    `{"file_path":"${path}",${strings},"replace_all":${String(isAll)},"tool":"Edit"}`,
  );
  return $.tool.call(call);
};

test('text removed from the end of its line leaves the newline: the character before it goes in both strings', async ($, on) => {
  const { edits } = engine(on);
  await edit($, [' two', '']);
  await edit($, [' four\n- five four', '']);
  expect(edits).toEqual([
    ['e two', 'e'],
    ['é four\n- five four', 'é'],
  ]);
});

/**
what an Edit that goes on as it came removes or replaces
*/
const SAME: Record<string, [string, string]> = {
  'a line with its newline': ['six\n', ''],
  'a replacement': [' two', ' 2'],
  'a whole line': ['six', ''],
  'text found twice': [' four', ''],
  'text not there': ['seven', ''],
  'the start of a line': ['one ', ''],
};

for (const [what, strings] of Object.entries(SAME)) {
  test(`an edit goes on as it came: ${what}`, async ($, on) => {
    const { edits } = engine(on);
    await edit($, strings);
    expect(edits).toEqual([strings]);
  });
}

test('a replace_all and a file that does not read go on as they came', async ($, on) => {
  const { edits } = engine(on);
  await edit($, [' two', ''], { isAll: true });
  await edit($, [' two', ''], { path: '/r/missing.md' });
  expect(edits).toEqual([
    [' two', ''],
    [' two', ''],
  ]);
});
