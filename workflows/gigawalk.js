export const meta = {
  name: 'gigawalk',
  description:
    'Drive a folder of code to its best form and place by argument: every part, file and folder of it attacked by one agent and defended by another, in a clone, until each is closed; hands back one patch with the why of each change',
  whenToUse:
    'Code that matters enough to have each part of it argued over, whose checks can catch a break: "gigawalk X", "walk this to its best form". args: the folder as a path, or {target, checks, setup, rounds}; checks and setup are lists of commands (default: the narrowest checks that cover the folder, and what a fresh checkout needs for them), rounds defaults to 2, the two looks each part gets. The folder must have no uncommitted change. It never touches the checkout: read the patch against its whys, then land it. One pass over a module, a document or a prompt is /gigarefine; is it right is /gigahunt, is a change safe to ship /gigareview.',
  phases: [
    { title: 'Ready', detail: 'a clone at HEAD, green checks, what the whole is for' },
    { title: 'Map', detail: 'each file cut into parts: what each is needed for, uses, is used by' },
    { title: 'Attack', detail: 'each open part, file and folder challenged' },
    { title: 'Defend', detail: 'each file’s defender rules on every challenge' },
    {
      title: 'Land',
      detail: 'what won is written and checked; one maker makes what crosses parts',
    },
    { title: 'Hand back', detail: 'the patch, tried against HEAD' },
  ],
};

const A = typeof args === 'string' ? { target: args.trim() } : (args ?? {});
const KEYS = ['checks', 'rounds', 'setup', 'target'];
const odd = Object.keys(A).filter((k) => !KEYS.includes(k));
if (odd.length || !A.target || !((A.rounds ?? 2) >= 1))
  throw new Error(`gigawalk takes the folder as text, or {${KEYS}}; got ${odd}`);
// the files one walk takes, the parts one agent attacks together, and the rulings a prompt carries
const FILES = 24;
const PACK = 8;
// the small files one mapper cuts
const MAPPED = 6;
const RECALLED = 150;

const arr = (items) => ({ items, type: 'array' });
const obj = (properties) => ({ properties, required: Object.keys(properties), type: 'object' });
const bool = { type: 'boolean' };
const str = { type: 'string' };
// an agent that dies, by null or by throwing, gives nothing: what follows says what was lost
const run = (phase, label, prompt, schema, effort = 'medium') =>
  agent(prompt, { effort, label, model: 'opus', phase, schema })
    .then(trimmed)
    .catch((e) => log(`${label}: ${e.message}`));
// an empty answer can come as a line break; an edit's two sides are exact text of a file
const trimmed = (got) =>
  JSON.parse(JSON.stringify(got ?? null), (k, v) =>
    typeof v === 'string' && k !== 'new' && k !== 'old' ? v.trim().replace(/^""$/u, '') : v,
  );
const under = (folder, file) => folder === '.' || file.startsWith(`${folder}/`);
const lines = (items, show) => items.map(show).join('\n') || 'none';

const ORDER = `You weigh FORM (is this the best shape for its job?) and PLACE (does it belong here, elsewhere, or nowhere?). What the code does is fixed, on every path and a failing one above all: behaviour, exit code, error text, command line, files written, documented promises. A fault you see goes in \`faults\`, one line, and is not fixed.
A change must win by something you can name: a repeated fact gone, a branch or state gone, a concept or name gone, a falsehood removed, a dependency gone, or a better home. Reading a little nicer is a tie, and a tie keeps what stands; so does symmetry, and splitting what reads whole. WORDS (a comment, a doc, a page, a test's title) change only when a reader can be shown they are FALSE of the code as it is, or when they repeat a fact that has a home. A missing or weak test is a fault, never a change; a test's own code is weighed like any code, but what it asserts is fixed: an assertion goes, moves to another subject or is merged only when the change names the one that still fails once the same thing is broken, and that was tried.`;
const TURNS =
  'Others work on this machine at the same moment: run anything heavy (a build, a suite, the checks) only as `lockf -k -t 1800 "$TMPDIR/heavy.lock" sh -c \'<command>\'`, in the background, since it may wait for others, and hold your turn with a blocking wait until it ends: answering before then kills it. Exit 75 means the turn never came: run it without, and say so. Stop a run of yours that hangs: it holds up the rest.';
