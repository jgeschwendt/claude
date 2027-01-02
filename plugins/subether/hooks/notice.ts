/**
The notice: as a session starts at a terminal, dim lines, which the model never reads, of the errors that ended sessions left open in nociceptor and of the person's own; contract: ../docs/index.html#notice
*/
import type { EngineInterface, MatchedHook } from 'claude-code';
import { run } from './sandman.ts';

/**
nociceptor's exit when its ledger is damaged or does not read, having listed what it could
*/
const DAMAGED = 1;
const LOOP = 'loop:';
const TIMEOUT = 5000;
/**
how each command runs: from `/`, where no repo's settings or `.env` reach it
*/
const LOOK = { cwd: '/', timeoutMs: TIMEOUT };
const NOTHING = { command: '', left: '' };
const OVER = new Set(['done', 'failed', 'stopped']);
/**
the first and the last MiB of a transcript, which name its folder, the last where `/cd` changed it ⁅measured 2026-12-28 · in all 2,034 here that name one, up to 106 MB⁆
*/
const ENDS = ['/bin/sh', '-c', 'head -c 1048576 "$1"; echo; tail -c 1048576 "$1"', '_'];

const count = (many: number): string => many.toLocaleString('en-US');
const errorOf: (json: string) => { owner?: string; state: string } = JSON.parse;
const sessionsOf: (json: string) => { pid?: number; sessionId?: string; state?: string }[] =
  JSON.parse;

/**
Those of `ids` whose session has ended: `claude` lists each that runs, and each in the background until `claude rm`, over once it has no process and one of the states `OVER`. Where it does not answer, none is known to have
*/
const endedOf = async ($: EngineInterface, ids: string[]): Promise<string[]> => {
  const text =
    ids.length === 0 ? undefined : await run($, ['claude', 'agents', '--json', '--all'], LOOK);
  if (text === undefined) {
    return [];
  }
  const listed = sessionsOf(text);
  if (listed.some(({ pid, sessionId }) => pid !== undefined && sessionId === undefined)) {
    throw new Error('claude agents lists a process with no session id');
  }
  const running = listed.filter(({ pid, state = '' }) => pid !== undefined || !OVER.has(state));
  const live = [await $.session.id(), ...running.map(({ sessionId = '' }) => sessionId)];
  const lower = new Set(live.map((id) => id.toLowerCase()));
  return ids.filter((id) => !lower.has(id));
};

/**
The transcripts, none empty, of the sessions `ids`, without which none is resumed; `isSure` unless the look failed, in whole or for one folder, and more may exist
*/
const savedOf = async (
  $: EngineInterface,
  ids: string[],
): Promise<{ isSure: boolean; paths: string[] }> => {
  const names = ids.flatMap((id) => ['-o', '-iname', `${id}.jsonl`]).slice(1);
  const projects = `${(await $.env.get('HOME')) ?? ''}/.claude/projects`;
  const find = ['/usr/bin/find', projects, '-maxdepth', '2', '-size', '+0', '(', ...names, ')'];
  const { exitCode, stderr, stdout } = await $.process
    .run(find, LOOK)
    .catch((error: unknown) => ({ exitCode: 1, stderr: String(error), stdout: '' }));
  if (exitCode !== 0) {
    $.ui.log(`which sessions can be resumed is not sure: ${stderr.trim().split('\n', 1)[0] ?? ''}`);
  }
  const found = stdout.split('\n');
  const paths = ids.flatMap(
    (id) => found.find((path) => path.toLowerCase().endsWith(`/${id}.jsonl`)) ?? [],
  );
  return { isSure: exitCode === 0, paths };
};

