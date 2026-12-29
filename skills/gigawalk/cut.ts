// A target cut into parts that own every character of it once (`cut`); what each uses and is used by, by name (`link`);
// the key that says whether anything a look at it was shown has changed (`keyOf`); its likely twins (`twinsOf`); and an
// edit's place inside its part's ground (`patchesOf`).
import { type Span, isCode, isDocument, spansOf, statementsIn } from './layout';

/**
one statement, or section: its text, an inner part's ground in it as that part's face, and the names it declares
*/
type Block = { code: string; names: string[] };
type Place = Pick<Span, 'from' | 'to'>;
type Patch = Place & { text: string };
/**
an inner part's ground, its name as `text`, and its face
*/
type Hole = Patch & { face: string };
/**
`code` is what an agent is shown: the part's text with each hole, an inner part's ground, as `⟨name⟩`
*/
type Part = {
  blocks: Block[];
  code: string;
  file: string;
  from: number;
  holes: Hole[];
  id: string;
  isData: boolean;
  isInner: boolean;
  to: number;
};
type Links = { usedBy: Part[]; uses: Part[] };

// lines past which a part gives up its inner blocks, and those an inner block needs to be worth one
const LONG = 60;
const SMALL = 12;
// lines neighbouring small blocks may share a part for
const SHARED = 30;
const LABELLED = 4;
const RADIX = 36;
const TWINS = 20;
// words a part needs to have a twin, and the parts past which a word tells none apart
const TELLING = 12;
const COMMON = 50;
const NO_LINKS: Links = { usedBy: [], uses: [] };
// how a function's declaration starts, and how the line that opens its body ends, which one that opens a type does not
const BODIES: [RegExp, RegExp][] = [
  [
    /^(?:[\w"]+(?:\([^)]*\))?\s+)*(?:fn|func|function\*?|defp?|defmacrop?)\s|^(?!.*\b(?:class|enum|interface|object|record|struct|type)\s)(?:[\w$<>[\],.?*&]+\s+)*[\w$#~-]+(?:<[^(]*>)?\s*\(/u,
    /(?:^|[^\s:|&<=,(])\s*\{$|:$|\bdo$/u,
  ],
  [/^(?:export\s+)?(?:default\s+)?(?:const|let|var)\b/u, /[=]>(?:\s*[{([])?$/u],
];

const digest = (text: string): string => Bun.hash(text).toString(RADIX);
const flat = (text: string): string => text.replaceAll(/\s+/gu, ' ').trim();
const linesIn = (text: string): number => text.split('\n').length;
const sum = <T>(items: Iterable<T>, sizeOf: (item: T) => number): number => {
  let total = 0;
  for (const item of items) {
    total += sizeOf(item);
  }
  return total;
};

/**
`text`, or what of it is `within`, with every patch made, none touching another
*/
const patched = (text: string, patches: readonly Patch[], within?: Place): string => {
  const { from: start, to: end } = within ?? { from: 0, to: text.length };
  let done = '';
  let at = start;
  const inOrder = patches.toSorted((left, right) => left.from - right.from);
  for (const { from, text: next, to } of inOrder) {
    done += text.slice(at, from) + next;
    at = to;
  }
  return done + text.slice(at, end);
};
/**
the text of `code` that names things: a document's code spans, code without its comments
*/
const speaking = (file: string, code: string): string =>
  isDocument(file)
    ? (code.match(/^```[^]*?^```|`[^`\n]+`|<code[^>]*>[^]*?<\/code>/gmu) ?? []).join('\n')
    : code.replaceAll(/(?<=^|\s)\/\*[^]*?\*\/|^\s*(?:\/\/|# ).*$/gmu, '');
/**
what a user sees of a block: a function's text up to its body, over however many lines, and all of anything else
*/
const faceOf = (code: string): string => {
  const [indent = ''] = /^[ \t]*(?=\S)/mu.exec(code) ?? [];
  const lines = code.split('\n').map((line) => line.trimEnd());
  // the first line at its own indent to declare one, past any attributes, says what it is
  const [, body] =
    lines
      .values()
      .map((line) => BODIES.find(([declares]) => declares.test(line.slice(indent.length))))
      .find((found) => found !== undefined) ?? [];
  let depth = 0;
  const last = lines.findIndex((line) => {
    depth += line.split(/[([{]/u).length - line.split(/[)\]}]/u).length;
    return body?.test(line) === true && depth === (/[([{]$/u.test(line) ? 1 : 0);
  });
  return last === -1 ? code : lines.slice(0, last + 1).join('\n');
};

/**
the inner statements of `span` worth a part of their own, at the least indent past its own
*/
const innerOf = (text: string, { from, to }: Span): Span[] => {
  const depths = text
    .slice(from, to)
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => line.length - line.trimStart().length);
  // its first line's, as a long string in it may hold text at any
  const [own = 0] = depths;
  const deeper = depths.filter((depth) => depth > own).toSorted((left, right) => left - right);
  const [indent = Infinity] = deeper;
  return statementsIn(text, [from, to], indent).filter(
    (each) => linesIn(text.slice(each.from, each.to)) >= SMALL,
  );
};
/**
neighbouring small statements together, each other one alone
*/
const grouped = (text: string, spans: readonly Span[]): [Span, ...Span[]][] => {
  const groups: [Span, ...Span[]][] = [];
  const linesOf = ({ from, to }: Span): number => linesIn(text.slice(from, to));
  for (const span of spans) {
    const last = groups.at(-1);
    const next = [...(last ?? []), span];
    if (next.every((each) => linesOf(each) <= SMALL) && sum(next, linesOf) <= SHARED) {
      last?.push(span);
    }
    if (groups.at(-1)?.at(-1) !== span) {
      groups.push([span]);
    }
  }
  return groups;
};
/**
`file`'s parts: together they own each character of `text` once; no id is one of `taken`, or twice there after
*/
const cut = (file: string, text: string, taken = new Set<string>()): Part[] => {
  const isData = !isCode(file, text) && !isDocument(file);
  const partOf = (spans: readonly [Span, ...Span[]], holes: Hole[], above: string): Part => {
    const ground = { from: spans[0].from, to: spans.at(-1)?.to ?? 0 };
    const labels = [...new Set(spans.map(({ label }) => label))];
    const more = labels.length > LABELLED ? ' …' : '';
    const name = flat(`${file}#${above}${labels.slice(0, LABELLED).join(', ')}${more}`);
    let id = name;
    for (let count = 2; taken.has(id); count += 1) {
      id = `${name} (${count})`;
    }
    taken.add(id);
    const faces = holes.map(({ face, from, to }) => ({ from, text: face, to }));
    return {
      blocks: spans.map((span) => ({ code: patched(text, faces, span), names: span.names })),
      code: patched(text, holes, ground),
      file,
      from: ground.from,
      holes,
      id,
      isData,
      isInner: above !== '',
      to: ground.to,
    };
  };
  const carve = (span: Span, above: string): [Part, ...Part[]] => {
    const inner = linesIn(text.slice(span.from, span.to)) > LONG ? innerOf(text, span) : [];
    const below = inner.map((each) => carve(each, `${above}${span.label} > `));
    const holes = below.map(([part], index) => ({
      face: part.blocks.map(({ code }) => faceOf(speaking(file, code))).join(''),
      from: part.from,
      text: `⟨${inner[index]?.label}⟩`,
      to: part.to,
    }));
    return [partOf([span], holes, above), ...below.flat()];
  };
  const spans = spansOf(file, text);
  if (!isCode(file, text)) {
    return spans.map((span) => partOf([span], [], ''));
  }
  return grouped(text, spans).flatMap((group) =>
    group.length > 1 ? [partOf(group, [], '')] : carve(group[0], ''),
  );
};

// a hump, `_` or `$` in a word, which no word of plain prose has
const CODED = /[\p{Ll}\d]\p{Lu}|[_$]/u;
/**
the names `text`, some of `part`, may use: its words, and of data's, prose for the most, those only code would write
*/
const wordsOf = ({ isData }: Part, text: string): Set<string> => {
  const words = text.match(/[\p{L}_$][\w$]*/gu) ?? [];
  return new Set(isData ? words.filter((word) => CODED.test(word)) : words);
};

/**
each part's users and what it uses, by the names declared: a name's own file first, an inner part's only there
*/
const link = (parts: readonly Part[]): Map<string, Links> => {
  const links = new Map(parts.map((part): [string, Links] => [part.id, { usedBy: [], uses: [] }]));
  const declarers = Map.groupBy(
    parts.flatMap((part) =>
      part.blocks.flatMap(({ names }) => names.map((name) => ({ name, part }))),
    ),
    ({ name }) => name,
  );
  for (const user of parts) {
    const words = [...wordsOf(user, speaking(user.file, user.code))];
    const used = words.flatMap((word) => {
      const all = (declarers.get(word) ?? []).map(({ part }) => part);
      const near = all.filter(({ file }) => file === user.file);
      return near.length > 0 ? near : all.filter(({ isInner }) => !isInner);
    });
    const others = new Set(used.filter((part) => part !== user));
    for (const part of others) {
      links.get(user.id)?.uses.push(part);
      links.get(part.id)?.usedBy.push(user);
    }
  }
  return links;
};

type Said = { at: Map<string, number[]>; lines: string[] };
const saidIn = (part: Part): Said => {
  const lines = speaking(part.file, part.code).split('\n');
  const at = new Map<string, number[]>();
  for (const [index, line] of lines.entries()) {
    for (const word of wordsOf(part, line)) {
      at.set(word, at.get(word) ?? []);
      at.get(word)?.push(index);
    }
  }
  return { at, lines };
};
// a part is asked for its lines by each part it uses, a data file by hundreds: where it says each word is worked out once
const known = new WeakMap<Part, Said>();
/**
the lines of `part` that say one of `names`, in their order
*/
const linesNaming = (part: Part, names: ReadonlySet<string>): string[] => {
  const said = known.get(part) ?? saidIn(part);
  known.set(part, said);
  const at = new Set([...names].flatMap((name) => said.at.get(name) ?? []));
  return [...at].toSorted((left, right) => left - right).map((index) => said.lines[index] ?? '');
};
/**
what `own` meets of each neighbour, all that a look at it is shown of them: the face of what it uses, the lines that
name it in what uses it
*/
const meets = (own: Part, { usedBy, uses }: Links = NO_LINKS): { part: Part; text: string }[] => {
  const words = wordsOf(own, speaking(own.file, own.code));
  const names = new Set(own.blocks.flatMap((block) => block.names));
  return [
    ...uses.map((part) => ({
      part,
      text: part.blocks
        .filter((block) => block.names.some((name) => words.has(name)))
        .map(({ code }) => faceOf(speaking(part.file, code)).trim())
        .join('\n'),
    })),
    ...usedBy.map((part) => ({
      part,
      text: linesNaming(part, names).join('\n'),
    })),
  ];
};
/**
`part`'s key: the same while its text is, and what else a look at it would be shown says the same
*/
const keyOf = (part: Part, links?: Links): string =>
  digest([part.code, ...meets(part, links).map(({ text }) => flat(text))].join('\0'));

type Worded = { part: Part; words: Set<string> };
/**
each of `groups`' members, and those after it in a group they share
*/
const nearIn = (groups: Iterable<readonly Worded[]>): Map<Worded, Set<Worded>> => {
  const near = new Map<Worded, Set<Worded>>();
  for (const group of groups) {
    for (const [index, one] of group.entries()) {
      const after = new Set(group.slice(index + 1));
      near.set(one, after.union(near.get(one) ?? new Set()));
    }
  }
  return near;
};
/**
the pairs of parts likeliest to do one job: by the names and literals they share, a rare one counting more
*/
const twinsOf = (parts: Iterable<Part>): [Part, Part][] => {
  const held = [...parts]
    .map((part): Worded => {
      const text = speaking(part.file, part.code);
      return { part, words: new Set(text.match(/'[^'\n]+'|"[^"\n]+"|[\p{L}_$][\w$]*|\d+/gu)) };
    })
    .filter(({ words }) => words.size >= TELLING);
  const holders = Map.groupBy(
    held.flatMap((each) => [...each.words].map((word) => ({ each, word }))),
    ({ word }) => word,
  );
  const weigh = (word: string): number =>
    Math.log1p(held.length / (holders.get(word)?.length ?? 1));
  // only two that share a telling word are weighed, never every pair of a large target
  const telling = holders.values().filter(({ length }) => length <= COMMON);
  const near = nearIn(telling.map((group) => group.map(({ each }) => each)));
  const weighed = [...near].flatMap(([one, others]) =>
    [...others].map((other): { likeness: number; pair: [Part, Part] } => ({
      likeness:
        sum(one.words.intersection(other.words), weigh) / sum(one.words.union(other.words), weigh),
      pair: [one.part, other.part],
    })),
  );
  return weighed
    .toSorted((left, right) => right.likeness - left.likeness)
    .slice(0, TWINS)
    .map(({ pair }) => pair);
};

type Ground = Pick<Part, 'from' | 'holes' | 'to'>;
const isTouching = (one: Place, other: Place): boolean =>
  one.from < other.to && other.from < one.to;
/**
where `old` stands in `ground`, each time it stands there outside its holes
*/
const placesOf = (text: string, { from, holes, to }: Ground, old: string): Place[] => {
  const found: Place[] = [];
  let at = old === '' ? -1 : text.indexOf(old, from);
  while (at >= 0 && at + old.length <= to) {
    const place = { from: at, to: at + old.length };
    if (holes.every((hole) => !isTouching(hole, place))) {
      found.push(place);
    }
    at = text.indexOf(old, at + 1);
  }
  return found;
};
/**
`edits` as patches of `text`; none when one of them does not stand once in `ground`, or two touch
*/
const patchesOf = (
  text: string,
  ground: Ground,
  edits: readonly { new: string; old: string }[],
): Patch[] => {
  const patches = edits.flatMap((edit) => {
    const places = placesOf(text, ground, edit.old);
    return places.length === 1 ? places.map(({ from, to }) => ({ from, text: edit.new, to })) : [];
  });
  const isClear = patches.every((patch, index) =>
    patches.slice(0, index).every((other) => !isTouching(patch, other)),
  );
  return isClear && patches.length === edits.length ? patches : [];
};

export {
  type Links,
  type Part,
  type Patch,
  cut,
  digest,
  isTouching,
  keyOf,
  linesIn,
  link,
  meets,
  patched,
  patchesOf,
  sum,
  twinsOf,
};
