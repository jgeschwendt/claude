export const meta = {
  name: 'gigarank',
  description:
    'Put many things in order, or find the best few, by comparing them side by side in small groups that no one agent sees whole',
  whenToUse:
    'Too many to weigh at once, or a matter of taste where the maker would prefer its own: rank candidates, tickets, ideas or designs, or make options and keep the best. "rank these", "pick the top 3", "a tournament for the name of X". args: the ask as text, or {ask, items, by, top}; items is a list or where to read it (none: they are made), by is what makes one better, top how many to return (default 3). Two to five options that are hard to undo are /gigadecide. One thing stretched in this session is /riff.',
  phases: [
    { title: 'Frame', detail: 'what better means, what is a must, and the items' },
    { title: 'Make', detail: 'only without items: five makers, each from its own angle' },
    {
      title: 'Compare',
      detail: 'each item ranked in two different groups, the better half goes on',
    },
    { title: 'Vet', detail: 'the finalists held against every must, live' },
    { title: 'Final', detail: 'three judges, each seeing another order, tallied in code' },
  ],
};

const A = typeof args === 'string' ? { ask: args.trim() } : (args ?? {});
const KEYS = ['ask', 'by', 'items', 'top'];
const odd = Object.keys(A).filter((k) => !KEYS.includes(k));
if (odd.length || !(A.ask || A.items) || !(Number.isInteger(A.top ?? 3) && (A.top ?? 3) > 0))
  throw new Error(
    `gigarank takes the ask as text, or {${KEYS}} with an ask or items, and top a whole number; got ${odd}`,
  );
// the items one judge compares, and those one run takes
const GROUP = 10;
const MOST = 300;
// the most a final judge orders at once: up to here there are no rounds, and places past it come from them
const FINAL = 12;
const JUDGES = 3;
// the times places that fail a must are filled from below
const VETS = 3;
const arr = (items) => ({ items, type: 'array' });
const obj = (properties) => ({ properties, required: Object.keys(properties), type: 'object' });
const str = { type: 'string' };
// an agent that dies, by null or by throwing, gives nothing: what follows says what was lost
const run = (phase, label, prompt, schema, effort = 'medium') =>
  agent(prompt, { effort, label, model: 'opus', phase, schema })
    .then(trimmed)
    .catch((e) => log(`${label}: ${e.message}`));
// an empty answer can come as a line break
const trimmed = (got) =>
  JSON.parse(JSON.stringify(got ?? null), (_, v) =>
    typeof v === 'string' ? v.trim().replace(/^""$/u, '') : v,
  );
const ASK = `The ask: ${A.ask ?? 'put these items in order, best first'}${A.by ? `\nWhat makes one better: ${A.by}` : ''}`;
const READ_ONLY = 'Change nothing.';

const given =
  Array.isArray(A.items) && A.items.map((x) => (typeof x === 'string' ? x : JSON.stringify(x)));
const frame = await run(
  'Frame',
  'frame',
  `${ASK}\n${given ? `The items:\n${given.map((x, i) => `${i + 1}. ${x}`).join('\n')}` : A.items ? `The items: ${A.items}` : 'If the ask names items or where they are, those are the items; otherwise there are none, and others will make them.'}\n\nSet up a fair comparison; rank nothing yourself. \`items\`: every item, a place to read them counted first and read to its end, since a listing command stops at a limit of its own (past ${MOST} items, list none: \`problem\` says how many there are, and that one run compares ${MOST}); each \`name\` unique and \`face\` what a judge needs to weigh it without looking further, in at most 60 words, from the item itself and in even wording that favours none; for a long item also say where it is; \`number\` is its number in the list above, 0 where that has none. \`better\`: two to four tests that tell a better item from a worse one when two are laid side by side, the weightiest first. \`musts\`: what an item has to meet to count at all, each checkable by looking or running, none if none. \`angles\`: when there are no items, five ways of making them that differ in kind, so that their results differ; otherwise none. \`problem\`: items were named, or a place to read them, and you could not find them: say what is missing, and give no angles; else "". \`top\`: how many the ask wants back, 0 when it does not say. ${READ_ONLY}`,
  obj({
    angles: arr(str),
    better: arr(str),
    items: arr(obj({ face: str, name: str, number: { type: 'integer' } })),
    musts: arr(str),
    problem: str,
    top: { type: 'integer' },
  }),
);
if (!frame || frame.problem) return { stopped: frame?.problem ?? 'the first agent died' };
const lost = [];
const TOP = A.top ?? (frame.top > 0 ? frame.top : 3);
const RUBRIC = `${ASK}\nBetter means, weightiest first:\n${frame.better.map((b) => `- ${b}`).join('\n')}${frame.musts.length ? `\nMusts:\n${frame.musts.map((m) => `- ${m}`).join('\n')}` : ''}`;

