// Settle over a scratch HOME whose ~/.local/bin holds stand-ins for `claude` and `nociceptor`, sh scripts below. It runs
// in-process through `settle`, so coverage reaches it, and as its own process, from start.sh, where the
// process is what is tested: that nobody waits for it, that one looks at a time, that it may be killed.
import { afterAll, expect, test } from 'bun:test';
import { settle } from './run';

const fs = process.getBuiltinModule('node:fs');
const START = `${import.meta.dir}/start.sh`;
const BUN = process.execPath.replace(/\/[^/]*$/u, '');
const RUNNABLE = 0o755;
const READ_ONLY = 0o500;
// bytes, more than settle.log takes
const FULL = 70_000;
const MISSING = 127;
const NUL = '\0';
/**
milliseconds: the most a test waits for what never comes
*/
const WAIT = 25_000;
const ENDED = 'Its session ended with this open; ';
const LEFT = `${ENDED}it was resumed once in the background, for about $5 and 30 min at most, and left this open; claude exited 0, its last words: `;
const BACKGROUND = `${ENDED}it is a background session, and those are not resumed`;
// more characters than a reason may hold
const LONG = 4000;
// a record's age, in seconds
const DAY = 86_400;
const DAYS_90 = 7_776_000;
const HOUR = 3600;
const SECOND_MS = 1000;
// the characters of the last words a reason holds
const WORDS = 500;

/**
the ledger is a folder of one line an error; with a file `shut`, the first listing waits on the pipe `gate`
*/
const NOCICEPTOR = `#!/bin/sh
cd "$HOME/ledger" || exit 9
if [ "$1" = --json ]; then
  if mv "$HOME/shut" "$HOME/opened" 2>/dev/null; then cat "$HOME/gate" >/dev/null; fi
  cat ./*
  exits="$(cat "$HOME/exits")"
  [ "$exits" = 0 ] || echo "damaged" >&2
  exit "$exits"
fi
[ "$1" = raise ] && [ "$4" = --because ] && [ -e "$2 $3" ] && [ "\${#5}" -le 4096 ] ||
  { echo "nociceptor: refused: $3" >&2; exit 4; }
printf '%s' "$5" >"$HOME/raised/$2 $3"
printf '{"id":"%s","owner":"%s","state":"raised"}\\n' "$3" "$2" >"$2 $3"
`;
/**
`agents --json --all` is agents.sh's; a resumed session, its call recorded, resumed.sh's
*/
const CLAUDE = `#!/bin/sh
if [ "$*" = 'agents --json --all' ]; then . "$HOME/agents.sh"; exit; fi
{ pwd; env | grep -E '^(CLAUDE|GIT|KEPT|NOCICEPTOR|SANDMAN)' | sort; } >"$HOME/where"
printf '%s\\0' "$@" >"$HOME/argv"
echo >>"$HOME/calls"
. "$HOME/resumed.sh"
`;
const line = (id: string, owner = 'loop:s1', state = 'logged'): string =>
  `${JSON.stringify({ id, owner, state })}\n`;
const STATE = '.local/state/subether';
const TRANSCRIPT = '.claude/projects/w/s1.jsonl';
/**
one error of the ended session `s1`, no session live, and one that asks nothing of settle, so that no listing is empty
*/
const FILES: Record<string, string | undefined> = {
  '.local/bin/claude': CLAUDE,
  '.local/bin/nociceptor': NOCICEPTOR,
  [TRANSCRIPT]: '{"cwd":"<home>"}\n',
  'agents.sh': "echo '[]'",
  'exits': '0',
  'ledger/loop:s1 e1': line('e1'),
  'ledger/person p': line('p', 'person'),
  'raised/.keep': '',
  'resumed.sh': '',
};
/**
the ended session `s2`, with one error open
*/
const SECOND = {
  '.claude/projects/w/s2.jsonl': '{"cwd":"<home>"}\n',
  'ledger/loop:s2 e1': line('e1', 'loop:s2'),
};

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) {
    fs.rmSync(root, { force: true, recursive: true });
  }
});
/**
a scratch HOME of FILES, `files` over them, one left out where it is undefined, and `pipes`; `<home>` in a file is its path
*/
const rig = async (files: typeof FILES = {}, pipes: string[] = []): Promise<string> => {
  const root = fs.realpathSync(fs.mkdtempSync('/tmp/settle-'));
  roots.push(root);
  const all = Object.entries({ ...FILES, ...files });
  for (const [path, text] of all) {
    if (text === undefined) {
      continue;
    }
    fs.mkdirSync(`${root}/${path}`.replace(/\/[^/]*$/u, ''), { recursive: true });
    fs.writeFileSync(`${root}/${path}`, text.split('<home>').join(root), { mode: RUNNABLE });
  }
  await Bun.$`mkdir -p ${STATE}/settled && mkfifo never ${pipes}`.cwd(root);
  return root;
};
/**
what a shell line prints in the scratch HOME; stopped when it waits too long on a pipe that nothing opens
*/
const sh = async (root: string, script: string): Promise<string> => {
  const { stdout } = Bun.spawn(['/bin/sh', '-c', script], { cwd: root, timeout: WAIT });
  return stdout.text();
};
const environmentOf = (root: string): Record<string, string> => ({
  HOME: root,
  PATH: `${BUN}:/usr/bin:/bin`,
});
/**
one look over the scratch HOME, in this process
*/
const look = async (
  root: string,
  limits: Partial<Parameters<typeof settle>[0]> = {},
): Promise<void> =>
  settle({ environment: environmentOf(root), state: `${root}/${STATE}`, ...limits });
