export const meta = {
  name: 'execute-plan',
  description:
    'Carry out a written plan stage by stage, gating each, stopping on red, then review the whole diff against the plan and settle each deviation',
  whenToUse:
    'A plan file exists (default: the newest in ~/.claude/plans/) and should be built: "/execute-plan", "execute the plan", "build it". Pass the plan path as the argument.',
  phases: [
    { title: 'Read', detail: 'the plan, what of it is built, and the gate before it' },
    { title: 'Execute', detail: 'implement, gate, one repair' },
    { title: 'Review', detail: 'whole diff against the plan' },
    { title: 'Settle', detail: 'each deviation mended, or kept with its reason' },
  ],
};

const A = typeof args === 'string' ? { plan: args } : (args ?? {});
const odd = Object.keys(A).filter((k) => k !== 'plan');
if (odd.length) throw new Error(`execute-plan takes the plan’s path or {plan}, not ${odd}`);
const path = A.plan?.trim() || 'the newest file in ~/.claude/plans/';
// an agent that dies, by null or by throwing, gives nothing: what follows says what was lost
const ask = (prompt, x) =>
  agent(prompt, x)
    .then(trimmed)
    .catch((e) => log(`${x.label ?? x.phase}: ${e.message}`));
// an empty answer can come as a line break
const trimmed = (got) =>
  JSON.parse(JSON.stringify(got ?? null), (_, v) =>
    typeof v === 'string' ? v.trim().replace(/^""$/u, '') : v,
  );
const O = (phase, schema, x) => ({ effort: 'medium', model: 'opus', phase, schema, ...x });
const str = { type: 'string' },
  strs = { type: 'array', items: str };
const obj = (properties, extra = []) => ({
  type: 'object',
  properties,
  required: Object.keys(properties).filter((k) => !extra.includes(k)),
});
const PLAIN = 'plain text under 2000 characters';
const GATE = obj({
  green: { type: 'boolean' },
  tail: { ...str, description: `the gate's output tail, ${PLAIN}` },
});
const IMPL = obj(
  {
    dir: { ...str, description: 'absolute path of the checkout you worked in' },
    filesTouched: strs,
    unfinished: {
      ...str,
      description:
        'set only when the stage is not built whole: the question its brief leaves open, or what you learned before you gave up',
    },
    verification: { ...str, description: `the checks you ran and their output, ${PLAIN}` },
  },
  ['unfinished'],
);

const plan = await ask(
  `Resolve and read ${path} in full (expand a relative path against the current directory). Return the absolute plan path, the repository it targets and whether that repository exists. \`limit\`: what the words above ask beside the plan's name, such as which stages to build or what not to do, else "". Split the plan into its stages, or those of them the limit leaves, with stable ids, each stage's full instructions as its brief (the plan's own words, including whether it commits and on which branch), the files it touches and the stage ids it depends on. A plan may span repositories, so each stage has its own \`where\`, the absolute path of the checkout it works in (the worktree the plan names for it, standing or still to be made, else its repository), and its own \`gate\`, the one the plan names for that repository, else \`mise run check\` where the repository defines it, else the test, lint, type and build commands it has, as one. Compare the plan with the repository as it stands: \`built\` is true for a stage only when you saw all of its work there, and \`drift\` lists what else has moved on: files moved or gone, APIs changed. \`uncommitted\`: the files in those checkouts with uncommitted changes that are not this plan's work. Then run each gate once. \`problem\`: what keeps this from being built, else "": the file is no plan to build but notes, a handoff or a report; the plan or the repository forbids it; a stage returned here depends on one the limit leaves out and the repository does not show as built; or a gate is red, with its tail, and no stage still to build is there to mend it; or a repository has no such command at all, so nothing could tell a good stage from a bad one. Change nothing.`,
  O(
    'Read',
    obj({
      drift: strs,
      limit: str,
      planPath: str,
      problem: str,
      repo: str,
      repoExists: { type: 'boolean' },
      stages: {
        type: 'array',
        items: obj({
          brief: str,
          built: { type: 'boolean' },
          dependsOn: strs,
          files: strs,
          gate: str,
          id: str,
          title: str,
          where: str,
        }),
      },
      uncommitted: strs,
    }),
  ),
);
if (!plan) return { stopped: 'the reader died: nothing was built' };
if (!plan.repoExists) return { stopped: `the plan's repository ${plan.repo} does not exist`, plan };
if (plan.problem) return { stopped: plan.problem, plan };
if (!plan.stages.length) return { stopped: `${plan.planPath} has no stage to build`, plan };
if (plan.drift.length) log(`drift: ${plan.drift.join('; ')}`);

