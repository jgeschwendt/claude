export const meta = {
  name: 'gigadebug',
  description:
    'Root-cause one observed failure: reproduce it, eliminate competing falsifiable hypotheses on differential evidence, and fix only a sole surviving cause behind a regression test',
  whenToUse:
    'Something is observably broken and the cause is unknown: a failing test, an error, wrong output, "worked yesterday". args: the symptom (error text, failing command or test name), or {symptom}. No symptom is /gigahunt instead.',
  phases: [
    { title: 'Reproduce', detail: 'a deterministic repro, the suite baseline and the facts' },
    {
      title: 'Investigate',
      detail: 'hypotheses from five angles, merged to distinct causes, each put to its kill test',
    },
    { title: 'Fix', detail: 'regression test first, the cause fixed, then an independent re-run' },
  ],
};

const A = typeof args === 'string' ? { symptom: args.trim() } : (args ?? {});
const odd = Object.keys(A).filter((k) => k !== 'symptom');
if (odd.length || !A.symptom)
  throw new Error(`gigadebug takes the symptom as text, or {symptom}; got ${odd}`);
const { symptom } = A;
const arr = (items) => ({ items, type: 'array' });
const bool = { type: 'boolean' };
const obj = (properties) => ({ properties, required: Object.keys(properties), type: 'object' });
// an agent that dies, by null or by throwing, gives nothing: what follows says what was lost
const run = (phase, label, prompt, schema) =>
  agent(prompt, { effort: 'high', label, model: 'opus', phase, schema })
    .then(trimmed)
    .catch((e) => log(`${label}: ${e.message}`));
// an empty answer can come as a line break
const trimmed = (got) =>
  JSON.parse(JSON.stringify(got ?? null), (_, v) =>
    typeof v === 'string' ? v.trim().replace(/^""$/u, '') : v,
  );
// one lost investigator voids the run, so each is asked twice
const insist = async (...call) => (await run(...call)) ?? run(...call);
const str = { type: 'string' };
const ANGLES = [
  'data or state: inputs, persisted state, caches, fixtures',
  'dependency: a library, service or platform behaving other than this code assumes',
  'environment or config: tool and runtime versions, env vars, paths, platform, settings',
  'recent change: what changed in code, lockfile or config since it last worked; with a known-good revision, git bisect run the repro in a throwaway git worktree',
  'timing or concurrency: ordering, races, timeouts, shared resources',
];
// the lines on the failing path that two proposers can hold along every angle, and the causes one run tells apart
// ⁅measured 2027-01-01 · one planted bug on a 30-line path: each fleet twice: two proposers and five both found and fixed it, for $1.43 and $1.92 a run⁆
const SMALL = 200;
const MOST = 12;
const READ_ONLY =
  'Do not edit the repo or its checkout: probes go in a fresh directory from mktemp -d, history is explored in a throwaway git worktree, and no fix is tried to see what happens.';
const TURNS =
  'Others test its rivals on this machine at this moment. Run anything heavy (a build, the whole suite, a load test) only as `lockf -k -t 1800 "$TMPDIR/heavy.lock" sh -c \'<command>\'`, in the background, since it may wait for others, and hold your turn with a blocking wait until it ends: answering before then kills it. Exit 75 means the turn never came: run it without, and say so. Stop a run of yours that hangs: it holds up the rest. Start your own instance of a service, never stop or restart one you did not start.';
// failures the suite had before this, which no one here looked into
const others = () =>
  rep.red.length
    ? '; then find the cause of each failure in `red`, which the suite had before this'
    : '';
const none = (evidence, eliminated = [], lost = false, tried = false) => ({
  cause: null,
  next: `${
    lost
      ? 'nothing was changed: run it again, an agent died'
      : 'nothing was changed: gather what the evidence says is missing, then run it again with that in the symptom'
  }${others()}`,
  red: rep.red,
  ...(tried
    ? { scale: { size: rep.lines, unit: 'lines', found: 0 } }
    : { stopped: 'no cause was tested' }),
  eliminated,
  evidence,
  fix: null,
  regressionTest: null,
  verified: false,
});

