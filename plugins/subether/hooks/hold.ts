/**
The hold: a session does not stop while `nociceptor open loop:<session>` says it answers for an error; contract:
nociceptor's page, `crates/nociceptor/docs/index.html` in gigantic-code/tools. On `classic.Stop`, the one Stop event an
answer blocks; and the person's `/clear` or `/exit`, refused once over the same listing
*/
import {
  type EngineInterface,
  type Hook,
  type ProcessRunResult,
  atom,
  read,
  update,
} from 'claude-code';

const refused = atom({ key: 'refused', plugin: 'subether' } as const, '');
/**
Whether this session was held over a nociceptor that has not answered since
*/
const unheard = atom({ key: 'unheard', plugin: 'subether' } as const, false);

/**
`open`'s exit while errors are open; any other but 0 is damage, or a ledger that does not read
*/
const OPEN = 5;
/**
the listing's timeout
*/
const LIST = 5000;

/**
What each open error needs of the loop, `owner` as nociceptor names it, asked from the folder `at`, since the unowned
errors it answers for are those of the repo it is asked in, and its shell may be in another
*/
const toDo = (
  owner: string,
  at: string,
): string => `This session has errors open, listed above, so it does not stop yet. For each open one:
- fix its cause, see the fix work, then \`nociceptor mark <owner> <id> resolved --because '<cause> · <rail>'\`, the rail what now prevents it;
- or, if this session cannot fix it, hand it to the person: \`nociceptor raise <owner> <id> --because '<why>'\`, and tell them you did.
\`(cd '${at.replaceAll("'", String.raw`'\''`)}' && nociceptor open ${owner} --json)\` prints each whole, and exits 5 while any is open.`;

/**
What damage needs: a person, whom only the loop can tell
*/
const TO_TELL =
  "nociceptor could not read all of this session's errors, as said above. Do not repair or delete what is damaged: tell the person what it says.";

/**
What no answer needs: silence is not "none open"
*/
const NO_ANSWER =
  'nociceptor did not answer, so whether this session has errors open is not known. Tell the person that, and that `~/.local/bin/nociceptor` alone shows what is wrong with it.';

/**
The caller of a headless run reads the last message alone, and may parse it
*/
const AGAIN =
  'Then end with your last answer again, whole and in the form it was asked for. What the person must know of this goes after it only if that form allows more text, else in a message before it.';

/**
What `open` says of `owner` in the folder `at`; a run that does not start or finish is a log line and no answer
*/
const ask = async (
  $: EngineInterface,
  owner: string,
  at: string,
): Promise<({ at: string } & ProcessRunResult) | undefined> => {
  const nociceptor = `${(await $.env.get('HOME')) ?? ''}/.local/bin/nociceptor`;
  const ran = await $.process
    .run([nociceptor, 'open', owner], { cwd: at, timeoutMs: LIST })
    .catch((error: unknown) => {
      $.ui.log(`nociceptor open failed in ${at}: ${String(error)}`);
    });
  return ran === undefined ? undefined : { ...ran, at };
};

/**
What `open` says at the session's root, or from `/`, in no repo, where a root that is gone or a repo that does not read
leaves the session's own errors unlisted
*/
const answer = async ($: EngineInterface, owner: string): ReturnType<typeof ask> => {
  const atRoot = await ask($, owner, await $.session.root());
  if ((atRoot?.stdout ?? '') !== '') {
    return atRoot;
  }
  const atTop = await ask($, owner, '/');
  // none of its own open: what the root said is still told
  return (atTop?.exitCode ?? 0) === 0 ? (atRoot ?? atTop) : atTop;
};

/**
What holds the stop, nothing if it may stop: errors open each time, damage unless a Stop hook held this turn before,
`isActive`, and no answer so too, once until nociceptor answers again, as a machine may not have it
*/
const over = async (
  $: EngineInterface,
  owner: string,
  isActive: boolean,
): Promise<(false | string)[]> => {
  const ran = await answer($, owner);
  const isOpen = ran?.exitCode === OPEN;
  // the same error, open again later, refuses again
  await update($, refused, (was) => (isOpen ? was : ''));
  const wasUnheard = await read($, unheard);
  await update($, unheard, () => ran === undefined && (wasUnheard || !isActive));
  if (ran === undefined) {
    return isActive || wasUnheard ? [] : [NO_ANSWER];
  }
  // a ledger that does not read lists nothing, and stderr says why; one killed says nothing
  return ran.exitCode === 0 || (!isOpen && isActive)
    ? []
    : [
        ran.stdout.trim() ||
          ran.stderr.trim() ||
          `nociceptor exited ${ran.exitCode}, saying nothing`,
        isOpen && toDo(owner, ran.at),
        (!isOpen || ran.stdout.startsWith('damaged ')) && TO_TELL,
      ];
};

/**
The other Stop hooks' answer, a block added over what holds the stop. One beside their `continue: false` would not
hold, only take a headless run's result
*/
const hold: Hook<'classic.Stop'> = async ($, e, next) => {
  const rest = await next(e);
  const said = rest.preventContinuation
    ? []
    : await over($, `loop:${e.session_id}`, e.stop_hook_active);
  return said.length === 0
    ? rest
    : { ...rest, block: [rest.block, ...said, AGAIN].filter(Boolean).join('\n\n') };
};

/**
The command, refused while an error is open unless it was over this same listing: typed again, it runs. `/exit` from a
`--bg` session only detaches
*/
const leave: Hook<'command.run'> = async ($, e, next) => {
  if (e.command === 'exit' && (await $.env.get('CLAUDE_CODE_SESSION_KIND')) === 'bg') {
    return next(e);
  }
  const id = await $.session.id();
  const ran = await answer($, `loop:${id}`);
  if (ran?.exitCode !== OPEN || ran.stdout === (await read($, refused))) {
    return next(e);
  }
  await update($, refused, () => ran.stdout);
  return {
    text: `${ran.stdout.trim()}\n\nNot yet: this session has errors open, listed above. Ask it to fix them or raise them to you, or type /${e.command} again: they then stay open, and this brings the session back to fix them:\nclaude --resume ${id}`,
  };
};

export { hold, leave };