const LIMIT =
  plan.limit && ` The owner limits this run, and that goes before the plan: ${plan.limit}.`;
const UNDO = `Never run git checkout, restore, reset, clean or stash, nor git switch but for the branch the plan names, made with \`-c\` where it is not there yet and never with \`--discard-changes\`.${LIMIT}`;
const RULES = `Work only on this stage's files; uncommitted changes elsewhere belong to the plan's other stages or to the owner and stay as they are. ${UNDO} Commit or push only if the stage's brief says so. Done means you ran its verification and report the output; if the brief is too vague to act on, ask in \`unfinished\` instead of guessing. If three edits to one file leave the result unchanged, stop and say there what you learned.${plan.drift.length ? `\nSince the plan was written the repository has moved on:\n${plan.drift.map((d) => `- ${d}`).join('\n')}` : ''}`;
const gate = async (id, dir, command) => {
  const look = () =>
    ask(
      `In ${dir}, run the gate \`${command}\`, with ${dir} in place of any other checkout it names, and report whether it passes, with its output tail. It passes only on its own exit status 0, which you print and read: behind a pipe, the status shown is the last command’s. Change nothing.`,
      O('Execute', GATE, { effort: 'low', label: `gate:${id}`, model: 'sonnet' }),
    );
  return (await look()) ?? look();
};
const built = plan.stages.filter((s) => s.built);
// each checkout the stages worked in, and its gate
const dirs = new Map(built.map((s) => [s.where, s.gate]));
// a builder that had to make its worktree elsewhere takes the later stages meant for that place along
const moved = new Map();
const run = async (s) => {
  const impl = await ask(
    `Carry out stage ${s.id} — ${s.title} — of the plan at ${plan.planPath}, in ${moved.get(s.where) ?? s.where}.\nBrief:\n${s.brief}\nFiles: ${s.files.join(', ')}.\n${RULES}`,
    O('Execute', IMPL, { label: `implement:${s.id}` }),
  );
  if (!impl || impl.unfinished)
    return { id: s.id, status: 'blocked', gate: impl?.unfinished ?? 'implementer died' };
  dirs.set(impl.dir, s.gate);
  moved.set(s.where, impl.dir);
  let g = await gate(s.id, impl.dir, s.gate);
  if (g && !g.green) {
    const repair = await ask(
      `Stage ${s.id} of the plan at ${plan.planPath}, worked in ${impl.dir}, leaves the gate \`${s.gate}\` red:\n${g.tail}\nRepair it in ${impl.dir} without widening the stage.\nBrief:\n${s.brief}\n${RULES}`,
      O('Execute', IMPL, { effort: 'high', label: `repair:${s.id}` }),
    );
    if (repair?.unfinished)
      return {
        id: s.id,
        status: 'blocked',
        gate: `${repair.unfinished}\nThe gate, red before this:\n${g.tail}`,
      };
    g = await gate(s.id, impl.dir, s.gate);
  }
  return {
    gate: g?.tail ?? 'gate agent died twice',
    id: s.id,
    status: g?.green ? 'green' : g ? 'red' : 'not gated',
  };
};

const done = new Set(built.map((s) => s.id)),
  stages = built.map((s) => ({ gate: '', id: s.id, status: 'built before this run' }));
let left = plan.stages.filter((s) => !s.built),
  stoppedAt = null;
// one the limit leaves out was seen built, or the reader had named it as the problem
const isMet = (d) => done.has(d) || (plan.limit && !plan.stages.some((s) => s.id === d));
while (left.length && !stoppedAt) {
  const s = left.find((x) => x.dependsOn.every(isMet));
  if (!s) {
    stoppedAt = left[0].id;
    log(`unsatisfiable dependencies: ${left.map((x) => x.id).join(', ')}`);
    break;
  }
  const r = await run(s);
  stages.push(r);
  if (r.status === 'green') done.add(s.id);
  else stoppedAt = s.id;
  left = left.filter((x) => x !== s);
}

const WHERE = [...dirs.keys()].join(' and ');
const THEIRS = plan.uncommitted.join(', ') || 'nothing';
// a run that stopped is run again, and reviewed whole then
const review = stoppedAt
  ? null
  : await ask(
      `Review the work done in ${WHERE} against the plan at ${plan.planPath}: read the plan, then the whole diff (uncommitted changes and any commits the stages made). Stages and their outcomes: ${JSON.stringify(stages)}. Not this plan's work, and no deviation: what was uncommitted before it began (${THEIRS}).${LIMIT && `${LIMIT} What it leaves out is no deviation.`} Report every deviation from the plan — missing, extra or different work — each with its file and what the plan said. Change nothing.`,
      O('Review', obj({ deviations: strs, review: { ...str, description: PLAIN } }), {
        effort: 'high',
      }),
    );
