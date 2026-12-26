// End-to-end checks on how a walk's answer is found in its walker's stdout, the driver in-process through `run` on the
// rig's fake walkers.
import { expect, jest, spyOn, test } from 'bun:test';
import { invoke, recordOf, rig, scratchDirectory } from './rig';
import { walkOne } from './walk-one';
import { WALKERS } from './walker';

// a walk's bound in seconds, past how long a killed group's pipes are read
const MINUTE = 60;
const PIPES_MS = 1000;

test('a valid answer quoting code full of braces, 1,200 empty objects among them, is found: a brace inside a JSON string starts no object, so the quoted code spends none of the search', async () => {
  const { env, repository } = await rig({ 'snippets.ts': 's\n' });
  const walked = await invoke(env, [repository, 'snippets.ts']);
  expect([walked.code, walked.stderr]).toEqual([0, '']);
  expect(walked.stdout).toContain('file snippets.ts 1 findings\n');
  const record = await recordOf(repository, 'snippets.ts');
  expect(record?.findings[0]?.proposal).toStartWith('f() { g({"a": 1}, {}, { }); }\n');
});

test("the answer's search is bounded to the last 512 object starts: an answer after 600 drafts is found, one before 600 examples is no answer", async () => {
  const { env, repository } = await rig({ 'buried.ts': 'b\n', 'drafts.ts': 'd\n' });
  const walked = await invoke(env, [repository, 'buried.ts', 'drafts.ts']);
  expect(walked.stdout).toContain('file drafts.ts 1 findings\n');
  expect(walked.stderr).toStartWith('line-walk: buried.ts: malformed walk (');
});

test("a walker's output is read as it streams, a bounded tail kept: pi's answer after a MiB of thought is found; claude's envelope past its 1 MiB is no envelope", async () => {
  const { env, repository } = await rig({ 'huge.ts': 'h\n' });
  const argv = [repository, 'huge.ts', '--jobs', '1'];
  const opus = await invoke(env, argv);
  expect(opus.stderr).toStartWith('line-walk: huge.ts: claude answered no JSON envelope: ');
  const pi = await invoke(env, [...argv, '--walker', 'pi']);
  expect(pi.stdout).toStartWith('file huge.ts 0 findings\n');
});

/**
`body` run by sh as unit `a`'s walker in `directory`, each kill of a group and each telling of the watchdog put in
`told`, and a turn of the microtasks after a kill
*/
const walkedBy = async (body: string, directory: string, told: string[]): Promise<unknown> => {
  const lost = new AbortController();
  const tell = (what: string) => (): void => {
    told.push(what);
  };
  const kill = process.kill.bind(process);
  using killed = spyOn(process, 'kill').mockImplementation((...asked) => {
    told.push('killed');
    queueMicrotask(tell('a turn on'));
    return kill(...asked);
  });
  const walked = await walkOne(
    { digest: '', kind: 'file', marked: [], rungs: ['file'], unit: 'a' },
    {
      brief: '',
      io: { env: {}, now: Date.now, skill: '', stderr: tell('stderr'), stdout: tell('stdout') },
      repository: directory,
      thinking: {},
      timeout: MINUTE,
      walker: { ...WALKERS.pi, args: (): string[] => ['-c', body], command: '/bin/sh' },
      watchdog: { add: tell('added'), delete: tell('deleted'), lost: lost.signal },
    },
    { earlier: [] },
  );
  // the last is refused, as only then is none of the group left
  expect(killed.mock.results.at(-1)?.type).toBe('throw');
  return walked;
};
test("a walker's output is read however long it walks; once it exits its group is killed, then at once no more the watchdog's", async () => {
  const directory = scratchDirectory();
  await Bun.$`mkfifo ${`${directory}/go`}`;
  const told: string[] = [];
  jest.useFakeTimers();
  try {
    // and leaves a job holding its output open, which only the group's kill ends while the clock stands still
    const body = `sleep 60 & read _ < go; echo '{"findings": [], "unit": "a"}'`;
    const walking = walkedBy(body, directory, told);
    // past how long a killed group's pipes are read, the walker still at it
    jest.advanceTimersByTime(PIPES_MS);
    await Bun.$`echo go > ${`${directory}/go`}`;
    expect(await walking).toEqual({ findings: [] });
  } finally {
    jest.useRealTimers();
  }
  expect([...new Set(told)]).toEqual(['added', 'killed', 'deleted', 'a turn on']);
});

test("claude's envelope past the 64 KiB the answer is sought in is read whole: an answer after 96 KiB of prose is found", async () => {
  const { env, repository } = await rig({ 'long.ts': 'l\n' });
  const walked = await invoke(env, [repository, 'long.ts']);
  expect([walked.code, walked.stderr]).toEqual([0, '']);
  expect(walked.stdout).toContain('file long.ts 0 findings\n');
});

test('a walker killed from outside, its timeout not come, is an error naming the signal, never blaming the timeout', async () => {
  const { env, repository } = await rig({ 'killed.ts': 'k\n' });
  const walked = await invoke(env, [repository, 'killed.ts']);
  expect([walked.code, walked.stderr]).toEqual([
    1,
    'line-walk: killed.ts: claude killed by SIGKILL: fake: killed\n',
  ]);
});

test('a valid answer followed by prose holding braces is found: the answer is parsed to its own end, not the last brace', async () => {
  const { env, repository } = await rig({ 'trailing.ts': 't\n' });
  const walked = await invoke(env, [repository, 'trailing.ts']);
  expect([walked.code, walked.stderr]).toEqual([0, '']);
  expect(walked.stdout).toContain('file trailing.ts 1 findings\n');
});

test('a valid answer followed by prose quoting a JSON object is found: the object ending last that holds to the contract is the answer, an example after it never', async () => {
  const { env, repository } = await rig({ 'example.ts': 'e\n' });
  const walked = await invoke(env, [repository, 'example.ts']);
  expect([walked.code, walked.stderr]).toEqual([0, '']);
  expect(walked.stdout).toContain('file example.ts 1 findings\n');
});
