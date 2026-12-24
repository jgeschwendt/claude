// End-to-end checks on how a run ends and what it says of it (settle.ts), and that a scope is one however it is spelled;
// the driver in-process through `run` on the rig's fake walkers.
import { expect, test } from 'bun:test';
import { load, save } from './ledger';
import { FAKE, invoke, rig, shortSkill, stream } from './rig';
import { run } from './run';

test('a run stopped with one unit left to walk says so, stopped short of the fixed point', async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  const stop = new AbortController();
  const [stdout, stderr] = [stream(), stream()];
  // a.ts told, so its walk over; the short ladder's one walk is left
  const told = (text: string): void => {
    stdout.write(text);
    stop.abort();
  };
  const code = await run([repository, 'a.ts', '--jobs', '1'], {
    env,
    now: Date.now,
    signal: stop.signal,
    skill: await shortSkill(root),
    stderr: stderr.write,
    stdout: told,
  });
  expect([code, stderr.text(), stdout.text()]).toEqual([
    0,
    '',
    'file a.ts 0 findings\nstopped short of the fixed point after 1 pass: 1 walked, 0 errors\n',
  ]);
});

test('a run whose last file goes while it walks still counts its walks', async () => {
  const { env, repository, root } = await rig({ 'a.ts': 'a\n' });
  const claude = `${root}/bin/claude`;
  await Bun.write(claude, `#!/bin/sh\n${process.execPath} ${FAKE} "$@"\nrm -f a.ts\n`);
  await Bun.$`chmod 755 ${claude}`;
  expect(await invoke(env, [repository, 'a.ts', '--jobs', '1'])).toEqual({
    code: 0,
    stderr: '',
    stdout:
      'file a.ts 0 findings\nwalk stack:a.ts 1 findings\nfixed point after 2 passes: 2 walked, 0 errors\n',
  });
});

test("a rung the ladder gains reaches each file already walked, its open proposals first left for their verdicts; one gone or moved walks nothing again, nor does a new one over a record from before a walk's rungs were kept", async () => {
  const { env, repository, root } = await rig({
    'finding.ts': 'a\n',
    'old.ts': 'b\n',
    'x.ts': 'c\n',
  });
  const state = `${repository}/.git/line-walk`;
  const skill = await shortSkill(root);
  const text = await Bun.file(`${skill}/SKILL.md`).text();
  const [line, file] = ['| line | l | — |\n', '| file | f | — |\n'];
  const walk = async (...rows: readonly string[]): Promise<string> => {
    await Bun.write(`${skill}/SKILL.md`, text.split(`${line}${file}`).join(rows.join('')));
    const scopes = ['finding.ts', 'old.ts', 'x.ts'];
    const { stderr, stdout } = await invoke(env, [repository, ...scopes, '--jobs', '1'], { skill });
    return `${stderr}${stdout}`;
  };
  expect(await walk(line, file)).toContain('fixed point after 2 passes: 4 walked');
  const old = await load(state, 'old.ts');
  expect(old).toMatchObject({ rungs: ['line', 'file'] });
  // as a ledger from before holds it
  await save(state, { digest: old?.digest ?? '', findings: [], unit: 'old.ts' });
  const waiting = 'awaiting verdicts (--rewalk-open), 0 errors\n';
  const quiet = 'fixed point after 1 pass: 0 walked, 0 errors\n';
  expect([await walk(file, line), await walk(file)]).toEqual([quiet, quiet]);
  const gained = await walk(line, '| block | b | — |\n', file);
  expect(gained).toStartWith('file x.ts 0 findings\nfixed point after 2 passes: 1 walked, 1 ');
  expect(gained).toEndWith(waiting);
  expect(await load(state, 'x.ts')).toMatchObject({ rungs: ['line', 'block', 'file'] });
});

test('a scope is one however it is spelled, relative or absolute: what one walks another finds fresh', async () => {
  const { env, repository } = await rig({ 'lib/finding.ts': 'a\n', 'lib/plain.ts': 'b\n' });
  const walked = await invoke(env, [repository, 'lib', '--jobs', '1']);
  expect(walked.stdout).toContain('directory lib 0 findings\n');
  const spelled = ['./lib/', 'lib/../lib', `${repository}/lib`];
  const again = await Promise.all(spelled.map(async (scope) => invoke(env, [repository, scope])));
  const fresh = 'fixed point after 1 pass: 0 walked, 0 errors\n';
  expect(again.map(({ stdout }) => stdout)).toEqual(spelled.map(() => fresh));
});