/**
start.sh's exit and what it said, once all it left running has ended: each holds the pipe `over` open. No exit is one
that did not end
*/
const started = (root: string, extra: Record<string, string> = {}): [number | null, string] => {
  const script = `mkfifo "$HOME/over"; /bin/sh '${START}' 3>"$HOME/over" & cat "$HOME/over"; wait $!`;
  const { exitCode, stderr } = Bun.spawnSync(['/bin/sh', '-c', script], {
    env: { ...environmentOf(root), ...extra },
    timeout: WAIT,
  });
  return [exitCode, stderr.toString()];
};
/**
a file of the scratch HOME, empty when there is none
*/
const read = (root: string, path: string): string =>
  fs.existsSync(`${root}/${path}`) ? fs.readFileSync(`${root}/${path}`, 'utf8') : '';
/**
why each error was raised, by its owner and id
*/
const raised = (root: string): Record<string, string> =>
  Object.fromEntries(
    fs
      .readdirSync(`${root}/raised`)
      .filter((name) => name !== '.keep')
      .toSorted((one, other) => one.localeCompare(other))
      .map((name) => [name, read(root, `raised/${name}`)]),
  );
/**
how often a session was resumed, which errors were raised, and settle's log
*/
const outcome = (root: string): { calls: number; log: string; raised: string[] } => ({
  calls: read(root, 'calls').length,
  log: read(root, `${STATE}/settle.log`),
  raised: Object.keys(raised(root)),
});
const NOTHING: ReturnType<typeof outcome> = { calls: 0, log: '', raised: [] };
const ONCE = { calls: 1, log: '', raised: ['loop:s1 e1'] };

test('an ended session is resumed where it was, and what it leaves open is raised', async () => {
  const root = await rig({
    // in the background once, then gone on with in a terminal
    [TRANSCRIPT]: `{"cwd":"<home>","sessionKind":"bg"}
{"cwd":"<home>/work it's"}
{"type":"mode"}
{"cwd":"/torn`,
    // the live sessions, asked for in the same environment
    'agents.sh': `[ -z "$CLAUDE_CONFIG_DIR" ] && echo '[]'`,
    'ledger/loop:s1 e2': line('e2'),
    'resumed.sh': `rm "$HOME/ledger/loop:s1 e1"; printf '%05000d' 7; echo "Exceeded budget" >&2`,
    "work it's/.keep": '',
  });
  await look(root, {
    environment: {
      ...environmentOf(root),
      CLAUDE_CONFIG_DIR: '/elsewhere',
      GIT_DIR: '/elsewhere/.git',
      KEPT: '1',
      NOCICEPTOR_OWNER: 'loop:other',
      NOCICEPTOR_ROOT: '/ledger',
      SANDMAN_CUE: 'other',
      SANDMAN_NO_TAKE: '1',
      SANDMAN_ROOT: '/archive',
    },
  });
  expect(read(root, 'where')).toBe(
    `${root}/work it's\nKEPT=1\nNOCICEPTOR_ROOT=/ledger\nSANDMAN_ROOT=/archive\n`,
  );
  expect(read(root, 'argv').replaceAll(NUL, ' ')).toStartWith(
    '-p --resume s1 --model opus --permission-mode auto --max-budget-usd 5 You were resumed in the background, with nobody watching, because this session ended with errors open in nociceptor. `cd / && nociceptor open loop:s1 --json` prints each.',
  );
  expect(raised(root)).toEqual({
    'loop:s1 e2': `${LEFT}${'7Exceeded budget'.padStart(WORDS, '0')}`,
  });
  expect(outcome(root)).toEqual({ calls: 1, log: '', raised: ['loop:s1 e2'] });
  // its last words are kept in the reason alone
  expect(fs.readdirSync(`${root}/${STATE}`)).toEqual(['settled']);
});

