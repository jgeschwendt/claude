/**
The Bash guard: the command line split into words as Bash would, each simple command's argv judged against the house
rules. It stops a habit, not a disguise: what it does not see is listed in ../docs/index.html#guards, and a construct joins
it only on a real command it misread. What it cannot read it denies, by returning a reason, never by throwing. The
`tool.call` hooks deny a Bash command it judges, and an Edit/Write to a `.yml` path, marking each denial in sandman's ledger
*/
import type { CatchHandler, EngineInterface, MatchedHook, ToolCallResult } from 'claude-code';
import { field, mark } from './sandman.ts';

/**
Bash commands the house rules forbid, by guard, each with the rule that forbids it
*/
const DENY = {
  checkout:
    'never mutate to inspect — `git checkout --`/`.`/`-f`/`<rev> <path>`/`--ours`/`--pathspec-from-file`, `git switch -f`, a worktree `git restore` and `git read-tree -u`/`--reset` discard every uncommitted change to the path, co-resident work included; undo your own edit by re-editing',
  clean: 'never mutate to inspect — `git clean` deletes untracked files, co-resident work included',
  deep: 'the guard cannot read a command nested this deep — split it into plain commands',
  force:
    'never force-push — push a new branch or a new commit, or lease the exact commit you replace: --force-with-lease=<ref>:<sha>',
  inplace:
    "edit files with Edit or Write, never `sed -i` or `perl -i` — an in-place rewrite skips the diff he reviews and the tool log's record of the change",
  kickstart:
    'never `launchctl kickstart -k` — it keeps the launch constraint of the binary it replaces and can strand the job at exit 78: `launchctl bootout <domain>/<label>`, wait until `launchctl print <domain>/<label>` fails, then `launchctl bootstrap <domain> <plist>`',
  pkill:
    "pkill -f matches every process's full argv — kill by resolved PID: `lsof -ti :<port>` or `pgrep -x <name>`, inspect, then `kill <pid>`",
  poll: 'never wait in the foreground — a loop that sleeps until a condition holds, or a `caffeinate -t`/`-w` with no command to run, runs with run_in_background (it notifies you when it exits) or as a Monitor',
  reset:
    'never mutate to inspect — `git reset --hard` discards the working tree; commit, or fast-forward with `git update-ref`',
  stash:
    'never `git stash` — the stash stack is shared across worktrees and sessions; set work aside with a WIP commit',
} as const;

type Guard = keyof typeof DENY;

/**
what a word is read as: a word of the command, a redirection's target, or `<<`'s (`<<-`'s) delimiter
*/
type Target = '' | 'file' | 'heredoc' | 'stripped';

/**
one open group's reading: the command being built in it and how its next character reads
*/
type Group = {
  argv: string[];
  /**
  what ends it: `)`, a backtick, or nothing at the top
  */
  ender: '' | ')' | '`';
  /**
  inside `"…"`
  */
  isDq: boolean;
  /**
  the current word has a quoted part
  */
  isQuoted: boolean;
  /**
  subshells open inside it
  */
  parens: number;
  target: Target;
  /**
  undefined between words
  */
  word: string | undefined;
};

/**
a heredoc awaiting its body, read at the next newline
*/
type Heredoc = {
  delimiter: string;
  isStripped: boolean;
};

/**
one command line's tokenizing
*/
type Scan = {
  /**
  the groups enclosing the open one
  */
  frames: Group[];
  group: Group;
  heredocs: Heredoc[];
  /**
  the commands a lone `&` ends, which the line does not wait for
  */
  jobs: WeakSet<string[]>;
  out: string[][];
  source: string;
};

/**
an option grammar: the short options that take a value, and the long ones
*/
type Grammar = {
  long: readonly string[];
  takes: string;
};

