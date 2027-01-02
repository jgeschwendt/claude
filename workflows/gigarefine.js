export const meta = {
  name: 'gigarefine',
  description:
    'Drive a named artifact to its best form over hunt → judge → apply passes, behaviour preserved, until proposals run dry',
  whenToUse:
    'An artifact (module, package, doc, prompt) should be made excellent within its existing structure: "gigarefine X", "refactor this properly", "polish until diminishing returns". args: the files or folder, or {target, invariant, passes}; invariant is what must not change when its public behaviour does not say it all, passes defaults to 3 at most. Structural change (components added, split, merged) is /gigaredesign.',
  phases: [
    { title: 'Baseline', detail: 'invariant, gate, metrics' },
    { title: 'Hunt', detail: 'one hunter per lens' },
    { title: 'Judge', detail: 'accept or reject each proposal' },
    { title: 'Apply', detail: 'one applier, one gate run, halved on red' },
    { title: 'Check', detail: 'one who made none of it holds the whole diff to the invariant' },
  ],
};

const A = typeof args === 'string' ? { target: args.trim() } : (args ?? {});
const KEYS = ['invariant', 'passes', 'target'];
const odd = Object.keys(A).filter((k) => !KEYS.includes(k));
if (odd.length || !A.target || !((A.passes ?? 3) >= 1))
  throw new Error(`gigarefine takes what to refine as text, or {${KEYS}}; got ${odd}`);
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
const TURNS =
  'Others work on this machine at the same moment: run anything heavy (a build, the whole suite) only as `lockf -k -t 1800 "$TMPDIR/heavy.lock" sh -c \'<command>\'`, in the background, since it may wait for others, and hold your turn with a blocking wait until it ends: answering before then kills it. Exit 75 means the turn never came: run it without, and say so. Stop a run of yours that hangs: it holds up the rest.';
const LENSES = [
  'deletion and redundancy: code, branches, files and prose that can go',
  'efficiency: needless work, allocation, IO or round trips',
  'idiom and consistency: the language’s and the repo’s own conventions',
  'naming and clarity: names, signatures and flow a reader understands at first sight',
  'structure: altitude, cohesion and placement within the existing component boundaries',
  'test coverage the refactor makes cheap: tests are source code, refined by the same standard — fewer, sharper, end to end; an assertion goes only where you broke the code it guards, in a copy, and name the one that still failed',
];
const METRICS = {
  type: 'object',
  properties: Object.fromEntries(
    ['branches', 'coverage', 'functions', 'lines', 'statements'].map((k) => [
      k,
      { type: ['number', 'null'] },
    ]),
  ),
};
const O = (phase, schema, x) => ({
  effort: phase === 'Judge' ? 'high' : 'medium',
  model: 'opus',
  phase,
  schema,
  ...x,
});
const strs = { type: 'array', items: { type: 'string' } };
const obj = (properties) => ({ type: 'object', properties, required: Object.keys(properties) });

const base = await ask(
  `Prepare a behaviour-preserving refinement of ${[A.target].flat().join(', ')}. Resolve the target to its concrete file list; \`problem\` says so when nothing stands by that name, and is "" otherwise: never take a near name instead. Record the invariant — ${A.invariant ? `the caller states it: ${A.invariant}` : 'the observable behaviour of its public boundary (for docs, the truth of their claims; for prompts, the contract they promise)'}, with any limit the words above set, since the others see only this. Find the gate: \`mise run check\` where the repo defines it, else the test, lint, type and build commands the repo has, as one; where there is none, \`gate\` is "", and \`green\` is true since nothing is red. Copy the target files and the tests that exercise them as they stand, by their paths from the repository's root, into a fresh directory from mktemp -d: \`copy\`. Then, if the target is code and nothing in the suite exercises the target's public boundary, write characterization tests in the repository, and where it has no gate, \`gate\` is the command that runs them: \`wrote\` names each file you added or changed for them, none if none. \`passes\`: how many passes the words above ask for, 0 where they name no number. Run the gate and report whether it is green with its output tail. Measure lines, and statements, functions and branches where a tool makes it cheap, and coverage if the repo reports it; null what you cannot measure. Return under measure the exact command that produced these metrics, runnable verbatim from the repository root; every later pass reruns it. This step only measures: apart from those characterization tests, change no file, and propose nothing.`,
  O(
    'Baseline',
    obj({
      copy: { type: 'string' },
      files: strs,
      gate: { type: 'string' },
      gateTail: { type: 'string' },
      green: { type: 'boolean' },
      invariant: { type: 'string' },
      measure: { type: 'string' },
      metrics: METRICS,
      passes: { type: 'integer' },
      problem: { type: 'string' },
      repo: { type: 'string' },
      wrote: strs,
    }),
  ),
);
if (!base) return { stopped: 'the baseline agent died — nothing was measured', baseline: null };
if (base.problem || !base.files.length)
  return { stopped: base.problem || 'there is no file to refine', baseline: base };
