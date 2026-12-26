import type { On } from 'claude-code';
import { type ClassicFields, type Engine, expect, mock, test } from 'claude-code/testing';

const AGAIN =
  'Then end with your last answer again, whole and in the form it was asked for. What the person must know of this goes after it only if that form allows more text, else in a message before it.';
const ARGV = ['/home/test/.local/bin/nociceptor', 'open', 'loop:s1'];
const DAMAGE = 1;
const DAMAGED = 'damaged 1 · what · why\nfile: f: bad\n';
const INVALID = 2;
const LIST = 5000;
const LISTED = 'open 1 · owner · id · state · source · why\nloop:s1 · a · logged · s · damaged w\n';
const OPEN = 5;
const TO_DO = `This session has errors open, listed above, so it does not stop yet. For each open one:
- fix its cause, see the fix work, then \`nociceptor mark <owner> <id> resolved --because '<cause> · <rail>'\`, the rail what now prevents it;
- or, if this session cannot fix it, hand it to the person: \`nociceptor raise <owner> <id> --because '<why>'\`, and tell them you did.
\`(cd '/w' && nociceptor open loop:s1 --json)\` prints each whole, and exits 5 while any is open.`;
const TO_TELL =
  "nociceptor could not read all of this session's errors, as said above. Do not repair or delete what is damaged: tell the person what it says.";

/**
A typed fixture from JSON
*/
const fixture: <T>(json: string) => T = JSON.parse;

/**
The engine beneath, its root `root`: nociceptor exiting `exitCode` with `stdout` and `stderr`, never starting in a folder of `gone`, a repo it cannot read in `/unread`;
another Stop hook's answer, `rest`; the session that hook was asked for, then each run, and the log
*/
const engine = (
  on: On,
  { exitCode = 0, gone = [''], rest = {}, root = '/w', stderr = 'nociceptor: said\n', stdout = '' },
): { logs: string[]; runs: unknown[] } => {
  const [logs, runs]: [string[], unknown[]] = [[], []];
  mock.env(on, { HOME: '/home/test' });
  on('classic.Stop', ($, e) => {
    runs.push(e.session_id);
    return rest;
  });
  on('process.run', ($, e) => {
    runs.push([e.argv, e.init]);
    if (gone.includes(e.init?.cwd ?? '')) {
      return { deny: 'no such file' };
    }
    const isUnread = e.init?.cwd === '/unread';
    const ran = isUnread ? { exitCode: DAMAGE, stdout: '' } : { exitCode, stdout };
    const whole = { isStderrTruncated: false, isStdoutTruncated: false };
    return { value: { ...ran, ...whole, stderr } };
  });
  on('session.root', () => (root === '' ? { deny: 'no root' } : { value: root }));
  on('ui.log', ($, e) => {
    logs.push(e.text);
    return { value: undefined };
  });
  return { logs, runs };
};

/**
The session `s1` stopping with its shell in `/w/in`, `isActive` when a Stop hook held this turn before
*/
const stop = async ($: Engine, isActive: boolean): Promise<{ block?: string }> => {
  const { Stop: fire } = $.classic;
  return fire(
    fixture<ClassicFields<'Stop'>>(
      `{"cwd":"/w/in","session_id":"s1","stop_hook_active":${String(isActive)}}`,
    ),
  );
};

test('none open: asked after the other hooks, as this session, at its root, 5 s, and it stops', async ($, on) => {
  const { logs, runs } = engine(on, { stdout: 'open 0\n' });
  expect(await stop($, false)).toEqual({});
  expect([logs, runs]).toEqual([[], ['s1', [ARGV, { cwd: '/w', timeoutMs: LIST }]]]);
});

test("a hold that fails lets it stop, another hook's answer kept", async ($, on) => {
  engine(on, { exitCode: OPEN, rest: { stopReason: 'r' }, root: '', stdout: LISTED });
  expect(await stop($, false)).toEqual({ stopReason: 'r' });
});

test('errors open: held each time, with the listing and what to do', async ($, on) => {
  engine(on, { exitCode: OPEN, stdout: LISTED });
  const block = [LISTED.trim(), TO_DO, AGAIN].join('\n\n');
  expect(await stop($, false)).toEqual({ block });
  expect(await stop($, true)).toEqual({ block });
});

test('errors open beside damage: told of both', async ($, on) => {
  engine(on, { exitCode: OPEN, stdout: DAMAGED + LISTED });
  const block = [(DAMAGED + LISTED).trim(), TO_DO, TO_TELL, AGAIN].join('\n\n');
  expect(await stop($, false)).toEqual({ block });
});

