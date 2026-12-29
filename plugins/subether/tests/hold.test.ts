import type { On } from 'claude-code';
import { type ClassicFields, type Engine, expect, mock, test } from 'claude-code/testing';

const AGAIN =
  'Then end with your last answer again, whole and in the form it was asked for. What the person must know of this goes after it only if that form allows more text, else in a message before it.';
const ARGV = ['/home/test/.local/bin/nociceptor', 'open', 'loop:s1'];
const COLUMNS = 80;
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
another Stop hook's answer, `rest`; the session's `kind`, none unless said; the session that hook was asked for, then each run, and the log
*/
const engine = (
  on: On,
  ledger: {
    exitCode?: number;
    gone?: string[];
    kind?: string;
    rest?: object;
    root?: string;
    stderr?: string;
    stdout?: string;
  },
): { logs: string[]; runs: unknown[] } => {
  const { gone = [''], rest = {}, root = '/w', stderr = 'nociceptor: said\n' } = ledger;
  const [logs, runs]: [string[], unknown[]] = [[], []];
  mock.env(on, { CLAUDE_CODE_SESSION_KIND: ledger.kind ?? '', HOME: '/home/test' });
  on('classic.Stop', ($, e) => {
    runs.push(e.session_id);
    return rest;
  });
  on('process.run', ($, e) => {
    runs.push([e.argv, e.init]);
    if (gone.includes(e.init?.cwd ?? '')) {
      return { deny: 'no such file' };
    }
    // read at each run, so a test may change what the ledger says between two
    const { exitCode = 0, stdout = '' } = ledger;
    const isUnread = e.init?.cwd === '/unread';
    const ran = isUnread ? { exitCode: DAMAGE, stdout: '' } : { exitCode, stdout };
    const whole = { isStderrTruncated: false, isStdoutTruncated: false };
    return { value: { ...ran, ...whole, stderr } };
  });
  on('session.id', () => ({ value: 's1' }));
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

test('a root that is gone, none open from /: it stops', async ($, on) => {
  engine(on, { gone: ['/w'], stdout: 'open 0\n' });
  expect(await stop($, false)).toEqual({});
});

test('a nociceptor that does not start: a log line each try, held once until it has answered', async ($, on) => {
  const ledger = { gone: ['/', '/w'], rest: {}, stdout: 'open 0\n' };
  const { logs } = engine(on, ledger);
  const block = `nociceptor did not answer, so whether this session has errors open is not known. Tell the person that, and that \`~/.local/bin/nociceptor\` alone shows what is wrong with it.\n\n${AGAIN}`;
  // held this turn by another hook: not yet
  expect(await stop($, true)).toEqual({});
  expect(logs).toEqual([
    expect.stringContaining('nociceptor open failed in /w: '),
    expect.stringContaining('nociceptor open failed in /: '),
  ]);
  expect(await stop($, false)).toEqual({ block });
  expect(await stop($, false)).toEqual({});
  const gone = ledger.gone.splice(0);
  expect(await stop($, false)).toEqual({});
  ledger.gone.push(...gone);
  expect(await stop($, false)).toEqual({ block });
});

test("a nociceptor that does not start: another hook's block first", async ($, on) => {
  engine(on, { gone: ['/', '/w'], rest: { block: 'theirs' } });
  expect(await stop($, false)).toMatchObject({
    block: expect.stringMatching(/^theirs\n\nnociceptor did not answer/u),
  });
});

/**
`/<command>` from `kind`, the prompt unless said, over an engine that runs it as `RAN`
*/
const type = async (
  $: Engine,
  command: string,
  kind: 'bridge' | 'composer' | 'sdk' = 'composer',
): Promise<unknown> =>
  $.command.run({
    args: '',
    command,
    origin: { kind },
    presentation: { columns: COLUMNS, isFullscreen: true },
  });
const RAN = { text: 'ran' };
const refusal = (listed: string, command: string): { text: string } => ({
  text: `${listed.trim()}\n\nNot yet: this session has errors open, listed above. Ask it to fix them or raise them to you, or type /${command} again: they then stay open, and this brings the session back to fix them:\nclaude --resume s1`,
});

test('/clear or /exit over open errors: refused once, then run', async ($, on) => {
  const { runs } = engine(on, { exitCode: OPEN, stdout: LISTED });
  // as typed, nothing of it changed
  on('command.run', (_engine, e) => (e.args === '' ? RAN : { text: e.args }));
  expect(await type($, 'clear')).toEqual(refusal(LISTED, 'clear'));
  expect(runs).toEqual([[ARGV, { cwd: '/w', timeoutMs: LIST }]]);
  expect(await type($, 'clear')).toEqual(RAN);
  expect(await type($, 'exit')).toEqual(RAN);
});

test('/exit from the phone over open errors: refused again once another opens', async ($, on) => {
  const ledger = { exitCode: OPEN, kind: 'other', stdout: LISTED };
  engine(on, ledger);
  on('command.run', () => RAN);
  expect(await type($, 'exit', 'bridge')).toEqual(refusal(LISTED, 'exit'));
  ledger.stdout = `${LISTED}loop:s1 · b · logged · s · w\n`;
  expect(await type($, 'exit', 'bridge')).toEqual(refusal(ledger.stdout, 'exit'));
  expect(await type($, 'exit', 'bridge')).toEqual(RAN);
});

test('an error fixed, the session stopped, then the same one open again: refused again', async ($, on) => {
  const ledger = { exitCode: OPEN, stdout: LISTED };
  engine(on, ledger);
  on('command.run', () => RAN);
  expect(await type($, 'clear')).toEqual(refusal(LISTED, 'clear'));
  Object.assign(ledger, { exitCode: 0, stdout: 'open 0\n' });
  expect(await stop($, false)).toEqual({});
  Object.assign(ledger, { exitCode: OPEN, stdout: LISTED });
  expect(await type($, 'clear')).toEqual(refusal(LISTED, 'clear'));
  // the same beside damage that stays
  Object.assign(ledger, { exitCode: DAMAGE, stdout: DAMAGED });
  expect(await stop($, true)).toEqual({});
  Object.assign(ledger, { exitCode: OPEN, stdout: LISTED });
  expect(await type($, 'clear')).toEqual(refusal(LISTED, 'clear'));
});

test('held, refused, then held again over the same errors: typed again, run', async ($, on) => {
  engine(on, { exitCode: OPEN, stdout: LISTED });
  on('command.run', () => RAN);
  expect(await stop($, false)).toHaveProperty('block');
  expect(await type($, 'clear')).toEqual(refusal(LISTED, 'clear'));
  expect(await stop($, false)).toHaveProperty('block');
  expect(await type($, 'clear')).toEqual(RAN);
});

test('/clear with none open, damage alone, or a nociceptor that does not start: run', async ($, on) => {
  const ledger = { exitCode: 0, gone: [''], stdout: 'open 0\n' };
  engine(on, ledger);
  on('command.run', () => RAN);
  expect(await type($, 'clear')).toEqual(RAN);
  Object.assign(ledger, { exitCode: DAMAGE, stdout: DAMAGED });
  expect(await type($, 'clear')).toEqual(RAN);
  ledger.gone.push('/', '/w');
  expect(await type($, 'clear')).toEqual(RAN);
});

test('/clear from a root that is gone: asked again from /, and refused', async ($, on) => {
  engine(on, { exitCode: OPEN, gone: ['/w'], stdout: LISTED });
  on('command.run', () => RAN);
  expect(await type($, 'clear')).toEqual(refusal(LISTED, 'clear'));
});

test('from a --bg session: /exit only detaches, so it runs; /clear is refused', async ($, on) => {
  engine(on, { exitCode: OPEN, kind: 'bg', stdout: LISTED });
  on('command.run', (_engine, e) => (e.args === '' ? RAN : { text: e.args }));
  expect(await type($, 'exit')).toEqual(RAN);
  expect(await type($, 'clear')).toEqual(refusal(LISTED, 'clear'));
});

test('/clear when the check fails: run', async ($, on) => {
  engine(on, { exitCode: OPEN, root: '', stdout: LISTED });
  on('command.run', () => RAN);
  expect(await type($, 'clear')).toEqual(RAN);
});

test("a script's /clear, or the person's other commands: run, nociceptor not asked", async ($, on) => {
  const { runs } = engine(on, { exitCode: OPEN, stdout: LISTED });
  on('command.run', () => RAN);
  expect(await type($, 'clear', 'sdk')).toEqual(RAN);
  expect(await type($, 'compact')).toEqual(RAN);
  expect(runs).toEqual([]);
});
