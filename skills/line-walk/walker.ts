// walker: what one unit's walk (walk-one.ts) is made of — `claude -p` on opus or `pi -p` on the run's own oMLX, each read-only: its tool
// allowlist, and for claude nothing of the owner's loaded — on all its rungs, or deepened on one focus, its brief
// bounded; its stdout parsed at the boundary: the walker's envelope read, then the newest JSON object in the answer
// that holds to the contract, or an error carrying the reason and the raw tail.
import { type Schema, is, record, unknown, validate } from 'verax';
import type { Context, Walker } from './context';
import { type Finding, answerShapeOf } from './ledger';
import { cutTo, escaped, nameOf, shown, tailOf, thrownOf } from './shown';
import type { Unit } from './units';

// how long a child's pipes are read once its group was killed: what it wrote is in them already, so only a descendant
// that left the group (setsid) still holds them open, and they are cancelled
const PIPES_MS = 1000;
// kill(2)'s answers for a process group with no live member left
const GONE = new Set(['EPERM', 'ESRCH']);
// a group is killed as often at most, a millisecond apart
const KILLS = 1000;
// the answer is sought in this much of the answer text's end, so a runaway output costs a bounded scan
const WINDOW = 65_536;
// how much of claude's stdout is kept for its JSON envelope, which must parse whole: the answer's window as a JSON
// string, each character escaped at most six bytes (`\u001f`), is 384 KiB, and this leaves the rest for the prose
// before it and the envelope's own fields; a longer envelope is no envelope
const ENVELOPE = 1_048_576;
// the object starts the answer is sought from, the last this many in the window: each is scanned to its object's end
// (or the window's) and parsed only when it closes there, so a window of starts costs this many scans, never one per
// brace (64 KiB of `{"a":` took 3.3 s parsed to the window's end each) ⁅measured 2026-12-24 · 512 starts each scanned
// over 64 KiB of `{}`, the worst of twelve shapes: 637 ms⁆; an answer holding more objects than this is read as no answer
const ATTEMPTS = 512;
// a `{` that can start an answer, which has keys: a key's `"` next, past JSON's whitespace. Inside a JSON string a `"`
// is escaped and a raw newline, tab or return cannot stand, so a brace there matches only when the string ends on it
// (and spaces): code a proposal quotes, `if (x) {` then a newline or `{}`, never counts
const OBJECT_START = /\{(?=[\t\n\r ]*")/gu;
// what the scan for an object's end steps over: a whole string, its escapes included, or a brace. A string never closed runs to the end at once, never sought again from each quote it escapes, a scan quadratic in a cut-off answer
const TOKEN = /"(?:[^"\\]|\\[\s\S])*(?:"|\\?$)|[{}]/gu;
// how a token moves the scan's depth: a string not at all
const DEPTH: Readonly<Record<string, number>> = { '{': 1, '}': -1 };
// the generated or vendored files a brief names, the rest counted, so a vendored tree costs a bounded brief
const MARKED_SHOWN = 50;
// the earlier findings a brief lists, each line, a verdict's reason in it and the list cut to these, so the argv the brief rides stays bounded whatever a walker wrote: the list well under macOS's 1 MiB ARG_MAX, a line any finding's gist
const EARLIER_CHARS = 16_384;
const LINE_CHARS = 1024;
const REASON_CHARS = 512;
// pi's thinking levels, its `--thinking <level>`
const LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
type Level = (typeof LEVELS)[number];
/**
what one walk asks: what the brief tells of Git's history, the cochange walk's (cochange.ts), the findings the unit
proposed before, for a deepening its one rung or walk, and what a repeat walk may show (repeat.ts)
*/
type Asked = {
  cochanged?: string;
  earlier: readonly Finding[];
  focus?: string;
  repeat?: string;
};
// a walk's answer, its failure, or `stopped`: --until came while it ran, so it is left unwalked
type Walked = { error: string } | { findings: Finding[] } | { stopped: true };

/**
whether the `leader`'s process group, the leader gone or not, had a live member to send `SIGKILL`: a walker is read-only,
so nothing is lost. Bun reaps off the JS thread, so a child's `exitCode` can read `null` after its exit; a group with no live member then
refuses the kill (`ESRCH`, or `EPERM` on macOS), and nothing is left to kill ⁅measured 2026-12-21 · 50 of 50 spawns
of `true` read a `null` exitCode 30 ms on and were refused EPERM; a live grandchild under an exited leader died⁆
*/
const isGroupKilled = (leader: number): boolean => {
  try {
    return process.kill(-leader, 'SIGKILL');
  } catch (error) {
    if (Error.isError(error) && 'code' in error && GONE.has(String(error.code))) {
      return false;
    }
    throw error;
  }
};
/**
the `leader`'s group killed again until none is left, as macOS passes over a child whose fork is under way when its parent
is killed ⁅measured 2026-12-26 · a shell starting a `sleep`, at background priority: one kill left it 900 times of
1,707, this never of 914⁆
*/
const killGroup = (leader: number): void => {
  for (let count = 0; count < KILLS && isGroupKilled(leader); count += 1) {
    Bun.sleepSync(1);
  }
};
/**
`stream` read to its end, then `box.tail` its last `size` characters; as it streams, up to twice that is held, cut only
past it, so a runaway output costs a bounded buffer and a trickle no copy of it a chunk ⁅measured 2026-12-24 · 8 MiB in
64-byte chunks, 1 MiB cut at each: 3.2 s⁆; `onText` told of each chunk before it is cut, so a line with more after it
in one read than is kept is still seen. `cut` aborting cancels the stream, what was read kept
*/
const follow = async (
  stream: ReadableStream<Uint8Array>,
  box: { tail: string },
  {
    cut,
    onText = (): void => undefined,
    size,
  }: { cut?: AbortSignal; onText?: () => void; size: number },
): Promise<void> => {
  const decoder = new TextDecoder();
  const kept = new WritableStream<Uint8Array>({
    write: (chunk): void => {
      box.tail += decoder.decode(chunk, { stream: true });
      onText();
      if (box.tail.length > 2 * size) {
        box.tail = box.tail.slice(-size);
      }
    },
  });
  try {
    await stream.pipeTo(kept, { signal: cut });
  } catch (error) {
    if (cut?.aborted !== true) {
      throw error;
    }
  }
  box.tail = box.tail.slice(-size);
};
/**
a killed group's pipes, their `reading` (follow, under `cut`) awaited to its end, cut once PIPES_MS have passed
*/
const readOut = async (reading: Promise<unknown>, cut: AbortController): Promise<void> => {
  const cutting = setTimeout(() => {
    cut.abort();
  }, PIPES_MS);
  await reading;
  clearTimeout(cutting);
};
/**
a run's one watchdog over its walkers' process groups, told each as it starts (`add`) and ends (`delete`): a shell
reading the driver's pipe, which at its end (the run over, or the driver dead) SIGKILLs every group still told. One
for the run, spawned before its first walker, so none ever runs with no watchdog up and a refused shell walks nothing;
not a shell before each walker: that doubled a walker's spawn (its ~20 KiB brief copied by two execs) ⁅measured
2026-12-21 · spawn to exit of bun with a 20 KiB argv, 40 each, quiet: 140 ms under an `sh` watchdog, 55 ms alone⁆. A
driver killed between a walker's spawn and its telling (one synchronous step) leaves that walker to end its walk alone,
read-only. Its stdin's end lets it go; `HUP`, `INT` and `TERM` are ignored, so a terminal's signal to the driver's
group leaves it watching while the driver drains. Its shell dead before it is let go (jetsam, a kill by hand) watches
nothing: `lost` aborts, so the run stops and fails, and a group told after refuses (`add`), while one ending is the
walk's own to kill (`delete`, nothing told)
*/
type Watchdog = {
  add: (group: number) => void;
  delete: (group: number) => void;
  lost: AbortSignal;
};
// `+ <group>` adds, `- <group>` deletes, by parameter expansion alone, so a walker's telling forks nothing
const WATCHDOG = `trap '' HUP INT TERM; groups=' '
while read -r op group; do
  case $op in
    +) groups="$groups$group " ;;
    -) groups="\${groups%% $group *} \${groups#* $group }" ;;
  esac
done
for group in $groups; do kill -s KILL -- "-$group"; done 2>/dev/null`;
const watchdogFor = (): AsyncDisposable & Watchdog => {
  const box = { isGone: false };
  const lost = new AbortController();
  const child = Bun.spawn(['/bin/sh', '-c', WATCHDOG], {
    detached: true,
    stderr: 'ignore',
    stdin: 'pipe',
    stdout: 'ignore',
  });
  void child.exited.then(() => {
    if (box.isGone) {
      return;
    }
    const how = child.signalCode ?? `exit ${child.exitCode}`;
    lost.abort(
      `the run's watchdog (pid ${child.pid}) died mid-run (${how}): stopped, since a driver death now would orphan its walkers`,
    );
  });
  const tell = (line: string): void => {
    // a group told after the watchdog is let go, or after it died, would go unwatched; one told before Bun reads its
    // death is refused by the pipe (EPIPE)
    if (box.isGone || lost.signal.aborted) {
      throw new Error(
        `the run's watchdog is ${box.isGone ? 'let go' : 'dead'}, yet told ${line.trim()}`,
      );
    }
    // flushed at once, so a driver killed after the telling has told it
    void child.stdin.write(line);
    void child.stdin.flush();
  };
  return {
    add: (group): void => {
      tell(`+ ${group}\n`);
    },
    delete: (group): void => {
      if (!lost.signal.aborted) {
        tell(`- ${group}\n`);
      }
    },
    lost: lost.signal,
    [Symbol.asyncDispose]: async (): Promise<void> => {
      box.isGone = true;
      await child.stdin.end();
      await child.exited;
    },
  };
};
/**
`text` as JSON, or nothing when it is not JSON
*/
const tryParse = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    // not JSON: the caller takes nothing, a walk's search the start before this one
    return undefined;
  }
};
/**
the end of the object `text` holds at `start` (past its closing brace), strings stepped over; none when the window ends
first
*/
const endOf = (text: string, start: number): number | undefined => {
  const depth = { open: 0 };
  for (const { 0: token, index } of text.slice(start).matchAll(TOKEN)) {
    depth.open += DEPTH[token] ?? 0;
    if (depth.open === 0) {
      return start + index + 1;
    }
  }
  return undefined;
};
/**
the answer in `stdout`'s window: of its last ATTEMPTS object starts, each scanned to its object's end and parsed alone,
so prose after the answer, braces and all, is never part of it; of those that parse, newest (ending last) first, the
first that holds to `shape`, so neither a finding inside the answer nor an example quoted after it is taken for it;
none holding, the newest, for its failure to be named
*/
const lastObject = (stdout: string, shape: Schema): unknown => {
  const text = stdout.slice(-WINDOW);
  const parsed = text
    .matchAll(OBJECT_START)
    .toArray()
    .slice(-ATTEMPTS)
    // one never closed is cut empty, so no JSON
    .map(({ index }) => ({ end: endOf(text, index) ?? index, index }))
    .toSorted((left, right) => right.end - left.end)
    .values()
    .map(({ end, index }) => tryParse(text.slice(index, end)))
    .filter((value) => value !== undefined)
    .toArray();
  return parsed.find((value) => is(value, shape)) ?? parsed[0];
};
/**
the walker's stdout held to the contract it was `asked` (answerShapeOf): answered for its unit, on its own rungs; each failure named by its path,
a blank one by its likely cause: pi exits 0 in silence on a turn its output cap or its context ended ⁅verified
2026-12-24 · pi 1.11.0 against a stub model⁆
*/
const answerOf = (stdout: string, ...asked: Parameters<typeof answerShapeOf>): Walked => {
  if (stdout.trim() === '') {
    return { error: 'the walker answered nothing: its output cap or its context may be spent' };
  }
  const shape = answerShapeOf(...asked);
  const result = validate(lastObject(stdout, shape), shape);
  if (result.issues !== undefined) {
    const why = result.issues.map(({ message, path }) => `${path.join('.')}: ${message}`);
    return { error: `malformed walk (${thrownOf(why.join('; '))}): ${tailOf(stdout)}` };
  }
  return { findings: result.value.findings };
};
/**
`claude -p --output-format json`'s envelope: its `result` when `is_error` is false, else why not
*/
const resultOf = (stdout: string): ReturnType<Walker['read']> => {
  const envelope = tryParse(stdout);
  if (!is(envelope, record(unknown()))) {
    return { error: `claude answered no JSON envelope: ${tailOf(stdout)}` };
  }
  const { is_error: isError, result } = envelope;
  if (isError === false && typeof result === 'string') {
    return { text: result };
  }
  const why = typeof result === 'string' ? result : stdout;
  return { error: `claude reported an error (is_error ${String(isError)}): ${tailOf(why)}` };
};
// what every walker is given of the run's environment: where it lives and who runs it, how to find its tools, its temporary directory and locale
const WALKER_ENVIRONMENT = new Set(['HOME', 'LANG', 'LC_ALL', 'LOGNAME', 'PATH', 'TMPDIR', 'USER']);
// opus walkers at once by default; pi on the one local oMLX takes 2
const OPUS_JOBS = 8;
const WALKER_NAMES = ['opus', 'pi'] as const;
// on demand opus walks, overnight pi on oMLX: each walker's argv, default --jobs, whether the run serves it its own
// oMLX, and stdout reader
const WALKERS: Record<(typeof WALKER_NAMES)[number], Walker> = {
  // read-only for real, not by the tool list alone: --safe-mode and no setting source drop the owner's CLAUDE.md, hooks,
  // plugins and skills, --strict-mcp-config with no --mcp-config every MCP server (some hold write tools),
  // --disable-slash-commands the built-in skills, and dontAsk denies whatever is not pre-approved instead of asking;
  // --bare would drop more, but reads no OAuth login, so it fails under the owner's ⁅verified 2026-12-21 · claude
  // 2.1.354 --help; one probe's init event listed Read, Grep and Glob, no MCP server, built-in plugins only⁆
  opus: {
    args: (prompt) => [
      '-p',
      '--model',
      'opus',
      '--safe-mode',
      '--setting-sources',
      '',
      '--strict-mcp-config',
      '--disable-slash-commands',
      '--permission-mode',
      'dontAsk',
      '--tools',
      'Read,Grep,Glob',
      '--output-format',
      'json',
      prompt,
    ],
    command: 'claude',
    // its login (the keychain's, found by USER under HOME) or an API key or token, and its config directory
    // ⁅verified 2026-12-21 · claude auth status under env -i: HOME and USER logged in, HOME alone or with LOGNAME not⁆
    environment: [
      'ANTHROPIC_API_KEY',
      'ANTHROPIC_AUTH_TOKEN',
      'ANTHROPIC_BASE_URL',
      'CLAUDE_CODE_OAUTH_TOKEN',
      'CLAUDE_CONFIG_DIR',
    ],
    isLocal: false,
    jobs: OPUS_JOBS,
    kept: ENVELOPE,
    read: resultOf,
  },
  // the model is the agent directory's default (local.ts); its reads confined to the repository by confine.ts, the one
  // extension loaded; no context file (-nc: else an AGENTS.md of a folder above the repository is in its prompt), other
  // extension (-ne), skill (-ns), prompt template (-np) or project-local resource (--no-approve)
  pi: {
    args: (prompt, thinking) => [
      '-p',
      '--no-session',
      '--no-mcp',
      '--no-approve',
      '-nc',
      '-ne',
      '-ns',
      '-np',
      '-e',
      `${import.meta.dir}/confine.ts`,
      '--tools',
      'read,grep,find,ls',
      ...(thinking === undefined ? [] : ['--thinking', thinking]),
      prompt,
    ],
    command: 'pi',
    // the run's oMLX: its key, the agent directory pointing pi at it, pi's package directory too, and pi kept offline (local.ts)
    environment: ['OMLX_API_KEY', 'PI_CODING_AGENT_DIR', 'PI_OFFLINE', 'PI_PACKAGE_DIR'],
    isLocal: true,
    jobs: 2,
    // its stdout is the answer's text itself
    kept: WINDOW,
    read: (stdout) => ({ text: stdout }),
  },
};

