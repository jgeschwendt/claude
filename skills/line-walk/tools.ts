// tools: ripgrep and fd, which pi's grep and find run by name. Missing, or a shim that fails, they lose no walk: ripgrep's
// exit 1 with nothing on stdout is `No matches found` to pi, so every unit would be stored clean ⁅verified 2026-12-23 ·
// pi 1.8.0, a mise shim in a repository whose mise.toml is untrusted⁆. So pi's PATH is the state directory's bin/, where
// install.ts puts the pinned ones, then the system's, never the run's, which may hold a shim; and before anything
// starts each is run there, in the repository walked, and must find what is known to be there.
const BOUND_MS = 10_000;
const TAIL = 400;
// a system PATH: no shim, nothing of the owner's
const SYSTEM_PATH = '/usr/bin:/bin:/usr/sbin:/sbin';
// the pin file each must find, and the word ripgrep must find in it
const [KNOWN, WORD] = ['package.json', 'line-walk-pi'];

/**
the PATH of a pi walker whose runtime is installed at `home`
*/
const pathOf = (home: string): string => `${home}/bin:${SYSTEM_PATH}`;
/**
each tool asked, in pi's own flags, for what `directory` is known to hold, and the answer that shows it looked; fd
with its ignore files off, so one above the skill hides nothing
*/
const probesOf = (directory: string): { answer: string; argv: [string, ...string[]] }[] => [
  {
    answer: `${directory}/${KNOWN}\n`,
    argv: ['fd', '--color=never', '--hidden', '--no-ignore', '--glob', '--', KNOWN, directory],
  },
  {
    answer: '"type":"match"',
    argv: ['rg', '--no-config', '--json', '--fixed-strings', '--', WORD, `${directory}/${KNOWN}`],
  },
];
/**
which of pi's tools installed at `home` do not answer, run in `cwd`, each with how it ended and what it said; nothing
when both do
*/
const failingOf = async (
  { cwd, skill }: { cwd: string; skill: string },
  home: string,
): Promise<string | undefined> => {
  const probed = await Promise.all(
    probesOf(`${skill}/local/pi`).map(async ({ answer, argv }) => {
      // through a shell, so one missing is an exit as any other failure is
      const child = Bun.spawn(['/bin/sh', '-c', 'exec "$0" "$@"', ...argv], {
        cwd,
        env: { PATH: pathOf(home) },
        stderr: 'pipe',
        stdin: 'ignore',
        stdout: 'pipe',
        timeout: BOUND_MS,
      });
      const [stdout, stderr, code] = await Promise.all([
        child.stdout.text(),
        child.stderr.text(),
        child.exited,
      ]);
      const said = `${stderr}${stdout}`.trim().slice(-TAIL);
      return code === 0 && stdout.includes(answer) ? [] : [`${argv[0]} (exit ${code}): ${said}`];
    }),
  );
  const failing = probed.flat();
  return failing.length === 0
    ? undefined
    : `pi's tools in ${home}/bin do not find what is there, so a walk would miss it unsaid: ${failing.join('; ')}`;
};

export { SYSTEM_PATH, failingOf, pathOf };
