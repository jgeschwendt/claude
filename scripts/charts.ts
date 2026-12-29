#!/usr/bin/env bun
// The docs gate: every page beside a mod's or skill's source listed on docs/index.html, the
// cover; the render sites on subether's page, the engine's own list; subether's docs/data/hooks.json, the hook graph's data, against the source it describes — every `on(` call
// in register.tsx (event, matcher, function, file, catch shape), every atom in types/index.d.ts, every read and write a
// listed atom, every function exported by its file; call.json a well-formed state machine, its owners a fixed set and
// each write one of its hook's effects; line-walk's page's ladder tables, cell for cell, SKILL.md's; kanōn's
// kanon.json and texts/, each source in its own text's file, their ids and sources unique, every id they or its page point at there, each question with a core and its families, the counts and works of both alike. Regexes over the source text; each mismatch is one line, exit 1.
import {
  boolean,
  enums,
  float,
  list,
  nullable,
  optional,
  parse,
  record,
  string,
  unknown,
} from 'verax';
import { loose } from '#loose';

const HOOKS = 'plugins/subether/hooks';
// the fields the checks below read, and no others
const named = list(loose('named', { name: string() }));
const writeShape = loose('write', { hook: string(), target: string() });
const written = optional(list(writeShape));
const atomShape = loose('atom', { file: nullable(string()), name: string() });
const effectShape = loose('effect', { kind: string(), target: string() });
const hookShape = loose('hook', {
  catch: string(),
  effects: list(effectShape),
  event: string(),
  file: string(),
  fn: nullable(string()),
  id: string(),
  matcher: unknown(),
  reads: list(string()),
  writes: list(string()),
});
const dataShape = loose('hooks.json', {
  atoms: list(atomShape),
  events: named,
  hooks: list(hookShape),
  kinds: named,
});
const stateShape = loose('state', {
  col: float(),
  initial: optional(boolean()),
  name: string(),
  owner: string(),
  row: float(),
  terminal: optional(boolean()),
  writes: written,
});
const transitionShape = loose('transition', { from: string(), to: string(), writes: written });
const machineShape = loose('call.json', {
  owners: named,
  states: list(stateShape),
  transitions: list(transitionShape),
});

const DATA = 'plugins/subether/docs/data';
const data = parse(await Bun.file(`${DATA}/hooks.json`).json(), dataShape);
const machine = parse(await Bun.file(`${DATA}/call.json`).json(), machineShape);
const [register, types] = await Promise.all([
  Bun.file(`${HOOKS}/register.tsx`).text(),
  Bun.file('plugins/subether/types/index.d.ts').text(),
]);
const glob = new Bun.Glob('*.{ts,tsx}');
const sources = new Map(
  await Promise.all(
    [...glob.scanSync(HOOKS)].map(async (file): Promise<[string, string]> => [
      file,
      await Bun.file(`${HOOKS}/${file}`).text(),
    ]),
  ),
);

/**
A JSON value with its object keys sorted, so two spellings of one matcher compare equal
*/
const canon = (value: unknown): string =>
  JSON.stringify(value, (_key, item: unknown) =>
    typeof item === 'object' && item !== null && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item).toSorted(([one], [other]) => one.localeCompare(other)),
        )
      : item,
  );

/**
Each imported name's file
*/
const imports = new Map(
  register
    .matchAll(/import \{(?<names>[^}]*)\} from '\.\/(?<stem>\w+)'/gu)
    .flatMap(({ groups: { names = '', stem = '' } = {} }) => {
      const file = sources.has(`${stem}.ts`) ? `${stem}.ts` : `${stem}.tsx`;
      return names.split(',').map((name): [string, string] => [name.trim(), file]);
    }),
);

/**
A `.catch(` handler's shape: none, `async …` passing on, or a named handler denying
*/
const shapeOf = (handler: string | undefined): string => {
  if (handler === undefined) {
    return 'none';
  }
  return handler === 'async' ? 'pass' : 'deny';
};