/**
one earlier finding as the brief lists it, one line of LINE_CHARS at most that an argv takes whatever a walker wrote: its
verdict told whole, an accepted one's weight too, since a fault may be proposed again, the reason (a duplicate's names its original) up to REASON_CHARS, and its text cut to the room they leave
*/
const earlierLineOf = (finding: Finding): string => {
  const { line, proposal, reason = '', rung, verdict, weight, weighed = weight, what } = finding;
  const ruled = verdict === 'accept' ? `accept ${weighed ?? 'fault'}` : verdict;
  const judged =
    ruled === undefined ? ' (open)' : ` (${ruled}: ${cutTo(escaped(reason), REASON_CHARS)})`;
  const at = line === undefined ? '' : `${line} `;
  const text = escaped(`- [${rung}] ${at}${what} → ${proposal}`);
  return `${cutTo(text, LINE_CHARS - judged.length)}${judged}`;
};
/**
the brief's list of earlier findings, the newest that fit EARLIER_CHARS, the older told by count and size; none, `- none`
*/
const earlierListOf = (earlier: readonly Finding[]): string => {
  const lines = earlier.map((finding) => earlierLineOf(finding));
  // newest first; once one does not fit, none older is taken, so the list stays a contiguous newest run
  const taken = { chars: 0, start: lines.length };
  for (const line of lines.toReversed()) {
    if (taken.chars + line.length > EARLIER_CHARS) {
      break;
    }
    Object.assign(taken, { chars: taken.chars + line.length + 1, start: taken.start - 1 });
  }
  const [cut, kept] = [lines.slice(0, taken.start), lines.slice(taken.start)];
  const told =
    cut.length > 0 ? [`- … ${cut.length} older cut (${cut.join('\n').length} chars)`] : [];
  return [...told, ...kept].join('\n') || '- none';
};
/**
the brief's list of the generated or vendored files a unit reaches, the first MARKED_SHOWN of them; none, nothing
*/
const markedOf = (marked: readonly string[]): string => {
  if (marked.length === 0) {
    return '';
  }
  const rest = marked.length - MARKED_SHOWN;
  const lines = [
    ...marked.slice(0, MARKED_SHOWN).map((path) => `- ${nameOf(path)}`),
    ...(rest > 0 ? [`- … ${rest} more, each marked in .gitattributes`] : []),
  ];
  return `\n\nGenerated or vendored, by .gitattributes: not ours to edit, never propose a change to them:\n\n${lines.join('\n')}`;
};
/**
the brief for `unit`, its per-unit placeholders filled in one pass, so no filled text is read as a placeholder: all
its rungs, or under `focus` that one alone; the earlier findings listed, a deepening's even when there are none
*/
const promptOf = (
  unit: Unit,
  brief: string,
  { cochanged = '', earlier, focus, repeat = '' }: Asked,
): string => {
  const values: Record<string, string> = {
    // the unit as the answer's JSON holds it, a quote or newline of its name escaped there
    answered: shown(unit.unit),
    cochanged,
    earlier:
      focus === undefined && earlier.length === 0
        ? ''
        : `\n\nThis unit's earlier proposals, open or judged; propose none of them again, but an accepted fault you still see in the code, whose fix failed or was reverted:\n\n${earlierListOf(earlier)}`,
    kind: unit.kind,
    marked: markedOf(unit.marked),
    repeat,
    // the answer line names the rungs a finding may carry, so a walk never answers with a containment rung
    rungs: (focus === undefined ? unit.rungs : [focus]).join(' | '),
    scope:
      focus === undefined
        ? `Walk only these, in order: ${unit.rungs.join(', ')}.`
        : `Walk only this: ${focus}.`,
    unit: nameOf(unit.unit),
  };
  return brief.replaceAll(/\{\{(?<key>\w+)\}\}/gu, (whole, key: string) => values[key] ?? whole);
};
/**
the walker's environment: of the run's, only what every walker takes (WALKER_ENVIRONMENT) and its own; a session's
variables (its id, messaging token, plugin directories, which `claude` loads even in safe mode) never reach it
*/
const allowedOf = (
  environment: Context['io']['env'],
  { environment: own }: Walker,
): Context['io']['env'] =>
  Object.fromEntries(
    Object.entries(environment).filter(
      ([name]) => WALKER_ENVIRONMENT.has(name) || own.includes(name),
    ),
  );
