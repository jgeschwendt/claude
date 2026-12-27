// The suite's own isolation: what scratch.ts leaves the tests' process, and so any code under test, of its machine.
import { expect, test } from 'bun:test';
import { RUN } from './scratch';
import { byCodeUnit, git } from './units';

const GIT_TIMEOUT = 60;

test('a suite whose files fail as they load leaves no scratch behind it', async () => {
  const root = `${RUN}/tmp/failing`;
  const files = ['a', 'b', 'c', 'd'].map((name) => `${root}/${name}.test.ts`);
  await Promise.all(files.map(async (path) => Bun.write(path, "import './none';\n")));
  await Bun.write(`${root}/bunfig.toml`, `[test]\npreload = ["${import.meta.dir}/scratch.ts"]\n`);
  await Bun.write(`${root}/tmp/kept`, '');
  // each file cut off by itself, as under --parallel, but in one process, so the shells hold the output read here
  const suite = Bun.spawn([process.execPath, 'test', '--isolate', '--cwd', root], {
    env: { LINE_WALK_SCRATCH: `${root}/tmp`, PATH: '/usr/bin:/bin' },
    stderr: 'pipe',
    stdout: 'pipe',
  });
  const [said] = await Promise.all([suite.stderr.text(), suite.stdout.text()]);
  expect(said).toContain('Ran 4 tests across 4 files.');
  const left = process.getBuiltinModule('node:fs').readdirSync(`${root}/tmp`);
  expect(left).toEqual(['kept']);
});

test("the tests' process, and a child it gives no environment, have a scratch cwd, home, state and temporary directory, the system's PATH and nothing else of the caller's, and no repository above them", async () => {
  const argv = ['/bin/sh', '-c', '/bin/pwd; /usr/bin/env'];
  const child = Bun.spawn(argv, { stdout: 'pipe' });
  const said = [Bun.spawnSync(argv).stdout.toString(), await child.stdout.text()];
  // what the shell sets itself, and what the caller may have set of those kept
  const own = /^(?:LANG|NODE_ENV|OLDPWD|PWD|SHLVL|TZ|_)=/u;
  const given = said.map((text) =>
    text
      .split('\n')
      .filter((line) => line !== '' && !own.test(line))
      .toSorted(byCodeUnit),
  );
  const names = { HOME: 'home', TMPDIR: 'tmp', XDG_STATE_HOME: 'state' };
  const expected = [
    `${RUN}/cwd`,
    ...Object.entries(names).map(([name, directory]) => `${name}=${RUN}/${directory}`),
    'PATH=/usr/bin:/bin:/usr/sbin:/sbin',
    'USER=lw',
  ].toSorted(byCodeUnit);
  expect(given).toEqual([expected, expected]);
  // what an empty repository would name, were it not refused
  const repository = process.getBuiltinModule('node:path').resolve('');
  expect(repository).toBe(`${RUN}/cwd`);
  const io = { env: Bun.env, now: Date.now, skill: '', stderr: String, stdout: String };
  const asked = git(['rev-parse', '--show-toplevel'], { io, repository, timeout: GIT_TIMEOUT });
  expect(await asked).toEqual({ error: 'fatal: not a git repository: /dev/null' });
});