const framed = new Set(frame.items.map((x) => x.number));
// one the framer passed over still enters, in its own words
let pool = [
  ...frame.items,
  ...(given || [])
    .map((face, i) => ({ face, name: `${i + 1}. ${face.slice(0, 60)}`, number: i + 1 }))
    .filter((x) => !framed.has(x.number)),
];
if (!pool.length) {
  const made = await parallel(
    frame.angles.map(
      (angle, i) => () =>
        run(
          'Make',
          `make ${i + 1}`,
          `${RUBRIC}\n\nMake candidates from one angle only, others take the rest: ${angle}\nWrite down far more than you return, go past the first that come, then return the eight that would do best side by side with strangers and that differ from one another. \`name\`: the candidate; \`face\`: what it is and why it works, in at most 40 words. ${READ_ONLY}`,
          obj({ items: arr(obj({ face: str, name: str })) }),
          'high',
        ),
    ),
  );
  lost.push(...frame.angles.filter((_, i) => !made[i]).map((angle) => `its maker died: ${angle}`));
  pool = made.flatMap((m) => m?.items ?? []);
}
const byName = new Map();
for (const x of pool) {
  const key = x.name.trim().toLowerCase();
  // makers who meet at one name made one thing; two items given to be ranked stay two
  if (!byName.has(key)) byName.set(key, x);
  else if (x.number !== undefined) {
    const name = `${x.name} (${byName.size + 1})`;
    byName.set(name.toLowerCase(), { ...x, name });
  }
}
pool = [...byName.values()];
const entered = pool.length;
// with no order to give: what to do about it, unless a death is why
const halt = (stopped, next, more) => ({
  stopped,
  next: lost.length ? 'run it again: `lost` names who died' : next,
  lost,
  ...more,
});
if (entered < 2)
  return halt(`only ${entered} to compare`, 'name more items to compare', { items: pool });
if (entered > MOST)
  return halt(
    `${entered} items, and one run compares ${MOST}, at about two agents for every five`,
    'leave out what plainly cannot win, or rank it in parts and then the best of each',
  );

const shown = (items) =>
  items
    .map((x, i) => `${i + 1}. ${x.name}: ${x.face}${x.vet ? ` [checked: ${x.vet}]` : ''}`)
    .join('\n');
const ORDER = obj({
  order: arr({ type: 'integer' }),
  why: { ...str, description: 'one sentence: what put the first before the second' },
});
// best first, as indexes into `items`; null when the answer is not each number once
const order = async (phase, label, items, effort) => {
  const ask = () =>
    run(
      phase,
      label,
      `${RUBRIC}\n\nLay these side by side and order them, best first. Judge the thing, not how well its line is written, and not its place in this list.\n${shown(items)}\n\n\`order\`: every number once. ${READ_ONLY}`,
      ORDER,
      effort,
    );
  for (let tries = 0; tries < 2; tries++) {
    const answer = await ask();
    const at = answer?.order.map((n) => n - 1) ?? [];
    if (at.length === items.length && items.every((_, i) => at.includes(i)))
      return { at, why: answer.why };
  }
  return null;
};
const grouped = (items) => {
  const n = Math.ceil(items.length / GROUP);
  return Array.from({ length: n }, (_, g) => items.filter((_x, i) => i % n === g));
};

const out = [];
let stage = 0;
while (pool.length > FINAL) {
  stage++;
  const score = new Map(pool.map((x) => [x, []]));
  // dealt twice, the second time down the columns of the first, so each meets other neighbours
  const deal = grouped(pool);
  const second = grouped(deal.flat());
  await parallel(
    [...deal, ...second].map((items, g) => async () => {
      const group = `round ${stage} group ${g + 1}`;
      const got = await order('Compare', group, items);
      if (!got) lost.push(`${group}: its judge gave no order, twice`);
      got?.at.forEach((i, place) =>
        score.get(items[i]).push(place / Math.max(1, items.length - 1)),
      );
    }),
  );
  if (![...score.values()].some((s) => s.length))
    return halt(`no judge of round ${stage} gave an order`, '', { items: pool.map((x) => x.name) });
  // one no judge ranked stands in the middle: a dead judge neither drops nor lifts it
  const mean = (x) => {
    const s = score.get(x);
    return s.length ? s.reduce((a, b) => a + b, 0) / s.length : 0.5;
  };
  const sorted = pool.toSorted((x, y) => mean(x) - mean(y));
  const keep = Math.max(FINAL, Math.ceil(pool.length / 2));
  out.unshift(...sorted.slice(keep));
  pool = sorted.slice(0, keep);
  log(`round ${stage}: ${sorted.length} compared, ${keep} go on`);
}