const ATTACK = `You attack part of a program; someone else defends it, so argue nothing in its favour. Read only: change no file; a break is tried in a copy, in a fresh directory from mktemp -d. ${TURNS} ${ORDER}`;
const DEFEND = `You defend the code that stands. For each challenge you either fold, or answer with an argument that beats it. Fold when the change truly wins: being small, or costing an edit, is no defence. Never fold to be agreeable: a claim that is untrue, a gain that is only taste, a change that loses something or moves the cost elsewhere is held. ${ORDER}`;
const LOOKS = [
  'Put these to each statement, name, type, parameter, comment and test, against its real users: who reads each thing it makes, and all of it or only a part? Does each guard or step stop anything another does not? Is each type or parameter as narrow as its use? Is any text, path, fact or name built more than once? Is each name and comment true where it stands? Does any expression hide an effect, or need decoding far from where it is made? Is there a plainer construct for the same job? Would it stand better elsewhere, or not at all?',
  "Another agent has already questioned each line of what stands. Do the other thing: from its need alone, before weighing the text, work out how you would write it from nothing in this codebase's own style, in the fewest things a reader must hold; then lay that beside what stands and bring each difference where yours wins.",
];

const ready = await run(
  'Ready',
  'clone and checks',
  `Prepare a walk over the folder ${A.target}. Change nothing in the repository or its checkout.
1. Resolve it to its git root and its path from there ("." for the root). If \`git status --porcelain\` shows an uncommitted or untracked file in the folder, stop: \`problem\` names them. So it does when nothing stands by that name: never take a near one instead.
2. Make a fresh directory with mktemp -d and \`git clone --no-hardlinks\` the repository into it at the same HEAD.
3. In the clone, run the setup: ${A.setup ? [A.setup].flat().join(' ; ') : 'what the repo’s own docs say a fresh checkout needs to run its checks, and no more'}.
4. Name the checks: ${A.checks ? [A.checks].flat().join(' ; ') : 'the narrowest commands that still catch a break in this folder — its tests, types and lint — since they run after every batch'}. Each runs from the clone's root, needs no secret, and deploys or publishes nothing. Run them: if any is red, stop, and \`problem\` carries its tail; where nothing there could catch a break, stop too, and \`problem\` says so.
5. List the folder's tracked text files, by path from the clone's root, leaving out what is generated, vendored, empty or a lock file; \`skipped\` names those, and \`small\` those of the list under 120 lines.
\`whole\`: what the folder must give, in two sentences, from its docs and its users, with any limit the words above set, since the others see only this. \`rounds\`: how many rounds the words above ask for, 0 where they name no number. \`problem\` is "" when all went well.`,
  obj({
    checks: arr(str),
    clone: str,
    files: arr(str),
    folder: str,
    problem: str,
    repo: str,
    rounds: { type: 'integer' },
    skipped: arr(str),
    small: arr(str),
    start: str,
    whole: str,
  }),
);
if (!ready || ready.problem) return { stopped: ready?.problem || 'the first agent died' };
if (!ready.files.length)
  return { stopped: `no tracked text file is in ${A.target}`, skipped: ready.skipped };
if (!ready.checks.length)
  return { stopped: `nothing checks ${A.target}, so no change to it could be trusted` };
if (ready.files.length > FILES)
  return {
    stopped: `${ready.files.length} files are in ${A.target}, and one walk takes ${FILES}, at about ten agents a file: name a folder within it`,
  };
const ROUNDS = Math.min(A.rounds ?? (ready.rounds > 0 ? ready.rounds : 2), 12);
ready.folder = ready.folder.replace(/\/+$/u, '') || '.';
const WHERE = `The clone: ${ready.clone} (work only there). The folder: ${ready.folder}. The whole: ${ready.whole}`;

// every part by its id; `looks` counts those it has had, which picks its next question, and two close it
const parts = new Map();
const looks = new Map();
const cases = [];
const faults = new Set();
const ledger = [];
const unmapped = new Set();
// parts, files and folders whose last attacker died or passed over them, and challenges no one ruled on
const silent = new Set();
const unasked = new Set();
const unruled = new Map();
const isOpen = (id) => (looks.get(id) ?? 0) < LOOKS.length;
const lookAt = (id) => LOOKS[looks.get(id) ?? 0];

