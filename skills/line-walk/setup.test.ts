// An install killed where it writes, then run again: never a stamp over a tree not whole. The stub uv leaves half a venv as the real one does, its metadata there and its files not.
import { expect, spyOn, test } from 'bun:test';
import { SKILL, installed, rejectionOf, rig, shortSkill } from './rig';

const INSTALL = `${SKILL}/install.ts`;
const fs = process.getBuiltinModule('node:fs/promises');

test.each(['SIGHUP', 'SIGINT', 'SIGKILL'] as const)(
  "an install ended by %s amid uv's sync ends uv with it, and a rerun stamps a whole venv, the half one gone",
  async (signal) => {
    const { env, root, state } = await rig({ 'a.ts': 'a\n' });
    await fs.rm(`${state}/venv`, { recursive: true });
    await Bun.$`mkfifo ${root}/half`;
    // reads its end once uv, which alone holds the FIFO, is dead
    await using half = Bun.spawn(['/bin/cat', `${root}/half`]);
    const reader = half.stdout.getReader();
    const child = Bun.spawn([process.execPath, INSTALL], {
      env: { ...env, LW_FAIL: 'half' },
      stderr: 'pipe',
    });
    const { value } = await reader.read();
    expect(String.fromCodePoint(...(value ?? []))).toBe('half\n');
    child.kill(signal);
    await child.exited;
    const { done } = await reader.read();
    expect(done).toBe(true);
    expect(await fs.exists(`${state}/pins`)).toBe(false);
    expect(await installed(env)).toMatchObject({ code: 0, stderr: '' });
    expect(await fs.exists(`${state}/bin/omlx`)).toBe(true);
    expect(await fs.readdir(`${state}/venv`)).toHaveLength(1);
  },
);

test('a tool that exits leaving a child on its output holds no install: its group ends as it does', async () => {
  const { env, state } = await rig({ 'a.ts': 'a\n' });
  await fs.rm(`${state}/venv`, { recursive: true });
  // bounded by the test's own timeout, far short of the child's minute
  expect(await installed({ ...env, LW_FAIL: 'stray' })).toMatchObject({ code: 0, stderr: '' });
});

test('a tree an install died removing is no tree: the pins moved back, it is built anew; so is a venv whose Python is gone', async () => {
  const { env, root, state } = await rig({ 'a.ts': 'a\n' });
  const moved = await shortSkill(root);
  await fs.unlink(`${moved}/local`);
  await fs.cp(`${SKILL}/local`, `${moved}/local`, { recursive: true });
  const lock = `${moved}/local/omlx/uv.lock`;
  await Bun.write(lock, `${await Bun.file(lock).text()}\n`);
  const { rm } = fs;
  const dying = spyOn(fs, 'rm').mockImplementation(async (path, options) => {
    if (!String(path).startsWith(`${state}/venv/`)) {
      return rm(path, options);
    }
    await rm(`${String(path)}/bin/omlx`);
    throw new Error('killed');
  });
  expect(await rejectionOf(installed(env, moved))).toBe('Error: killed');
  dying.mockRestore();
  expect(await installed(env)).toMatchObject({ code: 0, stderr: '' });
  expect(await fs.exists(`${state}/bin/omlx`)).toBe(true);
  const [tree = '', ...others] = await fs.readdir(`${state}/venv`);
  expect(others).toEqual([]);
  // uv's own Python, which the venv links, removed under it
  const python = `${state}/venv/${tree}/bin/python`;
  await fs.rm(python);
  await fs.symlink('/nowhere', python);
  expect(await installed(env)).toMatchObject({ code: 0, stderr: '' });
  expect(await fs.exists(python)).toBe(true);
});