/**
One `on(` statement's key: event, matcher, file, function, catch shape; an inline stub is register.tsx's, no function
*/
const wired = register
  .replaceAll(/^\s*\/\/.*$/gmu, '')
  .matchAll(/^\s*on\(\s*'(?<event>[^']+)',\s*(?<rest>[^]*?)\);$/gmu)
  .map(({ groups: { event = '', rest = '' } = {} }) => {
    const literal = /^\{[^]*?\}(?=,)/u.exec(rest)?.[0];
    // a pattern matcher compares as its source text
    const json = literal
      ?.replaceAll(/(?<=: )\/[^/]*\/u/gu, (pattern) => JSON.stringify(pattern))
      .replaceAll("'", '"')
      .replaceAll(/(?<key>\w+)\s*:/gu, '"$<key>":');
    const { name } = /^(?:\{[^]*?\},\s*)?(?!async\b)(?<name>\w+)/u.exec(rest)?.groups ?? {};
    const { handler } = /\.catch\(\s*(?<handler>\w+)/u.exec(rest)?.groups ?? {};
    const shape = shapeOf(handler);
    return canon([
      event,
      json === undefined ? '' : JSON.parse(json),
      name === undefined ? 'register.tsx' : imports.get(name),
      name ?? '',
      shape,
    ]);
  })
  .toArray();
const listed = data.hooks.map((hook) =>
  canon([hook.event, hook.matcher ?? '', hook.file, hook.fn ?? '', hook.catch]),
);

const { body = '' } = /subether: \{(?<body>[^]*?)\n {4}\};/u.exec(types)?.groups ?? {};
const declared = body
  .matchAll(/^\s+(?<name>\w+)\??:/gmu)
  .map(({ groups: { name = '' } = {} }) => name)
  .toArray();
/**
Whether `file` exports `name`
*/
const doesExport = (file: string, name: string): boolean => {
  const exported = new RegExp(`export \\{[^}]*\\b${name}\\b`, 'u');
  return exported.test(sources.get(file) ?? '');
};
const atoms = new Set(data.atoms.map((atom) => atom.name));
const events = new Set(data.events.map((event) => event.name));
const kinds = new Set(data.kinds.map((kind) => kind.name));
const ids = new Set(data.hooks.map((hook) => hook.id));

/**
call.json's fixed owners, its states by name, the states reachable from the initial one, and its writes
*/
const OWNERS = new Set(['engine', 'guard', 'tool']);
const owners = new Set(machine.owners.map(({ name }) => name));
const stateNames = new Set(machine.states.map(({ name }) => name));
const initials = machine.states.filter(({ initial }) => initial === true);
/**
`names` and every state a transition out of one of them reaches, to the fixed point
*/
const reach = (names: Set<string>): Set<string> => {
  const next = names.union(
    new Set(machine.transitions.filter(({ from }) => names.has(from)).map(({ to }) => to)),
  );
  return next.size === names.size ? names : reach(next);
};
const reached = reach(new Set(initials.map(({ name }) => name)));
const cells = new Set(machine.states.map(({ col, row }) => `${col},${row}`));
const machineWrites = [
  ...machine.states.flatMap(({ name, writes = [] }) =>
    writes.map((write) => ({ ...write, at: `call: ${name}` })),
  ),
  ...machine.transitions.flatMap(({ from, to, writes = [] }) =>
    writes.map((write) => ({ ...write, at: `call: ${from} → ${to}` })),
  ),
];
const effectsOf = new Map(
  data.hooks.map((hook) => [hook.id, new Set(hook.effects.map(({ target }) => target))]),
);

/**
line-walk's page's ladder tables, row by row, against SKILL.md's, the one source its figure and the driver read
*/
const [skill, page] = await Promise.all([
  Bun.file('skills/line-walk/SKILL.md').text(),
  Bun.file('skills/line-walk/docs/index.html').text(),
]);
const { ladder = '' } = /^## The ladder\n(?<ladder>[^]*?)^## /mu.exec(skill)?.groups ?? {};
const skillRows = ladder
  .split('\n')
  .filter((line) => line.startsWith('|') && !line.startsWith('| -') && !line.includes('| ---'))
  .map((line) =>
    line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim()),
  )
  .filter(([name]) => name !== 'rung' && name !== 'walk');
