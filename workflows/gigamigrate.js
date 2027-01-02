export const meta = {
  name: 'gigamigrate',
  description:
    'Make one change in every place that needs it, over a repo or several: count the places, prove the way on the hardest, do the rest in parallel, close when the count is zero',
  whenToUse:
    'The same kind of change many times: rename X everywhere, move from library A to B, a new API or config shape in every repo, a lint rule over the whole tree. args: {change, where}; where is one repo’s path or a list of them. It works in clones and hands back one patch per repo. Stages that differ from one another are /execute-plan; a new structure is /gigaredesign.',
  phases: [
    { title: 'Survey', detail: 'a clone, a green gate, and a command that counts what is left' },
    { title: 'Prove', detail: 'the hardest places first; what was learnt becomes the recipe' },
    { title: 'Change', detail: 'the rest, each agent its own files' },
    { title: 'Close', detail: 'gate green and count zero, mended until both hold' },
    { title: 'Review', detail: 'a skeptic reads the whole diff for what the count cannot see' },
  ],
};

const A = typeof args === 'string' ? { change: args } : (args ?? {});
const odd = Object.keys(A).filter((k) => !['change', 'where'].includes(k));
const named = [A.where ?? []].flat();
// a repo named only in the change's words would be left out and never missed
if (odd.length || !A.change || !named.length)
  throw new Error(
    `gigamigrate takes {change, where}, where a repo’s path or a list of them; got ${odd}`,
  );
// the files one agent changes, those one run does, the places tried first, and the repairs before a repo is given up
const PACK = 6;
const MOST = 300;
const HARD = 3;
const MENDS = 3;
const arr = (items) => ({ items, type: 'array' });
const bool = { type: 'boolean' };
const obj = (properties) => ({ properties, required: Object.keys(properties), type: 'object' });
const str = { type: 'string' };
// an agent that dies, by null or by throwing, gives nothing: what follows says what was lost
const run = (phase, label, prompt, schema, effort = 'medium', model = 'opus') =>
  agent(prompt, { effort, label, model, phase, schema })
    .then(trimmed)
    .catch((e) => log(`${label}: ${e.message}`));
// an empty answer can come as a line break
const trimmed = (got) =>
  JSON.parse(JSON.stringify(got ?? null), (_, v) =>
    typeof v === 'string' ? v.trim().replace(/^""$/u, '') : v,
  );
const TURNS =
  'Several repos are worked at once and one machine runs them, so gates take turns: run one only as `lockf -k -t 1800 "$TMPDIR/heavy.lock" sh -c \'<the gate>\'`, in the background, since it may wait for others, and hold your turn with a blocking wait until it ends: answering before then kills it. Exit 75 means the turn never came: run it without, and say so. Stop a run of yours that hangs: it holds up the rest.';
const CHANGE = `The change: ${A.change}`;
const RULES =
  'Work only in the clone. What the change does not ask for stays as it is: no tidying, no second improvement, no check or test weakened. Undo by editing back, never with git checkout, restore, stash or reset.';

const surveyed = await parallel(
  named.map(
    (where) => () =>
      run(
        'Survey',
        `survey ${String(where).split('/').slice(-2).join('/')}`,
        `${CHANGE}\n\nPrepare it for ${where}. Change nothing in the repository or its checkout.\n1. Make a fresh directory with mktemp -d and \`git clone --no-hardlinks\` the repository into it at HEAD; say in \`problem\` if the checkout has uncommitted changes to files this change would touch. Do the setup a fresh checkout needs; \`setup\` is what you had to add that the repo does not provide itself, kept out of the clone's diff, or "".\n2. Find the gate (\`mise run check\` where mise defines it, else the test, lint, type and build commands the repo has, as one) and run it in the clone. It is a \`problem\`, with its tail, only if it is still red after that setup; so is a repo with no such command at all, since nothing could tell a good change from a bad one. ${TURNS}\n3. Find every place the change is needed: code, tests, config, docs, hidden directories, and names built from parts.\n4. \`count\`: one command, run from the clone's root, that prints a line for each place still to do, as path:line:the whole text of that line, and nothing once all are done. Run it and hold its output against what you found by hand; what it cannot catch goes in \`unseen\`.\n5. \`files\`: each file with a place in it, by path from the clone's root. \`hard\`: the ${HARD} of them where the change is most likely to fail or differs most from the rest.\n\`problem\` is "" unless it keeps the change from being made here; ${named.length > 1 ? `these change in the same run, each in a clone of its own: ${named.join(', ')}, and where this one takes another by a published version, so that its gate stays red until that is released, it is a problem; ` : ''} ${where} naming no repository, or more than one, is a problem. A repository with no such place returns no files.`,
        obj({
          clone: str,
          count: str,
          files: arr(str),
          gate: str,
          hard: arr(str),
          problem: str,
          repo: str,
          setup: str,
          start: str,
          unseen: arr(str),
        }),
        'high',
      ),
  ),
);
const repos = surveyed.filter((s) => s && !s.problem && s.files.length);
const notDone = named
  .map((where, i) => [where, surveyed[i]])
  .filter(([, s]) => !s || s.problem)
  .map(([where, s]) => `${where}: ${s?.problem ?? 'the surveyor died'}`);
