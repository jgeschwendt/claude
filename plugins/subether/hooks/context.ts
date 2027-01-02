/**
What a session takes from sandman and gives back: the recall's two entries (contract: the sandman repo's AGENTS.md `### sandman recall`) and, at its end, the take. The seed: a session's first
prompt, and the first under a new id (after `/clear`), runs `sandman recall`, which writes the session's start mark
and prints the instructions, the due work, the always-set and the prompt's ranked lines, attached as one context block under
perpetual's 10,000 cap. The pull: each recall the agent runs, by Bash or MCP, kept beside it for the pane
*/
import { type EngineInterface, type Hook, type MatchedHook, atom, read, update } from 'claude-code';
import { mark, run } from './sandman.ts';

const recalls = atom({ key: 'recalls', plugin: 'subether' } as const, []);

/**
the `e.origin.kind`s that carry an ask (PromptOrigin, a closed set): the person's at the terminal, through Remote Control
or Slack, a headless host's turn, a scheduled prompt and a coordinator's hand-off; never a task notification, a peer's or
a channel's message, an observer's, a plugin's, an auto-continuation nor an unclassified one
*/
const ASK = new Set([
  'bridge',
  'composer',
  'coordinator',
  'scheduled-trigger',
  'sdk',
  'slack-ping',
]);
/**
perpetual's CAP.SessionStart: a guard, since the seed prints within 9,000
*/
const CAP = 10_000;
/**
a Bash command that pulls
*/
const PULL = /\bsandman(?:-next)? recall\b/u;
/**
the session end's one short wall-clock bound, `$` waits and core included (claude-code.d.ts 2.1.318, SessionEndInput,
lines 11919–11926)
*/
const TAKE = 1500;
/**
the seed bounds itself at 4 s; 5 s covers its start
*/
const TIMEOUT = 5000;

/**
`sandman recall` on the seed's stdin: `interactive` and `surface` as `session.start` reads them (a terminal under the REPL; `$.session.surfaces()[0]`, left out where nothing draws), so the start mark it writes keeps both; `cue` from `$SANDMAN_CUE`, a better cue than the prompt that a session's launcher names (the routine runner's repair agent), left out when unset or empty. A non-zero exit rejects
*/
const seed = async (
  $: EngineInterface,
  prompt: string,
): Promise<{ stderr: string; stdout: string }> => {
  const [cue, cwd, home, session, surfaces] = await Promise.all([
    $.env.get('SANDMAN_CUE'),
    $.session.cwd(),
    $.env.get('HOME'),
    $.session.id(),
    $.session.surfaces(),
  ]);
  const stdin = JSON.stringify({
    cue: cue === '' ? undefined : cue,
    cwd,
    interactive: surfaces.includes('terminal'),
    prompt,
    session,
    surface: surfaces[0],
  });
  const argv = [`${home ?? ''}/.local/bin/sandman`, 'recall'];
  const { exitCode, stderr, stdout } = await $.process.run(argv, { stdin, timeoutMs: TIMEOUT });
  if (exitCode !== 0) {
    throw new Error(`exited ${exitCode}: ${stderr.trim().split('\n', 1)[0] ?? ''}`);
  }
  return { stderr, stdout };
};

/**
`text` within the cap, else its head to the last line break and the cut named, and logged
*/
const capped = ($: EngineInterface, text: string): string => {
  if (text.length <= CAP) {
    return text;
  }
  const reason = `context cap: sandman recall printed ${text.length} chars, cap ${CAP}`;
  // chunk 4 · a guard mark: `sandman mark` on `{"kind":"guard","rationale":<reason>,…}`
  $.ui.log(reason);
  return `${text.slice(0, text.lastIndexOf('\n', CAP) + 1 || CAP)}… [${reason}]`;
};

/**
Seeds once per session id on a prompt that carries an ask (`ASK`), a meta prompt skipped; any other prompt passes and leaves the slot for the next: the stdout, `capped`. A lost seed (a non-zero exit, a run that cannot start or is killed at `TIMEOUT`) is never silent: one log
line, a `guard` line in sandman's ledger, a note in the seed's place naming the error and the pull, and its error
recorded; nothing printed attaches nothing
*/
const context: Hook<'prompt.submit'> = async ($, e, next) => {
  const [id, prior] = await Promise.all([$.session.id(), read($, recalls)]);
  if (
    e.isMeta === true ||
    !ASK.has(e.origin.kind) ||
    prior.some(({ session, who }) => who === 'seed' && session === id)
  ) {
    return next(e);
  }
  const { stdout, ...ran } = await seed($, e.text).catch(async (error: unknown) => {
    $.ui.log(`context: sandman recall: ${String(error)}`);
    await mark($, 'sandman recall', `seed lost: ${String(error)}`);
    return { error: String(error), stdout: '' };
  });
  const kept = capped($, stdout.trim());
  const at = await $.clock.now();
  await update($, recalls, (was) => [
    ...was,
    { ...ran, at, session: id, text: kept, who: 'seed' as const },
  ]);
  const lost =
    'error' in ran
      ? `sandman's memory seed failed (${ran.error}): nothing from earlier sessions is attached. Pull it yourself: \`sandman recall --session ${id} --cue "<what you are about to do>"\`.`
      : '';
  const attached = kept === '' ? lost : kept;
  return next(attached === '' ? e : { ...e, context: [...(e.context ?? []), attached] });
};

/**
A pull: a Bash `sandman recall` or the MCP `recall`, kept once its result carries a recall header; the result
passes on as it came
*/
const pull: MatchedHook<'tool.call', { tool: RegExp }> = async ($, e, next) => {
  const result = await next(e);
  const text = result.text ?? '';
  if ((e.tool !== 'Bash' || PULL.test(e.command)) && /^recall · /mu.test(text)) {
    const [at, session] = await Promise.all([$.clock.now(), $.session.id()]);
    await update($, recalls, (was) => [...was, { at, session, text, who: 'agent' as const }]);
  }
  return result;
};

/**
The session-end take: `sandman take` on every reason, since the binary decides (no start mark, `resume`, a session
a background job still names) and records the end in sandman's ledger; contract: the sandman repo's AGENTS.md
`### sandman take`. Awaited, since the session is ending, then the engine's end step with `e` as it came; a failure is
`run`'s log line
*/
const take: Hook<'session.end'> = async ($, e, next) => {
  const stdin = JSON.stringify({
    cwd: await $.session.cwd(),
    reason: e.reason,
    session: e.sessionId,
  });
  await run($, ['sandman', 'take'], { stdin, timeoutMs: TAKE });
  return next(e);
};

export { context, pull, take };