phase('Reproduce');
const rep = await run(
  'Reproduce',
  'reproduce',
  `Reproduce this failure: ${symptom}\nFind the smallest deterministic command that shows it. An intermittent failure counts as reproduced when repeated runs give a measured failure rate; put the rate in observed. Record the test suite's command and its status before anything changes, pre-existing failures included: \`red\` names each of those that is not this failure. \`root\`: the absolute path of the checkout you reproduced it in, the one the symptom names, else this directory's. Gather the facts a diagnosis needs: the full error and stack, the failing path's code, recent history of the implicated files, environment details. If it will not reproduce, say in observed what you tried and what logging or state capture would make it reproducible. \`uncommitted\`: the files with uncommitted changes now. \`steady\`: it failed at every run. \`lines\`: how many lines of this repo's code stand on the failing path. \`mayFix\`: false only when the words above say outright to fix or change nothing; a question of why it fails does not say so. ${READ_ONLY}`,
  obj({
    baseline: str,
    command: str,
    expected: str,
    facts: arr(str),
    lines: { type: 'integer' },
    mayFix: bool,
    observed: str,
    red: arr(str),
    reproduced: bool,
    root: str,
    steady: bool,
    suite: str,
    uncommitted: arr(str),
  }),
);
if (!rep) return { stopped: 'the first agent died: nothing was reproduced' };
if (!rep.reproduced) return none(`not reproduced: ${rep.observed}`);
const CASE = `Failure: ${symptom}\nCheckout: ${rep.root}\nRepro: ${rep.command}\nExpected: ${rep.expected}\nObserved: ${rep.observed}\nSuite baseline (${rep.suite}): ${rep.baseline}\nFacts:\n${rep.facts.join('\n')}`;

// a small failure seen at every run is read whole by each proposer, so two share the angles: what lies in the code, and what lies around it
const shares =
  rep.steady && rep.lines <= SMALL
    ? [/^(data|recent|timing)/u, /^(dependency|environment)/u].map((side) =>
        ANGLES.filter((angle) => side.test(angle)),
      )
    : ANGLES.map((angle) => [angle]);
const named = (angles) => angles.map((angle) => angle.split(':')[0]).join(', ');
const proposed = await parallel(
  shares.map(
    (angles) => () =>
      insist(
        'Investigate',
        named(angles),
        `${CASE}\n\nPropose root-cause hypotheses for this failure from ${angles.length > 1 ? 'these angles, each to its end before the next' : 'one angle'}:\n${angles.map((angle) => `- ${angle}`).join('\n')}\nEach must name the observation that would kill it, one its rivals would not predict. Return none rather than a hypothesis that cannot be killed. ${TURNS} ${READ_ONLY}`,
        obj({ hypotheses: arr(obj({ claim: str, kill: str })) }),
      ),
  ),
);
const claims = proposed.flatMap((r) => r?.hypotheses ?? []);
// it may have held the rival cause, and then nothing can be fixed: no test is paid for
const silent = shares.filter((_, i) => !proposed[i]).map(named);
if (silent.length)
  return none(
    `no one proposed a cause from ${silent.join(', ')}: that agent died twice, so nothing was tested; proposed: ${claims.map((h) => h.claim).join(' · ') || 'none'}`,
    [],
    true,
  );
// angles meet at one cause: unmerged, its own echoes count as rivals and nothing is ever fixed
const merge = () =>
  insist(
    'Investigate',
    'merge',
    `${CASE}\n\nHypotheses for this failure, proposed by agents who did not see each other's:\n${claims.map((h, i) => `${i}. ${h.claim}\nDies if: ${h.kill}`).join('\n')}\n\nReduce them to the distinct causes. Two are one cause when the same fix at the same site would end the failure for both, whatever part of the chain each describes. What only makes that cause show more often or sooner (load, a slow machine, an order of tests) is part of it, not a rival, unless the failure would be wrong behaviour there with the rest in order. Two that need different fixes stay apart: when unsure, keep them apart. Each cause has \`claim\`, the whole chain in one statement; \`kill\`, the observation that would rule out all of it and that the other causes do not predict; \`from\`, the numbers it holds. \`noCause\`: the numbers that name no cause (they say only what the failure is not). Every number goes in exactly one place. Judge from the text; test nothing. ${READ_ONLY}`,
    obj({
      causes: arr(obj({ claim: str, from: arr({ type: 'integer' }), kill: str })),
      noCause: arr({ type: 'integer' }),
    }),
  );
const merged = claims.length > 1 && (await merge());
if (claims.length > 1 && !merged)
  return none(
    `the merger died twice, so nothing was tested; proposed: ${claims.map((h) => h.claim).join(' · ')}`,
    [],
    true,
  );
const placed = new Set(merged ? [...merged.causes.flatMap((c) => c.from), ...merged.noCause] : []);
const causes = [...(merged ? merged.causes : []), ...claims.filter((_, i) => !placed.has(i))];
if (causes.length < claims.length) log(`${claims.length} hypotheses, ${causes.length} causes`);
if (causes.length > MOST)
  return none(
    `${causes.length} distinct causes fit, and one run tells ${MOST} apart, so none was tested; what would rule each out: ${causes.map((h) => `${h.claim} (${h.kill})`).join(' · ')}`,
  );