if (!base.green)
  return {
    stopped: 'red baseline — refinement on red blends repair into refinement',
    baseline: base,
  };

const CONTEXT = `Target files in ${base.repo}: ${base.files.join(', ')}.\nInvariant, which nothing may change: ${base.invariant}.\nGate: ${base.gate || 'none here: where a gate is asked for, there is nothing to run and it counts as green'}.`;
const PROPOSALS = obj({
  bugs: {
    type: 'array',
    items: obj({ claim: { type: 'string' }, file: { type: 'string' }, line: { type: 'integer' } }),
    description:
      'defects found en route, each claim with its reproducing evidence, at the file and first line where it lives — reported, never folded into a proposal',
  },
  proposals: {
    type: 'array',
    items: obj({
      change: { type: 'string' },
      evidence: { type: 'string' },
      file: { type: 'string' },
      kind: { enum: ['add', 'remove', 'rewrite'] },
      location: { type: 'string' },
    }),
  },
});
const VERDICTS = obj({
  verdicts: {
    type: 'array',
    items: obj({
      accept: { type: 'boolean' },
      id: { type: 'string' },
      novel: { type: 'boolean' },
      reason: { type: 'string' },
      revertsEarlier: { type: 'boolean' },
    }),
  },
});
const APPLIED = obj({
  created: strs,
  green: { type: 'boolean', description: 'the gate’s last run passed on the files as they stand' },
  metrics: METRICS,
  results: {
    type: 'array',
    items: obj({
      id: { type: 'string' },
      note: { type: 'string' },
      status: { enum: ['applied', 'reverted', 'skipped'] },
    }),
  },
});

const history = [],
  ledger = [],
  bugs = [],
  created = new Set();
let after = base.metrics,
  // what has to happen before the files can be trusted, if anything
  first = '',
  halfMade = false,
  stopped = 'max passes';