const noPlace = surveyed
  .filter((s) => s && !s.problem && !s.files.length)
  .map(
    (s) =>
      `${s.repo}${s.unseen.length ? `, though the count cannot see: ${s.unseen.join('; ')}` : ''}`,
  );
if (!repos.length)
  return {
    stopped: notDone.length ? 'no repo could be prepared' : 'no place needs the change',
    notDone,
    noPlace,
  };

const many = repos.reduce((n, r) => n + r.files.length, 0);
if (many > MOST)
  return {
    stopped: `${many} files need it, and one run changes ${MOST}: make the bulk of it with a codemod first, or name fewer repos`,
    clones: repos.map((r) => r.clone),
    notDone,
    noPlace,
  };

const WHERE = (r) => `The clone: ${r.clone}. Its gate: \`${r.gate}\`. What is left: \`${r.count}\``;
// the one with most to do teaches most; the others get what it taught
const [first] = repos.toSorted((x, y) => y.files.length - x.files.length);
const hard = first.hard.filter((f) => first.files.includes(f)).slice(0, HARD);
const proof = await run(
  'Prove',
  'the hardest first',
  `${CHANGE}\n\n${WHERE(first)}\n\nMake the change in these files only, the ones where it is most likely to go wrong: ${(hard.length ? hard : first.files.slice(0, HARD)).join(', ')}. Run what checks these files until it is green, whatever the rest of the tree does meanwhile. Then write \`recipe\` for the agents who do the other ${first.files.length - hard.length} files and have not seen yours: each form the old thing takes and what it becomes, as before and after; what looks like a place but is not; each trap you met. \`landing\`: what whoever lands it has to know or do that no file here holds (a breaking release, a note the repo asks for, another program to move with it), none if none. If the change cannot be made well, \`works\` is false and \`recipe\` says why. ${RULES}`,
  obj({ landing: arr(str), recipe: str, works: bool }),
  'high',
);
if (!proof?.works)
  return {
    stopped: proof
      ? `the change failed where it was tried first: ${proof.recipe}`
      : 'the first changer died',
    clones: repos.map((r) => r.clone),
    notDone,
    noPlace,
  };
const RECIPE = `${CHANGE}\n\nThe recipe, proved on the hardest places:\n${proof.recipe}`;

const LEFT = obj({
  left: arr(obj({ file: str, why: str })),
});
const changeAll = (r, files) => {
  const packs = Array.from({ length: Math.ceil(files.length / PACK) }, (_, i) =>
    files.slice(i * PACK, (i + 1) * PACK),
  );
  return parallel(
    packs.map((pack) => async () => {
      const got = await run(
        'Change',
        `${pack[0]}${pack.length > 1 ? ` +${pack.length - 1}` : ''}`,
        `${RECIPE}\n\n${WHERE(r)}\n\nMake the change in these files, every place in each: ${pack.join(', ')}. Others are changing the other files of this clone at the same moment, so edit only yours, commit nothing, and run only a check that reads single files, never the gate or a build. \`left\`: each place you did not change, and why: the recipe does not fit it, or it is not one. ${RULES}`,
        LEFT,
        'low',
      );
      return (
        got?.left ??
        pack.map((file) => ({ file, why: 'its changer died: changed in part or not at all' }))
      );
    }),
  );
};