/**
The folder a session goes back to, home as `~`: of those its transcript names, the one the transcript is kept under, which `/cd` changes and a shell's `cd`, or a resume elsewhere, does not. "" if none is, or it is gone
*/
const folderOf = async ($: EngineInterface, path: string): Promise<string> => {
  const { stdout } = await $.process.run([...ENDS, path], LOOK);
  const [, kept] = path.split('/').toReversed();
  const cwds = stdout.match(/(?<="cwd":")[^"\\]+(?=")/gu) ?? [];
  const folder = cwds.find((cwd) => cwd.replaceAll(/[^\da-z]/giu, '-') === kept) ?? '';
  const home = (await $.env.get('HOME')) ?? '';
  const shown = `${folder}/`.startsWith(`${home}/`) ? `~${folder.slice(home.length)}` : folder;
  return (await $.fs.exists(folder)) ? shown : '';
};

/**
The command that resumes the first of the ended sessions `ids` that has a transcript, and what is said of it
*/
const resumeOf = async ($: EngineInterface, ids: string[]): Promise<typeof NOTHING> => {
  const { isSure, paths } = await savedOf($, ids);
  const [path] = paths;
  if (path === undefined) {
    return { command: '', left: isSure ? ' that cannot be resumed' : '' };
  }
  const folder = await folderOf($, path).catch(() => '');
  const isOne = ids.length === 1;
  const which = isOne ? '' : `, ${isSure ? `${count(paths.length)} resumable, ` : ''}one below`;
  return {
    command: `claude --resume ${path.replaceAll(/^.*\/|\.jsonl$/gu, '')}`,
    left: `${which}${folder && `${isOne ? ' in' : ' from'} ${folder}`}`,
  };
};

/**
What ended sessions left open, `ids` naming the session of each error, and the command that resumes one of them; "" for either there is none of
*/
const leftBy = async ($: EngineInterface, ids: string[]): Promise<typeof NOTHING> => {
  const errors = await endedOf($, ids);
  const ended = [...new Set(errors)];
  if (ended.length === 0) {
    return NOTHING;
  }
  const who = ended.length === 1 ? 'an ended session' : `${count(ended.length)} ended sessions`;
  const { command, left } = await resumeOf($, ended);
  return { command, left: `${count(errors.length)} left by ${who}${left}` };
};

/**
Who answers for each open error: its owner, or the person once it is raised; `isCut` where the listing ends inside a line, past the 4 MiB that a run keeps, and there are more
*/
const ownersOf = async ($: EngineInterface): Promise<{ isCut: boolean; owners: string[] }> => {
  const text = await run($, ['nociceptor', '--json'], { ...LOOK, most: DAMAGED });
  const lines = (text ?? '').split('\n');
  const isCut = lines.pop() !== '';
  const owners = lines.map((line) => {
    const { owner = '', state } = errorOf(line);
    return state === 'raised' ? 'person' : owner.toLowerCase();
  });
  return { isCut, owners };
};

/**
What is told, `yours` errors being the person's, more of which may be past a cut. The command has a `$.ui.log` of its own, since a newline inside one is drawn as `�`: after the `∷ subether: ` that the terminal puts before each, it ends at column 64, so 80 do not wrap it ⁅verified 2026-12-28 · Claude Code 2.1.358⁆
*/
const linesOf = ({ command, left }: typeof NOTHING, yours: number, isCut: boolean): string[] => {
  const told = [left, yours > 0 && `${count(yours)} for you`].filter(Boolean).join(' · ');
  const said = isCut ? (told && `at least ${told}`) || 'open' : told;
  const where = isCut || command === '' || yours > 0 ? ': nociceptor' : '';
  return [said && `errors · ${said}${where}`, command].filter(Boolean);
};

/**
Tells it, if a person is at the terminal to read it: a `--bg` session draws there too
*/
const tell = async ($: EngineInterface): Promise<void> => {
  if ((await $.env.get('CLAUDE_CODE_SESSION_KIND')) === 'bg') {
    return;
  }
  const { isCut, owners } = await ownersOf($);
  const ids = owners.flatMap((owner) => (owner.startsWith(LOOP) ? owner.slice(LOOP.length) : []));
  const found = await leftBy($, ids).catch((error: unknown) => {
    $.ui.log(`which sessions ended with errors open is unknown: ${String(error)}`);
    return NOTHING;
  });
  const lines = linesOf(found, owners.filter((owner) => owner === 'person').length, isCut);
  for (const line of lines) {
    $.ui.log(line);
  }
};

/**
Beside the start, which does not wait for it
*/
const notice: MatchedHook<'session.start', { surface: 'terminal' }> = async ($, e, next) => {
  tell($).catch((error: unknown) => {
    $.ui.log(`open errors: ${String(error)}`);
  });
  return next(e);
};

export { notice };