const named = (lens) => lens.split(':')[0];
const PASSES = A.passes ?? (base.passes > 0 ? base.passes : 3);
for (let pass = 1; pass <= PASSES; pass++) {
  const prior = history.length
    ? `\nAlready proposed in earlier passes, with dispositions — do not re-propose these:\n${history.map((h) => `- [${h.disposition}] ${h.file} ${h.location}: ${h.change}`).join('\n')}`
    : '';
  // a hunter a lens, however small the target ⁅measured 2027-01-01 · 183 lines, one pass: six landed 7 changes, a misplaced reader and missing tests among them, two landed 4, mere renames⁆
  const hunt = (lens) =>
    ask(
      `${CONTEXT}\nHunt the target for improvements through one lens only: ${lens}\nOther lenses are covered by sibling hunters. ${TURNS} Each proposal names its file and location, the concrete change, and the evidence it is better and preserves the invariant. Propose nothing that changes behaviour, removes public surface, or restructures components; return an empty list if the lens finds nothing worth doing.${prior}`,
      O('Hunt', PROPOSALS, { label: `hunt:${named(lens)}` }),
    );
  const hunts = await parallel(LENSES.map((l) => async () => (await hunt(l)) ?? hunt(l)));
  const missing = LENSES.filter((_, i) => !hunts[i]).map(named);
  if (missing.length === LENSES.length) {
    stopped = `every hunter of pass ${pass} died`;
    first = 'run it again: a pass looked at nothing';
    break;
  }
  // every lens meets the same stale line: one report per file and line
  // per pass: applied edits move lines, so a key from an earlier pass names other code
  const seenBugs = new Set();
  for (const b of hunts.filter(Boolean).flatMap((h) => h.bugs)) {
    const at = `${b.file.replace(`${base.repo}/`, '')}:${b.line}`;
    if (!seenBugs.has(at) && seenBugs.add(at)) bugs.push(`${at}: ${b.claim}`);
  }
  const proposals = hunts
    .filter(Boolean)
    .flatMap((h) => h.proposals)
    .map((p, i) => ({ ...p, id: `p${pass}.${i}` }));
  const judged =
    proposals.length &&
    (await ask(
      `${CONTEXT}\nJudge each proposal on its evidence, which is a claim until you check it against the files. Accept only what preserves the invariant and makes the artifact better on its own lens; reject a blend that serves two lenses poorly, anything removing public surface (exported API, published doc sections, trigger phrases), and any behaviour change. Mark novel false where a proposal repeats one already seen, and revertsEarlier where it would undo a change applied in an earlier pass; two proposals of this pass that conflict are a reject, never a revert. Give every verdict a reason.\nProposals:\n${JSON.stringify(proposals)}${prior}`,
      O('Judge', VERDICTS),
    ));
  const { verdicts } = judged || { verdicts: [] };
  const by = Object.fromEntries(verdicts.map((v) => [v.id, v]));
  // a live judge that skips proposals is no convergence: every proposal needs its verdict
  const unjudged = proposals.filter((p) => !by[p.id]).length;
  if (unjudged) {
    stopped = `the judge ${judged ? 'skipped proposals' : 'died'}: ${unjudged} of pass ${pass}'s ${proposals.length} proposals went unjudged`;
    first = 'run it again: its last pass was not judged';
    break;
  }
  const accepted = proposals.filter((p) => by[p.id]?.accept && !by[p.id].revertsEarlier);
  const applied =
    accepted.length &&
    (await ask(
      `${CONTEXT}\nApply these accepted changes, all of them, then run the gate once. Where one needs a file outside ${base.copy} edited or taken out, copy it there first as it stands, by its path from the repository's root: what you change is held against that copy. \`created\`: each file you added. When it is red, or a line the tests reached before is there still and reached no more (a percentage below the baseline’s ${base.metrics.coverage ?? ''} only because covered lines went is no loss), take out half of what you applied and run it again, until the one change that broke it is found; mark that one reverted and put the rest back. Undo by re-editing the files, never by git checkout, restore, stash or reset. End on a green gate. Then measure the metrics by running exactly the baseline's command, never another tool or scope — ${base.measure} — so before and after compare (baseline: ${JSON.stringify(base.metrics)}).\n${JSON.stringify(accepted)}`,
      O('Apply', APPLIED, { label: `apply:pass${pass}` }),
    ));
  if (accepted.length && !applied) {
    stopped = `the applier died: pass ${pass}'s ${accepted.length} accepted changes may be partly applied`;
    halfMade = true;
    first = 'run the gate and read the diff: the last pass may be half made';
    break;
  }
  const { results, metrics } = applied || { results: [], metrics: after };
  after = metrics;
  for (const file of applied?.created ?? []) created.add(file);
  const count = (s) => results.filter((r) => r.status === s).length;
  const novel = proposals.filter((p) => by[p.id]?.novel);
  history.push(
    ...proposals.map((p) => ({
      ...p,
      disposition:
        results.find((r) => r.id === p.id)?.status ??
        (accepted.includes(p)
          ? 'accepted, the applier reported nothing: state unknown'
          : `rejected: ${by[p.id]?.reason}`),
    })),
  );
  const onlyAdds =
    count('applied') > 0 &&
    results.every(
      (r) => r.status !== 'applied' || accepted.find((p) => p.id === r.id)?.kind === 'add',
    );
  ledger.push({
    pass,
    proposed: proposals.length,
    novel: novel.length,
    accepted: accepted.length,
    applied: count('applied'),
    reverted: count('reverted'),
    ...(missing.length && { missing: missing.map((lens) => `${lens}: its hunter died twice`) }),
    ...(onlyAdds && { failed: 'only adds' }),
  });
  log(
    `pass ${pass}: ${novel.length} new of ${proposals.length} proposed, ${count('applied')} applied, ${count('reverted')} reverted`,
  );
  if (applied && !applied.green) {
    stopped = `the applier left the gate red in pass ${pass}`;
    halfMade = true;
    first = 'mend the gate or undo the last pass: the files do not stand as they are';
    break;
  }
  if (!novel.length && !missing.length) {
    stopped = 'converged — no new proposals';
    break;
  }
  // pass 1 has no earlier change to undo: a flag there is a same-pass conflict, not churn
  if (pass > 1 && verdicts.some((v) => v.revertsEarlier)) {
    stopped = 'churn — a pass proposed undoing an earlier change';
    break;
  }
  if (onlyAdds) {
    stopped = 'failed pass — it only added';
    break;
  }
}
// no early end: taking out covered lines lowers it too
const fell =
  base.metrics.coverage != null && !(after.coverage >= base.metrics.coverage)
    ? `; coverage went ${base.metrics.coverage} → ${after.coverage ?? 'unmeasured'}, no loss if only covered lines were taken out`
    : '';