test('nothing owed: claude not asked, no error touched', async () => {
  const root = await rig({
    'agents.sh': 'echo >>"$HOME/calls"; echo "[]"',
    'ledger/loop:s1 e1': line('e1', 'loop:s1', 'raised'),
    'ledger/unowned': '{"id":"u","repo":"/r","state":"logged"}\n',
  });
  await look(root);
  expect(outcome(root)).toEqual(NOTHING);
});

test('a session is resumed once in 90 days: a later error is raised at once, whoever went on with it', async () => {
  const root = await rig({
    '.claude/projects/w/S1.jsonl': '{"cwd":"<home>"}\n',
    [TRANSCRIPT]: undefined,
    'ledger/loop:S1 e1': line('e1', 'loop:S1'),
    'ledger/loop:s1 e1': undefined,
  });
  await look(root);
  // by its id in lower case
  expect(fs.readdirSync(`${root}/${STATE}/settled`)).toEqual(['s1']);
  fs.appendFileSync(`${root}/.claude/projects/w/S1.jsonl`, '{"promptSource":"typed"}\n');
  fs.writeFileSync(`${root}/ledger/loop:S1 e2`, line('e2', 'loop:S1'));
  await look(root);
  expect(raised(root)).toEqual({
    'loop:S1 e1': LEFT,
    'loop:S1 e2': `${ENDED}it was resumed for its errors once before`,
  });
  expect(outcome(root)).toMatchObject({ calls: 1, log: '' });
});

/**
records the session `name` as resumed, `seconds` ago
*/
const recorded = (root: string, name: string, seconds: number): void => {
  const path = `${root}/${STATE}/settled/${name}`;
  const at = Date.now() / SECOND_MS - seconds;
  fs.writeFileSync(path, 'resumed');
  fs.utimesSync(path, at, at);
};

test('5 sessions are resumed in 24 h at most, and a record goes after 90 days', async () => {
  const root = await rig({ ...SECOND, [`${STATE}/settled/erased`]: 'erased' });
  const ages = { four: DAY - HOUR, old: DAYS_90 + HOUR, one: 0, three: 0, two: 0, yesterday: DAY };
  for (const [name, seconds] of Object.entries(ages)) {
    recorded(root, name, seconds);
  }
  await look(root);
  expect(raised(root)).toEqual({
    'loop:s1 e1': LEFT,
    'loop:s2 e1': `${ENDED}it was not resumed: 5 sessions were in the last 24 h, the most settle resumes`,
  });
  expect(outcome(root)).toMatchObject({ calls: 1, log: '' });
  expect(fs.existsSync(`${root}/${STATE}/settled/old`)).toBe(false);
  expect(fs.existsSync(`${root}/${STATE}/settled/yesterday`)).toBe(true);
});

test('a session that cannot be recorded as resumed is not, and its error is raised', async () => {
  const root = await rig();
  fs.chmodSync(`${root}/${STATE}/settled`, READ_ONLY);
  await look(root);
  expect(raised(root)['loop:s1 e1']).toStartWith(`${ENDED}it could not be resumed: Error: EACCES`);
  expect(outcome(root)).toMatchObject({ calls: 0, log: '' });
});

test('an erased session is not resumed, and its error is raised', async () => {
  const root = await rig({ [`${STATE}/settled/s1`]: 'erased' });
  await look(root);
  expect(raised(root)).toEqual({
    'loop:s1 e1': `${ENDED}it was erased by /forget, so it was not resumed`,
  });
  expect(outcome(root)).toMatchObject({ calls: 0, log: '' });
});