const PARTS = obj({
  gone: arr(str),
  parts: arr(obj({ id: str, need: str, usedBy: arr(str), uses: arr(str) })),
});
const map = async (files) => {
  // small files share a mapper: it only cuts, and a file each would cost more to start than to read
  const small = files.filter((file) => ready.small.includes(file));
  const packs = [
    ...files.filter((file) => !small.includes(file)).map((file) => [file]),
    ...Array.from({ length: Math.ceil(small.length / MAPPED) }, (_, i) =>
      small.slice(i * MAPPED, (i + 1) * MAPPED),
    ),
  ];
  const mapped = await parallel(
    packs.map((pack) => async () => {
      // a part under a new name would be asked its first question again
      const before = [...parts.values()].filter((p) => pack.includes(p.file)).map((p) => p.id);
      const ask = () =>
        run(
          'Map',
          `map ${pack[0]}${pack.length > 1 ? ` +${pack.length - 1}` : ''}`,
          `${WHERE}\nCut ${pack.length > 1 ? `each of these files: ${pack.join(', ')}` : pack[0]} into parts that together hold all of it once: each function, type, constant group, test or document section is one; small neighbours that do one thing share a part, and a body past 60 lines gives up its inner blocks as parts of their own. Read only. For each: \`id\`, "<its file's path, as given here>#<name>", unique${before.length ? `; they were last cut into these, and a part that still stands keeps its id letter for letter: ${before.join(', ')}` : ''};\`need\`, what the whole needs of it, one short sentence, "nothing" when you find none; \`uses\` and \`usedBy\`, the files and names it meets, found by searching the folder, not by guessing. \`gone\`: each of the files that no longer exists.`,
          PARTS,
          'low',
        );
      return (await ask()) ?? ask();
    }),
  );
  packs.forEach((pack, i) => {
    for (const file of pack) {
      const mine = (mapped[i]?.parts ?? []).filter((p) => p.id.startsWith(`${file}#`));
      // one of several passed over is as unmapped as one whose mapper died
      unmapped[mine.length || mapped[i]?.gone.includes(file) ? 'delete' : 'add'](file);
      for (const [id, part] of parts) if (part.file === file) parts.delete(id);
      for (const part of mine) parts.set(part.id, { ...part, file });
    }
  });
};
await map(ready.files);
log(`${parts.size} parts in ${ready.files.length} files, ${ROUNDS} rounds at most`);

const challenge = { edits: arr(obj({ new: str, old: str })), gain: str, what: str, why: str };
const WIDE = obj({ faults: arr(str), proposals: arr(obj(challenge)) });
const ANSWERS = obj({
  answers: arr(obj({ proposals: arr(obj(challenge)), unit: str })),
  faults: arr(str),
});
const RULINGS = obj({
  rulings: arr(obj({ id: str, reason: str, ruling: { enum: ['hold', 'land', 'pass up'] } })),
});
const MADE = obj({
  changed: arr(str),
  green: bool,
  rulings: arr(obj({ id: str, made: bool, reason: str })),
});
const EDITS =
  '`edits` replace exact text of it (`old` occurs once in the file); leave `edits` empty when the change needs text outside it, and say in `what` exactly what should happen.';
const recalled = (isAsked) =>
  `Already ruled (a held one comes back only with an argument its ruling does not answer; a made one is never undone without a new one):\n${lines(
    cases.filter((c) => isAsked(c.file)).slice(-RECALLED),
    (c) => `- ${c.unit}: ${c.what} → ${c.state}: ${c.why}`,
  )}`;
const shown = (live) =>
  lines(live, ({ edits, gain, id, unit, what, why, note }) =>
    JSON.stringify({ edits, gain, id, note, unit, what, why }),
  );
const face = (p) =>
  `- ${p.id}\n  needed for: ${p.need} · uses: ${p.uses.join('; ') || 'nothing'} · used by: ${p.usedBy.join('; ') || 'nothing'}`;