const deviations = review?.deviations ?? [];
const settled = deviations.length
  ? await ask(
      `Every stage of the plan at ${plan.planPath} is built in ${WHERE} and the gate is green, but a reviewer found these differences from the plan:\n${deviations.map((d, i) => `${i + 1}. ${d}`).join('\n')}\nSettle each, in order, and say in \`state\` how it ended. mended: the plan is right, and you made the work match it. kept: the work is right, because the repository had moved on or the plan could not be built as written, and you left it. open: you could do neither. \`why\`: one sentence. Change only what a deviation is about, and never what was uncommitted before the plan began (${THEIRS}). ${UNDO} Commit only where the plan has its stages commit.`,
      O(
        'Settle',
        obj({
          rulings: {
            type: 'array',
            items: obj({ state: { enum: ['kept', 'mended', 'open'], type: 'string' }, why: str }),
          },
        }),
        { effort: 'high', label: 'settle the deviations' },
      ),
    )
  : null;
const ruled = deviations.map((d, i) => ({ d, ...settled?.rulings[i] }));
const lasts = [];
if (settled)
  for (const [dir, command] of dirs)
    lasts.push({
      dir,
      ...((await gate('settled', dir, command)) ?? { green: false, tail: 'gate agent died twice' }),
    });
// a mend is a claim like any other, and the gate does not know the plan
const mended = ruled.filter((r) => r.state === 'mended');
const held =
  mended.length &&
  (await ask(
    `Another agent says it made the work in ${WHERE} match the plan at ${plan.planPath} on these points. Trust none of it: read what the plan says of each, then the files as they stand.\n${mended.map((r, i) => `${i + 1}. ${r.d}\n   Said to be mended: ${r.why}`).join('\n')}\n\`holds\`: the work now does what the plan says there, seen in the files or in a run. \`why\`: what showed it, one sentence. One ruling for each, in order. Change nothing.`,
    O(
      'Settle',
      obj({ rulings: { type: 'array', items: obj({ holds: { type: 'boolean' }, why: str }) } }),
      { effort: 'high', label: 'recheck what was mended' },
    ),
  ));
mended.forEach((r, i) => {
  const ruling = held?.rulings[i];
  if (!ruling?.holds)
    Object.assign(r, {
      state: 'open',
      why: `said to be mended, but ${ruling?.why ?? 'no one rechecked it: its checker died'}`,
    });
});
const open = ruled
  .filter((r) => !['kept', 'mended'].includes(r.state))
  .map((r) => `${r.d} — ${r.why ?? 'who was to settle it died or passed over it'}`);
const red = lasts.filter((g) => !g.green);
const whole = review && !open.length && !red.length;
// the outcome leads: a caller is shown only the head of a long result
return {
  verdict: whole ? 'BUILT' : 'NOT BUILT',
  // what was built is no more than this leaves of the plan
  ...(plan.limit && { limit: plan.limit }),
  next: whole
    ? `before it is relied on, ${[...dirs.keys()].map((dir) => `/gigareview what ${plan.planPath} built in ${dir}${plan.limit && `, which was limited to this: ${plan.limit}`}`).join(', then ')}`
    : stoppedAt
      ? `stage ${stoppedAt} needs a decision or a repair; then run the plan again${plan.limit && ', within the same `limit`'}: it takes up what is not built and reviews the whole${WHERE && `. What is built stands in ${WHERE}: say so where the plan does not`}`
      : review
        ? `${[
            open.length && 'settle what is open',
            red.length &&
              `mend what keeps the gate from green in ${red.map((g) => g.dir).join(' and ')}`,
          ]
            .filter(Boolean)
            .join(', ')}, then run the gate`
        : 'the reviewer died: hold the diff against the plan, then run the gate',
  scale: { size: plan.stages.length, unit: 'stages', found: deviations.length },
  stoppedAt,
  open,
  gate: (red[0] ?? lasts.at(-1))?.tail ?? stages.at(-1)?.gate ?? '',
  kept: ruled.filter((r) => r.state === 'kept').map((r) => `${r.d} — kept: ${r.why}`),
  stages,
  drift: plan.drift,
  planPath: plan.planPath,
  review: review?.review,
};