test('a background session taken off the list is not resumed or recorded, and its error is raised', async () => {
  const root = await rig({
    [TRANSCRIPT]: '{"cwd":"<home>"}\n{"cwd":"/gone","sessionKind":"bg"}\n{"type":"mode"}\n',
  });
  await look(root);
  expect(raised(root)).toEqual({ 'loop:s1 e1': BACKGROUND });
  expect(outcome(root)).toMatchObject({ calls: 0, log: '' });
  expect(fs.readdirSync(`${root}/${STATE}/settled`)).toEqual([]);
});

test('a session with no transcript is not resumed, and its error is raised', async () => {
  const root = await rig({ [TRANSCRIPT]: undefined });
  await look(root);
  expect(raised(root)).toEqual({
    'loop:s1 e1': `${ENDED}it could not be resumed: Error: ~/.claude/projects has no transcript of it`,
  });
  expect(outcome(root)).toMatchObject({ calls: 0, log: '' });
});

test('a session whose folder is gone is not resumed, and its error is raised', async () => {
  const gone = `/${'漢'.repeat(LONG)}`;
  const root = await rig({ [TRANSCRIPT]: `{"cwd":"/gone"}\n`, ...SECOND });
  fs.writeFileSync(`${root}/.claude/projects/w/s2.jsonl`, `{"cwd":"${gone}"}\n`);
  await look(root);
  expect(raised(root)['loop:s1 e1']).toMatch(/could not be resumed: Error: ENOENT.*'\/gone'$/u);
  expect(outcome(root)).toEqual({ calls: 0, log: '', raised: ['loop:s1 e1', 'loop:s2 e1'] });
});

test('a transcript that does not read, or a list that fails once, keeps no other session waiting', async () => {
  const root = await rig(SECOND);
  fs.chmodSync(`${root}/${TRANSCRIPT}`, 0);
  await look(root);
  expect(raised(root)['loop:s1 e1']).toContain('it could not be resumed: Error: EACCES');
  expect(raised(root)['loop:s2 e1']).toBe(LEFT);
  const once = await rig({
    ...SECOND,
    'agents.sh': `mkdir "$HOME/once" && { echo no >&2; exit 1; }; echo '[]'`,
  });
  await look(once);
  const { log, ...rest } = outcome(once);
  expect(rest).toEqual({ calls: 1, raised: ['loop:s2 e1'] });
  expect(log).toMatch(/^\S+Z Error: \S+claude agents --json --all exited 1: no\n$/u);
});

test('a session that is ending is waited for, then resumed', async () => {
  // told to end once it was listed, it takes a while, as `claude` does
  const root = await rig({
    'agents.sh': `if [ -e "$HOME/alive" ]; then
  pid="$(cat "$HOME/alive")"
  echo '[{"pid":'"$pid"',"sessionId":"s1"}]'
  kill "$pid"
else echo '[]'; fi`,
    'session.js': `const fs = require('node:fs');
process.on('SIGTERM', () => setTimeout(() => { fs.unlinkSync('<home>/alive'); process.exit(); }, 100));
setInterval(() => {}, 1e6);
fs.writeFileSync('<home>/alive', String(process.pid));
console.log('up');`,
  });
  const ending = Bun.spawn([process.execPath, `${root}/session.js`], { stdout: 'pipe' });
  await ending.stdout.getReader().read();
  await look(root);
  expect(outcome(root)).toEqual(ONCE);
});

const PID = process.pid;
/**
what `claude agents` lists, and whether settle then resumes `s1`, raises its error, or leaves it
*/
const LISTS: [string, object[], typeof NOTHING][] = [
  ['goes on', [{ kind: 'interactive', pid: PID, sessionId: 'S1' }], NOTHING],
  [
    'goes on in a terminal, stopped as a background one',
    [
      { kind: 'background', sessionId: 's1', state: 'stopped' },
      { kind: 'interactive', pid: PID, sessionId: 's1' },
    ],
    NOTHING,
  ],
  [
    'is done in the background, its process still there',
    [{ kind: 'background', pid: PID, sessionId: 's1', state: 'done' }],
    NOTHING,
  ],
  [
    'is blocked in the background, its process gone for now',
    [{ kind: 'background', sessionId: 's1', state: 'blocked' }],
    NOTHING,
  ],
  [
    'is done in the background',
    [{ kind: 'background', sessionId: 's1', state: 'done' }],
    { ...ONCE, calls: 0 },
  ],
  [
    'failed in the background',
    [{ kind: 'background', sessionId: 's1', state: 'failed' }],
    { ...ONCE, calls: 0 },
  ],
  [
    'was stopped in the background',
    [{ kind: 'background', sessionId: 's1', state: 'stopped' }],
    { ...ONCE, calls: 0 },
  ],
  ['is not listed, others are', [{ pid: PID, sessionId: 's2' }, { kind: 'background' }], ONCE],
];
for (const [name, sessions, want] of LISTS) {
  test(`a session that ${name}`, async () => {
    const root = await rig({ 'agents.sh': `echo '${JSON.stringify(sessions)}'` });
    await look(root, { leaves: 1 });
    expect(outcome(root)).toEqual(want);
  });
}