const { section = '' } =
  /<section[^>]*id="ladder"[^>]*>(?<section>[^]*?)<\/section>/u.exec(page)?.groups ?? {};
const pageRows = section
  .matchAll(/<tr>(?<row>(?:<td>[^<]*<\/td>)+)<\/tr>/gu)
  .map(({ groups: { row = '' } = {} }) =>
    row
      .matchAll(/<td>(?<cell>[^<]*)<\/td>/gu)
      .map(({ groups: { cell = '' } = {} }) => cell)
      .toArray(),
  )
  .toArray();
const ladderErrors =
  JSON.stringify(skillRows) === JSON.stringify(pageRows) && skillRows.length > 0
    ? []
    : ["skills/line-walk/docs/index.html's ladder tables differ from its SKILL.md's"];

/**
each page beside its source, listed on the cover at the address scripts/pages.ts serves it
*/
const cover = await Bun.file('docs/index.html').text();
const colocated = new Bun.Glob('{plugins,skills}/*/docs/index.html');
const names = [...colocated.scanSync('.')]
  .map((path) => path.replace(/\/docs\/index\.html$/u, ''))
  .toSorted((one, other) => one.localeCompare(other));

/**
the render sites subether's page draws, against the engine's types where a session has written them (not in CI)
*/
const engine = Bun.file('plugins/subether/.claude-plugin/types/claude-code/index.d.ts');
const engineTypes = (await engine.exists()) ? await engine.text() : undefined;
const subetherPage = await Bun.file('plugins/subether/docs/index.html').text();
const { screen = '' } =
  /<section[^>]*id="screen"[^>]*>(?<screen>[^]*?)<\/section>/u.exec(subetherPage)?.groups ?? {};
const { union = '' } =
  /type RenderComponent = (?<union>[^;]*);/u.exec(engineTypes ?? '')?.groups ?? {};
const drawn = new Set(
  screen
    .matchAll(/<code>(?<site>[A-Z]\w+)<\/code>/gu)
    .map(({ groups: { site = '' } = {} }) => site),
);
const sites = new Set(
  union.matchAll(/'(?<site>\w+)'/gu).map(({ groups: { site = '' } = {} }) => site),
);
const siteErrors =
  engineTypes === undefined || (sites.size > 0 && sites.symmetricDifference(drawn).size === 0)
    ? []
    : [
        `subether's page and the engine's types differ on render sites: ${[...sites.symmetricDifference(drawn)].join(', ')}`,
      ];

