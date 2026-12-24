// The entries' streams, each entry run as a process: what it does once nobody reads one of them, or one cannot be written.
import { expect, test } from 'bun:test';
import { SKILL, invoke, recordOf, rig, toldOf } from './rig';

const ENTRY = `${SKILL}/walk.ts`;
const INSTALL = `${SKILL}/install.ts`;

/**
`script`, a shell's, run on `argv` with bun as its `$0`: its code and what it and they wrote
*/
const shelled = async (
  environment: Record<string, string | undefined>,
  script: string,
  argv: readonly string[],
): Promise<{ code: number; said: string }> => {
  const child = Bun.spawn(['/bin/bash', '-c', script, process.execPath, ...argv], {
    env: environment,
    stderr: 'pipe',
  });
  const [code, stderr, stdout] = await Promise.all([
    child.exited,
    child.stderr.text(),
    child.stdout.text(),
  ]);
  return { code, said: `${stdout}${stderr}` };
};
// the entry's stream numbered `at` a pipe whose reader has gone: a FIFO opened both ways, its write end kept
const goneAt = (at: 1 | 2): string =>
  `mkfifo "$TMPDIR/gone"; exec 8<>"$TMPDIR/gone" 9>"$TMPDIR/gone" 8>&-; "$0" "$@" ${at}>&9 9>&-`;

test('a one-shot command whose reader is gone ends quietly, with the code it has, whichever stream; one whose stdout cannot be written says so in a line and exits 1', async () => {
  const { env, repository } = await rig({ 'finding.ts': 'a\nb\nc\n' });
  await invoke(env, [repository, 'finding.ts', '--jobs', '4']);
  const report = [ENTRY, repository, '--report'];
  expect(await shelled(env, goneAt(1), report)).toEqual({ code: 0, said: '' });
  await Bun.$`rm ${env['TMPDIR'] ?? ''}/gone`;
  expect(await shelled(env, goneAt(2), [ENTRY, repository, '--bogus'])).toEqual({
    code: 2,
    said: '',
  });
  await Bun.$`rm ${env['TMPDIR'] ?? ''}/gone`;
  // a stream open for reading alone
  expect(await shelled(env, '"$0" "$@" 1</dev/null', report)).toEqual({
    code: 1,
    said: 'line-walk: Error: EBADF: bad file descriptor, write\n',
  });
  expect(await shelled(env, '"$0" "$@" 2</dev/null', [ENTRY, repository, '--bogus'])).toEqual({
    code: 1,
    said: '',
  });
  // an install runs on to its stamp
  expect(await shelled(env, goneAt(1), [INSTALL])).toEqual({ code: 0, said: '' });
});

test('a terminal closed on a walk is a reader gone: the hangup that comes with it drains the run, exit 0', async () => {
  const { env, repository, root } = await rig({ 'hang.ts': 'h\n' });
  const hung = await toldOf(`${root}/calls`);
  await using terminal = new Bun.Terminal({});
  const child = Bun.spawn([process.execPath, ENTRY, repository], { env, terminal });
  await hung.until((text) => text !== '');
  terminal.close();
  child.kill('SIGHUP');
  expect(await child.exited).toBe(0);
  expect(await recordOf(repository, 'hang.ts')).toBeUndefined();
});

test('a walk whose reader goes stops as a signal stops it: the walk in flight killed, with what it spawned, nothing saved', async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n', 'hang.ts': 'h\n' });
  // hang.ts's walker and its child hold the FIFO open: `cat` reads its end, and exits, once both are dead; held open here too through the walk, which may end before that walker opens it
  const fs = process.getBuiltinModule('node:fs');
  await Bun.$`mkfifo ${`${root}/death`}`;
  const held = fs.openSync(`${root}/death`, 'r+');
  const reader = Bun.spawn(['/bin/cat'], { stdin: fs.openSync(`${root}/death`, 'r') });
  // a.ts's line is the first nobody reads, hang.ts then walked beside it, a minute unless it is killed
  const walked = await shelled(env, goneAt(1), [ENTRY, repository, '--jobs', '2']);
  expect(walked).toEqual({ code: 0, said: '' });
  expect(await recordOf(repository, 'hang.ts')).toBeUndefined();
  fs.closeSync(held);
  expect(await reader.exited).toBe(0);
});