test('a process listed with no session id: nothing resumed or raised, and a line in the log', async () => {
  const root = await rig({ 'agents.sh': `echo '[{"kind":"interactive","pid":1}]'` });
  await look(root);
  const { log, ...rest } = outcome(root);
  expect(rest).toEqual({ calls: 0, raised: [] });
  expect(log).toContain('claude agents lists a process with no session id');
});

test('a session not listed whose process still runs is left; one whose process is gone is not', async () => {
  const names = '{"sessionId":"S1"}';
  const root = await rig({ [`.claude/sessions/${PID}.json`]: names });
  await look(root);
  expect(outcome(root)).toEqual(NOTHING);
  const { pid } = Bun.spawnSync(['/usr/bin/true']);
  const gone = await rig({
    [`.claude/sessions/${PID}.json`]: '{"sessionId":"s12"}',
    [`.claude/sessions/${pid}.json`]: names,
  });
  await look(gone);
  expect(outcome(gone)).toEqual(ONCE);
});

test('an error resolved as its session ended is not resumed for', async () => {
  const root = await rig({ 'agents.sh': 'rm "$HOME/ledger/loop:s1 e1"; echo "[]"' });
  await look(root);
  expect(outcome(root)).toEqual(NOTHING);
});

test('damage in the ledger hides no error, and is a line in the log', async () => {
  const root = await rig({ exits: '1' });
  await look(root);
  const { log, ...rest } = outcome(root);
  expect(rest).toEqual({ calls: 1, raised: ['loop:s1 e1'] });
  expect(log).toMatch(/^\S+Z \S+nociceptor --json exited 1: damaged\n/u);
});

test('a ledger that is not read, or not in time, throws', async () => {
  const root = await rig({ exits: '2' });
  await expect(look(root)).rejects.toThrow('nociceptor --json exited 2: damaged');
  // it would answer in 25 s, with nothing
  const silent = await rig({
    '.local/bin/nociceptor': '#!/bin/sh\nread -r -t 25 _ <>"$HOME/never"\nexit 0',
  });
  await expect(look(silent, { answers: 1 })).rejects.toThrow('nociceptor --json exited SIGKILL');
});

test('a raise that is refused is a line in the log, and the rest are raised', async () => {
  // listed, yet not there to raise, as one resolved between the two
  const root = await rig({
    'ledger/a': line('e1'),
    'ledger/loop:s1 e1': undefined,
    'ledger/loop:s1 e2': line('e2'),
  });
  await look(root);
  const { log, ...rest } = outcome(root);
  expect(rest).toEqual({ calls: 1, raised: ['loop:s1 e2'] });
  // without the reason, which quotes the session
  expect(log).toMatch(
    /^\S+Z Error: \S+\/nociceptor raise loop:s1 e1 exited 4: nociceptor: refused: e1\n$/u,
  );
});

test('last words are raised with no control character', async () => {
  const root = await rig({ 'resumed.sh': String.raw`printf 'a\000\033[1mb\r\nc'` });
  await look(root);
  expect(raised(root)).toEqual({ 'loop:s1 e1': `${LEFT}a [1mb c` });
});

test('a resumed session past its time is told to stop', async () => {
  const root = await rig({ 'resumed.sh': 'read -r _ <"$HOME/never"' });
  await look(root, { runs: 1 });
  expect(raised(root)['loop:s1 e1']).toContain('claude exited 143');
});

test('a resumed session ends by an alarm of its own, 10 s past its 30 min, whatever becomes of settle', async () => {
  // it prints the seconds its alarm has left, then has it go off
  const root = await rig({
    'resumed.sh': `exec /usr/bin/perl -e '$| = 1; print alarm 0; kill ALRM => $$; print " survived"'`,
  });
  await look(root);
  expect(raised(root)['loop:s1 e1']).toMatch(/claude exited 142, its last words: 1(?:80\d|810)$/u);
});