test('damage: held once, with every damaged file, to tell the person', async ($, on) => {
  engine(on, { exitCode: DAMAGE, stdout: DAMAGED });
  expect(await stop($, false)).toEqual({ block: [DAMAGED.trim(), TO_TELL, AGAIN].join('\n\n') });
  expect(await stop($, true)).toEqual({});
});

test('a ledger that does not read: held once, with why', async ($, on) => {
  engine(on, { exitCode: INVALID });
  expect(await stop($, false)).toEqual({
    block: ['nociceptor: said', TO_TELL, AGAIN].join('\n\n'),
  });
});

test("another hook's answer stands, its block first", async ($, on) => {
  engine(on, { exitCode: OPEN, rest: { block: 'theirs', stopReason: 'r' }, stdout: LISTED });
  expect(await stop($, false)).toMatchObject({
    block: expect.stringMatching(/^theirs\n\nopen 1/u),
    stopReason: 'r',
  });
});

test("another hook's answer stands when this one holds nothing", async ($, on) => {
  engine(on, { rest: { block: 'theirs' }, stdout: 'open 0\n' });
  expect(await stop($, false)).toEqual({ block: 'theirs' });
});

test("another hook's `continue: false` stands alone, nociceptor not asked", async ($, on) => {
  const rest = { preventContinuation: true, stopReason: 'r' };
  const { runs } = engine(on, { exitCode: OPEN, rest, stdout: LISTED });
  expect(await stop($, false)).toEqual(rest);
  expect(runs).toEqual(['s1']);
});

test('a root whose repo does not read: asked again from /, and held', async ($, on) => {
  engine(on, { exitCode: OPEN, root: '/unread', stdout: LISTED });
  const { block } = await stop($, false);
  expect(block).toStartWith(LISTED);
  expect(block).toContain("(cd '/' && nociceptor open loop:s1 --json)");
});

test('a root whose repo does not read, none open from /: held once, with why', async ($, on) => {
  engine(on, { root: '/unread', stdout: 'open 0\n' });
  expect(await stop($, false)).toEqual({
    block: ['nociceptor: said', TO_TELL, AGAIN].join('\n\n'),
  });
});

test('a root whose repo does not read, no answer from /: held once, with why', async ($, on) => {
  engine(on, { gone: ['/'], root: '/unread' });
  expect(await stop($, false)).toEqual({
    block: ['nociceptor: said', TO_TELL, AGAIN].join('\n\n'),
  });
});

test('a nociceptor killed, saying nothing: held once, told so', async ($, on) => {
  engine(on, { exitCode: DAMAGE, stderr: '' });
  expect(await stop($, false)).toEqual({
    block: ['nociceptor exited 1, saying nothing', TO_TELL, AGAIN].join('\n\n'),
  });
});

test('a root whose repo does not read, damage listed from /: held once with it', async ($, on) => {
  engine(on, { exitCode: DAMAGE, root: '/unread', stdout: DAMAGED });
  expect(await stop($, false)).toEqual({ block: [DAMAGED.trim(), TO_TELL, AGAIN].join('\n\n') });
});

test('a root that is gone, damage listed from /: held once, to tell the person', async ($, on) => {
  engine(on, { exitCode: DAMAGE, gone: ['/w'], stdout: DAMAGED });
  expect(await stop($, false)).toEqual({ block: [DAMAGED.trim(), TO_TELL, AGAIN].join('\n\n') });
});

test('a root with quotes in its name: each quoted for the shell', async ($, on) => {
  engine(on, { exitCode: OPEN, root: "/it's o'k", stdout: LISTED });
  const { block } = await stop($, false);
  expect(block).toContain(String.raw`(cd '/it'\''s o'\''k' && nociceptor open loop:s1 --json)`);
});

test('a root that is gone: a log line, asked again from /, and held', async ($, on) => {
  const { logs, runs } = engine(on, { exitCode: OPEN, gone: ['/w'], stdout: LISTED });
  const { block } = await stop($, false);
  expect(block).toStartWith(LISTED);
  expect(block).toContain("(cd '/' && nociceptor open loop:s1 --json)");
  expect(logs).toEqual([expect.stringMatching(/^nociceptor open failed in \/w: .*no such file/u)]);
  expect(runs.at(-1)).toEqual([ARGV, { cwd: '/', timeoutMs: LIST }]);
});

test('a nociceptor that does not start: a log line each try, and it stops', async ($, on) => {
  const { logs } = engine(on, { gone: ['/', '/w'] });
  expect(await stop($, false)).toEqual({});
  expect(logs).toEqual([
    expect.stringContaining('nociceptor open failed in /w: '),
    expect.stringContaining('nociceptor open failed in /: '),
  ]);
});
