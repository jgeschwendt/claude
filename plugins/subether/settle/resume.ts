// An ended session, resumed in the background until it ends again, to fix the errors it left open.
import { type Infer, optional, parse, string } from 'verax';
import { loose } from '#loose';

const fs = process.getBuiltinModule('node:fs');

/**
what settle reads of its process and its limits: `answers`, the milliseconds a command that only answers may take;
`bin`, the folder of `claude` and `nociceptor`; `leaves`, the milliseconds a session may take to end; `model`, the one a
session is resumed on; `runs`, the milliseconds it may run; `state`, settle's own folder
*/
type World = {
  answers: number;
  bin: string;
  environment: Record<string, string | undefined>;
  home: string;
  leaves: number;
  model: string;
  runs: number;
  state: string;
};

const BACKGROUND = 'it is a background session, and those are not resumed';
/**
the dollars past which a resumed session starts no new response, so it may spend a little more
*/
const BUDGET = 5;
/**
the sessions settle resumes in any 24 hours, at most
*/
const DAILY = 5;
const DAY = 86_400_000;
/**
what the record of a session that /forget erased holds, written by skills/end/session.ts
*/
const ERASED = 'erased';
/**
the milliseconds a session's record is kept, and so the least between two resumes of one: 90 days
*/
const KEPT = 7_776_000_000;
const MINUTE = 60_000;
const SECOND = 1000;
/**
the bytes read of what a resumed session printed, at its end: more than WORDS characters take
*/
const TAIL = 4096;
/**
runs what follows the seconds, and ends it then: the kernel's alarm outlives both settle and the exec
*/
const TIMER = String.raw`alarm shift; exec @ARGV or die "$ARGV[0]: $!\n"`;
/**
the characters of a resumed session's last words that a reason holds
*/
const WORDS = 500;

const lineShape = loose('line', { cwd: optional(string()), sessionKind: optional(string()) });

const promptOf = (
  id: string,
): string => `You were resumed in the background, with nobody watching, because this session ended with errors open in nociceptor. \`cd / && nociceptor open loop:${id} --json\` prints each. For every one:
- fix its cause, see the fix work, then \`nociceptor mark loop:${id} <id> resolved --because '<cause> · <rail>'\`, the rail what now prevents it;
- or, if you cannot, hand it to the person: \`nociceptor raise loop:${id} <id> --because '<why>'\`.
Then stop. Start nothing else, and take up nothing this session had left undone.`;

/**
one line of a transcript, none for one torn by a kill or of another form
*/
const lineOf = (text: string): Infer<typeof lineShape>[] => {
  try {
    const line: unknown = JSON.parse(text);
    return [parse(line, lineShape)];
  } catch {
    return [];
  }
};

const commandOf = ({ bin, leaves, model, runs }: World, id: string): string[] => {
  const seconds = Math.ceil((runs + leaves) / SECOND);
  const flags = `--model ${model} --permission-mode auto --max-budget-usd ${BUDGET}`;
  const claude = [`${bin}/claude`, '-p', '--resume', id, ...flags.split(' '), promptOf(id)];
  return ['/usr/bin/perl', '-e', TIMER, String(seconds), ...claude];
};

/**
the last words in the open file `out`
*/
const wordsOf = (out: number): string => {
  const tail = Buffer.alloc(TAIL);
  const from = Math.max(0, fs.fstatSync(out).size - TAIL);
  const bytes = fs.readSync(out, tail, 0, TAIL, from);
  return tail.toString('utf8', 0, bytes).trim().slice(-WORDS);
};

/**
the resumed session's exit and last words, once it has ended or been stopped
*/
const run = async (world: World, id: string, cwd: string): Promise<string> => {
  const path = `${world.state}/settle.out`;
  const out = fs.openSync(path, 'w+');
  try {
    // open here and in that session alone: its words stay nowhere, and reach no other's reason, however settle ends
    fs.rmSync(path);
    const child = Bun.spawn(commandOf(world, id), {
      cwd,
      // in a session of its own: a Ctrl+C at the terminal settle was started from is not meant for it
      detached: true,
      env: world.environment,
      stdio: ['ignore', out, out],
      timeout: world.runs,
    });
    const code = await child.exited;
    return `claude exited ${code}, its last words: ${wordsOf(out)}`;
  } finally {
    fs.closeSync(out);
  }
};

/**
how many sessions settle resumed in the last 24 hours; a record past its time is removed
*/
const resumedOf = (settled: string): number =>
  fs.readdirSync(settled).filter((name) => {
    const record = `${settled}/${name}`;
    const age = Date.now() - fs.statSync(record).mtimeMs;
    if (age > KEPT) {
      fs.rmSync(record);
    }
    return age < DAY && fs.readFileSync(record, 'utf8') !== ERASED;
  }).length;

/**
the last line of the session `id`'s transcript that names the folder it was in
*/
const lastOf = async (home: string, id: string): Promise<Infer<typeof lineShape> | undefined> => {
  const glob = new Bun.Glob(`.claude/projects/*/${id}.jsonl`);
  const [path] = glob.scanSync({ absolute: true, cwd: home });
  if (path === undefined) {
    throw new Error('~/.claude/projects has no transcript of it');
  }
  const text = await Bun.file(path).text();
  const lines = text.split('\n').flatMap((line) => lineOf(line));
  return lines.findLast(({ cwd }) => cwd !== undefined);
};

/**
why the records keep the session of `record` from being resumed, if they do
*/
const refusalOf = ({ state }: World, record: string): string | undefined => {
  if (fs.existsSync(record)) {
    return fs.readFileSync(record, 'utf8') === ERASED
      ? 'it was erased by /forget, so it was not resumed'
      : 'it was resumed for its errors once before';
  }
  return resumedOf(`${state}/settled`) < DAILY
    ? undefined
    : `it was not resumed: ${DAILY} sessions were in the last 24 h, the most settle resumes`;
};

/**
resumes the session `id`, unless it has a record or ran in the background; why what is open after is. Its record is written first: without one it is not resumed
*/
const resume = async (world: World, id: string): Promise<string> => {
  const record = `${world.state}/settled/${id.toLowerCase()}`;
  const refusal = refusalOf(world, record);
  if (refusal !== undefined) {
    return refusal;
  }
  const { cwd = '', sessionKind } = (await lastOf(world.home, id)) ?? {};
  // one that `claude rm` took off the list
  if (sessionKind === 'bg') {
    return BACKGROUND;
  }
  fs.accessSync(cwd);
  fs.writeFileSync(record, 'resumed', { flag: 'wx' });
  return `it was resumed once in the background, for about $${BUDGET} and ${world.runs / MINUTE} min at most, and left this open; ${await run(world, id, cwd)}`;
};

export { BACKGROUND, type World, resume };