let halted = false;
let dead = false;
let cut = false;
let stopped = `${ROUNDS} rounds`;
for (let round = 1; round <= ROUNDS; round++) {
  const open = [...parts.values()].filter((p) => isOpen(p.id));
  if (!open.length) {
    dead = round === 1;
    stopped = unmapped.size ? 'the files left could not be mapped' : 'every part is closed';
    break;
  }
  if (budget.total && budget.remaining() < 100_000) {
    dead = round === 1;
    cut = true;
    stopped = 'the token target is nearly spent';
    break;
  }
  const brought = [];
  const looked = new Set();
  let serial = 0;
  const bring = (file, unit, answer) => {
    for (const fault of answer.faults ?? []) faults.add(`${file}: ${fault}`);
    return answer.proposals.map((p) => {
      const live = { ...p, file, id: `r${round}.${++serial}`, state: 'brought', unit };
      brought.push(live);
      return live;
    });
  };
  const settle = (live, state, why) => {
    Object.assign(live, { state, why });
    unruled.delete(live.unit);
    cases.push({ file: live.file, state, unit: live.unit, what: live.what, why });
  };

  // each file by itself: its parts and the whole of it attacked, then defended
  const files = [...new Set(open.map((p) => p.file))];
  await pipeline(
    files,
    async (file) => {
      const mine = open.filter((p) => p.file === file);
      // a pack is of one look, since each look is its own question
      const packs = LOOKS.flatMap((look) => {
        const same = mine.filter((p) => lookAt(p.id) === look);
        return Array.from({ length: Math.ceil(same.length / PACK) }, (_, i) => ({
          look,
          pack: same.slice(i * PACK, (i + 1) * PACK),
        }));
      });
      const attackPack = async ({ look, pack }, again = true) => {
        const got = await run(
          'Attack',
          `part ${pack[0].id}`,
          `${ATTACK}\n\n${WHERE}\n\nYour parts, all in ${file}; others hold the rest of it. Read the file, and what these meet.\n${pack.map(face).join('\n')}\n\n${recalled((f) => f === file)}\n\nAnswer for EVERY part of yours, by its exact id as \`unit\`. ${look} \`proposals\`: each change to the part that wins, none if none; ${EDITS}`,
          ANSWERS,
        );
        const ids = new Set(pack.map((p) => p.id));
        for (const answer of got?.answers ?? []) {
          if (!ids.delete(answer.unit)) continue;
          looked.add(answer.unit);
          bring(file, answer.unit, { proposals: answer.proposals });
        }
        for (const fault of got?.faults ?? []) faults.add(`${file}: ${fault}`);
        for (const { id } of pack) silent[ids.has(id) ? 'add' : 'delete'](id);
        const missed = pack.filter((p) => ids.has(p.id));
        if (missed.length && again) await attackPack({ look, pack: missed }, false);
      };
      const attackFile = async () => {
        const got = await run(
          'Attack',
          `file ${file}`,
          `${ATTACK}\n\n${WHERE}\n\nRead ${file} and what it meets. Its parts:\n${[
            ...parts.values(),
          ]
            .filter((p) => p.file === file)
            .map(face)
            .join(
              '\n',
            )}\n\n${recalled((f) => f === file)}\n\nOthers hold each part alone. Ask only what the whole file shows: one job or fact in two of its parts, a wrong order, a part that belongs in another file or in no file, parts that should be one or one that should be two, a header that misstates it. \`proposals\`: each change to the file that wins, none if none; ${EDITS}`,
          WIDE,
        );
        unasked[got ? 'delete' : 'add'](file);
        if (got) bring(file, file, got);
      };
      await parallel([...packs.map((each) => () => attackPack(each)), attackFile]);
      return brought.filter((live) => live.file === file);
    },
    async (live, file) => {
      if (!live.length) return;
      const rule = async (asked, again = true) => {
        const got = await run(
          'Defend',
          `defend ${file}`,
          `${DEFEND}\nRead only: change no file. ${TURNS}\n\n${WHERE}\n\nYou defend ${file}. Read it, and whatever it meets, to check each claim against.\n\n${recalled((f) => f === file)}\n\nChallenges:\n${shown(asked)}\n\nRule on EVERY one by its id: \`land\` when you fold and its edits are right as written (of two that ask the same or touch the same text, land the better and hold the other as "same as <id>"); \`pass up\` when you fold but it needs other text than its edits, or has none; \`hold\` with the argument that beats it. \`reason\`: one or two sentences: why the new form stands, or why the old one does.`,
          RULINGS,
          'high',
        );
        const by = new Map((got?.rulings ?? []).map((r) => [r.id, r]));
        for (const each of asked) {
          const ruling = by.get(each.id);
          if (ruling?.ruling === 'hold') settle(each, 'held', ruling.reason);
          else if (ruling)
            Object.assign(each, {
              note: ruling.reason,
              state: ruling.ruling === 'land' && each.edits.length ? 'won' : 'up',
            });
        }
        const missed = asked.filter((each) => !by.has(each.id));
        if (missed.length && again) await rule(missed, false);
      };
      await rule(live);
    },
  );

  const changed = new Set();
  const make = async (label, live, task) => {
    const got = await run(
      'Land',
      label,
      `${DEFEND}\n\n${WHERE}\n\n${recalled(() => true)}\n\n${task}\n${shown(live)}\n\nRule on EVERY one by its id: \`made\` true only if it is in the files as they stand when you end; \`reason\`, one or two sentences: why the new form stands, or the argument that beats the challenge, or what the checks said. Make nothing nobody asked for, and leave no trace of an old form: its tests, docs and every reference move with it. Write only inside the folder, and never with git checkout, restore, stash or reset: undo by editing back.\nThe checks, from the clone's root: ${ready.checks.join(' ; ')}. They must be green when you end: on red, take out half of what you made and run them again, until the one change that broke it is found; mend it once, or leave it out. Never weaken a check or a test to pass. Then \`git add -A\` the folder and commit nothing: a check may read the history. \`green\`: the checks' last run passed on what is staged. \`changed\`: every file it changed, added or removed, by path from the clone's root.`,
      MADE,
    );
    const by = new Map((got?.rulings ?? []).map((r) => [r.id, r]));
    for (const each of live) {
      const ruling = by.get(each.id);
      if (ruling) settle(each, ruling.made ? 'made' : 'not made', ruling.reason);
    }
    for (const file of got?.changed ?? []) changed.add(file);
    return got;
  };
  const halt = (got, label) => {
    halted = !got?.green;
    if (halted)
      stopped = `${label} ${got ? 'left the checks red' : 'died'} in round ${round}: the clone is as it left it`;
    return halted;
  };

  const won = brought.filter((live) => live.state === 'won');
  if (won.length)
    halt(
      await make(
        'land what won',
        won,
        'These challenges won, each ruled by its file’s defender (`note`). Write each one’s edits exactly as given; one whose `old` is not there once, or that an earlier one here overlaps, you do not make: say so.',
      ),
      'the lander',
    );

  // what only a folder shows, once what is below it has been argued
  const folders = [
    ...new Set([...parts.values()].map((p) => p.file.replace(/\/?[^/]*$/u, '') || '.')),
  ]
    .filter((folder) => under(ready.folder, `${folder}/`) || folder === ready.folder)
    .concat(ready.folder);
  await parallel(
    [...new Set(folders)]
      .filter((folder) => !halted && open.some((p) => under(folder, p.file)))
      .map((folder) => async () => {
        const got = await run(
          'Attack',
          `folder ${folder}`,
          `${ATTACK}\n\n${WHERE}\n\nYou hold the folder ${folder} as a whole. Read it. Its parts:\n${[
            ...parts.values(),
          ]
            .filter((p) => under(folder, p.file))
            .map(face)
            .join('\n')}\n\nAlready brought below this round, not to repeat:\n${lines(
            brought.filter((live) => under(folder, live.file)),
            (live) => `- ${live.unit}: ${live.what}`,
          )}\n\n${recalled((file) => file === folder || under(folder, file))}\n\nOthers hold each part and each file alone. Ask only what the folder shows: one job or fact with two homes, code and its page or skill text that disagree, a thing in the wrong file, a file that should not be or should be two, a dependency that points the wrong way. \`proposals\`: each change that wins, none if none; \`edits\` always empty, \`what\` says exactly what should happen and where.`,
          WIDE,
        );
        unasked[got ? 'delete' : 'add'](folder);
        for (const live of got ? bring(folder, folder, got) : []) live.state = 'up';
      }),
  );
  const up = brought.filter((live) => live.state === 'up');
  if (up.length && !halted)
    halt(
      await make(
        'make what crosses',
        up,
        'Passed up to you: each needs more than its own part’s text. One with a `note` its file’s defender folded on; one without was brought by a folder, and no one has defended against it yet, so you do. What the parts won is already in the files.',
      ),
      'the maker',
    );

  // its defender, lander or maker died, or the walk halted before it: the challenge stands, so the part it was brought against is not closed by it
  const hanging = brought.filter((live) => ['brought', 'up', 'won'].includes(live.state));
  for (const live of hanging) {
    looked.delete(live.unit);
    unruled.set(live.unit, [
      ...(unruled.get(live.unit) ?? []),
      `${live.unit}: ${live.what} (who was to settle it died or passed over it)`,
    ]);
  }
  const count = (state) => brought.filter((live) => live.state === state).length;
  // a change takes back the second look, never the first, or each round would ask the first question again
  for (const id of looked) looks.set(id, (looks.get(id) ?? 0) + 1);
  const met = (names) => names.some((name) => [...changed].some((file) => name.includes(file)));
  for (const p of parts.values())
    if (changed.has(p.file) || met(p.uses) || met(p.usedBy))
      looks.set(p.id, Math.min(looks.get(p.id) ?? 0, 1));
  // the map is for the next round; after the last, what is open is named as it was last cut
  if (round < ROUNDS && !halted)
    await map([...new Set([...changed, ...unmapped])].filter((file) => under(ready.folder, file)));
  ledger.push({
    round,
    open: open.length,
    brought: brought.length,
    made: count('made'),
    held: count('held'),
    notMade: count('not made'),
    unruled: hanging.length,
    unanswered: open.filter((p) => !looked.has(p.id)).length,
  });
  log(
    `round ${round}: ${brought.length} brought, ${count('made')} made, ${count('held')} held, ${hanging.length} unruled`,
  );
  if (halted) break;
  if (!looked.size && !brought.length) {
    dead = true;
    stopped = `every attacker of round ${round} died`;
    break;
  }
}