const touched = ledger.some((l) => l.applied);
// a lens whose hunter died in every pass: nobody looked through it
const unseen = LENSES.map(named).filter((lens) =>
  ledger.every((l) => l.missing?.some((m) => m.startsWith(`${lens}:`))),
);
const blind =
  !first && unseen.length
    ? `; then run it again: no hunter lived to look for ${unseen.join(', ')}`
    : '';
// who applied it also graded it: one who did not reads it once, whole
const early = first;
const check =
  touched && !halfMade
    ? await ask(
        `${CONTEXT}\nAnother agent refined these files over ${ledger.length} passes, and says nothing changed but their form. Trust none of it. Every file it changed, callers and config among them, is in ${base.copy} as it was: diff all of them against the files as they stand, and read what it added whole (${[...created].join(', ') || 'nothing, it says'}). A change \`git status\` shows beside these may be its own, untold, or the owner's from before: a fault only where it belongs to this work${base.wrote.length ? ` (these tests were added before the first pass, to hold the behaviour: ${base.wrote.join(', ')})` : ''}, run the gate yourself, and hold every hunk to the invariant. \`faults\`: each place where behaviour, a promise or public surface changed, or a test asserts less than it did, with its file and line and what showed it; none if none. Change nothing.`,
        O('Check', obj({ faults: strs, green: { type: 'boolean' } }), { effort: 'high' }),
      )
    : null;
if (touched && !halfMade) {
  const found = !check
    ? 'read the diff against the invariant: the agent that checks it died'
    : !check.green
      ? 'the gate is red on a second run: mend it before anything else'
      : check.faults.length
        ? 'mend or undo each of `faults`, then land it'
        : '';
  first = [found, early].filter(Boolean).join('; then ');
}
// the outcome leads: a caller is shown only the head of a long result
return {
  [early ? 'stopped' : 'ended']: stopped,
  faults: check?.faults ?? [],
  next: `${first || (touched ? 'read the diff and land it' : base.wrote.length ? 'nothing was changed but for the tests in `wrote`: read them and land them' : 'nothing was changed')}${touched || halfMade ? ' (the files as they were are in `copy`, which macOS clears away within days)' : ''}${bugs.length ? ', then check each of `bugs` and mend what stands: each is one agent’s word, and none was touched, since a refinement keeps behaviour' : ''}${blind}${fell}`,
  scale: {
    size: base.metrics.lines ?? 0,
    unit: 'lines',
    found: history.filter((h) => h.disposition === 'applied').length,
  },
  copy: base.copy,
  created: [...created],
  wrote: base.wrote,
  ledger,
  before: base.metrics,
  after,
  bugs,
  target: base.files,
};
