// End-to-end checks on the docs task, copied into a scratch checkout (it resolves the checkout from its own path) and run
// against a scratch HOME, with stub `curl`, `launchctl`, `mise` and `sleep` on a scratch PATH: no real job is touched.
import { expect, test } from 'bun:test';

const LABEL = 'io.jlg.claude-docs';
const DOMAIN = `gui/${process.getuid?.()}`;
const macos = test.skipIf(process.platform !== 'darwin');

type Job = 'loaded' | 'none' | 'stuck';
type Run = { calls: string[]; code: number; home: string; plist: unknown; said: string };

/**
The task run over a `job` (`stuck`: its bootout never lands) and a server that answers or not: its exit code and
output, the calls it made, and the plist as launchd reads it
*/
const install = async (job: Job, isAnswering = true): Promise<Run> => {
  const root = await Bun.$`realpath $(mktemp -d)`.text();
  const home = root.trim();
  const log = 'echo "$(basename "$0") $*" >>"$HOME/calls"';
  const unload = job === 'stuck' ? ':' : 'rm "$HOME/loaded"';
  const stubs = {
    curl: `${log}; ${isAnswering}`,
    launchctl: `[ "$1" = print ] && { [ -e "$HOME/loaded" ]; exit; }; ${log}; [ "$1" = bootout ] && ${unload}; exit 0`,
    mise: log,
    sleep: ':',
  };
  await Promise.all(
    Object.entries(stubs).map(async ([stub, body]) =>
      Bun.write(`${home}/bin/${stub}`, `#!/bin/sh\n${body}\n`),
    ),
  );
  if (job !== 'none') {
    await Bun.write(`${home}/loaded`, '');
  }
  await Bun.$`chmod -R 755 ${home}/bin && mkdir -p ${home}/repo/.mise/tasks && cp ${import.meta.dir}/docs ${home}/repo/.mise/tasks/`;
  const run = await Bun.$`${home}/repo/.mise/tasks/docs`
    .env({ HOME: home, PATH: `${home}/bin:${process.env['PATH']}` })
    .nothrow()
    .quiet();
  const calls = await Bun.file(`${home}/calls`).text();
  return {
    calls: calls.trim().split('\n'),
    code: run.exitCode,
    home,
    plist:
      await Bun.$`plutil -convert json -o - ${home}/Library/LaunchAgents/${LABEL}.plist`.json(),
    said: `${run.stdout.toString()}${run.stderr.toString()}`,
  };
};

// A first install starts the job on this checkout, over a private state directory.
macos('installs the job and waits for its answer', async () => {
  const { calls, code, home, plist, said } = await install('none');
  const state = `${home}/.local/state/claude-docs`;
  expect([code, said]).toEqual([0, `${LABEL}: http://127.0.0.1:4710/\n`]);
  expect(calls.map((call) => call.split(' ', 2).join(' '))).toEqual([
    'mise x',
    'launchctl bootstrap',
    'curl -fsS',
  ]);
  expect(plist).toEqual({
    KeepAlive: true,
    Label: LABEL,
    ProgramArguments:
      `${home}/bin/mise x -C ${home}/repo -- bun scripts/pages.ts --port 4710 --store ${state}/threads.json`.split(
        ' ',
      ),
    RunAtLoad: true,
    StandardErrorPath: `${state}/launchd.log`,
    StandardOutPath: `${state}/launchd.log`,
  });
  expect(await Bun.$`stat -f %Lp ${state}`.text()).toBe('700\n');
});

// A restart boots the loaded job out first; one that stays loaded, or a server that never answers, fails by name.
macos('restarts a loaded job, and says which step failed', async () => {
  const [again, stuck, silent] = await Promise.all([
    install('loaded'),
    install('stuck'),
    install('none', false),
  ]);
  expect(again.calls.filter((call) => call.startsWith('launchctl'))).toEqual([
    `launchctl bootout ${DOMAIN}/${LABEL}`,
    `launchctl bootstrap ${DOMAIN} ${again.home}/Library/LaunchAgents/${LABEL}.plist`,
  ]);
  expect([again.code, stuck.code, silent.code]).toEqual([0, 1, 1]);
  expect(stuck.said).toBe(`${LABEL}: still loaded 30 s after bootout\n`);
  expect(silent.said).toContain('no answer on http://127.0.0.1:4710/ after 10 tries');
});