const failed = [];
const unvetted = [];
const passed = [];
// all that are asked for are held against the musts, a final's worth at a time
const wanted = Math.max(pool.length, Math.min(TOP, entered));
const LOOKS = Math.ceil(wanted / FINAL) - 1 + VETS;
for (let look = 1; frame.musts.length && pool.length; look++) {
  const vetted = await run(
    'Vet',
    'vet the finalists',
    `${RUBRIC}\n\nHold each finalist against every must by looking or running, never from memory.\n${shown(pool)}\n\nFor every one, in order: \`fails\`, the must it breaks and what showed it, or "" when it meets all; \`vet\`, what you saw that bears on how good it is, one sentence. ${READ_ONLY}`,
    obj({ vets: arr(obj({ fails: str, vet: str })) }),
    'high',
  );
  pool.forEach((x, i) => {
    const got = vetted?.vets[i];
    if (!got) unvetted.push(x.name);
    if (got?.fails) failed.push(`${x.name}: ${got.fails}`);
    else passed.push({ ...x, vet: got?.vet });
  });
  // the places of those that failed go to the next best below
  pool = look < LOOKS ? out.splice(0, Math.min(FINAL, wanted - passed.length)) : [];
}
if (frame.musts.length) pool = passed.slice(0, FINAL);
// what comes after the final's places: where there are musts, only what was held against them
const after = frame.musts.length ? passed.slice(FINAL) : out;
if (!pool.length)
  return halt(
    'none that was vetted meets every must',
    `ease a must, or name more items${out.length ? `: ${out.length} that ranked lower were never held against them` : ''}`,
    { failedAMust: failed },
  );

const votes = (
  await parallel(
    Array.from({ length: pool.length > 1 ? JUDGES : 0 }, (_, j) => async () => {
      const cut = Math.floor((j * pool.length) / JUDGES);
      const items = [...pool.slice(cut), ...pool.slice(0, cut)];
      const got = await order('Final', `judge ${j + 1}`, items, 'high');
      return got && { names: got.at.map((i) => items[i].name), why: got.why };
    }),
  )
).filter(Boolean);
if (pool.length > 1 && votes.length < JUDGES)
  lost.push(`${JUDGES - votes.length} of the ${JUDGES} final judges died`);
if (pool.length > 1 && !votes.length)
  return halt('every final judge failed', '', { finalists: pool.map((x) => x.name) });
const place = (x) => votes.reduce((sum, v) => sum + v.names.indexOf(x.name), 0);
const final = pool.toSorted((x, y) => place(x) - place(y));
const top = [...final, ...after].slice(0, TOP);
const notes = [
  lost.length &&
    'agents died (`lost`), so the order is rougher than it looks: run it again if it is close',
  unvetted.length && 'hold the `unvetted` against the musts: their checker died',
  top.length < Math.min(TOP, entered) &&
    `only ${top.length} of the ${TOP} asked for met every must${out.length ? `, and ${out.length} that ranked lower were never held against them` : ''}`,
  top.length > final.length &&
    `past place ${final.length} the order is by the rounds alone, and rough`,
].filter(Boolean);
// the outcome leads: a caller is shown only the head of a long result
return {
  top: top.map((x) => `${x.name}: ${x.face}`),
  agreed: votes.length > 1 && votes.every((v) => v.names[0] === votes[0].names[0]),
  lost,
  next: `${notes.map((note) => `${note}. `).join('')}the pick is the owner’s; one that is hard to undo goes to /gigadecide with the top as its options`,
  why: votes.map((v) => `${v.names[0]}: ${v.why}`),
  failedAMust: failed,
  unvetted,
  // below the finalists the order is by the round each left in, and rough
  order: [...final, ...new Set([...after, ...out])].map((x) => x.name),
  scale: { size: entered, unit: 'items', found: top.length },
  entered,
  judges: votes.length,
  better: frame.better,
};