/**
words that only open a statement; `function` also takes the name after it
*/
const KEYWORDS = new Set([
  '!',
  'coproc',
  'do',
  'elif',
  'else',
  'function',
  'if',
  'then',
  'until',
  'while',
  '{',
  '}',
]);
/**
a wrapper's positional words before the command it runs (`timeout 5`, `script -q <file>`)
*/
const LEADS: Readonly<Record<string, number>> = { gtimeout: 1, script: 1, timeout: 1 };
/**
how deep a command string may nest in another (`sh -c`, `find -exec`)
*/
const NEST = 16;
/**
how deep a group may nest in a line, four times NEST
*/
const GROUPS = 64;
/**
the longest redirection operator, `<<<`
*/
const OPERATOR_LENGTH = 3;
/**
commands that run the argv after their options, each with its short options that take a value
*/
const WRAPPERS: Readonly<Record<string, string>> = {
  builtin: '',
  caffeinate: 'tw',
  command: '',
  doas: 'Cu',
  env: 'CLPSUu',
  exec: 'a',
  gtimeout: 'ks',
  nice: 'n',
  nocorrect: '',
  noglob: '',
  nohup: '',
  parallel: 'j',
  script: 'Ft',
  stdbuf: 'eio',
  sudo: 'CDghpRrTtUu',
  time: 'fo',
  timeout: 'ks',
  watch: 'n',
  xargs: 'adEIJLnPRSs',
  xcrun: '',
};

