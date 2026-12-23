// End-to-end checks that a pi run whose search tools do not answer walks nothing: ripgrep and fd as pi would run them,
// each missing, failing or answering what is not there, the driver in-process on the rig's stubs. That pi itself reads a
// failing ripgrep as no match, and finds with the pinned ones, was seen against pi 1.8.0 and a stub model (tools.ts):
// the gate needs neither.
import { expect, test } from 'bun:test';
import { calls, invoke, rig } from './rig';

const EXECUTABLE = 0o755;
const fs = process.getBuiltinModule('node:fs/promises');
// each tool made not to answer, and what the refusal says of it
const FAILING: Record<string, { body?: string; name: 'fd' | 'rg'; said: string }> = {
  'fd that lists nothing': { body: 'exit 0', name: 'fd', said: 'fd (exit 0): ' },
  'fd that names the file and fails': {
    body: 'for directory; do :; done; echo "$directory/package.json"; exit 1',
    name: 'fd',
    said: 'fd (exit 1): ',
  },
  'ripgrep missing': { name: 'rg', said: 'rg (exit 127): ' },
  'ripgrep that finds nothing, as a failing shim': {
    body: 'echo "not trusted" >&2; exit 1',
    name: 'rg',
    said: 'rg (exit 1): not trusted',
  },
};

test.each(Object.entries(FAILING))(
  'a pi run with %s is refused before oMLX boots, though the run has one that answers on its own PATH',
  async (_case, { body, name, said }) => {
    const { env, repository, root, state } = await rig({ 'a.ts': 'a\n' });
    const [installed, own] = [`${state}/bin/${name}`, `${root}/bin/${name}`];
    await fs.mkdir(`${root}/bin`, { recursive: true });
    await fs.rename(installed, own);
    if (body !== undefined) {
      await Bun.write(installed, `#!/bin/sh\n${body}\n`);
      await fs.chmod(installed, EXECUTABLE);
    }
    const { code, stderr, stdout } = await invoke(env, [repository, 'a.ts', '--walker', 'pi']);
    expect([code, stdout]).toEqual([1, '']);
    expect(stderr).toStartWith(
      `line-walk: pi's tools in ${state}/bin do not find what is there, so a walk would miss it unsaid: ${said}`,
    );
    expect(stderr).toMatch(/: run bun \S+\/install\.ts\n$/u);
    expect(await Bun.file(`${state}/base/calls`).exists()).toBe(false);
    expect(await Bun.file(`${root}/calls`).exists()).toBe(false);
  },
);

test("a pi walker finds its tools in the state directory's bin and the system's alone, never by the run's PATH", async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  const walked = await invoke(env, [repository, 'a.ts', '--walker', 'pi']);
  expect(walked.stderr).toBe('');
  const paths = await Bun.file(`${root}/paths`).text();
  const made = await calls(root);
  expect(paths.trim().split('\n')).toEqual(
    made.map(() => `${root}/state/line-walk/bin:/usr/bin:/bin:/usr/sbin:/sbin`),
  );
});