const made = cases.filter((c) => c.state === 'made');
const still = [...parts.keys()].filter(isOpen);
const missed =
  cut || unruled.size || unasked.size || unmapped.size || still.some((id) => silent.has(id));
const FAULTS =
  'check each of `faults` and mend what stands: each is one agent’s word, some said twice, some gone with the patch';
const back =
  made.length &&
  (await run(
    'Hand back',
    'the patch',
    `${WHERE}\nThe walk began at ${ready.start}. In the clone run the checks once more: ${ready.checks.join(' ; ')}. \`git add -A\` the folder, write \`git diff --cached --binary ${ready.start}\` to a new file, ~/.claude/patches/<the repo's name>-<date and time>.patch, since macOS clears the clone away within days, and try it with \`git -C ${ready.repo} apply --check\`, which changes nothing. \`patch\`: its absolute path. Then read the patch whole against these whys, and name in \`doubts\` each hunk that none of them explains, and each that changes behaviour, output, an exit code or a documented promise. Fix nothing.\n${lines(made, (c) => `- ${c.unit}: ${c.what}: ${c.why}`)}`,
    obj({ applies: bool, doubts: arr(str), green: bool, patch: str, stat: str }),
    'high',
  ));
// the outcome leads: a caller is shown only the head of a long result
return {
  [halted || dead || cut ? 'stopped' : 'ended']: stopped,
  next:
    halted || (back && !back.green)
      ? 'run the checks in the clone first: the last change there may be half made or red. Mend it, or leave out what broke it, before the patch is used'
      : !back && made.length
        ? 'the last agent died: what was made stands in the clone, which macOS clears away within days; run the checks there and take its diff'
        : back && !back.applies
          ? 'the patch does not apply to the repo as it stands: see what moved there, then read it against its whys'
          : back
            ? `read the patch against its whys and its doubts, apply it and land it through the repo’s own gate, since only \`checks\` ran here, and delete it once it has landed; then ${FAULTS}${missed ? '; then run it again: what stands in `open`, `unruled` and `unmapped` was not walked to its end' : ''}`
            : dead
              ? 'run it again: nothing was changed, and nothing was looked at'
              : missed
                ? 'run it again: nothing was changed, but what stands in `open`, `unruled` and `unmapped` was never settled'
                : `${FAULTS}: nothing was changed, since a walk keeps behaviour`,
  scale: { size: parts.size, unit: 'parts', found: made.length },
  ledger,
  patch: back || null,
  clone: ready.clone,
  checks: ready.checks,
  open: [
    ...still.map((id) =>
      silent.has(id)
        ? `${id}: its last look was lost: the agent died or passed over it`
        : looks.get(id)
          ? id
          : `${id}: not looked at: the walk ended first`,
    ),
    ...[...unasked].map((unit) => `${unit}, as a whole: its attacker died`),
  ],
  unruled: [...unruled.values()].flat(),
  unmapped: [...unmapped].map((file) => `${file}: its mapper died`),
  skipped: ready.skipped,
  faults: [...faults],
  made: made.map((c) => `${c.unit}: ${c.what} — ${c.why}`),
  heldOrNotMade: cases
    .filter((c) => c.state !== 'made')
    .map((c) => `[${c.state}] ${c.unit}: ${c.what} — ${c.why}`),
};