const probed = await parallel(
  causes.map((h, i) => async () => ({
    ...h,
    ...(await insist(
      'Investigate',
      `test #${i + 1}`,
      `${CASE}\n\nTest one hypothesis: ${h.claim}\nIt dies if: ${h.kill}\nIts rivals:\n${
        causes
          .filter((other) => other !== h)
          .map((other) => `- ${other.claim}`)
          .join('\n') || 'none'
      }\nInstrument, log and run until the discriminating observation is in hand. Verdict supports only when you observed what this hypothesis predicts and its rivals do not; refutes when the kill observation occurs; inconclusive otherwise. Evidence is the commands and output that decided it. ${TURNS} ${READ_ONLY}`,
      obj({
        evidence: str,
        verdict: { enum: ['inconclusive', 'refutes', 'supports'], type: 'string' },
      }),
    )),
  })),
);
// a cause whose tester died may be the true one: with any gap, nothing is fixed
const gaps = probed.filter((h) => !h.verdict).map((h) => `untested: ${h.claim}`);
const tested = probed.filter((h) => h.verdict);
const line = (h) => `${h.claim}: ${h.evidence}`;
const eliminated = tested.filter((h) => h.verdict === 'refutes').map(line);
const survivors = tested.filter((h) => h.verdict === 'supports');
// an inconclusive rival is still a candidate cause: a lone supporter beside one is not sole
const undecided = tested.filter((h) => h.verdict === 'inconclusive').length;
if (survivors.length !== 1 || undecided || gaps.length)
  return none(
    `${gaps.length ? `investigation incomplete (${gaps.join('; ')}); ` : ''}${survivors.length} causes survived, ${undecided} inconclusive; open: ${
      tested
        .filter((h) => h.verdict !== 'refutes')
        .map(line)
        .join(' · ') || 'none'
    }`,
    eliminated,
    gaps.length > 0,
    true,
  );
const [cause] = survivors;
if (!rep.mayFix)
  return {
    cause: cause.claim,
    next: `nothing was changed, as asked: mend the cause at its own site, behind a test that fails first${others()}`,
    scale: { size: rep.lines, unit: 'lines', found: 1 },
    red: rep.red,
    eliminated,
    evidence: cause.evidence,
    fix: null,
    regressionTest: null,
    verified: false,
  };

phase('Fix');
const fix = await run(
  'Fix',
  'fix',
  `${CASE}\n\nRoot cause, established by differential evidence: ${line(cause)}\nFirst write a regression test named after the cause that reproduces the failure, and run it to show it failing. Then fix the cause at its own site, minimally, and show the regression test and the full suite (${rep.suite}) passing, with no existing test weakened. Leave it uncommitted, whatever the failure's own words say of landing it: another agent checks it first. \`outcome\`: applied, the fix is in the tree, the regression test passes and the suite fails nothing its baseline did not; outside, the cause lies in a dependency or the platform rather than this repo, and you changed nothing, since a workaround is the owner's call; failed, you could not get there. \`fix\`: what you changed, or for the other two what you found and what you left in the tree.`,
  obj({
    failingBefore: str,
    fix: str,
    outcome: { enum: ['applied', 'failed', 'outside'], type: 'string' },
    passingAfter: str,
    regressionTest: str,
  }),
);
const applied = fix?.outcome === 'applied';
const check =
  applied &&
  (await run(
    'Fix',
    'verify',
    `A fix for this failure was just applied in the working tree.\n${CASE}\nClaimed fix: ${fix.fix}\nRegression test: ${fix.regressionTest}\nIndependently re-run the regression test, the original repro and the full suite, and read the uncommitted diff: it should touch only the cause site and the new test, beside what was uncommitted before (${rep.uncommitted.join(', ') || 'nothing'}). \`passed\`: the test and the repro pass, and the suite fails nothing its baseline did not.${rep.steady ? '' : ' The failure came only at some runs, so one pass shows nothing: run the repro as many times in a row as would, at the rate it failed before, have failed at least once in 99 of 100 tries.'} Report what each run showed.`,
    obj({ evidence: str, passed: bool }),
  ));
return {
  cause: cause.claim,
  next: check?.passed
    ? `read the diff and land it${others()}`
    : applied
      ? `the fix is in the tree and ${check ? 'did not verify' : 'its verifier died'}: read the evidence before keeping it`
      : fix
        ? fix.outcome === 'outside'
          ? 'the cause lies outside this repo: a workaround is the owner’s call'
          : 'the fixer did not get there: read `fix` for what it found and left in the tree'
        : 'the fixer died: read the working tree before anything else, a fix may be half made',
  scale: { size: rep.lines, unit: 'lines', found: check?.passed ? 1 : 0 },
  red: rep.red,
  eliminated,
  evidence: [
    cause.evidence,
    fix && `before: ${fix.failingBefore}`,
    fix && `after: ${fix.passingAfter}`,
    check?.evidence,
  ]
    .filter(Boolean)
    .join('\n'),
  fix: fix?.fix ?? null,
  regressionTest: fix?.regressionTest || null,
  verified: !!check?.passed,
};