const done = await parallel(
  repos.map((r) => async () => {
    const name = r.repo.split('/').slice(-2).join('/');
    const changed = await changeAll(
      r,
      r.files.filter((f) => r !== first || !hard.includes(f)),
    );
    const left = changed.flat();
    const state = async () => {
      const ask = () =>
        run(
          'Close',
          `gate ${name}`,
          `In ${r.clone} run the gate \`${r.gate}\` and then \`${r.count}\`. Report whether the gate passed, which is its own exit status 0 and nothing else, printed and read before the second command runs (behind a pipe, the status shown is the last command’s), its output's tail, and every line the second command printed. \`ended\` is true only when you saw both commands end. ${TURNS} Change nothing.`,
          obj({ ended: bool, green: bool, remaining: arr(str), tail: str }),
          'low',
          'sonnet',
        );
      // a gate nobody saw the end of says nothing
      for (let tries = 0; tries < 2; tries++) {
        const got = await ask();
        if (got?.ended) return got;
      }
      return null;
    };
    // whole, as the count prints them once the mender is done: the next mender rules on all of them anew, since lines move
    let excused = new Map();
    // two agents copy the line, so the blanks in it do not count
    const same = (l) => l.trim().replace(/\s+/gu, ' ');
    const open = (s) => s.remaining.filter((l) => !excused.has(same(l)));
    const kept = () => [...excused].map((e) => e.join(': '));
    const list = (items) => items.map((e) => `- ${e}`).join('\n') || '- none';
    const unmade = left.map((l) => `${l.file}: ${l.why}`);
    const mend = async (label, task) => {
      const got = await run(
        'Close',
        `${label} ${name}`,
        `${RECIPE}\n\n${WHERE(r)}\n\n${task}\n\nCounted, and left on purpose so far:\n${list(kept())}\n\nWhen all else is done run the count once more. \`excused\`: each line it then prints that is right to stay, letter for letter in \`line\`, and why; those left so far too, if you agree, since this list replaces theirs. ${TURNS} ${RULES}`,
        obj({ excused: arr(obj({ line: str, why: str })) }),
        'high',
      );
      if (got) excused = new Map(got.excused.map(({ line, why }) => [same(line), why]));
    };
    let s = await state();
    for (let i = 0; i < MENDS && s && !(s.green && !open(s).length); i++) {
      await mend(
        'mend',
        `The change is made in this clone but not closed. Finish it at its cause.\nThe gate is ${s.green ? 'green' : `red:\n${s.tail}`}\nStill counted:\n${open(s).join('\n') || 'nothing'}\nLeft by those who made it:\n${list(unmade)}`,
      );
      s = await state();
    }
    const closed = () => Boolean(s?.green) && !open(s).length;
    const look = async (task) =>
      closed()
        ? run(
            'Review',
            `review ${name}`,
            `${RECIPE}\n\n${WHERE(r)}\n\nYou did not make this change and do not trust it. The gate is green and the count is down to what was left on purpose, so look for what neither shows. In the clone \`git add -A\`, so that new files show, and read \`git diff --cached ${r.start}\` whole. ${task} Each with its file and line and what should stand there; none if none. Edit no file.`,
            obj({ faults: arr(str) }),
            'high',
          )
        : null;
    let review = await look(
      `\`faults\`: a place where behaviour changed that the change does not ask for; a place still in the old form that the count cannot see (${r.unseen.join('; ') || 'names built from parts, docs, strings, hidden directories'}); an edit nobody asked for; a check made weaker; a place left for a reason that does not hold, of these, or one of them that was never looked at:\n${list([...kept(), ...unmade])}\n`,
    );
    const found = review?.faults ?? [];
    if (found.length) {
      const faults = found.map((f) => `- ${f}`).join('\n');
      await mend(
        'fix',
        `A reviewer found these in the finished change. Put right each that holds:\n${faults}`,
      );
      s = await state();
      review = await look(
        `An earlier reviewer found these, and they were to be put right:\n${faults}\n\`faults\`: each of them that holds and still stands, and whatever putting them right broke.`,
      );
    }
    const wrote = await run(
      'Review',
      `patch ${name}`,
      `In ${r.clone}: \`git add -A\`, then write \`git diff --cached --binary ${r.start}\` to a new file, ~/.claude/patches/<the repo's name>-<date and time>.patch, since macOS clears the clone away within days, and try it with \`git -C ${r.repo} apply --check\`, which changes nothing. \`patch\`: its absolute path. \`stat\` is the last line of the diff's --stat. Change nothing else.`,
      obj({ applies: bool, patch: str, stat: str }),
      'low',
      'sonnet',
    );
    const why = !s
      ? 'the gate agent died, or never saw the gate end, twice'
      : !s.green
        ? `gate red: ${s.tail}`
        : open(s).length
          ? `still counted: ${open(s).join('; ')}`
          : !review
            ? 'the reviewer died'
            : review.faults.length
              ? `faults that still stand: ${review.faults.join('; ')}`
              : !wrote
                ? `the agent that writes the patch died: the work is in ${r.clone}`
                : !wrote.applies && 'the patch does not apply to the repo as it stands';
    return {
      repo: r.repo,
      state: why ? 'OPEN' : 'CLOSED',
      ...(why && { why }),
      patch: wrote?.patch ?? null,
      clone: r.clone,
      stat: wrote?.stat ?? '',
      files: r.files.length,
      setup: r.setup,
      // what the changers passed over, the closing agents took up: closed, only what is excused is left
      left: [...(why ? unmade : []), ...kept()],
      reviewed: found,
    };
  }),
);
repos.forEach(
  (r, i) => done[i] ?? notDone.push(`${r.repo}: an agent died, the work is in ${r.clone}`),
);
const ended = done.filter(Boolean);
const closed = !notDone.length && ended.every((d) => d.state === 'CLOSED');
// the outcome leads: a caller is shown only the head of a long result
return {
  verdict: closed ? 'CLOSED' : 'OPEN',
  next: `${closed ? '' : 'clear each `why` and `notDone` first: an OPEN repo’s patch is not ready. Then '}\`git apply\` each patch in its repo, see to \`landing\`, and /gigareview it there before it is relied on; delete each patch once it has landed`,
  scale: {
    size: repos.reduce((n, r) => n + r.files.length, 0),
    unit: 'files',
    found: ended.reduce((n, d) => n + d.reviewed.length, 0),
  },
  landing: proof.landing,
  repos: ended,
  notDone,
  noPlace,
  recipe: proof.recipe,
};