/**
kanōn's corpus: every id, old ones too, is an address on its page (`#id`), so they are one set with the ids the page itself
has; a core's `not` ends on the id of the structure to use instead; a structure's `works` are its sources' titles, each
spelt one way in every file, and `sources` their count; `kanon text` asks for a source by its find and place, one in all the files.
`texts` lists each file of texts/ but searched.json with its work, and where a work has several the `part` its places begin
with; a source stands in its work's file, or in searched.json where its work has none.
A family too big to read is split: its parts name it in `under`, one level deep, and hold what it held.
A choice has two sides, and names on each the structures that take it, by their ids of today and none on both
*/
const coreShape = loose('core', { not: string(), problem: string() });
const strings = list(string());
const structureShape = loose('structure', {
  alsoIn: optional(strings),
  core: optional(coreShape),
  family: string(),
  id: string(),
  sources: float(),
  was: optional(strings),
  works: strings,
});
const familyShape = loose('family', {
  ask: string(),
  id: string(),
  question: string(),
  under: optional(string()),
});
const questionShape = loose('question', { covers: string(), id: string(), question: string() });
const textShape = loose('text', {
  file: string(),
  part: optional(string()),
  work: string(),
});
const sideShape = loose('side', { ids: strings });
const choiceShape = loose('choice', { id: string(), sides: list(sideShape) });
const kanonShape = loose('kanon.json', {
  choices: list(choiceShape),
  families: list(familyShape),
  questions: list(questionShape),
  structures: list(structureShape),
  texts: list(textShape),
});
const sourceShape = loose('source', {
  account: string(),
  author: optional(string()),
  checked: enums(['opened', 'part', 'read', 'recalled']),
  date: optional(string()),
  find: string(),
  place: string(),
  work: string(),
});
const KANON = 'skills/kanon/docs';
const FEWEST_FAMILIES = 4;
const MOST_FAMILIES = 10;
const MOST_IN_FAMILY = 16;
const kanon = parse(await Bun.file(`${KANON}/kanon.json`).json(), kanonShape);
const textGlob = new Bun.Glob('**/*.json');
const textPaths = await Array.fromAsync(textGlob.scan(`${KANON}/texts`));
const heldIn = await Promise.all(
  textPaths
    .toSorted((one, other) => one.localeCompare(other))
    .map(async (path) => {
      const held = parse(
        await Bun.file(`${KANON}/texts/${path}`).json(),
        record(list(sourceShape)),
      );
      const file = path.replace(/\.json$/u, '');
      return Object.entries(held).flatMap(([id, own]) =>
        own.map((source) => ({ file, id, source })),
      );
    }),
);
const placed = heldIn.flat();
const sourcesOf = Map.groupBy(placed, ({ id }) => id);
/**
the file a source stands in: its part's, else its work's, else the one for works that have none
*/
const fileOf = ({ place, work }: { place: string; work: string }): string => {
  const own = kanon.texts.filter((text) => text.work === work);
  const inPart = own.find(({ part }) => part !== undefined && place.startsWith(part));
  return (inPart ?? own.find(({ part }) => part === undefined))?.file ?? 'searched';
};
const textFiles = new Set(['searched', ...kanon.texts.map(({ file }) => file)]);
const kanonPage = await Bun.file(`${KANON}/index.html`).text();
/**
each text that is in `texts` more than once
*/
const repeated = (texts: string[]): string[] =>
  [...Map.groupBy(texts, (each) => each)]
    .filter(([, { length }]) => length > 1)
    .map(([text]) => text);
/**
the ids the page's own markup gives or links to
*/
const inPage = (attribute: string): string[] =>
  kanonPage
    .matchAll(new RegExp(` ${attribute}(?<id>[^"$]+)"`, 'gu'))
    .map(({ groups: { id = '' } = {} }) => id)
    .toArray();
const questionIds = new Set(kanon.questions.map(({ id }) => id));
const splitIds = new Set(kanon.families.flatMap(({ under }) => under ?? []));
/**
the families that hold structures: every one that is not split
*/
const familyIds = new Set(kanon.families.map(({ id }) => id).filter((id) => !splitIds.has(id)));
const todays = new Set(kanon.structures.map(({ id }) => id));
const structureIds = new Set(kanon.structures.flatMap(({ id, was = [] }) => [id, ...was]));
const addresses = [
  ...kanon.questions.map(({ id }) => id),
  ...kanon.families.map(({ id }) => id),
  ...kanon.choices.map(({ id }) => id),
  ...kanon.structures.flatMap(({ id, was = [] }) => [id, ...was]),
  ...inPage('id="'),
];
const allSources = placed.map(({ source }) => source);
const titles = [...new Set(allSources.map(({ work }) => work))];
/**
a title without case, accents, signs or a leading `the`, by which two spellings of it meet
*/
const plainly = (title: string): string =>
  title
    .normalize('NFD')
    .toLowerCase()
    .replace(/^the /u, '')
    .replaceAll(/[^\p{L}\p{N}]/gu, '');