/**
how a walk whose group was killed by `signal` ended: stopped, nothing saved, by the run's stop signal or --forever's
--until, as a drain abandons work in flight; an error naming why: its oMLX died, its timeout (`timed`) fired, or
neither, killed by `signal` from outside (the OOM killer, a kill by hand)
*/
const killedOf = (
  signal: NonNullable<Bun.Subprocess['signalCode']>,
  { stderr, timed }: { stderr: string; timed: AbortSignal },
  {
    bound,
    died,
    io,
    timeout,
    walker,
  }: Pick<Context, 'bound' | 'died' | 'io' | 'timeout' | 'walker'>,
): Walked => {
  const isDied = died?.aborted === true;
  if (!isDied && (io.signal?.aborted === true || bound?.timed.aborted === true)) {
    return { stopped: true };
  }
  // the first that holds, its oMLX's death before the timeout
  const cause = [isDied && 'its oMLX died', timed.aborted && `timeout ${timeout} s`].find(
    (each) => each !== false,
  );
  const how = cause === undefined ? `killed by ${signal}` : `ended by ${signal} (${cause})`;
  return { error: `${walker.command} ${how}: ${tailOf(stderr)}` };
};
/**
why a walker that exited `code` failed: what its stdout says first, read as its answer is (claude's envelope carries
the reason, a usage limit, an expired login or a refused model, in its result ⁅verified 2026-12-21 · claude -p on an
unknown model: exit 1, is_error true, the model named in result; stderr one terse tag⁆), then stderr's tail; an empty
stream adds nothing
*/
const exitedOf = (
  code: number,
  { stderr, stdout }: { stderr: string; stdout: string },
  { command, read }: Walker,
): { error: string } => {
  const answered = stdout.trim() === '' ? undefined : read(stdout);
  const said = answered === undefined || 'error' in answered ? answered?.error : answered.text;
  const parts = [`${command} exited ${code}`, tailOf(said ?? ''), tailOf(stderr)];
  return { error: parts.filter(Boolean).join(': ') };
};