test('one looks at a time: started again as a session it resumed runs, it looks once more after', async () => {
  // that session's start, its end and another's, and an error that this look has not seen
  const root = await rig({
    'late': line('late', 'loop:s2'),
    'resumed.sh': `cp "$HOME/late" "$HOME/ledger/loop:s2 late"
for _ in 1 2 3; do /bin/sh '${START}'; done
/usr/bin/lockf -k -s -t 0 "$HOME/${STATE}/settle.lock" touch "$HOME/free"`,
  });
  expect(started(root)).toEqual([0, '']);
  // the lock was held for as long as that session ran
  expect(fs.existsSync(`${root}/free`)).toBe(false);
  expect(outcome(root)).toEqual({ calls: 1, log: '', raised: ['loop:s1 e1', 'loop:s2 late'] });
});

test('settle killed as a session it resumed runs: that session goes on, and is not resumed again', async () => {
  const root = await rig(
    { 'resumed.sh': `echo >"$HOME/up"; cat "$HOME/hold"; echo over >"$HOME/up"` },
    ['hold', 'up'],
  );
  const running = Bun.spawn(['/bin/sh', START, 'haiku'], {
    detached: true,
    env: environmentOf(root),
  });
  await sh(root, 'cat up');
  // its whole group, as a terminal's Ctrl+C reaches one
  process.kill(-running.pid, 'SIGKILL');
  // what that session prints is in no file that another's reason could be read from
  expect(fs.readdirSync(`${root}/${STATE}`)).not.toContain('settle.out');
  expect(read(root, 'argv')).toContain(`--model${NUL}haiku${NUL}`);
  expect(await sh(root, 'echo >hold; exec cat up')).toBe('over\n');
  await look(root);
  expect(outcome(root)).toEqual(ONCE);
  expect(raised(root)['loop:s1 e1']).toContain('it was resumed for its errors once before');
});

test('start.sh is back before settle has read a thing, and settle goes on without it', async () => {
  // the bun that the session's repo pins does not run settle; mise's does
  const root = await rig({ 'pinned/bun': '#!/bin/sh\nexit 1', 'shut': '' }, ['gate', 'over']);
  await Bun.$`mkdir -p ${root}/.local/share/mise/shims`;
  await Bun.$`ln -s ${process.execPath} ${root}/.local/share/mise/shims/bun`;
  const over = sh(root, 'exec cat over');
  const { exitCode } = Bun.spawnSync(['/bin/sh', '-c', `exec /bin/sh '${START}' 3>over`], {
    cwd: root,
    env: { HOME: root, PATH: `${root}/pinned:/usr/bin:/bin` },
    timeout: WAIT,
  });
  expect([exitCode, outcome(root)]).toEqual([0, NOTHING]);
  await sh(root, 'echo >gate');
  await over;
  expect(outcome(root)).toEqual(ONCE);
});

test("the state goes to $XDG_STATE_HOME, a full log is moved aside, and bun's own failure is in it", async () => {
  const root = await rig({ 'exits': '2', 'state/subether/settle.log': 'x'.repeat(FULL) });
  expect(started(root, { XDG_STATE_HOME: `${root}/state` })).toEqual([0, '']);
  expect(read(root, 'state/subether/settle.log.1')).toHaveLength(FULL);
  expect(read(root, 'state/subether/settle.log')).toContain('nociceptor --json exited 2');
  expect(outcome(root)).toEqual(NOTHING);
});

test('start.sh says why it cannot start: no bun, no folder for its state, no log', async () => {
  const root = await rig();
  expect(started(root, { PATH: '/usr/bin:/bin' })).toEqual([MISSING, 'settle: no bun on PATH\n']);
  const other = await rig();
  const [code, why] = started(other, { XDG_STATE_HOME: '/dev/null' });
  expect(code).toBe(1);
  expect(why).toContain('/dev/null');
  const mute = await rig({ [`${STATE}/settle.log/a`]: '' });
  const [muteCode, muteWhy] = started(mute);
  expect(muteCode).toBe(1);
  expect(muteWhy).toContain('settle.log');
});

test('nociceptor not installed: nothing written', async () => {
  const root = await rig({ '.local/bin/nociceptor': undefined });
  expect(started(root, { XDG_STATE_HOME: `${root}/state` })).toEqual([0, '']);
  expect(fs.existsSync(`${root}/state`)).toBe(false);
});