const kanonErrors = [
  ...repeated(addresses).map((id) => `id ${id} repeats`),
  ...kanon.families
    .filter(({ question }) => !questionIds.has(question))
    .map(({ id, question }) => `family ${id}: question ${question} is not listed`),
  ...kanon.families
    .filter(
      ({ question, under }) =>
        under !== undefined &&
        kanon.families.every(
          (family) =>
            family.id !== under || family.question !== question || family.under !== undefined,
        ),
    )
    .map(({ id, under }) => `family ${id}: ${under ?? ''} is no family of its question's own`),
  ...[...familyIds]
    .map((id) => ({ count: kanon.structures.filter(({ family }) => family === id).length, id }))
    .filter(({ count }) => count === 0 || count > MOST_IN_FAMILY)
    .map(({ count, id }) => `family ${id} holds ${count} structures, not 1 to ${MOST_IN_FAMILY}`),
  ...repeated(titles.map((title) => plainly(title))).map(
    (plain) =>
      `one work is spelt several ways: ${titles.filter((title) => plainly(title) === plain).join(' | ')}`,
  ),
  ...kanon.questions.flatMap(({ id }) => {
    const count = kanon.families.filter(
      (family) => family.question === id && family.under === undefined,
    ).length;
    return [
      ...(kanon.structures.some(({ core }) => core?.problem === id)
        ? []
        : [`question ${id} has no core`]),
      ...(count >= FEWEST_FAMILIES && count <= MOST_FAMILIES
        ? []
        : [`question ${id} has ${count} families, not ${FEWEST_FAMILIES} to ${MOST_FAMILIES}`]),
    ];
  }),
  ...kanon.structures.flatMap(({ alsoIn = [], core, family, id, sources: count, works }) => {
    const instead = /[a-z0-9-]+(?=\.?$)/u.exec(core?.not ?? '')?.[0] ?? '';
    const own = sourcesOf.get(id) ?? [];
    const ownWorks = new Set(own.map(({ source }) => source.work));
    return [
      ...[family, ...alsoIn]
        .filter((each) => !familyIds.has(each))
        .map((each) => `${id}: family ${each} is not listed, or is split`),
      ...(core === undefined || questionIds.has(core.problem)
        ? []
        : [`${id}: core question ${core.problem} is not listed`]),
      ...(core === undefined || structureIds.has(instead)
        ? []
        : [`${id}: core.not ends on no structure's id: ${instead}`]),
      ...(own.length === count && count > 0
        ? []
        : [`${id}: ${count} sources counted, ${own.length} in texts/`]),
      ...(ownWorks.symmetricDifference(new Set(works)).size === 0
        ? []
        : [`${id}: its works are not its sources' works`]),
    ];
  }),
  ...sourcesOf
    .keys()
    .filter((id) => kanon.structures.every((structure) => structure.id !== id))
    .map((id) => `texts/ has ${id}, kanon.json does not`),
  ...kanon.choices.flatMap(({ id, sides }) => {
    const taking = sides.flatMap((side) => side.ids);
    return [
      ...(sides.length === 2 && sides.every((side) => side.ids.length > 0)
        ? []
        : [`choice ${id} has not two sides with a structure on each`]),
      ...repeated(taking).map((each) => `choice ${id} names ${each} twice`),
      ...taking
        .filter((each) => !todays.has(each))
        .map((each) => `choice ${id}: ${each} is no structure's id of today`),
    ];
  }),
  ...repeated(kanon.texts.map(({ file }) => file)).map((file) => `text ${file} is listed twice`),
  ...[
    ...textFiles.symmetricDifference(
      new Set(textPaths.map((path) => path.replace(/\.json$/u, ''))),
    ),
  ].map((file) => `texts/${file}.json is only there or only listed`),
  ...placed
    .filter(({ file, source }) => file !== fileOf(source))
    .map(({ file, source }) => `source ${source.find} is in ${file}, not ${fileOf(source)}`),
  ...repeated(allSources.map(({ find, place }) => `${find} at ${place}`)).map(
    (each) => `source ${each} repeats`,
  ),
  ...allSources
    .filter(({ account, place, work }) => [account, place, work].includes(''))
    .map(({ find }) => `source ${find} is without a work, a place or an account`),
  ...inPage('href="#')
    .filter((id) => !addresses.includes(id))
    .map((id) => `the page links #${id}, which is not there`),
].map((error) => `kanon: ${error}`);