if (process.env.NODE_ENV === 'test') {
  const { expect, jest, spyOn, test } = await import('bun:test');
  const CASES = 500;
  const LONGEST = 12;
  const MOST_FINDINGS = 3;
  // Park and Miller's minimal standard generator from a fixed seed, so a failure reruns as it failed
  const MODULUS = 2_147_483_647;
  const MULTIPLIER = 16_807;
  const seed = { state: 1 };
  const random = (below: number): number => {
    seed.state = (seed.state * MULTIPLIER) % MODULUS;
    return seed.state % below;
  };
  const pick = (parts: readonly string[]): string =>
    Array.from({ length: random(LONGEST) }, () => parts[random(parts.length)]).join('');
  // a string's text: braces, quotes, escapes and code
  const inner = ['{', '}', '"', '\\', '\n', ' ', 'a', '{}', 'if (x) {', '{"k": 1}'];
  // prose around the answer, none of it an object that closes after it
  const before = ['{"draft": true}\n', 'Thinking ', '"q', '{ x', '}', '\n'];
  const after = ['{the notes}', ' } ', ' {a', '.', ' x', '"'];
  const answerOfCase = (): { findings: Finding[]; unit: string } => ({
    findings: Array.from({ length: random(MOST_FINDINGS) }, () => ({
      proposal: pick(inner),
      rung: 'file',
      weight: 'structure',
      what: pick(inner),
      why: pick(inner),
    })),
    unit: pick(inner),
  });
  test("the answer is found whatever its strings hold and whatever prose surrounds it, the prose's braces included", () => {
    const answers = Array.from({ length: CASES }, answerOfCase);
    const found = answers.map((answer) =>
      lastObject(
        `${pick(before)}${JSON.stringify(answer)}${pick(after)}`,
        answerShapeOf(answer.unit, ['file']),
      ),
    );
    expect(found).toEqual(answers);
  });
  test('an answer cut off inside a string is scanned once to its end, whatever quotes the string escapes, and is no answer', () => {
    const tail = String.raw`"code \"x\" {`;
    const tails = [tail, `${tail}\\`];
    const cut = tails.map((rest) => `{"a": ${rest}`);
    expect(cut.map((text) => text.match(TOKEN))).toEqual(tails.map((rest) => ['{', '"a"', rest]));
    const shape = answerShapeOf('a', ['file']);
    expect(cut.map((text) => lastObject(text, shape))).toEqual([undefined, undefined]);
  });
  test('of several answers the newest is taken, and of several objects none of them one, the newest', () => {
    const shape = answerShapeOf('a', ['file']);
    const answered = ['w1', 'w2'].map((what) => ({
      findings: [{ proposal: 'p', rung: 'file', weight: 'structure', what, why: 'y' }],
      unit: 'a',
    }));
    const said = answered.map((answer) => JSON.stringify(answer)).join('\n');
    expect(lastObject(said, shape)).toEqual(answered[1]);
    expect(lastObject('{"draft": 1} {"draft": 2}', shape)).toEqual({ draft: 2 });
  });
  test("a walker's stream is kept whole across its chunks, a character split between two included", async () => {
    const [bytes, box] = [Buffer.from('aéb'), { tail: '' }];
    const chunks = new ReadableStream<Uint8Array>({
      start: (controller): void => {
        controller.enqueue(bytes.subarray(0, 2));
        controller.enqueue(bytes.subarray(2));
        controller.close();
      },
    });
    await follow(chunks, box, { size: bytes.length });
    expect(box.tail).toBe('aéb');
  });
  test("a walker's stream in a trickle holds twice what is kept at most, and ends as its last characters", async () => {
    const [box, lengths] = [{ tail: '' }, new Set<number>()];
    const onText = (): void => {
      lengths.add(box.tail.length);
    };
    const digits = new Blob(['0123456789']);
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>({
      transform: (chunk, controller): void => {
        for (const at of chunk.keys()) {
          controller.enqueue(chunk.subarray(at, at + 1));
        }
      },
    });
    const fed = digits.stream().pipeTo(writable);
    await Promise.all([fed, follow(readable, box, { onText, size: 2 })]);
    // told of the character past twice as it is cut
    expect([box.tail, Math.max(...lengths)]).toEqual(['89', 2 * 2 + 1]);
  });
  const CHARS = 65_536;
  const STARTS = 512;
  test("the answer is sought in the last 64 KiB and among the last 512 object starts there, and a failure tells the walker's last 400 characters, or that it answered nothing", () => {
    const answer = '{"findings": [], "unit": "a"}';
    const shape = answerShapeOf('a', ['file']);
    const isFoundIn = (stdout: string): boolean => is(lastObject(stdout, shape), shape);
    const found = [answer.padEnd(CHARS), answer + '{"d": 1}'.repeat(STARTS - 1)];
    const missed = [answer.padEnd(CHARS + 1), answer + '{"d": 1}'.repeat(STARTS)];
    expect(found.map((stdout) => isFoundIn(stdout))).toEqual([true, true]);
    expect(missed.map((stdout) => isFoundIn(stdout))).toEqual([false, false]);
    expect(answerOf(' \n', 'a', ['file'])).toEqual({
      error: 'the walker answered nothing: its output cap or its context may be spent',
    });
    const failed = answerOf(`y${'x'.repeat(STARTS)}`, 'a', ['file']);
    expect(JSON.stringify(failed)).toMatch(/\): …x{399}"\}$/u);
  });
  test("a walker's stream that fails uncut is the walk's error, never read as its end", async () => {
    const failing = new ReadableStream<Uint8Array>({
      start: (controller): void => {
        controller.error(new Error('EIO'));
      },
    });
    const { signal } = new AbortController();
    const [read] = await Promise.allSettled([
      follow(failing, { tail: '' }, { cut: signal, size: 1 }),
    ]);
    expect(read).toMatchObject({ reason: new Error('EIO'), status: 'rejected' });
  });
  // a finding whose line in a brief is `length` characters
  const linedOf = (length: number): Finding => {
    const bare = { proposal: '', rung: 'file', what: '', why: '' };
    return { ...bare, proposal: 'x'.repeat(length - earlierLineOf(bare).length) };
  };
  test("an earlier finding past its line of 1,024 is told with its verdict and its reason, itself cut past 512, a duplicate's link first in it: its text is cut, and shown as cut", () => {
    expect(earlierLineOf(linedOf(LINE_CHARS))).toMatch(/^.{1016}x \(open\)$/u);
    const longer = linedOf(LINE_CHARS + 1);
    expect(earlierLineOf(longer)).toMatch(/^- \[file\].{1008}… \(open\)$/u);
    const linked = `duplicate of b.ts #2: ${'r'.repeat(REASON_CHARS)}`;
    const reasons = ['', linked.slice(0, REASON_CHARS), linked];
    const told = reasons.map((reason) => earlierLineOf({ ...longer, reason, verdict: 'reject' }));
    expect(told.map(({ length }) => length)).toEqual(reasons.map(() => LINE_CHARS));
    expect(told[0]).toMatch(/x… \(reject: \)$/u);
    expect(told[1]).toMatch(/x… \(reject: duplicate of b\.ts #2: r{490}\)$/u);
    expect(told[2]).toMatch(/x… \(reject: duplicate of b\.ts #2: r{489}…\)$/u);
  });
  test('a brief lists the earlier findings that fit to the character, a list of 16,384, the rest told by count', () => {
    const whole = linedOf(LINE_CHARS);
    // each line but the last with its newline
    const rest = Array.from({ length: EARLIER_CHARS / LINE_CHARS - 1 }, () =>
      linedOf(LINE_CHARS - 1),
    );
    expect(earlierListOf([whole, ...rest])).toHaveLength(EARLIER_CHARS);
    const older = `- … 1 older cut (${LINE_CHARS} chars)\n- [file] `;
    expect(earlierListOf([whole, whole, ...rest])).toStartWith(older);
    // one character over
    expect(earlierListOf([whole, whole, ...rest.slice(1)])).toStartWith(older);
  });
  test('a brief adds nothing for a unit with no earlier finding or marked file, and under a focus asks for that rung alone', () => {
    const unit: Unit = { digest: '', kind: 'file', marked: [], rungs: ['line', 'file'], unit: 'a' };
    const filledOf = (focus?: string): string =>
      promptOf(unit, '{{earlier}}{{marked}}{{rungs}}', { earlier: [], focus });
    expect(filledOf()).toBe('line | file');
    expect(filledOf('file')).toEndWith(':\n\n- nonefile');
  });
  test("a killed group's pipes are read to their end, and cut a second on when it does not come", async () => {
    const cut = new AbortController();
    const reading = new Promise((resolve) => {
      cut.signal.addEventListener('abort', resolve);
    });
    jest.useFakeTimers();
    const over = readOut(reading, cut);
    jest.advanceTimersByTime(PIPES_MS - 1);
    expect(cut.signal.aborted).toBe(false);
    jest.advanceTimersByTime(1);
    expect(cut.signal.aborted).toBe(true);
    jest.useRealTimers();
    await over;
  });
  test('a brief names the first fifty marked files, the rest counted', () => {
    const paths = Array.from({ length: MARKED_SHOWN + 1 }, (_unused, at) => `v${at}.ts`);
    expect(markedOf(paths.slice(1))).toEndWith(`\n- v${MARKED_SHOWN}.ts`);
    expect(markedOf(paths)).toEndWith('\n- … 1 more, each marked in .gitattributes');
  });
  test("a killed walk blames its oMLX's death before the timeout, and a failed one's blank stdout says nothing", () => {
    const io = { env: {}, now: Date.now, skill: '', stderr: String, stdout: String };
    const [died, timed] = [AbortSignal.abort(), AbortSignal.abort()];
    const context = { died, io, timeout: 1, walker: WALKERS.pi };
    expect(killedOf('SIGKILL', { stderr: 'why\n', timed }, context)).toEqual({
      error: 'pi ended by SIGKILL (its oMLX died): why',
    });
    expect(exitedOf(1, { stderr: 'why\n', stdout: '\n' }, WALKERS.opus)).toEqual({
      error: 'claude exited 1: why',
    });
  });
  test('a watchdog let go refuses to be told a group, which it would never watch', async () => {
    using spawned = spyOn(Bun, 'spawn');
    const watchdog = watchdogFor();
    // of a group of its own, which a kill of the driver's never reaches; asked of it alone: `ps -ax -ww`, which reads every process's arguments, once hung 16 s on a busy machine ⁅measured 2026-12-24⁆
    const pid: unknown = Reflect.get(new Object(spawned.mock.results[0]?.value), 'pid');
    const ps = Bun.spawnSync(['/bin/ps', '-o', 'pgid=', '-p', String(pid)]);
    expect(Number(ps.stdout.toString())).toBe(Number(pid));
    await watchdog[Symbol.asyncDispose]();
    // its shell gone by then
    expect(spawned.mock.results[0]?.value).toHaveProperty('exitCode', 0);
    expect(() => {
      watchdog.add(1);
    }).toThrow(/^the run's watchdog is let go, yet told \+ 1$/u);
  });
  test("a watchdog gone before the driver's end of its pipe reads closed was let go, never lost", async () => {
    const { spawn } = Bun;
    using spawned = spyOn(Bun, 'spawn').mockImplementationOnce(() => {
      const child = spawn(['/bin/sh', '-c', 'read -r _'], { stdin: 'pipe' });
      const { exited, stdin } = child;
      const end = async (): Promise<void> => {
        await stdin.end();
        await exited;
      };
      return Object.defineProperty(child, 'stdin', { value: { end } });
    });
    const watchdog = watchdogFor();
    expect(spawned).toHaveBeenCalledTimes(1);
    await watchdog[Symbol.asyncDispose]();
    expect(watchdog.lost.aborted).toBe(false);
  });
  test('a watchdog whose shell ends by itself is lost, its exit code told', async () => {
    const { spawn } = Bun;
    using spawned = spyOn(Bun, 'spawn').mockImplementationOnce(() =>
      spawn(['/bin/sh', '-c', 'exit 3'], { stdin: 'pipe' }),
    );
    await using watchdog = watchdogFor();
    expect(spawned).toHaveBeenCalledTimes(1);
    const why = await new Promise((resolve) => {
      watchdog.lost.addEventListener('abort', () => {
        resolve(watchdog.lost.reason);
      });
    });
    expect(why).toContain(' died mid-run (exit 3): stopped,');
  });
}

export {
  type Asked,
  LEVELS,
  type Level,
  WALKERS,
  WALKER_NAMES,
  WINDOW,
  type Walked,
  type Watchdog,
  allowedOf,
  answerOf,
  exitedOf,
  follow,
  killGroup,
  killedOf,
  promptOf,
  readOut,
  tryParse,
  watchdogFor,
};