const ASSIGNMENT = /^[A-Za-z_]\w*\+?=/u;
const BLANKS = ' \t\r';
const CAFFEINATE_WAIT = /^-[^-tw]*[tw]/u;
const CHECKOUT_FLAG = /^--(?:f\w*|ours|theirs|pathspec-fr[\w-]*(?:=.*)?)$|^-[^-bB]*f/su;
const CHECKOUT_PATH = /^\.|^:\/?$|\/$|[*?[]/u;
const CLEAN_DRY = /^--d|^-[^-e]*n/u;
const COMMAND = /^command$/iu;
const DIGITS = /^\d+$/u;
const DQ_ESCAPES = '$`"\\\n';
const EXEC = /^-(?:exec|ok)(?:dir)?$/u;
const FORCE = /^--forc(?:e(?:-w[\w-]*)?)?(?:=|$)|^-[^-o]*f/u;
const GIT_VALUED =
  /^(?:-[Cc]|--(?:attr-source|config-env|git-dir|namespace|super-prefix|work-tree))$/u;
const HARD = /^--ha(?:rd?)?(?:=|$)/u;
const INDEX_FORCE = /^--f|^-[^-]*f/u;
const KICKSTART_KILL = /^-[^-]*k/u;
const LEASED = /^--force-with-lease=[^:]+:[\da-f]{7,40}$/u;
const LEADING_TABS = /^\t+/u;
/**
how a statement's leading word moves the loop depth: a loop opens, `done` closes it
*/
const LOOP_STEP = new Map([
  ['done', -1],
  ['for', 1],
  ['select', 1],
  ['until', 1],
  ['while', 1],
]);
const NAMES_ONLY = /^-[^-]*[vV]/u;
const NOTHING = /^$/u;
const OPERATOR = /^(?:<<<|<<-?|[<>&|]+)/u;
const OPERATORS = ';&|()';
const PERL_INPLACE = /^-[^-CDEFIMVdemx]*i/u;
const PKILL_FULL = /^--full$|^-[^-FGgJPstUu]*f/u;
const READ_TREE = /^--res|^-[^-]*u/u;
const RESTORE_STAGED = /^--st|^-[^-s]*S/u;
const RESTORE_WORKTREE = /^--w|^-[^-s]*W/u;
const SED_INPLACE = /^--i|^-[^-efl]*i/u;
const SHELL = /^(?:ba|da|fi|k|z)?sh$/u;
const SHELL_COMMAND = /^-[^-]*c/u;
const STASH_READS = /^(?:list|show)$/u;
const SWITCH_FORCE = /^--(?:di[\w-]*|force)$|^-[^-cC]*f/u;
const TARGETS = new Map<string, Target>([
  ['<<', 'heredoc'],
  ['<<-', 'stripped'],
]);
const TOOL = /^(?:x|exec)$/u;

/**
the option grammars: `mise`'s, and those of the Git subcommands, `perl`, `pkill` and `sed` the guard reads
*/
const CHECKOUT: Grammar = { long: ['--orphan'], takes: 'bB' };
const CHECKOUT_INDEX: Grammar = { long: ['--prefix'], takes: '' };
const CLEAN: Grammar = { long: ['--exclude'], takes: 'e' };
const MISE: Grammar = { long: [], takes: 'CEj' };
const PERL: Grammar = { long: [], takes: 'eE' };
const PKILL: Grammar = { long: [], takes: 'FGgJPstUu' };
const PUSH: Grammar = { long: ['--push-option', '--repo'], takes: 'o' };
const READ: Grammar = { long: [], takes: '' };
const RESTORE: Grammar = { long: ['--source'], takes: 's' };
const SED: Grammar = { long: ['--expression', '--file', '--line-length'], takes: 'efl' };
const SWITCH: Grammar = { long: [], takes: 'cC' };

const basename = (word: string): string => word.slice(word.lastIndexOf('/') + 1).toLowerCase();

/**
the end of the line at `from`: its newline's index, or the end
*/
const lineEnd = (source: string, from: number): number => {
  const at = source.indexOf('\n', from);
  return at === -1 ? source.length : at;
};

/**
where a heredoc's delimiter line starts, from its body's start `from`, or past the end
*/
const delimiterLine = (source: string, from: number, heredoc: Heredoc): number => {
  let at = from;
  while (at < source.length) {
    const eol = lineEnd(source, at);
    const line = source.slice(at, eol).replace(heredoc.isStripped ? LEADING_TABS : NOTHING, '');
    if (line === heredoc.delimiter) {
      return at;
    }
    at = eol + 1;
  }
  return at;
};

const fresh = (ender: Group['ender']): Group => ({
  argv: [],
  ender,
  isDq: false,
  isQuoted: false,
  parens: 0,
  target: '',
  word: undefined,
});

const add = (scan: Scan, text: string): void => {
  scan.group.word = (scan.group.word ?? '') + text;
};

/**
Ends the current word: a heredoc's delimiter, a redirection's target (dropped), or the command's next word.
*/
const end = (scan: Scan): void => {
  const { group } = scan;
  const { target, word } = group;
  if (word === undefined) {
    return;
  }
  if (target === 'heredoc' || target === 'stripped') {
    scan.heredocs.push({ delimiter: word, isStripped: target === 'stripped' });
  } else if (target === '') {
    group.argv.push(word);
  }
  group.target = '';
  group.isQuoted = false;
  group.word = undefined;
};

const flush = (scan: Scan): void => {
  end(scan);
  if (scan.group.argv.length > 0) {
    scan.out.push(scan.group.argv);
  }
  scan.group.argv = [];
};

const open = (scan: Scan, by: Group['ender']): void => {
  if (scan.frames.length > GROUPS) {
    throw new RangeError('nested too deep');
  }
  scan.frames.push({ ...scan.group, word: scan.group.word ?? '' });
  scan.group = fresh(by);
};

/**
Closes the open group; its word in the enclosing command keeps a NUL in its place.
*/
const shut = (scan: Scan): void => {
  flush(scan);
  const prior = scan.frames.pop() ?? scan.group;
  scan.group = { ...prior, word: `${prior.word ?? ''}\0` };
};

/**
A backslash: the next character, quoted (in `"…"`, only before one of `` $`"\ `` and a newline).
*/
const escape = (scan: Scan, index: number): number | undefined => {
  if (scan.source[index] !== '\\') {
    return undefined;
  }
  const next = scan.source[index + 1];
  scan.group.isQuoted = true;
  if (scan.group.isDq && (next === undefined || !DQ_ESCAPES.includes(next))) {
    add(scan, '\\');
    return index;
  }
  if (next !== '\n') {
    add(scan, next ?? '');
  }
  return index + 1;
};

const backtick = (scan: Scan, index: number): number | undefined => {
  if (scan.source[index] !== '`') {
    return undefined;
  }
  if (scan.group.ender === '`' && !scan.group.isDq) {
    shut(scan);
  } else {
    open(scan, '`');
  }
  return index;
};

/**
`$(…)` opens a group, in `"…"` too
*/
const dollar = (scan: Scan, index: number): number | undefined => {
  if (scan.source[index] !== '$' || scan.source[index + 1] !== '(') {
    return undefined;
  }
  open(scan, ')');
  return index + 1;
};

/**
Inside `"…"`, every character is the word's but the closing quote
*/
const doubled = (scan: Scan, index: number): number | undefined => {
  if (!scan.group.isDq) {
    return undefined;
  }
  const char = scan.source.charAt(index);
  if (char === '"') {
    scan.group.isDq = false;
  } else {
    add(scan, char);
  }
  return index;
};

const opening = (scan: Scan, index: number): number | undefined => {
  if (scan.source[index] !== '"') {
    return undefined;
  }
  scan.group.isDq = true;
  scan.group.isQuoted = true;
  add(scan, '');
  return index;
};

const single = (scan: Scan, index: number): number | undefined => {
  if (scan.source[index] !== "'") {
    return undefined;
  }
  const at = scan.source.indexOf("'", index + 1);
  const close = at === -1 ? scan.source.length : at;
  add(scan, scan.source.slice(index + 1, close));
  scan.group.isQuoted = true;
  return close;
};

/**
`<(…)` and `>(…)` open a group
*/
const substitution = (scan: Scan, index: number): number | undefined => {
  const char = scan.source.charAt(index);
  if ((char !== '<' && char !== '>') || scan.source[index + 1] !== '(') {
    return undefined;
  }
  end(scan);
  open(scan, ')');
  return index + 1;
};

/**
A redirection's fd (an unquoted number before it) is no word
*/
const dropFd = (group: Group): void => {
  if (group.word !== undefined && !group.isQuoted && DIGITS.test(group.word)) {
    group.word = undefined;
  }
};

/**
a redirection drops its fd and target; `<<` reads a heredoc
*/
const redirect = (scan: Scan, index: number): number | undefined => {
  const char = scan.source.charAt(index);
  if (char !== '<' && char !== '>' && (char !== '&' || scan.source[index + 1] !== '>')) {
    return undefined;
  }
  dropFd(scan.group);
  end(scan);
  const operator = OPERATOR.exec(scan.source.slice(index, index + OPERATOR_LENGTH))?.[0] ?? char;
  scan.group.target = TARGETS.get(operator) ?? 'file';
  return index + operator.length - 1;
};

/**
a `#` comment ends the line; a blank ends the word
*/
const blank = (scan: Scan, index: number): number | undefined => {
  const char = scan.source.charAt(index);
  if (char === '#' && scan.group.word === undefined) {
    return lineEnd(scan.source, index) - 1;
  }
  if (BLANKS.includes(char)) {
    end(scan);
    return index;
  }
  return undefined;
};

/**
`(` and `)` in a `$(…)`: a subshell opens or closes, else the group closes
*/
const subshell = (scan: Scan, index: number): number | undefined => {
  const char = scan.source.charAt(index);
  const { group } = scan;
  if ((char !== '(' && char !== ')') || group.ender !== ')') {
    return undefined;
  }
  if (char === ')' && group.parens === 0) {
    shut(scan);
  } else {
    group.parens += char === '(' ? 1 : -1;
    flush(scan);
  }
  return index;
};

/**
A newline ends the command, and passes over the bodies of the heredocs it opened
*/
const newline = (scan: Scan, index: number): number | undefined => {
  if (scan.source[index] !== '\n') {
    return undefined;
  }
  flush(scan);
  // where the next body starts
  let body = index + 1;
  for (const heredoc of scan.heredocs.splice(0)) {
    body = lineEnd(scan.source, delimiterLine(scan.source, body, heredoc)) + 1;
  }
  return body - 1;
};

const plain = (scan: Scan, index: number): number => {
  const char = scan.source.charAt(index);
  if (OPERATORS.includes(char)) {
    if (char === '&' && scan.source[index + 1] !== '&') {
      scan.jobs.add(scan.group.argv);
    }
    flush(scan);
  } else {
    add(scan, char);
  }
  return index;
};

/**
reads the character at `index`, and resolves to the index of the last it consumed
*/
const step = (scan: Scan, index: number): number =>
  escape(scan, index) ??
  dollar(scan, index) ??
  backtick(scan, index) ??
  doubled(scan, index) ??
  opening(scan, index) ??
  single(scan, index) ??
  substitution(scan, index) ??
  redirect(scan, index) ??
  blank(scan, index) ??
  subshell(scan, index) ??
  newline(scan, index) ??
  plain(scan, index);

/**
Splits a Bash command line into the argv of every simple command it runs, each word after quote removal: a `$(…)`,
backtick or `<(…)` group is a command of its own (its word keeps a NUL in its place), a redirection and its target
drop out, a heredoc's body is skipped, a `#` comment ends the line. One pass, no backtracking; an unclosed quote or
group runs to the end. `jobs` gains the commands a lone `&` ends.
*/
const commands = (source: string, jobs: Scan['jobs']): string[][] => {
  const scan: Scan = { frames: [], group: fresh(''), heredocs: [], jobs, out: [], source };
  for (let index = 0; index < source.length; index += 1) {
    index = step(scan, index);
  }
  while (scan.frames.length > 0) {
    shut(scan);
  }
  flush(scan);
  return scan.out;
};

/**
Whether option word `word` takes the next word as its value: a long one in `long`, or a short cluster ending in a
letter of `takes`.
*/
const isValued = (word: string, { long, takes }: Grammar): boolean => {
  if (word.startsWith('--')) {
    return long.includes(word);
  }
  const cluster = new RegExp(`^-[^-${takes}]*[${takes}]$`, 'u');
  return takes !== '' && cluster.test(word);
};

/**
the index past a wrapper's options from `from`, a value skipped, `--` consumed
*/
const optionsEnd = (argv: readonly string[], from: number, grammar: Grammar): number => {
  let at = from;
  for (let word = argv[at]; word !== '-' && word?.startsWith('-') === true; word = argv[at]) {
    if (word === '--') {
      return at + 1;
    }
    at += isValued(word, grammar) ? 2 : 1;
  }
  return at;
};

type Parts = { flags: string[]; isDd: boolean; pos: string[] };

/**
One argument into `parts`; resolves to how many words after it it takes as its value
*/
const sort = (parts: Parts, word: string, grammar: Grammar): number => {
  if (word === '-' || parts.isDd || !word.startsWith('-')) {
    parts.pos.push(word);
    return 0;
  }
  if (word === '--') {
    parts.isDd = true;
    return 0;
  }
  parts.flags.push(word);
  return isValued(word, grammar) ? 1 : 0;
};

/**
Splits arguments, options anywhere, into option words (`--` excluded) and positionals, a value skipped.
*/
const split = (words: readonly string[], grammar: Grammar): Parts => {
  const parts: Parts = { flags: [], isDd: false, pos: [] };
  for (let at = 0; at < words.length; at += 1) {
    at += sort(parts, words[at] ?? '', grammar);
  }
  return parts;
};

const hasFlag = (words: readonly string[], grammar: Grammar, pattern: RegExp): boolean =>
  split(words, grammar).flags.some((word) => pattern.test(word));

/**
The index of the command a wrapper or `mise x`/`exec` runs, past its options (`sudo -u me`, `mise x -C /r --`,
`timeout 5`); undefined when `name` is neither
*/
const wrapped = (argv: readonly string[], at: number, name: string): number | undefined => {
  if (name === 'mise') {
    const tool = optionsEnd(argv, at + 1, MISE);
    return TOOL.test(argv[tool] ?? '') ? optionsEnd(argv, tool + 1, MISE) : undefined;
  }
  if (!Object.hasOwn(WRAPPERS, name)) {
    return undefined;
  }
  const next = optionsEnd(argv, at + 1, { long: [], takes: WRAPPERS[name] ?? '' });
  return next + (Object.hasOwn(LEADS, name) ? (LEADS[name] ?? 0) : 0);
};

/**
the index past a `find -exec` command, at its `;` or `+`, or the end
*/
const execEnd = (argv: readonly string[], from: number): number => {
  let stop = from;
  while (stop < argv.length && argv[stop] !== ';' && argv[stop] !== '+') {
    stop += 1;
  }
  return stop;
};

/**
where the Git subcommand starts, past its global options
*/
const gitStart = (words: readonly string[]): number => {
  let at = 0;
  for (let word = words[at]; word?.startsWith('-') === true; word = words[at]) {
    at += GIT_VALUED.test(word) ? 2 : 1;
  }
  return at;
};

const checkout = (rest: readonly string[]): Guard | undefined => {
  const { flags, pos } = split(rest, CHECKOUT);
  const isTripped =
    pos.length > 1 ||
    rest.includes('--') ||
    CHECKOUT_PATH.test(pos[0] ?? '') ||
    flags.some((word) => CHECKOUT_FLAG.test(word));
  return isTripped ? 'checkout' : undefined;
};

const push = (rest: readonly string[]): Guard | undefined => {
  const { flags, pos } = split(rest, PUSH);
  // a lease naming the sha it replaces cannot overwrite a commit the pusher has not seen (2026-11-20: publishing
  // the day's amended sync commit)
  const isForced = flags.some((word) => FORCE.test(word) && !LEASED.test(word));
  return isForced || pos.some((word) => word.startsWith('+')) ? 'force' : undefined;
};

/**
each Git subcommand's guard, by its arguments after the subcommand
*/
const SUBCOMMANDS = new Map<string, (rest: readonly string[]) => Guard | undefined>([
  ['checkout', checkout],
  [
    'checkout-index',
    (rest): Guard | undefined =>
      hasFlag(rest, CHECKOUT_INDEX, INDEX_FORCE) &&
      rest.every((word) => !word.startsWith('--prefix'))
        ? 'checkout'
        : undefined,
  ],
  ['clean', (rest): Guard | undefined => (hasFlag(rest, CLEAN, CLEAN_DRY) ? undefined : 'clean')],
  ['push', push],
  [
    'read-tree',
    (rest): Guard | undefined => (hasFlag(rest, READ, READ_TREE) ? 'checkout' : undefined),
  ],
  [
    'reset',
    (rest): Guard | undefined => (rest.some((word) => HARD.test(word)) ? 'reset' : undefined),
  ],
  [
    'restore',
    (rest): Guard | undefined =>
      hasFlag(rest, RESTORE, RESTORE_WORKTREE) || !hasFlag(rest, RESTORE, RESTORE_STAGED)
        ? 'checkout'
        : undefined,
  ],
  ['stash', (rest): Guard | undefined => (STASH_READS.test(rest[0] ?? '') ? undefined : 'stash')],
  [
    'switch',
    (rest): Guard | undefined => (hasFlag(rest, SWITCH, SWITCH_FORCE) ? 'checkout' : undefined),
  ],
]);

const git = (words: readonly string[]): Guard | undefined => {
  const [sub = '', ...rest] = words.slice(gitStart(words));
  if (rest[0] === '-h' || rest[0] === '--help') {
    return undefined;
  }
  return SUBCOMMANDS.get(sub)?.(rest);
};

/**
the commands judged by their arguments, each with its guard
*/
const JUDGED = new Map<string, (words: readonly string[]) => Guard | undefined>([
  ['git', git],
  [
    'launchctl',
    ([sub, ...rest]): Guard | undefined =>
      sub === 'kickstart' && hasFlag(rest, READ, KICKSTART_KILL) ? 'kickstart' : undefined,
  ],
  [
    // its switches end at the script or `--`; any word after is the script's
    'perl',
    (words): Guard | undefined =>
      hasFlag(words.slice(0, optionsEnd(words, 0, PERL)), PERL, PERL_INPLACE)
        ? 'inplace'
        : undefined,
  ],
  [
    'pkill',
    (words): Guard | undefined => (hasFlag(words, PKILL, PKILL_FULL) ? 'pkill' : undefined),
  ],
  ['sed', (words): Guard | undefined => (hasFlag(words, SED, SED_INPLACE) ? 'inplace' : undefined)],
]);

/**
Where the next word to judge is, past a `VAR=value` word, a keyword (`function` with its name) or a wrapper with its
options; past the end after `command -v`, which only names; undefined when the word at `at` is the command
*/
const advance = (argv: readonly string[], at: number, word: string): number | undefined => {
  if (ASSIGNMENT.test(word)) {
    return at + 1;
  }
  if (COMMAND.test(word) && NAMES_ONLY.test(argv[at + 1] ?? '')) {
    return argv.length;
  }
  if (KEYWORDS.has(word)) {
    return at + (word === 'function' ? 2 : 1);
  }
  return wrapped(argv, at, basename(word));
};

/**
how far a statement's leading keywords move the loop depth
*/
const loopStep = (argv: readonly string[]): number => {
  let moved = 0;
  for (const word of argv) {
    if (!KEYWORDS.has(word) && !LOOP_STEP.has(word)) {
      return moved;
    }
    moved += LOOP_STEP.get(word) ?? 0;
  }
  return moved;
};

/**
One reading of a command line, the depth its nested commands have reached (past NEST levels a read throws, and
`decide` denies) and the loops open around the command it judges; `isBackground` when the call runs in the background
*/
class Reader {
  private depth = 0;
  private readonly isBackground: boolean;
  private readonly jobs = new WeakSet<string[]>();
  private loops = 0;

  public constructor(isBackground: boolean) {
    this.isBackground = isBackground;
  }

  /**
  The first guard any command in a Bash command line trips, each judged inside the loops its statement's leading keywords leave open; a line read through leaves the depth it found.
  */
  public verdict(source: string): Guard | undefined {
    const { loops } = this;
    for (const argv of commands(source, this.jobs)) {
      this.loops += loopStep(argv);
      const found = this.judge(argv);
      if (found !== undefined) {
        return found;
      }
    }
    this.loops = loops;
    return undefined;
  }

  /**
  the guard the command at `at` trips: a `sh -c` or `find -exec` reads on, a foreground `sleep` in a loop polls,
  `git`, `launchctl`, `perl`, `pkill` and `sed` judge
  */
  private command(argv: readonly string[], at: number): Guard | undefined {
    const name = basename(argv[at] ?? '');
    if (SHELL.test(name)) {
      return this.shell(argv, at);
    }
    const found = name === 'find' ? this.found(argv, at) : this.poll(name);
    if (found !== undefined) {
      return found;
    }
    return JUDGED.get(name)?.(argv.slice(at + 1));
  }

  /**
  the guard a `find`'s `-exec`/`-ok` commands trip
  */
  private found(argv: readonly string[], at: number): Guard | undefined {
    for (let next = at + 1; next < argv.length; next += 1) {
      if (!EXEC.test(argv[next] ?? '')) {
        continue;
      }
      const stop = execEnd(argv, next + 1);
      const found = this.judged(argv.slice(next + 1, stop));
      if (found !== undefined) {
        return found;
      }
      next = stop;
    }
    return undefined;
  }

  /**
  `poll` for a command ending at the word at `at` that is a `caffeinate -t`/`-w` the call waits for
  */
  private idle(argv: string[], at: number): Guard | undefined {
    const isWait =
      !this.isBackground &&
      !this.jobs.has(argv) &&
      basename(argv[at] ?? '') === 'caffeinate' &&
      argv.slice(at + 1).some((word) => CAFFEINATE_WAIT.test(word));
    return isWait ? 'poll' : undefined;
  }

  /**
  The guard one command's argv trips: past `VAR=value` words, keywords and wrappers with their options, the command
  word matched by basename (a case-insensitive filesystem runs `GIT` as Git).
  */
  private judge(argv: string[]): Guard | undefined {
    let at = 0;
    for (let word = argv[at]; word !== undefined; word = argv[at]) {
      const past = advance(argv, at, word);
      if (past === undefined || past >= argv.length) {
        return past === undefined ? this.command(argv, at) : this.idle(argv, at);
      }
      at = past;
    }
    return undefined;
  }

  private judged(argv: string[]): Guard | undefined {
    return this.nested(() => this.judge(argv));
  }

  /**
  Reads one level deeper into a nested command; past NEST levels it throws.
  */
  private nested<T>(read: () => T): T {
    if (this.depth >= NEST) {
      throw new RangeError('nested too deep');
    }
    this.depth += 1;
    try {
      return read();
    } finally {
      this.depth -= 1;
    }
  }

  /**
  `poll` for a `sleep` inside a loop, unless the call runs in the background
  */
  private poll(name: string): Guard | undefined {
    return name === 'sleep' && this.loops > 0 && !this.isBackground ? 'poll' : undefined;
  }

  /**
  `sh -c`'s string (bash, dash, fish, ksh, zsh too), read as a command line; a shell running a file passes
  */
  private shell(argv: readonly string[], at: number): Guard | undefined {
    const flag = argv.findIndex((word, next) => next > at && SHELL_COMMAND.test(word));
    return flag === -1 ? undefined : this.nested(() => this.verdict(argv[flag + 1] ?? ''));
  }
}

const verdict = (command: string, isBackground: boolean): Guard | undefined => {
  const reader = new Reader(isBackground);
  return reader.verdict(command);
};

/**
`isBackground` when the call runs with `run_in_background`, where a loop may sleep
*/
type Call = { isBackground?: boolean };
/**
The house rule a Bash command line breaks, as the reason to deny it; what the guard cannot read it cannot pass
*/
const decide = (command: string, { isBackground = false }: Call = {}): string | undefined => {
  let guard: Guard | undefined = 'deep';
  try {
    guard = verdict(command, isBackground);
  } catch {
    // nested past the limits, or unreadable
  }
  return guard === undefined ? undefined : DENY[guard];
};

/**
how much of the denied command or path the mark's rationale carries
*/
const RATIONALE = 200;
const YML = /\.yml$/iu;
const YML_RULE = 'YAML files end in `.yaml`, never `.yml` — rename on touch';

/**
A rejection's message, else its text
*/
const messageOf = (error: unknown): string => {
  const message = field(error, 'message');
  return typeof message === 'string' ? message : String(error);
};

/**
The deny of a `tool` call the guard failed on before it passed the call on, marked with the same text; a failed mark
is one log line
*/
const unread = async ($: EngineInterface, tool: string, why: string): Promise<ToolCallResult> => {
  const text = `subether: the guard could not read this call (${why.split('\n', 1)[0] ?? ''}) — it is denied, not run; rephrase the command`;
  await mark($, tool, text).catch((error: unknown) => {
    $.ui.log(`sandman mark failed: ${String(error)}`);
  });
  return { deny: text };
};

/**
Marks the denial of a `tool` call on `subject` (`sandman mark`, kind `guard`; a failed run one log line) and denies with the house rule; a mark that rejects (a `$` call refused) fails the guard, which denies all the same. Caught here, not left to the `.catch` handler: in the kit a rejection under the tool log's hook, which wraps this one, fails that hook instead
*/
const refuse = async (
  $: EngineInterface,
  { reason, subject, tool }: { reason: string; subject: string; tool: string },
): Promise<ToolCallResult> =>
  mark($, tool, `${reason}: ${subject.slice(0, RATIONALE)}`)
    .then((): ToolCallResult => ({ deny: `subether: ${reason}.` }))
    .catch(async (error: unknown) => unread($, tool, messageOf(error)));

/**
A Bash command the house rules forbid is denied; any other goes on unchanged. `run_in_background`: claude-code-tools
d.ts 212
*/
const bash: MatchedHook<'tool.call', { tool: 'Bash' }> = async ($, e, next) => {
  const reason = decide(e.command, { isBackground: e.run_in_background === true });
  return reason === undefined ? next(e) : refuse($, { reason, subject: e.command, tool: e.tool });
};

/**
An Edit or Write to a `.yml` path is denied; any other goes on unchanged
*/
const yml: MatchedHook<'tool.call', { tool: ['Edit', 'Write'] }> = async ($, e, next) =>
  YML.test(e.file_path)
    ? refuse($, { reason: YML_RULE, subject: e.file_path, tool: e.tool })
    : next(e);

/**
Edit's two strings, by the tool's own names
*/
const FROM = 'old_string';
const TO = 'new_string';

/**
Edit with an empty `new_string` takes the newline after the text it removes, which joins two lines when that text only
ended its line, and reports success. Such an edit goes on with the character before the text in both strings, so the
text goes and the newline stays
*/
const linebreak: MatchedHook<'tool.call', { tool: 'Edit' }> = async ($, e, next) => {
  const gone = e[FROM];
  if (gone === '' || e[TO] !== '' || e.replace_all === true || gone.endsWith('\n')) {
    return next(e);
  }
  const text = await $.fs.read(e.file_path);
  const at = text.indexOf(gone);
  // text found twice is Edit's to refuse: with one more character it could match once and go through
  const isOnce = at === text.lastIndexOf(gone);
  const isLineEnd = isOnce && at !== -1 && text[at + gone.length] === '\n';
  const kept = isLineEnd ? /.$/u.exec(text.slice(0, at))?.[0] : undefined;
  return next(kept === undefined ? e : { ...e, [FROM]: `${kept}${gone}`, [TO]: kept });
};

/**
Fail closed: a guard that threw or timed out before it called `next` denies the call (`Caught.called`, `Caught.error`:
d.ts 1218–1229, `HookFailure` 5370–5386); one that failed after keeps what `next` settled to
*/
const bashFailed: CatchHandler<typeof bash> = async ($, e, next) =>
  next.called ? next(e) : unread($, e.tool, next.error.message ?? next.error.kind);

const ymlFailed: CatchHandler<typeof yml> = async ($, e, next) =>
  next.called ? next(e) : unread($, e.tool, next.error.message ?? next.error.kind);

export { type Call, bash, bashFailed, decide, linebreak, yml, ymlFailed };