const errors = [
  ...siteErrors,
  ...kanonErrors,
  ...names
    .filter((name) => !cover.includes(`href="${name}/"`))
    .map((name) => `docs/index.html does not list ${name}/`),
  ...ladderErrors,
  ...wired
    .filter((key) => !listed.includes(key))
    .map((key) => `register.tsx wires ${key}, hooks.json does not`),
  ...listed
    .filter((key) => !wired.includes(key))
    .map((key) => `hooks.json lists ${key}, register.tsx does not wire it`),
  ...declared
    .filter((name) => !atoms.has(name))
    .map((name) => `atom ${name} is declared, not listed`),
  ...[...atoms]
    .filter((name) => !declared.includes(name))
    .map((name) => `atom ${name} is listed, not declared`),
  ...[...events]
    .filter((name) => data.hooks.every((hook) => hook.event !== name))
    .map((name) => `event ${name} has no hook`),
  ...data.atoms
    .filter(
      ({ file, name }) =>
        typeof file === 'string' && sources.get(file)?.includes(`atom({ key: '${name}'`) !== true,
    )
    .map(({ file, name }) => `atom ${name}: ${file ?? ''} declares no atom`),
  ...data.hooks.flatMap((hook) => [
    ...(events.has(hook.event) ? [] : [`${hook.id}: event ${hook.event} is not listed`]),
    ...[...hook.reads, ...hook.writes]
      .filter((name) => !atoms.has(name))
      .map((name) => `${hook.id}: ${name} is no listed atom`),
    ...hook.effects
      .filter(({ kind }) => !kinds.has(kind))
      .map(({ kind }) => `${hook.id}: effect kind ${kind} is not listed`),
    ...(typeof hook.fn !== 'string' || doesExport(hook.file, hook.fn)
      ? []
      : [`${hook.id}: ${hook.file} does not export ${hook.fn}`]),
  ]),
  ...(ids.size === data.hooks.length ? [] : ['hook ids repeat']),
  ...[...owners]
    .filter((name) => !OWNERS.has(name))
    .map((name) => `call: owner ${name} is not one of ${[...OWNERS].join(', ')}`),
  ...machine.states
    .filter(({ owner }) => !owners.has(owner))
    .map(({ name, owner }) => `call: ${name}'s owner ${owner} is not listed`),
  ...(stateNames.size === machine.states.length ? [] : ['call: state names repeat']),
  ...(initials.length === 1 ? [] : [`call: ${initials.length} initial states, not one`]),
  ...machine.transitions
    .flatMap(({ from, to }) => [from, to])
    .filter((name) => !stateNames.has(name))
    .map((name) => `call: transition state ${name} is not listed`),
  ...machine.states
    .filter(
      ({ name, terminal = false }) =>
        terminal === machine.transitions.some(({ from }) => from === name),
    )
    .map(({ name, terminal = false }) =>
      terminal
        ? `call: terminal ${name} has a way out`
        : `call: ${name} has no way out, not terminal`,
    ),
  ...machine.states
    .filter(({ name }) => !reached.has(name))
    .map(({ name }) => `call: ${name} is unreachable from the initial state`),
  ...machineWrites
    .filter(({ hook, target }) => effectsOf.get(hook)?.has(target) !== true)
    .map(({ at, hook, target }) => `${at}: write ${target} is no effect of hook ${hook}`),
  ...(cells.size === machine.states.length ? [] : ['call: two states share a grid cell']),
];

if (errors.length > 0) {
  console.log(errors.join('\n'));
  process.exitCode = 1;
}
